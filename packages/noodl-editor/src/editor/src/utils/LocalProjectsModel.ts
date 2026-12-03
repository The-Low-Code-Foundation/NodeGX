import { GitStore } from '@noodl-store/GitStore';
import Store from 'electron-store';
import { isEqual } from 'underscore';
import { getTopLevelWorkingDirectory } from '@noodl/git/src/core/open';
import { setRequestGitAccount } from '@noodl/git/src/core/trampoline/trampoline-askpass-handler';
import { filesystem, platform } from '@noodl/platform';

import { ProjectModel } from '@noodl-models/projectmodel';
import { templateRegistry } from '@noodl-utils/forge';

import Model from '../../../shared/model';
import { detectRuntimeVersion } from '../models/migration/ProjectScanner';
import { RuntimeVersionInfo } from '../models/migration/types';
import { LoadRefusal, projectFromDirectory, unzipIntoDirectory } from '../models/projectmodel.editor';
import { backfillProjectAgentConfig, installProjectAgentConfig } from '../models/template/installAgentConfig';
import { createProjectFromTemplate } from '../models/template/createFromTemplate';
import { installPresetFonts, installStarterAssets } from '../models/template/starterAssets';
import { GitHubOAuthService } from '../services/GitHubOAuthService';
import { isV2FormatEnabled } from '../services/ProjectStructure/featureFlags';
import {
  knownProjectsRegistryFile,
  mergeKnownProjects,
  readKnownProjectsRegistry,
  recordDismissal,
  type DismissedProjects
} from './knownProjectsRegistry';
import {
  dedupeProjectRowsByDirectory,
  findDurableIdCollisions,
  idForOpenedFolder,
  findRowByDirectory,
  type DurableIdCollision
} from './recentProjectRows';
import { tracker } from './tracker';
import { guid } from './utils';

export interface ProjectItem {
  id: string;
  name: string;
  latestAccessed: number;
  thumbURI: string;
  retainedProjectDirectory: string;
}

/**
 * Extended project item with runtime version info (not persisted)
 */
export interface ProjectItemWithRuntime extends ProjectItem {
  runtimeInfo?: RuntimeVersionInfo;
  runtimeDetectionPending?: boolean;
}
export class LocalProjectsModel extends Model {
  public static instance = new LocalProjectsModel();

  projectEntries: ProjectItem[] = [];

  /** HLT-011. Recomputed by {@link fetch}; read through {@link getDurableIdCollisions}. */
  private durableIdCollisions: DurableIdCollision[] = [];

  private recentProjectsStore = new Store({
    name: 'recently_opened_project'
  });

  /**
   * Persistent store for runtime version cache
   * Survives app restarts to avoid re-detecting runtime on every launch
   */
  private runtimeCacheStore = new Store({
    name: 'project_runtime_cache'
  });

  /**
   * Cache for runtime version info - keyed by project directory path
   * Loaded from persistent store on init, saved on updates
   */
  private runtimeInfoCache: Map<string, RuntimeVersionInfo> = new Map();

  /**
   * Set of project directories currently being detected
   */
  private detectingProjects: Set<string> = new Set();

  async fetch() {
    // Load runtime cache from persistent store
    this.loadRuntimeCache();

    // Fetch projects from local storage and verify project folders
    const stored = (this.recentProjectsStore.get('recentProjects') || []) as ProjectItem[];

    // GH28-RECENTMERGE. A project an agent made or opened through the MCP server is in the server's own list
    // (`~/.noodl/known-projects.json`), never in this store. Fold the ones not here yet in, as ordinary rows, so the
    // project `create_project` just made is on this screen. A removed project stays removed until an agent opens it
    // again (`dismissedKnownProjects`); a missing or corrupt registry adds nothing. See `knownProjectsRegistry`.
    const folders = this.withKnownProjects(stored);

    const existingFolders = folders.filter((x) => filesystem.exists(x.retainedProjectDirectory));

    existingFolders.sort((a, b) => b.latestAccessed - a.latestAccessed);

    // HLT-003. Sorted first, deduplicated second: the survivor of a duplicated
    // directory is the most recently opened one, whose name and thumbnail are
    // the current ones. `_addProject` has never checked whether a directory is
    // already registered, so a re-opened folder could be stored twice and the
    // grid drew the same project twice — and re-keying that grid on the
    // directory (which is what makes HLT-003's duplicate-key warning go away)
    // needs the directory to be unique. See `recentProjectRows`.
    const rows = dedupeProjectRowsByDirectory(existingFolders);

    // HLT-011. Read on every fetch, repaired on none: two rows claiming one
    // durable id is a fact about the user's machine that the launcher must not
    // resolve on their behalf — see `findDurableIdCollisions`, and
    // `getDurableIdCollisions` for who says it out loud.
    this.durableIdCollisions = findDurableIdCollisions(rows);

    if (!this.projectEntries || (this.projectEntries && !isEqual(this.projectEntries, rows))) {
      this.projectEntries = rows;
      // Writes the repaired list back, so a duplicate is healed once rather
      // than re-filtered on every launch.
      this.store();

      this.notifyListeners('myProjectsChanged');
    }
  }

  /** GH28-RECENTMERGE — the stored rows plus the registry's. Never throws: the launcher must open whatever is in that file. */
  private withKnownProjects(stored: ProjectItem[]): ProjectItem[] {
    try {
      const dismissed = (this.recentProjectsStore.get('dismissedKnownProjects') || {}) as DismissedProjects;
      const registry = readKnownProjectsRegistry(knownProjectsRegistryFile());
      if (registry.length === 0) return stored;
      return mergeKnownProjects(stored, registry, { dismissed, mintId: guid }).rows as ProjectItem[];
    } catch (err) {
      console.warn('Could not read the projects an agent made (known-projects.json)', err);
      return stored;
    }
  }

  // Store model to local storage
  store() {
    if (!this.projectEntries) return; // Don't store if projects are not loaded
    this.recentProjectsStore.set('recentProjects', this.projectEntries);
  }

  containsProjectWithId(id) {
    return !!this.projectEntries.find((p) => p.id === id);
  }

  // Get all project directories, sorted
  getProjects() {
    return this.projectEntries;
  }

  /**
   * ⚠️ **HLT-011 — this returns the FIRST row carrying `id`, and `id` can be
   * shared by two projects.** It is kept for the callers that hold an id which
   * is unique *by construction* — a project this session just minted one for
   * ({@link _addProject}) or is already holding open ({@link bindProject}).
   *
   * 🔴 **A row a person pointed at is addressed by
   * {@link getProjectEntryWithDirectory}, never by this.** Driven 2026-09-21:
   * with two rows sharing one id, clicking the second card opened the first
   * card's project, because `.find` answers honestly and answers about the
   * wrong row.
   */
  getProjectEntryWithId(id: string): ProjectItem {
    return this.projectEntries.find((p) => p.id === id);
  }

  /**
   * HLT-011 — the launcher's addressing seam. A row **is** a project directory.
   *
   * ⚠️ **Unique because HLT-003 makes it so.** `fetch()` runs
   * `dedupeProjectRowsByDirectory` before anything reads `projectEntries`, so
   * one directory is one row. A caller that leans on this inherits that
   * dependency, which is why the two live in one module and are documented
   * together. Normalised through `projectRowKey` for the same reason the
   * de-duplication is: a trailing separator is the same directory written twice.
   */
  getProjectEntryWithDirectory(directory: string): ProjectItem | undefined {
    return findRowByDirectory(this.projectEntries, directory);
  }

  /**
   * HLT-011 — the rows that claim one identity, as of the last {@link fetch}.
   *
   * Empty on every machine where nothing went wrong. Where it is not empty, the
   * two projects share whatever else is keyed on that id — per-project editor
   * settings (`editorSettings.json`), git credentials (`GitStore`) and the
   * ownership half of `findReusableBackend` — and the editor's job is to say so.
   */
  getDurableIdCollisions(): DurableIdCollision[] {
    return this.durableIdCollisions;
  }

  // Update latests accessed time for project
  touchProject(projectEntry: ProjectItem) {
    projectEntry.latestAccessed = Date.now();
    this.store();
    this.notifyListeners('myProjectsChanged');
  }

  // Load a project. `onRefused` hears when the loader has already told the person why it did not open it
  // (P112-S11-REFUSALWORDS), so a caller does not put its own "could not read" beside that.
  loadProject(projectEntry: ProjectItem, options?: { onRefused?: (refusal: LoadRefusal) => void }) {
    tracker.track('Load Local Project');

    return new Promise<ProjectModel>((resolve) => {
      projectFromDirectory(projectEntry.retainedProjectDirectory, (project, refusal) => {
        if (!project) {
          if (refusal) options?.onRefused?.(refusal);
          resolve(null);
          return;
        }
        project.id = projectEntry.id; // Assign the project the id stored in the project dir entry
        project.name = projectEntry.name; // Also assign the name
        this.touchProject(projectEntry);
        this.bindProject(project);

        // Initialize Git authentication for this project
        this.setCurrentGlobalGitAuth(projectEntry.id);

        resolve(project);
      });
    });
  }

  // Bind to a loaded project, update model when renamed of when the thumbnail is updated
  bindProject(project: ProjectModel) {
    // FIX-008 B — the one seam every open route crosses. `loadProject` (the launcher rows, the
    // recents list, a freshly cloned repo) and `_addProject` (a new project, an unzipped one, a
    // folder opened from disk) both land here, and so does EditorPage's reload — which is why the
    // backfill sits on this method rather than on any of them. Deliberately not awaited: opening a
    // project must not wait on a filesystem write it does not need.
    void this.backfillAgentConfigFor(project);

    project
      .off(this)
      .on(
        'renamed',
        () => {
          const projectdir = this.getProjectEntryWithId(project.id);

          if (projectdir) {
            this.renameProject(project.id, project.name ? project.name : 'Untitled');
            project._retainedProjectDirectory = projectdir.retainedProjectDirectory;
          }
        },
        this
      )
      .on(
        'thumbnailChanged',
        () => {
          const projectdir = this.getProjectEntryWithId(project.id);
          if (projectdir) projectdir.thumbURI = project.getThumbnailURI();
          this.store();
        },
        this
      );
  }

  renameProject(id: string, name: string) {
    const projectEntry = this.getProjectEntryWithId(id);
    if (!projectEntry) return;

    projectEntry.name = name;
    this.store();
    this.notifyListeners('myProjectsChanged');
  }

  // Create a new project dir entry
  /**
   * `opened`: the folder already existed and is being opened, so it keeps the id in its file
   * (P112-S11-IDREPLACE, {@link idForOpenedFolder}). A project being made — from a template or a zip — always mints.
   */
  _addProject(project: ProjectModel, { opened = false }: { opened?: boolean } = {}) {
    if (!project._retainedProjectDirectory) return;

    // Push directory entry
    const id =
      (opened && idForOpenedFolder(project.id, project._retainedProjectDirectory, this.projectEntries || [])) || guid();
    this.projectEntries.push({
      retainedProjectDirectory: project._retainedProjectDirectory,
      latestAccessed: Date.now(),
      id: id, // Generate a new project id (will be used internally to store project specific local settings)
      name: project.name ? project.name : 'Untitled',
      thumbURI: project.getThumbnailURI()
    });
    project.id = id;

    // Store the project model
    this.bindProject(project);

    this.store();
    this.notifyListeners('myProjectsChanged');
  }

  removeProject(projectId: string) {
    const idx = this.projectEntries.findIndex((p) => p.id === projectId);
    if (idx !== -1) {
      // GH28-RECENTMERGE. Remembered, so the agent's list (`known-projects.json`) does not put it back on the next
      // start; it comes back only once an agent opens it again after now.
      try {
        const dismissed = (this.recentProjectsStore.get('dismissedKnownProjects') || {}) as DismissedProjects;
        this.recentProjectsStore.set(
          'dismissedKnownProjects',
          recordDismissal(dismissed, this.projectEntries[idx].retainedProjectDirectory, Date.now())
        );
      } catch (err) {
        console.warn('Could not remember the removed project', err);
      }
      this.projectEntries.splice(idx, 1);
      this.store();
      this.notifyListeners('myProjectsChanged');
    }
  }

  // Given a path to the project zip file locally, unzip it and launch the
  // editor
  _unzipAndLaunchProject(path, dirEntry, fn, options) {
    unzipIntoDirectory(
      path,
      dirEntry,
      (r) => {
        if (r.result !== 'success') {
          fn(r);
          return;
        }

        // Project successfully created
        r.project.name = options.name || 'Untitled';
        this._addProject(r.project);
        fn(r.project);
      },
      { noAuth: true }
    );
  }

  /**
   * BST-005 — the two files that tell the *next* agent what this folder is.
   *
   * ⚠️ **After the template and never overwriting**, exactly like
   * `installStarterAssets` beside it: a downloaded template that ships its own
   * `CLAUDE.md` keeps it, and a template's `.gitignore` is appended to rather
   * than replaced. Called from both branches because a project made from a
   * template and one made from the embedded default must carry the same files —
   * otherwise "why doesn't my agent know about this project?" answers "depends
   * how you made it", which the user can neither check nor fix.
   *
   * Never fatal: it reports instead of throwing. The user asked for a project,
   * and a project whose agent configuration could not be written is still one.
   */
  private async writeAgentConfigFor(projectDirectory: string, projectName: string) {
    const report = await installProjectAgentConfig({ projectDirectory, projectName });
    for (const file of report.files) {
      if (file.outcome === 'skipped') console.warn(`Agent configuration: ${file.path} — ${file.reason}`);
    }
  }

  /**
   * FIX-008 B — give a project that already existed the same two files a new one gets.
   *
   * 🔴 **This writes into a folder the user merely opened**, which reverses BST-005's deliberate
   * create-only posture (ruled 2026-08-14). The case for it is the measurement: 43 of 44 projects on
   * the reporter's disk had no `.mcp.json`, so every one of them opened in Claude Code showing only
   * the user-scope servers — including one hard-wired to somebody else's project, which is the
   * "bound to a different project" half of report 5. Both files are machine-local and git-ignored,
   * and neither is ever overwritten.
   *
   * ⚠️ **It can modify a tracked `.gitignore`.** Writing `.mcp.json` adds an ignore line for it,
   * because a committed `.mcp.json` points a teammate's agent at absolute paths on *this* machine.
   * That is a real diff appearing in a repo the user did not edit — accepted knowingly: the
   * alternative is a machine-specific file that gets committed.
   *
   * Never awaited and never fatal. A project whose agent configuration could not be written is
   * still a project, so this reports to the console and gets out of the way.
   */
  private async backfillAgentConfigFor(project: ProjectModel) {
    try {
      const projectDirectory = project._retainedProjectDirectory;
      if (!projectDirectory) return;

      const report = await backfillProjectAgentConfig({
        projectDirectory,
        projectName: project.name || 'Untitled'
      });

      // Only the write is worth a line. A `kept-existing` on every open would be noise, and a
      // `skipped` for a legacy project is the expected answer rather than a problem.
      if (report.written.length) {
        console.log(`Agent configuration written for this project: ${report.written.join(', ')}`);
      }
    } catch (err) {
      console.warn('Could not backfill the project’s agent configuration', err);
    }
  }

  /**
   * Create a new project on disk from a template and load it.
   *
   * 🔴 **Every new project comes from a template** — there is no "blank project" path and
   * never was. Until FB-005 T1 this method had two branches that both claimed to be one:
   * an `if (projectTemplate)` branch that went through `templateRegistry`, and an `else`
   * that constructed `new EmbeddedTemplateProvider()` directly and bypassed it. The one
   * caller passes `projectTemplate: ''`, so the registry branch never executed — which is
   * why four registered template providers were green, typechecked, and reached by nobody.
   * `resolveTemplateUrl` now turns "unspecified" into the default and there is one branch.
   *
   * `fn` is called with the project, or with nothing if it could not be created. It is
   * called on **every** path: the caller does not await this method, so a rejection used
   * to leave its "Creating new project" toast spinning over a creation that had stopped.
   */
  async newProject(
    fn,
    options: {
      name?: string;
      projectTemplate?: string;
      path?: string;
    }
  ) {
    tracker.track('New Local Project');

    const name = options?.name || 'Untitled';
    const dirEntry = options?.path || filesystem.makeUniquePath(platform.getDocumentsPath() + name);

    const outcome = await createProjectFromTemplate(
      { templateUrl: options?.projectTemplate, destination: dirEntry, projectName: name },
      {
        makeDirectory: (directory) => filesystem.makeDirectory(directory),
        installTemplate: (templateUrl, destination) => templateRegistry.install(templateUrl, destination),
        // P88 GAM-016 — the chosen preset's typeface, placed with the starter assets so the first
        // module scan links it. The id is peeked, not consumed: StyleTokensModel writes the tokens.
        installStarterAssets: async (destination) => {
          await installStarterAssets(destination);
          await installPresetFonts(destination);
        },
        writeAgentConfig: (destination, projectName) => this.writeAgentConfigFor(destination, projectName),
        // FB-005 T3 / AC2. The one caller passes a `makeUniquePath`, so this pair only ever
        // removes a directory that did not exist a moment ago — and it now matters, because a
        // community template is a whole project and a half-written one is what would be left.
        directoryExists: (directory) => filesystem.exists(directory),
        removeDirectory: (directory) => filesystem.removeDirRecursive(directory)
      }
    );

    if (outcome.status === 'refused') {
      const tidied = outcome.removed ? '' : ' (the project folder was left in place)';
      console.error(
        `Could not create a project from template '${outcome.templateUrl}': ${outcome.reason}${tidied}`
      );
      fn();
      return;
    }

    // Load the newly created project. It was a template a moment ago: no copy before its format
    // update (P112 R17), which `toDirectory` below then saves.
    projectFromDirectory(dirEntry, (project) => {
      if (!project) {
        console.error('Failed to create project from template');
        fn();
        return;
      }

      project.name = name; //update the name from the template
      project.runtimeVersion = 'react19'; // NEW projects default to React 19

      // Store the project, this will make it a unique project by
      // forcing it to generate a project id
      this._addProject(project);
      project.toDirectory(project._retainedProjectDirectory, (res) => {
        if (res.result !== 'success') {
          console.error('Failed to save project to directory');
          fn();
          return;
        }
        this._adoptV2Format(project).then(() => {
          console.log('Project created successfully:', name);
          fn(project);
        });
      });
    }, { copyBeforeFormatUpdate: false });
  }

  /**
   * Converts a freshly-created project to the v2 decomposed format — one file per
   * component instead of a single monolithic `project.json`.
   *
   * Templates (embedded and downloaded alike) ship as legacy single-file projects,
   * so a new project is born legacy and converted here, immediately after its
   * first save. Doing it at creation is the only point where the conversion is
   * risk-free: the project is a template with no user work in it yet.
   *
   * Non-fatal by construction. The migrator restores the legacy project on any
   * failure, so a project that cannot be converted is still a perfectly good
   * legacy project — the user gets their project either way, and the reason lands
   * in the console rather than in a dialog they cannot act on.
   */
  private async _adoptV2Format(project: ProjectModel): Promise<void> {
    if (!isV2FormatEnabled()) return;

    try {
      const result = await project.initializeAsV2();
      if (result.result === 'failure') {
        console.warn(`[v2] New project kept the legacy format: ${result.message}`);
      }
    } catch (err) {
      console.warn('[v2] New project kept the legacy format:', err);
    }
  }

  openProjectFromFolder(
    direntry: string,
    options?: { onRefused?: (refusal: LoadRefusal) => void }
  ): Promise<ProjectModel> {
    //check if this project is already in the list and if so just open it
    const projectEntry = this.projectEntries.find((p) => p.retainedProjectDirectory === direntry);
    if (projectEntry) {
      return this.loadProject(projectEntry, options);
    }

    //project isn't in the list, add it
    return new Promise((resolve, reject) => {
      projectFromDirectory(direntry, (project, refusal) => {
        if (!project) {
          if (refusal) options?.onRefused?.(refusal);
          reject(null);
          return;
        }

        this._addProject(project, { opened: true });
        resolve(project);
      });
    });
  }

  /**
   * Check if this project is in a git repository.
   *
   * @param project
   * @returns
   */
  async isGitProject(project: ProjectModel): Promise<boolean> {
    const gitPath = await getTopLevelWorkingDirectory(project._retainedProjectDirectory);
    return gitPath !== null;
  }

  setCurrentGlobalGitAuth(projectId: string) {
    const func = async (endpoint: string) => {
      if (endpoint.includes('github.com')) {
        // Priority 1: Check for global OAuth token from GitHubOAuthService
        try {
          const token = await GitHubOAuthService.instance.getToken();
          const user = GitHubOAuthService.instance.getCurrentUser();
          if (token) {
            console.log('[Git Auth] Using GitHub OAuth token for:', endpoint, 'user:', user?.login);
            return {
              username: user?.login || 'oauth',
              password: token
            };
          }
        } catch (err) {
          console.warn('[Git Auth] Failed to get OAuth token:', err);
        }

        // Priority 2: Fall back to project-specific PAT
        const config = await GitStore.get('github', projectId);
        if (config?.password) {
          console.log('[Git Auth] Using project PAT for:', endpoint);
          return {
            username: 'noodl',
            password: config.password
          };
        }

        // No credentials available
        console.warn('[Git Auth] No GitHub credentials found for:', endpoint);
        return {
          username: 'noodl',
          password: ''
        };
      } else {
        // Non-GitHub providers use project-specific credentials only
        const config = await GitStore.get('unknown', projectId);
        return {
          username: config?.username,
          password: config?.password
        };
      }
    };

    setRequestGitAccount(func);
  }

  // =========================================================================
  // Runtime Version Detection Methods
  // =========================================================================

  /**
   * Load runtime cache from persistent store
   */
  private loadRuntimeCache(): void {
    try {
      const cached = this.runtimeCacheStore.get('cache') as Record<string, RuntimeVersionInfo> | undefined;
      if (cached) {
        this.runtimeInfoCache = new Map(Object.entries(cached));
      }
    } catch (error) {
      console.warn('Failed to load runtime cache:', error);
      this.runtimeInfoCache = new Map();
    }
  }

  /**
   * Save runtime cache to persistent store
   */
  private saveRuntimeCache(): void {
    try {
      const cacheObject = Object.fromEntries(this.runtimeInfoCache.entries());
      this.runtimeCacheStore.set('cache', cacheObject);
    } catch (error) {
      console.error('Failed to save runtime cache:', error);
    }
  }

  /**
   * Get cached runtime info for a project, or null if not yet detected
   * @param projectPath - The project directory path
   */
  getRuntimeInfo(projectPath: string): RuntimeVersionInfo | null {
    return this.runtimeInfoCache.get(projectPath) || null;
  }

  /**
   * Check if runtime detection is currently in progress for a project
   * @param projectPath - The project directory path
   */
  isDetectingRuntime(projectPath: string): boolean {
    return this.detectingProjects.has(projectPath);
  }

  /**
   * Get projects with their runtime info (extended interface)
   * Returns projects enriched with cached runtime detection status
   */
  getProjectsWithRuntime(): ProjectItemWithRuntime[] {
    return this.projectEntries.map((project) => ({
      ...project,
      runtimeInfo: this.getRuntimeInfo(project.retainedProjectDirectory),
      runtimeDetectionPending: this.isDetectingRuntime(project.retainedProjectDirectory)
    }));
  }

  /**
   * Detect runtime version for a single project.
   * Results are cached and listeners are notified.
   * @param projectPath - Path to the project directory
   * @returns The detected runtime version info
   */
  async detectProjectRuntime(projectPath: string): Promise<RuntimeVersionInfo> {
    // Return cached result if available
    const cached = this.runtimeInfoCache.get(projectPath);
    if (cached) {
      return cached;
    }

    // Skip if already detecting
    if (this.detectingProjects.has(projectPath)) {
      // Wait for existing detection to complete by polling
      return new Promise((resolve) => {
        const checkCached = () => {
          const result = this.runtimeInfoCache.get(projectPath);
          if (result) {
            resolve(result);
          } else if (this.detectingProjects.has(projectPath)) {
            setTimeout(checkCached, 100);
          } else {
            // Detection finished but no result - return unknown
            resolve({ version: 'unknown', confidence: 'low', indicators: ['Detection failed'] });
          }
        };
        checkCached();
      });
    }

    // Mark as detecting
    this.detectingProjects.add(projectPath);
    this.notifyListeners('runtimeDetectionStarted', projectPath);

    try {
      const runtimeInfo = await detectRuntimeVersion(projectPath);
      this.runtimeInfoCache.set(projectPath, runtimeInfo);
      this.saveRuntimeCache(); // Persist to disk
      this.notifyListeners('runtimeDetectionComplete', projectPath, runtimeInfo);
      return runtimeInfo;
    } catch (error) {
      console.error(`Failed to detect runtime for ${projectPath}:`, error);
      const fallback: RuntimeVersionInfo = {
        version: 'unknown',
        confidence: 'low',
        indicators: ['Detection error: ' + (error instanceof Error ? error.message : 'Unknown error')]
      };
      this.runtimeInfoCache.set(projectPath, fallback);
      this.saveRuntimeCache(); // Persist to disk
      this.notifyListeners('runtimeDetectionComplete', projectPath, fallback);
      return fallback;
    } finally {
      this.detectingProjects.delete(projectPath);
    }
  }

  /**
   * Detect runtime version for all projects in the list (background)
   * Useful for pre-populating the cache when the projects view loads
   */
  async detectAllProjectRuntimes(): Promise<void> {
    const projects = this.getProjects();

    // Detect in parallel but don't wait for all to complete
    // Instead, trigger detection and let events update the UI
    for (const project of projects) {
      // Don't await - let them run in background
      this.detectProjectRuntime(project.retainedProjectDirectory).catch(() => {
        // Errors are handled in detectProjectRuntime
      });
    }
  }

  /**
   * Check if a project is a legacy project (React 17)
   * @param projectPath - Path to the project directory
   * @returns True if project is detected as React 17
   */
  isLegacyProject(projectPath: string): boolean {
    const info = this.getRuntimeInfo(projectPath);
    return info?.version === 'react17';
  }

  /**
   * Clear runtime cache for a specific project (e.g., after migration)
   * @param projectPath - Path to the project directory
   */
  clearRuntimeCache(projectPath: string): void {
    this.runtimeInfoCache.delete(projectPath);
    this.saveRuntimeCache(); // Persist the change
    this.notifyListeners('runtimeCacheCleared', projectPath);
  }

  /**
   * Clear all runtime cache (useful for debugging or forcing re-detection)
   */
  clearAllRuntimeCache(): void {
    this.runtimeInfoCache.clear();
    this.saveRuntimeCache();
    this.notifyListeners('allRuntimeCacheCleared');
  }
}
