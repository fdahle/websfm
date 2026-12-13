import globals from 'globals'
import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tsParser from '@typescript-eslint/parser'
import { I18N_PENDING } from './src/components/i18nPending.js'
export default [
  // Alone in its object, so the patterns are ignored everywhere (generated wasm glue included).
  { ignores: ['node_modules/**', 'dist/**', 'src/wasm/**', 'test-results/**', 'playwright-report/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  // ESLint's recommended rules (errors that are bugs, not style; Prettier formats) for
  // plain scripts and components alike; the objects below adjust them.
  { files: ['**/*.js', '**/*.mjs', '**/*.vue'], ...js.configs.recommended },
  // The few TypeScript modules (core's types): parsed, so the purity rule below reaches
  // them; tsc checks their types (npm run typecheck).
  { files: ['src/**/*.ts'], languageOptions: { parser: tsParser, sourceType: 'module' } },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser },
    rules: {
      // An import or a binding nothing reads is usually a leftover, sometimes a bug (a
      // shadowed name: usePipeline's cancel once called itself). Arguments and caught
      // errors are exempt (signatures), and `_name` marks one kept on purpose.
      'no-unused-vars': [
        'error',
        { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  // src/core/ is pure (AGENTS.md): no Vue, Pinia, stores, OPFS or other browser I/O, so it
  // runs in a worker and in Node tests alike. I/O a core module cannot do without goes
  // through core/coreIo.js (installed by utils/installCoreIo.js) or a parameter; code
  // that decodes or draws (canvases) lives in src/utils/.
  {
    files: ['src/core/**/*.js', 'src/core/**/*.ts'],
    ignores: ['src/core/**/*.test.js', 'src/core/**/*.testutil.js'],
    rules: {
      // OpenLayers and three.js draw the map and the 3D view: their code lives in components/
      // and utils/ (utils/olProjections.js mirrors core/crs.js into OpenLayers).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            '**/utils/**',
            '**/stores/**',
            '**/composables/**',
            '**/components/**',
            'vue',
            'pinia',
            'ol',
            'ol/**',
            'three',
            'three/**',
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'fetch',
        'document',
        'window',
        'localStorage',
        'sessionStorage',
        'caches',
        'indexedDB',
        'OffscreenCanvas',
        'createImageBitmap',
        'XMLHttpRequest',
      ],
    },
  },
  // Single-file components: the plugin's essential set (errors, not style; Prettier
  // formats), plus the same unused-binding check as the plain scripts.
  ...pluginVue.configs['flat/essential'].map((c) => ({ ...c, files: ['**/*.vue'] })),
  {
    files: ['**/*.vue'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser },
    rules: {
      'no-unused-vars': [
        'error',
        { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // A style rule against names that could become HTML elements; Icon, Ribbon,
      // Sidebar and the test Harness clash with none.
      'vue/multi-word-component-names': 'off',
    },
  },
  // UI text by language (docs/conventions.md ▸ Text in the UI): a component keeps no bare
  // English in its text or in the attributes a user reads. Every component, but those
  // still waiting for conversion (src/components/i18nPending.js, a list that only shrinks).
  {
    files: ['src/**/*.vue'],
    ignores: I18N_PENDING,
    plugins: { vue: pluginVue },
    rules: {
      'vue/no-bare-strings-in-template': [
        'error',
        {
          // Symbols and units that read the same in every language.
          allowlist: [
            '(',
            ')',
            ',',
            '.',
            ':',
            '·',
            '—',
            '–',
            '▸',
            '›',
            '‹',
            '▾',
            '⌕',
            '⏱',
            '…',
            '×',
            '±',
            'σ',
            '°',
            '%',
            'px',
            'm',
            'm²',
            '0–255',
            '−',
            '+',
            '/',
            '⚠',
            '⚠️',
            '📱',
            '⟳',
            // The marks of a help label (?) and of a failed preview (!).
            '?',
            '!',
            '⑂',
            '↔',
            '→',
            '⦸',
            '⤢',
            '▲',
            '▼',
            '✕',
            '✓',
            '⠿',
            '◔',
            // Step numbers, axis names, a scale's zero and the camera model's symbols.
            '0',
            '1',
            '2',
            '3',
            'X',
            'Y',
            'Z',
            'R',
            'G',
            'B',
            '|',
            'v',
            '⋯',
            'WebSfM v',
            '←',
            '↑',
            '↓',
            '⧉',
            '⛶',
            'GNSS',
            '=',
            '*',
            'cx',
            'cy',
            'k1',
            'k2',
            'k3',
            'p1',
            'p2',
            'ω',
            'φ',
            'κ',
            'WebSfM',
          ],
          attributes: {
            '/.+/': ['title', 'aria-label', 'aria-placeholder', 'aria-description', 'placeholder', 'alt'],
            '/^[A-Z]/': ['label', 'hint', 'unit', 'note'],
          },
          directives: ['v-text'],
        },
      ],
    },
  },
  {
    files: ['**/*.test.js', 'scripts/**/*.mjs', '*.config.js', 'tests/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
]
