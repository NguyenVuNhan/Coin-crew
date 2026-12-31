// Import rules only (spec docs/superpowers/specs/2026-11-02-nx-workspace-design.md §7). No style or general lint rules.
// Run through Nx only (`npm run lint`): the boundary rule reads Nx's cached project graph, and bare `npx eslint .`
// silently skips it when that cache is missing.
import nx from '@nx/eslint-plugin';
import tseslint from 'typescript-eslint';

const ZMP_ONLY = 'Only apps/zalo may import zmp-sdk.';
const ONE_WAY_OUT = 'Use sendNeeded or sendShared from @cc/api-util/outgoing.';

const apiSources = ['apps/api/src/**/*.ts', 'libs/api/*/src/**/*.ts'];
const sharing = 'libs/api/db/src/sharing.ts';
const apiImports = (...extra) => ['error', {
  paths: [
    { name: 'zmp-sdk', message: ZMP_ONLY },
    { name: 'cloudflare:sockets', message: ONE_WAY_OUT },
    ...extra,
  ],
  patterns: [{ group: ['zmp-sdk/*'], message: ZMP_ONLY }],
}];

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'apps/api/public/**',
      '**/.wrangler/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx,mts,mjs}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { '@nx': nx },
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: false,
          allow: [],
          // Nx's "lazy-loaded library" check is about bundle splitting, not layering: one test's
          // `await import('@cc/web-util/qr')` would otherwise flag every static import of @cc/web-util.
          checkDynamicDependenciesExceptions: ['@cc/**'],
          depConstraints: [
            { sourceTag: 'scope:shared', onlyDependOnLibsWithTags: ['scope:shared'] },
            { sourceTag: 'scope:web', onlyDependOnLibsWithTags: ['scope:web', 'scope:shared'] },
            { sourceTag: 'scope:api', onlyDependOnLibsWithTags: ['scope:api', 'scope:shared'] },
            { sourceTag: 'scope:relay', onlyDependOnLibsWithTags: [] },
            // By kind (spec §5/§6 "May import"): lower kinds never reach up.
            { sourceTag: 'type:util', onlyDependOnLibsWithTags: ['type:util', 'type:i18n'] },
            { sourceTag: 'type:i18n', onlyDependOnLibsWithTags: ['type:util'] },
            { sourceTag: 'type:ui', onlyDependOnLibsWithTags: ['type:ui', 'type:util', 'type:i18n'] },
            { sourceTag: 'type:platform', onlyDependOnLibsWithTags: ['type:platform', 'type:util'] },
            {
              sourceTag: 'type:data-access',
              onlyDependOnLibsWithTags: ['type:data-access', 'type:platform', 'type:util', 'type:i18n'],
            },
            { sourceTag: 'type:auth', onlyDependOnLibsWithTags: ['type:auth', 'type:data-access', 'type:util'] },
            {
              sourceTag: 'type:shared',
              onlyDependOnLibsWithTags: ['type:shared', 'type:data-access', 'type:platform', 'type:ui', 'type:i18n', 'type:util'],
            },
            // A feature library never imports another feature: share the piece, or let the app pass it in.
            {
              sourceTag: 'type:feature',
              onlyDependOnLibsWithTags: ['type:shared', 'type:data-access', 'type:platform', 'type:ui', 'type:i18n', 'type:util'],
            },
            {
              sourceTag: 'type:screens',
              onlyDependOnLibsWithTags: ['type:screens', 'type:feature', 'type:shared', 'type:data-access', 'type:platform', 'type:ui', 'type:i18n', 'type:util'],
            },
            {
              sourceTag: 'type:app',
              onlyDependOnLibsWithTags: [
                'type:screens',
                'type:shared',
                'type:data-access',
                'type:platform',
                'type:ui',
                'type:i18n',
                'type:util',
                'type:auth',
              ],
            },
          ],
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'zmp-sdk', message: ZMP_ONLY }],
          patterns: [{ group: ['zmp-sdk/*'], message: ZMP_ONLY }],
        },
      ],
    },
  },
  {
    files: ['apps/zalo/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
  // The API has one way out (spec 2026-12-31-data-sharing-choice): optional receivers need the person's permit.
  {
    files: apiSources,
    ignores: ['libs/api/util/src/outgoing.ts'],
    rules: {
      'no-restricted-globals': ['error', ...['fetch', 'self', 'globalThis'].map(
        (name) => ({ name, message: ONE_WAY_OUT }),
      )],
    },
  },
  {
    files: apiSources,
    ignores: [sharing],
    rules: {
      'no-restricted-imports': apiImports({
        name: '@cc/api-util/outgoing', importNames: ['issuePermit'], message: 'Use @cc/api-db/sharing.',
      }),
    },
  },
  { files: [sharing], rules: { 'no-restricted-imports': apiImports() } },
];
