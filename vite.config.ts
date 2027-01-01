import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * @material/web@2.5.0 labs/gb files import styles as native CSS modules
 * (`import styles from './x.css' with { type: 'css' }`). The package also
 * ships compiled CSSResult counterparts next to every .css file. This small
 * pre-resolver points the gb imports at those safe-to-bundle CSSResult files,
 * so the stable and expressive components can share one Vite build.
 */
function gbCssResultPlugin(): Plugin {
  return {
    name: 'm3e-gb-cssresult',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!source.endsWith('.css') || !importer) return null;
      const normalized = importer.replace(/\\/g, '/');
      if (!normalized.includes('/@material/web/labs/gb/')) return null;
      return path.resolve(path.dirname(importer), source.replace(/\.css$/, '.cssresult.js'));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [gbCssResultPlugin()],
  // Do not pre-bundle @material/web in dev: its gb labs CSS imports need the
  // resolveId plugin above. esbuild's dependency pre-bundler bypasses it.
  optimizeDeps: { exclude: ['@material/web'] },
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    pool: 'threads',
    server: { deps: { inline: ['@material/material-color-utilities', '@material/web'] } },
  },
});
