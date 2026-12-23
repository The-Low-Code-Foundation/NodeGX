module.exports = {
  // This is the repository's config, and ESLint stops looking here. Without it ESLint also reads every
  // `.eslintrc.*` in the folders above. A worktree inside a checkout (`<checkout>/.claude/worktrees/<name>`,
  // where the Claude desktop app puts them) then merged the outer checkout's copy of this file with its own and
  // stopped on `Plugin "react" was conflicted`, having linted nothing (REL1222-LINTNESTEDWORKTREE).
  root: true,
  env: {
    browser: true,
    es2021: true,
    node: true
  },
  extends: ['eslint:recommended', 'plugin:react/recommended', 'plugin:@typescript-eslint/recommended'],
  // Mirrors the generated-bundle entries in .gitignore. Without this, a local build
  // (webpack output lands inside src/) makes `lint:ci`'s error count drift with
  // whatever's sitting on disk instead of what's in git.
  ignorePatterns: [
    'packages/noodl-editor/src/editor/index.bundle.js',
    'packages/noodl-editor/src/frames/viewer-frame/index.bundle.js',
    'packages/noodl-editor/src/main/main.bundle.js',
    'packages/noodl-editor/src/external/**'
  ],
  overrides: [],
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module'
  },
  plugins: ['react', '@typescript-eslint'],
  rules: {
    '@typescript-eslint/no-namespace': 'off',
    'no-prototype-builtins': 'off'
  },
  settings: {
    react: {
      version: 'detect'
    }
  }
};
