import { build } from 'esbuild';
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { modelingReferences } from './reference.mjs';
const origin = 'https://sillygon.web.app';
await mkdir('dist/mcp/vendor/forma/wasm', { recursive: true });
await cp('mcp/vendor/forma/wasm/forma.wasm', 'dist/mcp/vendor/forma/wasm/forma.wasm');
await cp('mcp/vendor/forma/LICENSE', 'dist/mcp/vendor/forma/LICENSE');
await build({
  entryPoints: ['mcp/worker.js'],
  bundle: true,
  format: 'iife',
  outfile: 'dist/mcp/model-worker.js',
  minify: true,
  target: 'es2022',
});
const workerHash = createHash('sha256')
  .update(await readFile('dist/mcp/model-worker.js'))
  .digest('hex')
  .slice(0, 12);
const workerPath = `/mcp/model-worker.${workerHash}.js`;
await cp('dist/mcp/model-worker.js', `dist${workerPath}`);
const references = await modelingReferences();
await writeFile('dist/mcp/reference.json', JSON.stringify(references));
const bundle = await build({
  entryPoints: ['mcp/app.js'],
  bundle: true,
  format: 'iife',
  write: false,
  minify: true,
  target: 'es2022',
  define: {
    SILLYGON_ORIGIN: JSON.stringify(origin),
    SILLYGON_WORKER_PATH: JSON.stringify(workerPath),
  },
});
const html = await readFile('mcp/index.html', 'utf8');
const css = await readFile('mcp/style.css', 'utf8');
let filament = await readFile('public/vendor/filament/filament.js', 'utf8');
filament = filament.replace(
  'wasmBinaryFile="filament.wasm"',
  `wasmBinaryFile="${origin}/vendor/filament/filament.wasm"`,
);
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
const widget = html
  .replace(/<link\s+rel="stylesheet"\s+href="\.\/style\.css"\s*\/?>/, () => `<style>${css}</style>`)
  .replace(
    '<script defer src="./vendor/filament/filament.js"></script>',
    () => `<script>${safe(filament)}</script>`,
  )
  .replace(
    '<script type="module" src="./app.js"></script>',
    () => `<script type="module">${safe(bundle.outputFiles[0].text)}</script>`,
  );
if (
  widget.includes('href="./style.css"') ||
  widget.includes('src="./app.js"') ||
  widget.includes('src="./vendor/filament/filament.js"')
) {
  throw new Error('Viewer bundling failed: an external source asset was not inlined.');
}
await writeFile('dist/mcp/index.html', widget);
