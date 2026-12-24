import { build } from 'esbuild';
import { cp, mkdir, rm, readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
await cp('node_modules/sculta-3d/wasm/sculta.wasm', 'dist/sculta.wasm');
await cp('node_modules/sculta-3d/LICENSE', 'dist/SCULTA-LICENSE');
await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/app.js',
  minify: true,
  target: 'es2022',
});
await build({
  entryPoints: ['src/worker.js'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/worker.js',
  minify: true,
  target: 'es2022',
});
// Content-address the UI assets so cached JavaScript cannot outlive its HTML.
let html = await readFile('dist/index.html', 'utf8');
for (const filename of ['app.js', 'style.css']) {
  const content = await readFile(`dist/${filename}`);
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 12);
  const stamped = filename.replace(/(\.[^.]+)$/, `.${hash}$1`);
  await rename(`dist/${filename}`, `dist/${stamped}`);
  html = html.replaceAll(`/${filename}`, `/${stamped}`);
}
await writeFile('dist/index.html', html);
await import('./build-mcp.mjs');
