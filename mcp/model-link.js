import { modelPayload } from '../src/model-format.js';
// Self-contained model links: fragments never reach the static hosting server.
export async function encodeModel(model) {
  const snapshot = {
    v: 1,
    title: model.title,
    code: model.code,
    description: model.description || '',
    tags: model.tags || [],
    colors: model.colors || {},
    project_id: model.project_id,
    revision: model.revision,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  let payload = bytes,
    prefix = 'j';
  if (typeof CompressionStream === 'function') {
    payload = new Uint8Array(
      await new Response(
        new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer(),
    );
    prefix = 'z';
  }
  let binary = '';
  for (const byte of payload) binary += String.fromCharCode(byte);
  return prefix + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function decodeModel(value) {
  if (!value || value.length > 70000) throw Error('Invalid model link.');
  const bytes = Uint8Array.from(atob(value.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
  let data;
  if (value[0] === 'z') {
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'))
      .getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        size += chunk.length;
        if (size > 70000) throw Error('Model link is too large.');
        chunks.push(chunk);
      }
    } finally {
      await reader.cancel();
    }
    data = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.length;
    }
  } else if (value[0] === 'j') data = bytes;
  else throw Error('Unsupported model link.');
  const model = JSON.parse(new TextDecoder().decode(data));
  if (
    model.v !== 1 ||
    typeof model.code !== 'string' ||
    !model.code.length ||
    model.code.length > 12000 ||
    typeof model.title !== 'string' ||
    model.title.length > 100 ||
    !Number.isSafeInteger(model.revision) ||
    model.revision < 1
  )
    throw Error('Invalid model in link.');
  const payload = modelPayload({ ...model, model: model.code });
  return {
    title: payload.title,
    code: payload.model,
    description: payload.description,
    tags: payload.tags,
    colors: payload.colors,
    revision: model.revision,
    project_id: typeof model.project_id === 'string' ? model.project_id : undefined,
  };
}
export function modelUrl(origin, encoded, format) {
  const url = new URL('/mcp/', origin);
  const hash = new URLSearchParams({ model: encoded });
  if (format) hash.set('download', format);
  url.hash = hash.toString();
  return url.href;
}
