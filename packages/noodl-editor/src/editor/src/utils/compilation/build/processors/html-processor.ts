import { ProjectModel } from '@noodl-models/projectmodel';
import { generateProjectTokenCss } from '@noodl-models/StyleTokensModel/ProjectTokenCss';

import ProjectModules from '../../../../../../shared/utils/projectmodules';

export interface HtmlProcessorParameters {
  /**
   * Override the title from project settings.
   *
   * Default: undefined
   */
  title?: string;

  /**
   * Append the headcode from the project settings.
   *
   * Default: undefined
   */
  headCode?: string;

  /**
   * Path to the index.js file
   *
   * Default: undefined
   */
  indexJsPath?: string;

  baseUrl?: string;
  envVariables?: Record<string, string>;
}

/** Text for a double-quoted HTML attribute. */
function escapeAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export class HtmlProcessor {
  constructor(public readonly project: ProjectModel) {}

  public async process(content: string, parameters: HtmlProcessorParameters): Promise<string> {
    const settings = this.project.getSettings();

    let baseUrl = parameters.baseUrl || settings.baseUrl || '/';

    // Make sure the baseUrl always ends with a slash: every file name below is appended to it. 🔴
    // P112-OWN036-BASEURLSLASH: this tested `settings.baseUrl`, so a base URL passed in (`nodegx-deploy --base-url
    // /lab/x`, typed the way hosts write a path) was used as it came and glued onto every file name
    // (`/lab/xindex-….js`). The one that is used is the one that is tested.
    if (!baseUrl.endsWith('/')) {
      baseUrl = baseUrl + '/';
    }

    const title = parameters.title || settings.htmlTitle || 'Noodl Viewer';
    let headCode = settings.headCode || '';

    if (parameters.headCode) {
      headCode += parameters.headCode;
    }

    // REV-009: stamp the project's design tokens into the exported page. The
    // editor preview gets the same `:root` block pushed in by
    // PreviewTokenInjector; without this, every `var(--token)` an ElementConfig
    // writes into a node would resolve to nothing once deployed. Placed ahead of
    // the user's own head code so they can still override a token by hand.
    headCode = `<style id="noodl-design-tokens">\n${generateProjectTokenCss(this.project)}\n</style>\n` + headCode;

    // YT1212-HOMENAME: the app's own name for a phone's home screen. A page's title follows the current Page node, so
    // without this an iPhone names the app after whichever page was open when it was added ("Today"). The project's
    // own tag, set in head code, wins: nothing is added beside it.
    const appName = parameters.title || settings.htmlTitle || this.project.name;
    if (appName && !/name=["']apple-mobile-web-app-title["']/i.test(headCode)) {
      headCode = `<meta name="apple-mobile-web-app-title" content="${escapeAttribute(String(appName))}" />\n` + headCode;
    }

    if (baseUrl !== '/') {
      headCode = `<base href="${baseUrl}" target="_blank" />\n` + headCode;
    }

    // Inject modules, title, head code
    let injected = await this.injectIntoHtml(content, baseUrl);
    // W4YT-DOLLARHEAD: each replacement is a function, because in a replacement *string* `$$`, `$&`, `` $` `` and
    // `$'` are patterns: a title of "Cash $$ and $& Co" came out as "Cash $ and {{#title#}} Co", and head code
    // holding "$$5" came out holding "$5". A function's answer goes in as written.
    injected = injected.replace('{{#title#}}', () => title);
    injected = injected.replace('{{#customHeadCode#}}', () => headCode);
    injected = injected.replace(/%baseUrl%/g, () => baseUrl);

    // Inject path to index.js
    const indexJsPath = parameters.indexJsPath || 'index.js';
    let indexCode = `<script src="${baseUrl}${indexJsPath}"></script>`;

    const envListCode = Object.entries(parameters.envVariables || {})
      .map(([name, variable]) => {
        return `  Noodl.Env['${name}'] = '${variable}';`;
      })
      .join('\n');

    let str = `Noodl.Env['BaseUrl'] = '${baseUrl}';`;
    if (envListCode) {
      str += '\n' + envListCode;
    }

    indexCode += `
<script>
(function () {
  ${str}
})();
</script>`;

    injected = injected.replace('<%index_js%>', () => indexCode);

    return injected;
  }

  private injectIntoHtml(template: string, pathPrefix: string) {
    return new Promise<string>((resolve) => {
      ProjectModules.instance.injectIntoHtml(this.project._retainedProjectDirectory, template, pathPrefix, resolve);
    });
  }
}
