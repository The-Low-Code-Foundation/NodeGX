/**
 * Node-environment jest for the standalone backend service. TypeScript via
 * ts-jest; no DOM, no Electron.
 */
module.exports = {
  testEnvironment: 'node',
  transform: {
    // BMG-001: ONE ts-jest entry for .ts and .tsx. jest caches transformers by module path, so
    // two ts-jest entries with different options race (the last one loaded wins for both
    // patterns) — the composer specs parsed alone and failed under `npm test`. The service
    // tsconfig carries the Preact JSX options; they touch nothing that is not .tsx.
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json', isolatedModules: true }],
    // BAK-005: mirrors esbuild's `text` loader so the served dashboard's markup
    // and stylesheet load identically under jest and in the built bundle.
    // BMG-001: `.txt` is the app bundle, build/admin/app.js.txt.
    '^.+\\.(html|css|txt)$': '<rootDir>/tests/text-transformer.js'
  },
  // BMG-001: the bundle and the token sheet are build products; make them before grading them.
  globalSetup: '<rootDir>/tests/global-setup.js',
  moduleNameMapper: {
    // Mirrors the esbuild alias in scripts/build.js: the cloud runtime +
    // execution history are consumed from noodl-viewer-cloud/src.
    '^@cloud-runtime$': '<rootDir>/../noodl-viewer-cloud/src/index.ts',
    '^@cloud-runtime/(.*)$': '<rootDir>/../noodl-viewer-cloud/src/$1',
    // BRG-003: the conformance suite is TypeScript and lives OUTSIDE the
    // contract package's `src/`. Reached through the `@noodl` symlink it would
    // resolve inside node_modules, where jest's default transformIgnorePatterns
    // declines to transform it — so it is mapped to the real path, exactly as
    // the cloud runtime above is. The suite is imported at RUNTIME (it runs),
    // unlike every other contract import in this package, which is type-only
    // and erased before jest ever sees it.
    '^@noodl/backend-contract/conformance$': '<rootDir>/../nodegx-backend-contract/conformance/index.ts',
    '^@noodl/backend-contract/conformance/(.*)$': '<rootDir>/../nodegx-backend-contract/conformance/$1.ts',
    // P137 STK S2: the where-contract (its validator runs at the ingest route) and its conformance harness, by real
    // path for the same reason as the backend contract's conformance suite above.
    '^@nodegx/where-contract$': '<rootDir>/../nodegx-where-contract/src/index.ts',
    '^@nodegx/where-contract/(.*)$': '<rootDir>/../nodegx-where-contract/$1',
    // P137-BACKENDDIST: the drives import the MCP server's source, which imports these two. Their `main` is a build
    // product no fresh checkout has, so without this 47 suites could not start in CI. As noodl-mcp's own config maps them.
    '^@nodegx/export$': '<rootDir>/../nodegx-export/src/index.ts',
    '^@nodegx/export/(.*)$': '<rootDir>/../nodegx-export/src/$1',
    '^@nodegx/node-spec$': '<rootDir>/../nodegx-node-spec/src/browser.ts'
  },
  setupFiles: ['<rootDir>/tests/setup-logging.js'],
  testMatch: ['**/tests/**/*.test.ts', '**/tests/**/*.test.tsx'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/']
};
