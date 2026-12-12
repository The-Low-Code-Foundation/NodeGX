import UserService from '../nodes/std-library/user/userservice';
import { _makeRequest } from './cloudfunctions';

const NoodlRuntime = require('@noodl/runtime');

export interface LogInOptions {
  username: string;
  password: string;
}

export interface SignUpOptions extends LogInOptions {
  email?: string;
  properties?: Record<string, unknown>;
}

/**
 * `Noodl.Users.Current` — a *single shared object*, not a fresh one per read.
 *
 * The `Current` getter below copies the live user's fields onto this one instance
 * every time it is read, so two reads return the same reference. `save()` depends
 * on that: it reads back `Properties.data`, which the getter has just pointed at
 * the real user model.
 */
export interface CurrentUser {
  logOut(): Promise<void>;
  save(): Promise<void>;
  fetch(): Promise<void>;
  email?: string;
  username?: string;
  id?: string;
  emailVerified?: boolean;
  /** The underlying user Model — `save()` reads its `data` back. */
  Properties?: any;
}

export interface UsersApi {
  /** `logIn({ username, password })`, or `logIn(username, password)` (OVN1212-LOGINPOSITIONAL). */
  logIn(options: LogInOptions): Promise<void>;
  logIn(username: string, password: string): Promise<void>;
  signUp(options: SignUpOptions): Promise<void>;
  become(sessionToken: string): Promise<void>;
  /**
   * OVN1212-GUESTPAGESUNTAUGHT — sign in as a new guest: an account with no name or password of its own, whose records
   * are its own like any account's. Only the session reaches it, so offer {@link keepGuest} before it matters. The
   * NodeGX backend makes guests where its sign-up rule lets anyone sign up.
   */
  signInAsGuest(): Promise<void>;
  /** Keep the signed-in guest's account: the same account (its records stay its own) gets an address and a password. */
  keepGuest(fields: { email: string; password: string; username?: string }): Promise<void>;
  on(event: string, cb: (...args: any[]) => void): void;
  off(event: string, cb: (...args: any[]) => void): void;
  /** Undefined when nobody is signed in. */
  readonly Current?: CurrentUser;
}

const users = {
  async logIn(options: LogInOptions | string, password?: string): Promise<void> {
    // OVN1212-LOGINPOSITIONAL: `logIn(email, password)` sent neither and was refused as a wrong password.
    if (typeof options === 'string') options = { username: options, password: password as string };
    if (!options || typeof options !== 'object') throw 'logIn takes { username, password }, or (username, password).';
    const given = options;
    return new Promise<void>((resolve, reject) => {
      UserService.instance.logIn({
        username: given.username,
        password: given.password,
        success: () => {
          resolve();
        },
        error: (e) => {
          reject(e);
        }
      });
    });
  },

  async signUp(options: SignUpOptions): Promise<void> {
    if (!options || typeof options !== 'object') throw 'signUp takes { username, password, email?, properties? }.';
    return new Promise<void>((resolve, reject) => {
      UserService.instance.signUp({
        username: options.username,
        password: options.password,
        email: options.email,
        properties: options.properties,
        success: () => {
          resolve();
        },
        error: (e) => {
          reject(e);
        }
      });
    });
  },

  async become(sessionToken: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      UserService.instance.fetchCurrentUser({
        sessionToken,
        success: () => {
          resolve();
        },
        error: (e) => {
          reject(e);
        }
      });
    });
  },

  async signInAsGuest(): Promise<void> {
    const answer = await guestRoute('/auth/guest', {});
    await users.become(answer.sessionToken);
  },

  async keepGuest(fields: { email: string; password: string; username?: string }): Promise<void> {
    if (UserService.instance.current === undefined) throw 'Nobody is signed in: sign in as a guest first.';
    const answer = await guestRoute('/auth/guest/upgrade', fields);
    // The session stays the same; reading the account again shows its address here.
    await users.become(answer.sessionToken);
  },

  // Deprecated, use cloud functions instead. `requestPasswordReset`,
  // `resetPassword`, `sendEmailVerification` and `verifyEmail` were commented out
  // here long before this conversion; the corresponding nodes still exist.

  on(event: string, cb: (...args: any[]) => void): void {
    UserService.instance.on(event, cb);
  },

  off(event: string, cb: (...args: any[]) => void): void {
    UserService.instance.off(event, cb);
  }
};

/** POST one of the backend's guest routes, with this page's session; rejects with the backend's own sentence. */
function guestRoute(path: string, content: unknown): Promise<{ sessionToken: string }> {
  return new Promise((resolve, reject) => {
    const cloudServices = NoodlRuntime.instance.getMetaData('cloudservices');
    if (cloudServices === undefined) {
      reject('No backend is set for this project.');
      return;
    }
    _makeRequest(path, {
      appId: cloudServices.appId,
      endpoint: cloudServices.endpoint,
      content,
      method: 'POST',
      success: (res) => {
        if (res && typeof res.sessionToken === 'string') resolve(res);
        else reject('The backend answered without a session.');
      },
      error: (err, status) =>
        reject(
          err && typeof err.error === 'string'
            ? err.error
            : status === 0
            ? 'Could not reach the backend at ' + cloudServices.endpoint
            : status === 404
            ? 'This backend has no guests (a NodeGX backend does).'
            : 'The backend refused it (' + status + ').'
        )
    });
  });
}

const _currentUser: CurrentUser = {
  async logOut(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      UserService.instance.logOut({
        success: () => {
          resolve();
        },
        error: (e) => {
          reject(e);
        }
      });
    });
  },

  async save(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const props = Object.assign({}, _currentUser.Properties.data);

      UserService.instance.setUserProperties({
        properties: props,
        success: () => {
          resolve();
        },
        error: (e) => {
          reject(e);
        }
      });
    });
  },

  async fetch(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      UserService.instance.fetchCurrentUser({
        success: () => {
          resolve();
        },
        error: (e) => {
          reject(e);
        }
      });
    });
  }
};

Object.defineProperty(users, 'Current', {
  get: function () {
    const _user = UserService.instance.current as any;
    if (_user === undefined) return;
    else {
      _currentUser.email = _user.email;
      _currentUser.username = _user.username;
      _currentUser.id = _user.id;
      _currentUser.emailVerified = _user.emailVerified;
      _currentUser.Properties = _user;
      return _currentUser;
    }
  }
});

export default users as UsersApi;
