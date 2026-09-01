import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig(({ mode }) => {
  // Loaded explicitly (rather than relying on Vite's own automatic
  // import.meta.env exposure) because this repo's tsconfig targets
  // "module": "CommonJS" for tsc/ts-jest, which rejects `import.meta`
  // syntax outright (TS1343) - a `define`-injected global constant works
  // under both the Vite build and plain tsc type-checking. See
  // GoogleAuthButton.tsx / types/googleIdentity.d.ts.
  const env = loadEnv(mode, path.resolve(__dirname), '');

  return {
    plugins: [react()],
    root: path.resolve(__dirname, 'src/frontend'),
    define: {
      __GOOGLE_CLIENT_ID__: JSON.stringify(env.VITE_GOOGLE_CLIENT_ID || ''),
      __ANALYTICS_DOMAIN__: JSON.stringify(env.VITE_ANALYTICS_DOMAIN || ''),
      __ANALYTICS_SCRIPT_SRC__: JSON.stringify(env.VITE_ANALYTICS_SCRIPT_SRC || '')
    },
    build: {
      outDir: path.resolve(__dirname, 'dist/client'),
      emptyOutDir: true
    },
    server: {
      port: process.env.PORT ? Number(process.env.PORT) : 5173,
      host: true,
      proxy: {
        '/api': 'http://localhost:3000'
      }
    },
    resolve: {
      alias: {
        // Was pointing at repo-root src/ (the backend's tree) - dead
        // config, nothing in the frontend actually imported via '@/' until
        // shadcn's generated components (components.json's aliases,
        // tsconfig.json's matching "paths") started expecting it to mean
        // src/frontend/src/, same as every other frontend tool already
        // assumes. Repointed to match; confirmed nothing relied on the old
        // meaning first.
        '@': path.resolve(__dirname, 'src/frontend/src')
      }
    }
  };
});
