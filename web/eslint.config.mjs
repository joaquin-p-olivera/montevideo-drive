import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: [
      // Ignore generated bundles and the vendored Basis transcoder.
      'web/public/{app,viability,corredor,escena,rivera-gpu}.js',
      'web/public/rapier-pilot.mjs',
      'web/public/{babylon,basis,cobertura}/**',
      '**/target/**',
      '**/.venv/**',
      '**/venv/**',
      'data/**',
    ],
  },
  js.configs.recommended,
  {
    files: [
      'web/src/**/*.{js,mjs}',
      'web/coverage/**/*.js',
      'web/public/**/*.{js,mjs}',
      'web/tools/coachwork/studio.mjs',
      'web/tools/lab.js',
      'pipeline/pbr_tests/check_lod.js',
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['web/src/main.js', 'web/src/cull.js'],
    languageOptions: { globals: { __SCENE_LAB__: 'readonly' } },
  },
  {
    files: ['web/tools/lab.js'],
    languageOptions: {
      globals: { PROBE: 'readonly', Renderer: 'readonly', Material: 'readonly', Target: 'readonly' },
    },
  },
  {
    files: ['web/tools/**/*.mjs', '**/*.config.mjs', '**/*.cjs'],
    ignores: ['web/tools/coachwork/studio.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['web/tools/viability-benchmark.test.mjs'],
    languageOptions: { globals: { document: 'readonly' } },
  },
  {
    files: ['web/tools/viability-corridor.mjs'],
    languageOptions: { globals: { requestAnimationFrame: 'readonly' } },
  },
];
