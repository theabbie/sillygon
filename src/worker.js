import { loadSculta } from 'sculta-3d/edge';
let engine;
self.onmessage = async ({ data }) => {
  let session;
  try {
    engine ||= await loadSculta(fetch('/sculta.wasm'));
    session = engine.createSession();
    const result = session.eval(data.code, { strict: true });
    if (!result.ok) throw Error(result.text || 'Model generation failed');
    const parts = Object.entries(result.parts || {}).filter(([name]) => !name.startsWith('_'));
    if (!parts.some(([, part]) => part.tris > 0))
      throw Error('Code must produce a named, nonempty model');
    const bytes =
      data.format === 'png'
        ? session.exportScenePngBytes(512, 'iso').slice()
        : session.exportSceneBytes(data.format).slice();
    self.postMessage({ id: data.id, bytes }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({ id: data.id, error: e.message });
  } finally {
    session?.free();
  }
};
