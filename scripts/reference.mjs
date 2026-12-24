import { readFile } from 'node:fs/promises';
import { loadForma } from '../mcp/vendor/forma/lib/edge.mjs';

export async function modelingReferences() {
  const engine = await loadForma(
    await readFile(new URL('../mcp/vendor/forma/wasm/forma.wasm', import.meta.url)),
  );
  const references = { main: engine.spec() };
  for (const topic of ['deform', 'curves', 'uv', 'remesh', 'scene'])
    references[topic] = engine.specTopic(topic);
  return references;
}
