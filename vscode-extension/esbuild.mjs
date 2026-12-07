import * as esbuild from 'esbuild';
import { rmSync } from 'fs';

const watch = process.argv.includes('--watch');

// dist/ is generated from src/ only: clear it so no stale per-file JS is left beside the bundle.
rmSync('dist', { recursive: true, force: true });

const ctx = await esbuild.context({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  format: 'cjs',
  minify: !watch,
  sourcemap: watch,
  sourcesContent: false,
  platform: 'node',
  outfile: 'dist/extension.js',
  external: ['vscode'],
  logLevel: 'info',
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
