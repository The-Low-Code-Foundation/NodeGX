/**
 * ALPHA-002 / F66 — the update check's request cadence.
 *
 * The finding: every outcome re-armed a 60-second timer, so an editor left open
 * all day made ~1,440 requests to the GitHub releases API and kept doing so for
 * as long as it stayed open. The retry-on-error path did the same, which is the
 * worse half — a build whose feed genuinely 404s (exactly what v0.1.0 was, with
 * no `latest-mac.yml` on the release) retried once a minute, forever.
 *
 * These tests pin the cadence rather than the implementation: they assert how
 * many requests reach `checkForUpdates` over a stretch of time, which is the
 * thing the finding was actually about.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// Listeners registered by the module under test, keyed by event name.
let updaterListeners;
let appListeners;
let checkForUpdates;
let ipcHandlers;
let mockUpdater;
let openExternal;
let netRequests;
// What the fake GitHub releases API answers. `null` makes the request fail.
let releasesPayload;

function fakeNetRequest({ url }) {
  netRequests.push(url);
  const handlers = {};
  return {
    on: (event, fn) => {
      handlers[event] = fn;
    },
    // Answers synchronously: the suite runs on fake timers, so nothing here may
    // wait on a tick. Promise continuations still run on `await`.
    end: () => {
      if (releasesPayload === null) {
        handlers.error && handlers.error(new Error('offline'));
        return;
      }
      const responseHandlers = {};
      handlers.response({
        statusCode: 200,
        on: (event, fn) => {
          responseHandlers[event] = fn;
        }
      });
      responseHandlers.data(JSON.stringify(releasesPayload));
      responseHandlers.end();
    }
  };
}

function loadModule({ platform = 'darwin', arch = 'x64' } = {}) {
  jest.resetModules();
  updaterListeners = {};
  appListeners = {};
  ipcHandlers = {};
  openExternal = jest.fn(() => Promise.resolve());
  netRequests = [];

  // `checkForUpdates()` returns a promise in the real electron-updater. It
  // resolves here; failure is delivered through the 'error' listener, which is
  // how the real one behaves too.
  checkForUpdates = jest.fn(() => Promise.resolve(null));

  jest.doMock(
    'electron',
    () => ({
      app: {
        getVersion: () => '0.1.4',
        on: (event, fn) => {
          appListeners[event] = fn;
        }
      },
      ipcMain: {
        on: (event, fn) => {
          ipcHandlers[event] = fn;
        },
        handle: (event, fn) => {
          ipcHandlers[event] = fn;
        }
      },
      // No windows, so `broadcast()` is a no-op and no state reaches a
      // renderer. These tests are about the main process's own behaviour.
      BrowserWindow: { getAllWindows: () => [] },
      shell: { openExternal },
      net: { request: fakeNetRequest }
    }),
    { virtual: true }
  );

  mockUpdater = {
    checkForUpdates,
    downloadUpdate: jest.fn(() => Promise.resolve(null)),
    quitAndInstall: jest.fn(),
    setFeedURL: jest.fn(),
    on: (event, fn) => {
      updaterListeners[event] = fn;
    },
    addListener: (event, fn) => {
      updaterListeners[event] = fn;
    }
  };

  jest.doMock('electron-updater', () => ({ autoUpdater: mockUpdater }), { virtual: true });

  // `process.platform` is read inside setupAutoUpdate, not at require time, so
  // the override has to outlive this function. afterEach puts it back.
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  // The feed file depends on the arch too (`latest-linux-arm64.yml`), and the machine running
  // this suite is often an arm64 Mac.
  Object.defineProperty(process, 'arch', { value: arch, configurable: true });

  // eslint-disable-next-line global-require
  return require('../src/main/src/autoupdater');
}

const REAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform');
const REAL_ARCH = Object.getOwnPropertyDescriptor(process, 'arch');

const fakeWindow = { webContents: { send: jest.fn() } };

beforeEach(() => {
  jest.useFakeTimers();
  delete process.env.autoUpdate;
});

afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(process, 'platform', REAL_PLATFORM);
  Object.defineProperty(process, 'arch', REAL_ARCH);
});

describe('setupAutoUpdate — request cadence (F66)', () => {
  it('checks once immediately', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    expect(checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it('does not re-check every minute after "up to date" — the whole finding', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    updaterListeners['update-not-available']();

    // The old code checked 60 times in this window. It must now be silent.
    jest.advanceTimersByTime(60 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(1);

    // ...and check again once the real interval elapses.
    jest.advanceTimersByTime(3 * HOUR);
    expect(checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('backs off exponentially while the feed keeps failing', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    // First failure: retry after 5 minutes, not 1.
    updaterListeners.error(new Error('404'));
    jest.advanceTimersByTime(4 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(2);

    // Second failure: 10 minutes.
    updaterListeners.error(new Error('404'));
    jest.advanceTimersByTime(9 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(1 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(3);

    // Third failure: 20 minutes.
    updaterListeners.error(new Error('404'));
    jest.advanceTimersByTime(19 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(1 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(4);
  });

  it('caps the backoff at four hours rather than growing without bound', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    // Drive the delay past the ceiling: 5m→10m→20m→40m→80m→160m→(320m capped).
    for (let i = 0; i < 12; i++) {
      updaterListeners.error(new Error('offline'));
      jest.advanceTimersByTime(4 * HOUR);
    }
    const callsSoFar = checkForUpdates.mock.calls.length;

    // At the cap, four hours must produce exactly one more check.
    updaterListeners.error(new Error('offline'));
    jest.advanceTimersByTime(4 * HOUR - 1);
    expect(checkForUpdates).toHaveBeenCalledTimes(callsSoFar);
    jest.advanceTimersByTime(1);
    expect(checkForUpdates).toHaveBeenCalledTimes(callsSoFar + 1);
  });

  it('resets the backoff once a check succeeds', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    // Escalate to a 20-minute delay.
    updaterListeners.error(new Error('offline'));
    jest.advanceTimersByTime(5 * MINUTE);
    updaterListeners.error(new Error('offline'));
    jest.advanceTimersByTime(10 * MINUTE);

    // Reconnect. A laptop back online should return to the normal cadence,
    // not stay at its escalated delay.
    updaterListeners['update-not-available']();
    const afterSuccess = checkForUpdates.mock.calls.length;
    jest.advanceTimersByTime(4 * HOUR);
    expect(checkForUpdates).toHaveBeenCalledTimes(afterSuccess + 1);

    // The next failure starts again from five minutes.
    updaterListeners.error(new Error('offline'));
    jest.advanceTimersByTime(5 * MINUTE);
    expect(checkForUpdates).toHaveBeenCalledTimes(afterSuccess + 2);
  });

  it('keeps exactly one pending check when both channels fire', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    // An 'error' arriving while an 'update-not-available' timer is armed used
    // to leave two chains running, doubling the request rate per failure.
    updaterListeners['update-not-available']();
    updaterListeners.error(new Error('flapping'));

    jest.advanceTimersByTime(4 * HOUR);
    // One scheduled check, not two.
    expect(checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('cancels the pending check on quit, so the timer cannot hold the app open', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    updaterListeners['update-not-available']();
    expect(typeof appListeners['before-quit']).toBe('function');

    appListeners['before-quit']();
    jest.advanceTimersByTime(8 * HOUR);
    expect(checkForUpdates).toHaveBeenCalledTimes(1);
  });
});

describe('setupAutoUpdate — platforms that opt out', () => {
  it('never asks electron-updater on Linux (F74 — it cannot replace an AppImage it did not launch)', () => {
    const { setupAutoUpdate } = loadModule({ platform: 'linux' });
    setupAutoUpdate(fakeWindow);

    jest.advanceTimersByTime(24 * HOUR);
    expect(checkForUpdates).not.toHaveBeenCalled();
  });

  it('never checks when autoUpdate is switched off', () => {
    process.env.autoUpdate = 'no';
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    jest.advanceTimersByTime(24 * HOUR);
    expect(checkForUpdates).not.toHaveBeenCalled();
  });
});

describe('nothing happens without the user asking', () => {
  it('neither downloads nor installs on its own — the consent finding', () => {
    // Both defaulted to true, and together they meant a 169MB download began on
    // launch and the app was replaced on quit, with no prompt and no progress.
    // The first real upgrade was reported as "it doesn't show anything about
    // updating" by someone who was being silently updated as they said it.
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    expect(mockUpdater.autoDownload).toBe(false);
    expect(mockUpdater.autoInstallOnAppQuit).toBe(false);
  });

  it('does not start a download when a new version is found', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    updaterListeners['update-available']({ version: '0.1.5' });

    expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();
  });

  it('allows a downgrade, or the version picker could only ever go forwards', () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    expect(mockUpdater.allowDowngrade).toBe(true);
  });

  // The running version in these tests is 0.1.4 (the mocked `app.getVersion`).
  describe('an older version is never offered as an update', () => {
    // 0.1.7 shipped as a DRAFT. GitHub's feed lists only published releases, so
    // the newest version it would admit to was 0.1.6 — and because
    // `allowDowngrade` is on for the picker, electron-updater called that
    // "available". Every copy of 0.1.7 offered to update itself to 0.1.6 on
    // launch. The same thing happens to everyone on the current version the
    // moment a release is unpublished or yanked.
    it('ignores an offer older than what is running — the draft-release downgrade', () => {
      const { setupAutoUpdate } = loadModule();
      setupAutoUpdate(fakeWindow);

      updaterListeners['update-available']({ version: '0.1.3' });

      const state = ipcHandlers['update:get-state']();
      expect(state.status).not.toBe('available');
      expect(state.targetVersion).toBeNull();
    });

    it('ignores an offer equal to what is running', () => {
      const { setupAutoUpdate } = loadModule();
      setupAutoUpdate(fakeWindow);

      updaterListeners['update-available']({ version: '0.1.4' });

      expect(ipcHandlers['update:get-state']().status).not.toBe('available');
    });

    // The control. Without it the two above would still pass if the handler
    // stopped offering anything at all.
    it('still offers a genuinely newer version', () => {
      const { setupAutoUpdate } = loadModule();
      setupAutoUpdate(fakeWindow);

      updaterListeners['update-available']({ version: '0.1.5' });

      const state = ipcHandlers['update:get-state']();
      expect(state.status).toBe('available');
      expect(state.targetVersion).toBe('0.1.5');
    });

    // Returning early would otherwise kill the check chain for the session:
    // electron-updater fired `update-available`, so `update-not-available` —
    // which is what normally re-arms the timer — never runs.
    it('keeps checking afterwards, instead of going quiet for the session', () => {
      const { setupAutoUpdate } = loadModule();
      setupAutoUpdate(fakeWindow);
      mockUpdater.checkForUpdates.mockClear();

      updaterListeners['update-available']({ version: '0.1.3' });
      jest.advanceTimersByTime(4 * HOUR);

      expect(mockUpdater.checkForUpdates).toHaveBeenCalled();
    });

    // The picker is the reason `allowDowngrade` is on, so the guard must not
    // reach it. It does not: `update:download` sets the status to `downloading`
    // before re-reading the pinned feed.
    it('does not block a downgrade the user picked deliberately', async () => {
      const { setupAutoUpdate } = loadModule();
      setupAutoUpdate(fakeWindow);

      await ipcHandlers['update:download'](null, undefined);

      expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
      expect(ipcHandlers['update:get-state']().status).not.toBe('idle');
    });
  });

  it('downloads only when the renderer asks, and installs only when it asks again', async () => {
    const { setupAutoUpdate } = loadModule();
    setupAutoUpdate(fakeWindow);

    await ipcHandlers['update:download'](null, undefined);
    expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdater.quitAndInstall).not.toHaveBeenCalled();

    ipcHandlers['update:install']();
    jest.advanceTimersByTime(1);
    expect(mockUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
  });
});

describe('ordering the versions offered', () => {
  it('sorts newest first and ranks a release above its own pre-releases', () => {
    const { __internal } = loadModule();
    const sorted = ['0.1.3', '0.2.0', '0.1.10', '0.2.0-beta.1', '0.1.4'].sort(__internal.compareVersions);

    // 0.1.10 above 0.1.4 is the point: string ordering puts it below.
    expect(sorted).toEqual(['0.2.0', '0.2.0-beta.1', '0.1.10', '0.1.4', '0.1.3']);
  });

  it('reads the feed file this platform can actually install', () => {
    expect(loadModule({ platform: 'darwin' }).__internal.FEED_FILE).toBe('latest-mac.yml');
    expect(loadModule({ platform: 'win32' }).__internal.FEED_FILE).toBe('latest.yml');
    // GH30: every release carries `latest-linux.yml` beside its AppImage, .deb and .rpm.
    expect(loadModule({ platform: 'linux' }).__internal.FEED_FILE).toBe('latest-linux.yml');
    expect(loadModule({ platform: 'linux', arch: 'arm64' }).__internal.FEED_FILE).toBe('latest-linux-arm64.yml');
  });
});

describe('which releases the picker may offer', () => {
  // Shaped as the GitHub releases API really returns them. `v0.1.2` is the case
  // that matters: a real, published, newer-than-some release with no macOS feed,
  // because it predates signing. Offering it would offer a guaranteed 404.
  const RELEASES = [
    {
      tag_name: 'v0.1.4',
      name: '0.1.4',
      body: 'notes for 4',
      draft: false,
      prerelease: false,
      assets: [{ name: 'latest-mac.yml' }, { name: 'latest.yml' }]
    },
    {
      tag_name: 'v0.2.0-beta.1',
      name: 'beta',
      body: 'beta notes',
      draft: false,
      prerelease: true,
      assets: [{ name: 'latest-mac.yml' }]
    },
    {
      tag_name: 'v0.1.3',
      name: '0.1.3',
      body: 'notes for 3',
      draft: false,
      prerelease: false,
      assets: [{ name: 'latest-mac.yml' }, { name: 'latest.yml' }]
    },
    { tag_name: 'v0.1.2', name: '0.1.2', body: '', draft: false, prerelease: false, assets: [{ name: 'NodeGX.dmg' }] },
    {
      tag_name: 'v0.9.9',
      name: 'unreleased',
      body: '',
      draft: true,
      prerelease: false,
      assets: [{ name: 'latest-mac.yml' }]
    },
    { tag_name: 'release', name: 'stray', body: '', draft: false, prerelease: false, assets: [{ name: 'source.zip' }] }
  ];

  it('offers only releases carrying a feed this platform can read', () => {
    const { __internal } = loadModule();
    const offered = __internal.installableFrom(RELEASES, 'latest-mac.yml').map((v) => v.version);

    // 0.1.2 has artifacts but no feed; 0.9.9 is a draft; `release` is neither.
    expect(offered).toEqual(['0.2.0-beta.1', '0.1.4', '0.1.3']);
  });

  it('drops a release whose feed exists for another platform only', () => {
    const { __internal } = loadModule();
    const offered = __internal.installableFrom(RELEASES, 'latest.yml').map((v) => v.version);

    // The beta publishes a mac feed and no Windows one.
    expect(offered).toEqual(['0.1.4', '0.1.3']);
  });

  it('carries the release notes through, because consenting to an update means reading them', () => {
    const { __internal } = loadModule();
    const [newest] = __internal.installableFrom(RELEASES, 'latest-mac.yml');

    expect(newest).toMatchObject({ version: '0.2.0-beta.1', tag: 'v0.2.0-beta.1', notes: 'beta notes', prerelease: true });
  });
});

/**
 * GH30-LINUXNOTIFY — on Linux a person had no way to learn a new version exists.
 *
 * `setupAutoUpdate()` returned before registering any `update:*` handler on Linux, because
 * electron-updater cannot replace an AppImage it did not launch and a .deb or .rpm is the package
 * manager's business. That is the right answer to "can we replace the binary?" and the wrong one to
 * "can we tell them there is a new one?". Electron also logged "No handler registered for
 * 'update:get-state'" on every launch. Linux now gets the same seven channels, backed by a
 * notify-only implementation: it reads the GitHub releases list (what `update:list-versions` already
 * reads), offers a newer release that carries a Linux feed, and "download" opens that release's page
 * in the browser. Nothing is downloaded, replaced or run.
 */
describe('Linux: notify only (GH30-LINUXNOTIFY)', () => {
  const os = require('os');
  const fs = require('fs');
  const path = require('path');

  const CHANNELS = [
    'update:get-state',
    'update:check',
    'update:list-versions',
    'update:set-include-prereleases',
    'update:download',
    'update:install',
    'update:dismiss'
  ];

  const linuxRelease = (tag, extra = {}) => ({
    tag_name: tag,
    name: tag.replace(/^v/, ''),
    body: `notes for ${tag}`,
    draft: false,
    prerelease: false,
    assets: [{ name: 'latest-linux.yml' }, { name: `NodeGX-${tag}-linux-x86_64.AppImage` }],
    ...extra
  });

  let resourcesDir;
  const REAL_RESOURCES = Object.getOwnPropertyDescriptor(process, 'resourcesPath');

  // A packaged app's `app-update.yml`, which names the repo whose releases are read.
  beforeAll(() => {
    resourcesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh30-'));
    fs.writeFileSync(path.join(resourcesDir, 'app-update.yml'), 'provider: github\nowner: acme\nrepo: nodegx\n');
  });
  afterAll(() => {
    fs.rmSync(resourcesDir, { recursive: true, force: true });
  });
  beforeEach(() => {
    Object.defineProperty(process, 'resourcesPath', { value: resourcesDir, configurable: true });
    releasesPayload = [linuxRelease('v0.1.5'), linuxRelease('v0.1.4'), linuxRelease('v0.1.3')];
  });
  afterEach(() => {
    if (REAL_RESOURCES) Object.defineProperty(process, 'resourcesPath', REAL_RESOURCES);
    else delete process.resourcesPath;
  });

  async function settle() {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }

  async function launchOnLinux() {
    const mod = loadModule({ platform: 'linux' });
    mod.setupAutoUpdate(fakeWindow);
    await settle();
    return mod;
  }

  it('registers every channel the renderer invokes, so `update:get-state` is never unhandled', async () => {
    await launchOnLinux();
    for (const channel of CHANNELS) expect(typeof ipcHandlers[channel]).toBe('function');
  });

  it('reports a newer release as available, with its notes and the page to get it from', async () => {
    await launchOnLinux();

    const state = ipcHandlers['update:get-state']();
    expect(state).toMatchObject({
      status: 'available',
      currentVersion: '0.1.4',
      targetVersion: '0.1.5',
      releaseNotes: 'notes for v0.1.5',
      installMethod: 'manual',
      releaseUrl: 'https://github.com/acme/nodegx/releases/tag/v0.1.5'
    });
    expect(netRequests).toEqual(['https://api.github.com/repos/acme/nodegx/releases?per_page=30']);
  });

  it('stays quiet when nothing newer has a Linux build', async () => {
    // 0.2.0 is newer but published only a macOS feed: a Linux user could not get it.
    releasesPayload = [
      linuxRelease('v0.2.0', { assets: [{ name: 'latest-mac.yml' }] }),
      linuxRelease('v0.1.4'),
      linuxRelease('v0.1.3')
    ];
    await launchOnLinux();

    expect(ipcHandlers['update:get-state']().status).toBe('idle');
  });

  it('offers a pre-release only once the person has asked to see pre-releases', async () => {
    releasesPayload = [linuxRelease('v0.2.0-beta.1', { prerelease: true }), linuxRelease('v0.1.4')];
    await launchOnLinux();
    expect(ipcHandlers['update:get-state']().status).toBe('idle');

    await ipcHandlers['update:set-include-prereleases'](null, true);
    expect(ipcHandlers['update:get-state']()).toMatchObject({ status: 'available', targetVersion: '0.2.0-beta.1' });
  });

  it('a failed check shows nothing and is retried later, not every minute', async () => {
    releasesPayload = null;
    await launchOnLinux();
    expect(ipcHandlers['update:get-state']().status).toBe('idle');
    expect(netRequests).toHaveLength(1);

    jest.advanceTimersByTime(4 * MINUTE);
    await settle();
    expect(netRequests).toHaveLength(1);
    releasesPayload = [linuxRelease('v0.1.5')];
    jest.advanceTimersByTime(1 * MINUTE);
    await settle();
    expect(netRequests).toHaveLength(2);
    expect(ipcHandlers['update:get-state']().status).toBe('available');
  });

  it('"download" opens the release page and never downloads, replaces or restarts anything', async () => {
    await launchOnLinux();

    await ipcHandlers['update:download'](null, undefined);
    ipcHandlers['update:install']();
    jest.advanceTimersByTime(24 * HOUR);
    await settle();

    expect(openExternal).toHaveBeenCalledWith('https://github.com/acme/nodegx/releases/tag/v0.1.5');
    expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(mockUpdater.quitAndInstall).not.toHaveBeenCalled();
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(mockUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(ipcHandlers['update:get-state']().status).not.toBe('downloading');
  });

  it('opens the page of the version picked, not always the newest', async () => {
    await launchOnLinux();
    await ipcHandlers['update:list-versions']();

    await ipcHandlers['update:download'](null, '0.1.3');
    expect(openExternal).toHaveBeenCalledWith('https://github.com/acme/nodegx/releases/tag/v0.1.3');
  });

  it('still honours `autoUpdate=no`: no request, no handlers', async () => {
    process.env.autoUpdate = 'no';
    await launchOnLinux();

    jest.advanceTimersByTime(24 * HOUR);
    expect(netRequests).toHaveLength(0);
    expect(ipcHandlers['update:get-state']).toBeUndefined();
  });
});
