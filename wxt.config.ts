import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';
import { OPTIONAL_HOST_PERMISSIONS } from './src/core/permissions';

export default defineConfig({
  srcDir: 'src',
  outDir: 'dist',
  manifestVersion: 3,
  vite: () => ({ plugins: [preact()] }),
  zip: {
    artifactTemplate: 'notes-transfert-{{version}}-{{browser}}.zip',
    sourcesTemplate: 'notes-transfert-{{version}}-sources.zip',
    // Source archive required by addons.mozilla.org for compiled code: no local files or builds.
    excludeSources: ['.local-tests/**', 'dist/**', '.wxt/**', 'node_modules/**', '.claude/**'],
  },
  manifest: ({ browser }) => ({
    name: 'Notes Transfert',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    permissions: ['storage', 'alarms', 'scripting'],
    // Requested at runtime, platform by platform (permissions.request).
    optional_host_permissions: OPTIONAL_HOST_PERMISSIONS,
    action: { default_title: 'Notes Transfert' },
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          // Permanent ID: changing it would lose the data of existing installs.
          id: '{0ff0c5f4-4a4f-4db4-9b7a-9e3e4306817f}',
          strict_min_version: '140.0',
          // No data is collected or sent to the developer.
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
  }),
});
