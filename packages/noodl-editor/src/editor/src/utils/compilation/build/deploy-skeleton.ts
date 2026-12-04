/**
 * P26-SKELSHIP — a project nobody has built yet, read before and after a deploy.
 *
 * `create_project` (noodl-mcp createProject.ts) writes one page, Home, holding a single Text: the app's name and a
 * placeholder sentence. lingo.nodegx.io went out like that and its visitors read "Lingo — nothing built yet. Review the
 * plan in docs/ and start when you are ready.", a sentence addressed to the agent about to build the app. Richard ruled
 * 2026-10-26: never refuse ("in case someone wants to deploy just to health check or test"), warn loudly everywhere,
 * and let the person go ahead. So the placeholder now speaks to a visitor, and every deploy route asks this module.
 *
 * Read by the editor's Deploy to folder tab (before the folder is chosen) and by `@nodegx/preview`'s deploy engine
 * (after it publishes, in `warnings`), which builds on the editor's sources. noodl-mcp writes the sentence and cannot be
 * imported from here, so the markers are copies held equal to the writer's by
 * `packages/noodl-preview/tests/p26-skelship-engine.test.ts`.
 *
 * Deliberately exact, as the writer's `isUntouchedSkeletonPage` is: two nodes, one `Page`, one `Text` ending with a
 * marker. A page someone has touched, even only to delete the placeholder, is a built page.
 */

/** The end of the sentence a new project's Home page carries: `<name> — this app is being built.` */
export const SKELETON_PLACEHOLDER_MARKER = ' — this app is being built.';

/** The sentence projects made before 2026-10-26 carry, addressed to the agent. They are still recognised. */
export const LEGACY_SKELETON_PLACEHOLDER_MARKERS: readonly string[] = [
  ' — nothing built yet. Review the plan in docs/ and start when you are ready.'
];

/** As much of a node as the reading needs. */
export interface SkeletonNodeReading {
  typename: string;
  parameters: Record<string, unknown>;
}

/** As much of a project as the reading needs: `ProjectModel` fits it. */
export interface SkeletonProjectLike {
  getComponents(): readonly {
    name: string;
    graph: { forEachNode(fn: (node: { typename: string; parameters?: Record<string, unknown> }) => unknown): unknown };
  }[];
}

/** Whether one page's nodes are exactly the placeholder `create_project` wrote. */
export function isUntouchedSkeletonPage(nodes: readonly SkeletonNodeReading[]): boolean {
  if (nodes.length !== 2) return false;
  const page = nodes.find((n) => n.typename === 'Page');
  const text = nodes.find((n) => n.typename === 'Text');
  if (!page || !text) return false;
  const value = text.parameters['text'];
  return (
    typeof value === 'string' &&
    [SKELETON_PLACEHOLDER_MARKER, ...LEGACY_SKELETON_PLACEHOLDER_MARKERS].some((marker) => value.endsWith(marker))
  );
}

/**
 * The pages (components with a `Page` node) when every one is still the untouched placeholder, by component name
 * without its leading `/`; empty when any page has been built, or there are none.
 */
export function untouchedSkeletonPages(project: SkeletonProjectLike): string[] {
  const pages: string[] = [];
  for (const component of project.getComponents()) {
    const nodes: SkeletonNodeReading[] = [];
    component.graph.forEachNode((node) => {
      nodes.push({ typename: node.typename, parameters: node.parameters ?? {} });
      // 🔴 `forEachNode` stops at a truthy return; this callback returns nothing on purpose.
    });
    if (!nodes.some((n) => n.typename === 'Page')) continue;
    if (!isUntouchedSkeletonPage(nodes)) return [];
    pages.push(component.name.replace(/^\/(#__page__\/)?/, ''));
  }
  return pages;
}

const pageList = (pages: readonly string[]) => (pages.length === 1 ? `${pages[0]} is` : `${pages.join(', ')} are`);

/** Before a deploy: what a confirm says, or undefined when something is built. */
export function skeletonQuestion(pages: readonly string[]): string | undefined {
  if (!pages.length) return undefined;
  return (
    `Nothing is built in this app yet: ${pageList(pages)} still the placeholder page a new project starts with, so ` +
    'that is all a visitor would see. Deploy it anyway (to check the server works, say), or build the app first.'
  );
}

/** After a deploy: the sentence `warnings` carries, or undefined when something is built. */
export function skeletonWarning(pages: readonly string[]): string | undefined {
  if (!pages.length) return undefined;
  return (
    `Nothing is built in this app yet: ${pageList(pages)} still the placeholder page a new project starts with, and ` +
    'it is all a visitor will see. It was deployed anyway; build the app, then deploy again.'
  );
}

/** One thing a deploy route asks before it writes anything, and the button that goes ahead. */
export interface DeployQuestion {
  title: string;
  text: string;
  confirmText: string;
}

/** An address on this computer: what no visitor's copy of a deployed app can reach. */
const LOOPBACK_URL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i;

/**
 * P112-OWN023-DEPLOYLOOPBACK (ruled 2026-10-26: "when the DB is local, then you push to a VM, you push the DB too", and a
 * warning when they don't): a route that writes the front end only, for an app whose backend runs on this computer.
 * Undefined when the endpoint is anywhere else.
 */
export function localBackendQuestion(endpoint: string | undefined): DeployQuestion | undefined {
  if (!endpoint || !LOOPBACK_URL.test(endpoint)) return undefined;
  return {
    title: 'This app’s backend runs on this computer',
    text:
      `The deployed app will look for its backend at ${endpoint}, which is each visitor’s own computer, so its ` +
      'records, sign-in and functions will work for no one else. This folder holds the front end only. To put the ' +
      'backend where others can reach it too, publish to a server from NodeGX Studio, ask your agent to deploy_to_vm, ' +
      'or run nodegx-deploy with --full-stack. Deploy the front end only?',
    confirmText: 'Deploy the front end only'
  };
}

/** A Backend Services entry (Supabase, PocketBase, Directus, custom) whose address is on this computer. */
export interface LocalBackendService {
  id: string;
  name: string;
  url: string;
}

/**
 * P112-OWN023-DEPLOYLOOPBACK, the third-party half (ruled 2026-10-26: "we can't push every backend in the world to a
 * VM", so when the backend is someone else's, such as a local Supabase, warn: "Your backend is local, make sure you have
 * a production one"). The project's `backendServices` entries whose address is on this computer, in their order.
 * `endpoint` is the project's own NodeGX backend: an entry at that address is that backend, which the routes above
 * already speak about (and a full-stack deploy carries), so it is left out.
 */
export function localBackendServices(backendServices: unknown, endpoint?: string): LocalBackendService[] {
  const backends = (backendServices as { backends?: unknown } | null | undefined)?.backends;
  if (!Array.isArray(backends)) return [];
  const found: LocalBackendService[] = [];
  for (const entry of backends as { id?: unknown; name?: unknown; url?: unknown }[]) {
    if (!entry || typeof entry.url !== 'string' || !LOOPBACK_URL.test(entry.url)) continue;
    if (endpoint && entry.url.replace(/\/+$/, '') === endpoint.replace(/\/+$/, '')) continue;
    const id = String(entry.id ?? '');
    found.push({ id, name: typeof entry.name === 'string' && entry.name ? entry.name : id, url: entry.url });
  }
  return found;
}

const serviceList = (services: readonly LocalBackendService[]) =>
  services.map((s) => `${s.name} (${s.url})`).join(', ');

/** Before a deploy: what a confirm says when a Backend Services entry is on this computer, or undefined. */
export function localBackendServicesQuestion(services: readonly LocalBackendService[]): DeployQuestion | undefined {
  if (!services.length) return undefined;
  return {
    title: services.length === 1 ? 'A backend this app uses runs on this computer' : 'Backends this app uses run on this computer',
    text:
      `The deployed app will look for ${serviceList(services)} on each visitor’s own computer, so what ` +
      `${services.length === 1 ? 'it holds' : 'they hold'} will work for no one else, and no deploy can take ` +
      `${services.length === 1 ? 'it' : 'them'} along. Make sure you have a production one, and point Backend ` +
      'Services at its address before you deploy for real. Deploy anyway?',
    confirmText: 'Deploy anyway'
  };
}

/** After a deploy: the sentence `warnings` carries when a Backend Services entry is on this computer, or undefined. */
export function localBackendServicesWarning(services: readonly LocalBackendService[]): string | undefined {
  if (!services.length) return undefined;
  const one = services.length === 1;
  return (
    `This app uses ${one ? 'a backend' : 'backends'} on this computer: ${serviceList(services)}. The deployed copy ` +
    `will ask each visitor's own computer for ${one ? 'it' : 'them'}, so what ${one ? 'it holds' : 'they hold'} ` +
    `will not work for anyone else, and no deploy can carry ${one ? 'it' : 'them'} along. Make sure you have a ` +
    'production one: point Backend Services at its address, then deploy again.'
  );
}

/**
 * A deploy route's decision (ruled 2026-10-26: "a loud warning everywhere but the option to push ahead anyway"): with
 * nothing to ask it deploys at once; otherwise each question is asked in turn (an unbuilt app first, then `more`), and
 * it deploys only once the person has gone ahead on every one. Answers whether it asked.
 */
export function deployOrAsk(
  project: SkeletonProjectLike,
  route: { deploy: () => void; ask: (question: DeployQuestion, goAhead: () => void) => void },
  more: readonly (DeployQuestion | undefined)[] = []
): boolean {
  const unbuilt = skeletonQuestion(untouchedSkeletonPages(project));
  const questions = [
    ...(unbuilt ? [{ title: 'Nothing is built in this app yet', text: unbuilt, confirmText: 'Deploy anyway' }] : []),
    ...more.filter((q): q is DeployQuestion => q !== undefined)
  ];
  const next = (i: number): void => (i < questions.length ? route.ask(questions[i], () => next(i + 1)) : route.deploy());
  next(0);
  return questions.length > 0;
}
