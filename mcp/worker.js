import { compile } from '../src/model.js';
import { modelPayload } from '../src/model-format.js';
import { loadForma } from './vendor/forma/lib/edge.mjs';
self.onmessage = async ({ data }) => {
  let session;
  try {
    const response = await fetch(data.wasmUrl);
    if (!response.ok) throw Error('Could not load Forma WASM.');
    const engine = await loadForma(response);
    session = engine.createSession();
    const start = performance.now();
    const payload = modelPayload({
      title: data.title || 'Untitled model',
      model: data.code,
      description: data.description,
      tags: data.tags,
      colors: data.colors,
    });
    const observation = session.eval(compile(payload), { strict: true });
    if (!observation.ok) throw Error(observation.text || 'Invalid model.');
    const parts = Object.entries(observation.parts || {}).filter(([name]) => !name.startsWith('_'));
    if (!parts.length) throw Error('Assign a solid to a named variable.');
    const model = {
      ...data,
      parts: parts.map(([name, part]) => ({ name, ...part })),
      triangles: parts.reduce((n, [, p]) => n + p.tris, 0),
      watertight: parts.every(([, p]) => p.watertight),
      unit: /unit=([a-z]+)/.exec(observation.text)?.[1] || 'm',
      elapsed: Math.round(performance.now() - start),
    };
    delete model.wasmUrl;
    const assets = {};
    for (const format of ['glb', 'stl', 'obj'])
      assets[format] = session.exportSceneBytes(format).slice();
    try {
      assets.png = session.exportScenePngBytes(512, 'iso').slice();
    } catch {}
    self.postMessage(
      { structuredContent: model, _meta: { assets } },
      Object.values(assets).map((a) => a.buffer),
    );
  } catch (error) {
    self.postMessage({ error: error.message });
  } finally {
    session?.free();
  }
};
