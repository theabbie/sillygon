import { modelPayload } from '../src/model-format.js';
import { createIcons, Scan, Rotate3d, Download, WandSparkles, Upload, Play } from 'lucide';
import { App, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { Viewer } from './viewer.js';
import { DEMO_SOURCE } from './demo.js';
import { encodeModel, decodeModel, modelUrl } from './model-link.js';
const $ = (id) => document.getElementById(id);
const embedded = window.parent !== window;
const WORKER_PATH =
  typeof SILLYGON_WORKER_PATH === 'string' ? SILLYGON_WORKER_PATH : '/mcp/model-worker.js';
const API_ORIGIN = typeof SILLYGON_ORIGIN === 'string' ? SILLYGON_ORIGIN : location.origin;
let bridge,
  viewer,
  rendererReady,
  assets = {},
  current,
  revision = 0;
let autoRepairs = 0,
  stateTimer;
const repairRequests = new Set();
const snapshotRequests = new Set();
let pendingModelKey;
const modelKey = (m) =>
  JSON.stringify([m?.code, m?.title, m?.description || '', m?.tags || [], m?.colors || {}]);
let failedAttempt,
  encodedModel,
  projectId,
  generation = 0,
  activeWorker,
  pendingCode,
  pendingRevision,
  workerSource;
const diagnostics = { bridgeResults: 0, legacyEvents: 0, lastRevision: 0 };
window.sillygonDiagnostics = diagnostics;
function readViewState(id) {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(`sillygon:view:${id}`) ||
        sessionStorage.getItem(`aisculpt:view:${id}`),
    );
    if (saved?.project_id === id) return saved;
  } catch {}
  const saved = window.openai?.widgetState?.privateContent?.viewer;
  return saved?.project_id === id ? saved : null;
}
function saveViewState(toHost = true) {
  if (!viewer || !current) return;
  const state = {
    project_id: current.project_id || 'standalone',
    yaw: viewer.yaw,
    pitch: viewer.pitch,
    distance: viewer.distance,
    autoRotate: viewer.autoRotate,
    detailsOpen: document.querySelector('details').open,
  };
  try {
    sessionStorage.setItem(`sillygon:view:${state.project_id}`, JSON.stringify(state));
  } catch {}
  if (toHost && window.openai?.setWidgetState) {
    clearTimeout(stateTimer);
    stateTimer = setTimeout(() => {
      const previous = window.openai.widgetState || {};
      window.openai.setWidgetState({
        ...previous,
        privateContent: { ...previous.privateContent, viewer: state },
      });
    }, 150);
  }
}
function restoreViewState(state) {
  if (!state || !viewer) return;
  if (Number.isFinite(state.yaw)) viewer.yaw = state.yaw;
  if (Number.isFinite(state.pitch)) viewer.pitch = Math.max(-1.45, Math.min(1.45, state.pitch));
  if (Number.isFinite(state.distance)) viewer.distance = Math.max(1.4, Math.min(8, state.distance));
  if (typeof state.autoRotate === 'boolean') viewer.autoRotate = state.autoRotate;
  document.querySelector('details').open = !!state.detailsOpen;
  viewer.lastFrame = performance.now();
  viewer.requestRender();
}
document.querySelector('details').addEventListener('toggle', () => saveViewState());
async function receiveResult(result, force = false) {
  const model = result?.structuredContent;
  if (!model?.snapshot_request) return applyModelResult(result, force);
  if (projectId && model.project_id !== projectId) return;
  const request = model.snapshot_request;
  if (snapshotRequests.has(request)) return;
  try {
    if (
      sessionStorage.getItem(`sillygon:snapshot:${request}`) ||
      sessionStorage.getItem(`aisculpt:snapshot:${request}`)
    )
      return;
  } catch {}
  snapshotRequests.add(request);
  try {
    if (
      !current ||
      current.project_id !== model.project_id ||
      current.revision !== model.revision ||
      modelKey(current) !== modelKey(model)
    )
      await applyModelResult(result, force);
    if (
      !current ||
      modelKey(current) !== modelKey(model) ||
      current.revision !== model.revision ||
      failedAttempt
    )
      throw Error('Cannot inspect this revision because generation failed.');
    if (!bridge) throw Error('Visual inspection requires the ChatGPT viewer.');
    if (!viewer || $('viewport').hidden)
      throw Error('The interactive renderer is unavailable; cannot capture the requested camera.');
    const camera = model.snapshot_camera || {};
    const blob = await viewer.capturePng(camera);
    const cameraDescription = Object.keys(camera).length
      ? `camera: ${JSON.stringify(camera)}; omitted fields use Reset view defaults`
      : 'Reset view';
    if (!blob) throw Error('No model image is available.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    // Record before sending: rehydration or duplicate globals must not resend.
    try {
      sessionStorage.setItem(`sillygon:snapshot:${request}`, 'sent');
    } catch {}
    const response = await bridge.sendMessage({
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Visual inspection: ${current.title}, revision ${current.revision} (${cameraDescription}). Review this image against my requested design.`,
        },
        { type: 'image', mimeType: 'image/png', data: btoa(binary) },
      ],
      _meta: { 'openai/message': { target: 'active', send: true } },
    });
    if (response.isError) throw Error('ChatGPT did not accept the snapshot.');
    $('status').textContent = 'Snapshot sent to ChatGPT';
  } catch (error) {
    $('status').textContent = error.message;
    if (bridge)
      void bridge
        .updateModelContext({
          content: [
            {
              type: 'text',
              annotations: { audience: ['assistant'] },
              text: `Visual inspection failed: ${error.message}. No image was delivered; do not claim to have inspected it.`,
            },
          ],
        })
        .catch(() => {});
  }
}
async function applyModelResult(result, force = false) {
  if (result?.isError)
    throw Error(result.content?.map((c) => c.text || '').join('\n') || 'Tool failed');
  const model = result?.structuredContent;
  if (!model || typeof model.code !== 'string' || model.code.length > 12000) return;
  if (projectId && model.project_id && projectId !== model.project_id) return;
  if (
    !force &&
    ((modelKey(current) === modelKey(model) && current?.revision === model.revision) ||
      (pendingModelKey === modelKey(model) && pendingRevision === model.revision))
  )
    return;
  if (
    !force &&
    modelKey(failedAttempt) === modelKey(model) &&
    failedAttempt?.revision === model.revision
  )
    return;
  if (current?.revision && model.revision < current.revision) return;
  projectId = model.project_id || projectId;
  saveViewState();
  const turn = ++generation;
  pendingCode = model.code;
  pendingRevision = model.revision;
  pendingModelKey = modelKey(model);
  populateEditor(model);
  activeWorker?.terminate();
  $('fix').hidden = true;
  $('publish').disabled = true;
  $('status').textContent = 'Generating in browser…';
  try {
    workerSource ||= await fetch(`${API_ORIGIN}${WORKER_PATH}`, {
      signal: AbortSignal.timeout(15000),
    }).then((r) => {
      if (!r.ok) throw Error('Could not load modeling worker');
      return r.text();
    });
    if (turn !== generation) return;
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    const worker = new Worker(url);
    activeWorker = worker;
    try {
      const generated = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          worker.terminate();
          reject(Error('Model generation timed out.'));
        }, 20000);
        worker.onmessage = ({ data }) => {
          clearTimeout(timeout);
          data.error ? reject(Error(data.error)) : resolve(data);
        };
        worker.onerror = (event) => {
          clearTimeout(timeout);
          reject(Error(event.message || 'Browser worker failed'));
        };
        worker.postMessage({ ...model, wasmUrl: `${API_ORIGIN}/mcp/vendor/forma/wasm/forma.wasm` });
      });
      if (turn !== generation) return;
      await display(generated);
      diagnostics.lastRevision = model.revision;
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  } catch (error) {
    if (turn !== generation) return;
    failedAttempt = {
      project_id: model.project_id,
      revision: model.revision,
      title: model.title,
      description: model.description || '',
      tags: model.tags || [],
      colors: model.colors || {},
      code: model.code,
      error: error.message || String(error),
    };
    report(error);
    $('fix').hidden = !embedded;
    $('fix').disabled = false;
    await publishFailure();
    if (embedded && autoRepairs < 2) await requestRepair(true);
  } finally {
    if (turn === generation) {
      pendingCode = null;
      pendingRevision = null;
      pendingModelKey = null;
    }
  }
}
function receiveGlobals(globals = window.openai || {}) {
  const metadata = globals.toolResponseMetadata;
  const full = metadata?.mcp_tool_result || metadata?.call_tool_result;
  const model = globals.toolOutput || full?.structuredContent;
  if (model) void receiveResult({ structuredContent: model }).catch(report);
}
window.addEventListener('openai:set_globals', (event) => {
  diagnostics.legacyEvents++;
  receiveGlobals(event.detail?.globals);
});
window.addEventListener('pagehide', () => {
  saveViewState(false);
  activeWorker?.terminate();
});
function report(error) {
  document.body.classList.add('error');
  $('status').textContent = error.message || String(error);
  $('loading').hidden = true;
}
async function publishFailure() {
  if (!bridge || !failedAttempt) return;
  const failure = failedAttempt;
  try {
    const result = await bridge.updateModelContext({
      structuredContent: {
        ...failure,
        status: 'generation_failed',
        auto_repair_attempts: autoRepairs,
        follow_up_tool: 'show_model',
        expected_revision: failure.revision,
        last_successful_revision: current?.revision ?? null,
        displayed_model_is_previous: !!current,
      },
      content: [
        {
          type: 'text',
          annotations: { audience: ['assistant'] },
          text: `Forma rejected revision ${failure.revision}: ${failure.error}. Fix the failed source using the language reference. Call show_model with the SAME project_id and expected_revision=${failure.revision}. The previous valid model, if any, is still displayed; do not claim this revision succeeded.`,
        },
      ],
    });
    diagnostics.errorContextSent = !result?.isError;
  } catch {
    diagnostics.errorContextSent = false;
  }
}
async function requestRepair(automatic = false) {
  if (!failedAttempt || !bridge) return;
  const failure = failedAttempt;
  const key = JSON.stringify([failure.project_id, failure.revision, failure.code]);
  if (repairRequests.has(key)) return;
  repairRequests.add(key);
  if (automatic) autoRepairs++;
  $('fix').disabled = true;
  try {
    await publishFailure();
    const text = failure.error;
    const response = await bridge.sendMessage({
      role: 'user',
      content: [{ type: 'text', text }],
      _meta: { 'openai/message': { target: 'active', send: true } },
    });
    if (response.isError) throw Error('ChatGPT did not accept the automatic repair request.');
    if (failedAttempt === failure)
      $('status').textContent = `${failure.error} · repair request sent`;
  } catch (error) {
    repairRequests.delete(key);
    if (failedAttempt === failure) {
      $('status').textContent = `${failure.error} · could not send repair; use the wand to retry`;
      $('fix').disabled = false;
    }
  }
}
$('fix').onclick = () => void requestRepair();
function decode(value) {
  return typeof value === 'string' ? Uint8Array.from(atob(value), (c) => c.charCodeAt(0)) : value;
}
function theme(ctx = {}) {
  if (ctx.theme) document.documentElement.dataset.theme = ctx.theme;
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.safeAreaInsets) {
    const s = ctx.safeAreaInsets;
    document.body.style.padding = `${Math.max(8, s.top || 0)}px ${Math.max(8, s.right || 0)}px ${Math.max(8, s.bottom || 0)}px ${Math.max(8, s.left || 0)}px`;
  }
  viewer?.setTheme(
    document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme &&
        matchMedia('(prefers-color-scheme: dark)').matches),
  );
}
async function initializeRenderer() {
  if (!window.WebAssembly || !document.createElement('canvas').getContext('webgl2')) return null;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('3D engine unavailable')), 15000);
      Filament.init([], () => {
        clearTimeout(timer);
        resolve();
      });
    });
    const engine = new Viewer($('viewport'));
    engine.onViewChange = saveViewState;
    return engine;
  } catch {
    return null;
  }
}
async function display(result) {
  if (result.isError)
    return report(
      Error(result.content?.map((c) => c.text || '').join('\n') || 'Model generation failed.'),
    );
  const model = result.structuredContent;
  const incoming = result._meta?.assets;
  if (!model || !incoming?.glb) return;
  if (
    current?.project_id &&
    model.project_id === current.project_id &&
    model.revision < current.revision
  )
    return;
  const preserveCamera = !!model.project_id && current?.project_id === model.project_id;
  const savedView = preserveCamera ? null : readViewState(model.project_id || 'standalone');
  const turn = ++revision;
  document.body.classList.remove('error');
  $('status').textContent = 'Loading geometry…';
  viewer = await rendererReady;
  theme({});
  if (turn !== revision) return;
  current = model;
  assets = incoming;
  failedAttempt = null;
  autoRepairs = 0;
  repairRequests.clear();
  $('fix').hidden = true;
  diagnostics.errorContextSent = false;
  encodedModel = await encodeModel(model);
  if (turn !== revision) return;
  if (embedded && window.openai?.setOpenInAppUrl) {
    try {
      await window.openai.setOpenInAppUrl({ href: modelUrl(API_ORIGIN, encodedModel) });
    } catch {}
  }
  $('model-label').textContent = model.title;
  $('subtitle').textContent =
    `${model.parts.length} part${model.parts.length === 1 ? '' : 's'} · ${model.unit}${model.revision ? ` · Revision ${model.revision}` : ''}`;
  populateEditor(model);
  $('dimensions').textContent = model.parts
    .map((p) => `${p.name}: ${p.size.map((v) => Number(v.toFixed(2))).join(' × ')} ${model.unit}`)
    .join('\n');
  $('triangles').textContent = model.triangles.toLocaleString();
  $('topology').textContent = model.watertight ? 'Watertight' : 'Open mesh';
  $('duration').textContent = `${model.elapsed} ms`;
  let interactive = false;
  if (viewer) {
    try {
      await viewer.load(decode(assets.glb), { preserveCamera });
      restoreViewState(savedView);
      interactive = true;
    } catch {}
  }
  $('rotate').setAttribute('aria-pressed', String(viewer?.autoRotate ?? true));
  saveViewState();
  $('viewport').hidden = !interactive;
  $('preview').hidden = interactive || !assets.png;
  if (!interactive && assets.png) {
    const old = $('preview').src;
    $('preview').src = URL.createObjectURL(new Blob([decode(assets.png)], { type: 'image/png' }));
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
  }
  $('loading').hidden = true;
  for (const id of ['glb', 'stl', 'obj']) $(id).disabled = !assets[id];
  $('publish').disabled = false;
  for (const id of ['reset', 'rotate']) $(id).disabled = !interactive;
  document.querySelector('.hint').hidden = !interactive;
  $('status').textContent = interactive
    ? model.project_id
      ? 'Ready · generated in browser'
      : 'Ready'
    : assets.png
      ? 'Preview mode · interactive graphics unavailable in this host'
      : '3D unavailable in this host. Download the model to view it.';
  if (bridge)
    void bridge
      .updateModelContext({
        structuredContent: {
          status: 'generation_succeeded',
          project_id: model.project_id,
          revision: model.revision,
          follow_up_tool: 'show_model',
          title: model.title,
          description: model.description || '',
          tags: model.tags || [],
          colors: model.colors || {},
          code: model.code,
          parts: model.parts.map((p) => ({ name: p.name, size: p.size, watertight: p.watertight })),
          unit: model.unit,
          view: interactive ? '3d' : 'preview',
        },
      })
      .then(() => saveViewState())
      .catch(() => {});
}
$('reset').onclick = () => viewer?.reset();
$('rotate').onclick = () => {
  viewer.autoRotate = !viewer.autoRotate;
  viewer.lastFrame = performance.now();
  $('rotate').setAttribute('aria-pressed', String(viewer.autoRotate));
  viewer.requestRender();
  saveViewState();
};
function downloadLocal(format) {
  if (!assets[format]) return;
  const url = URL.createObjectURL(
    new Blob([decode(assets[format])], {
      type: format === 'glb' ? 'model/gltf-binary' : format === 'obj' ? 'text/plain' : 'model/stl',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${(current?.title || 'model').replace(/[^a-z0-9_-]/gi, '-')}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
for (const format of ['glb', 'stl', 'obj'])
  $(format).onclick = async () => {
    if (!assets[format]) return;
    if (!embedded) {
      downloadLocal(format);
      return;
    }
    try {
      const href = modelUrl(API_ORIGIN, encodedModel, format);
      if (window.openai?.openExternal)
        await window.openai.openExternal({ href, redirectUrl: false });
      else if (bridge) {
        const result = await bridge.openLink({ url: href });
        if (result.isError) throw Error('Could not open the download tab.');
      } else throw Error('Open this model in the app to download it.');
      $('status').textContent = 'Download opened in browser';
    } catch (error) {
      $('status').textContent = error.message || 'Could not open download.';
    }
  };
function populateEditor(model) {
  $('edit-title').value = model.title || 'Untitled model';
  $('edit-description').value = model.description || '';
  $('edit-tags').value = (model.tags || []).join(', ');
  $('edit-colors').value = JSON.stringify(model.colors || {}, null, 2);
  $('source').value = model.code;
  renderColorPickers();
}
function renderColorPickers() {
  $('edit-color-pickers').replaceChildren();
  let colors;
  try {
    colors = JSON.parse($('edit-colors').value || '{}');
  } catch {
    return;
  }
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return;
  for (const [key, value] of Object.entries(colors).slice(0, 12)) {
    if (!value || !/^#[0-9a-f]{6}$/i.test(value.default)) continue;
    const label = document.createElement('label'),
      input = document.createElement('input');
    label.textContent = value.label || key;
    input.type = 'color';
    input.value = value.default;
    input.ariaLabel = value.label || key;
    input.oninput = () => {
      colors[key].default = input.value;
      $('edit-colors').value = JSON.stringify(colors, null, 2);
    };
    input.onchange = () => {
      $('model-edit').requestSubmit();
    };
    label.append(input);
    $('edit-color-pickers').append(label);
  }
}
$('edit-colors').addEventListener('change', renderColorPickers);
$('model-edit').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (pendingCode) return;
  $('apply-edits').disabled = true;
  try {
    const payload = modelPayload({
      title: $('edit-title').value,
      description: $('edit-description').value,
      tags: $('edit-tags')
        .value.split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      colors: JSON.parse($('edit-colors').value || '{}'),
      model: $('source').value,
    });
    const base = failedAttempt || current;
    const args = {
      action: 'render',
      code: payload.model,
      title: payload.title,
      description: payload.description,
      tags: payload.tags,
      colors: payload.colors,
      ...(base?.project_id
        ? { project_id: base.project_id, expected_revision: base.revision }
        : {}),
    };
    if (bridge) {
      const result = await bridge.callServerTool({ name: 'show_model', arguments: args });
      await receiveResult(result);
    } else
      await receiveResult({
        structuredContent: {
          ...args,
          project_id: base?.project_id || crypto.randomUUID(),
          revision: (base?.revision || 0) + 1,
        },
      });
  } catch (error) {
    report(error);
  } finally {
    $('apply-edits').disabled = false;
  }
});
$('source').addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    $('model-edit').requestSubmit();
  }
});
$('publish').onclick = async () => {
  if (!current || failedAttempt || pendingCode) return;
  try {
    const payload = {
      v: 1,
      title: current.title || 'Untitled model',
      description: current.description || '',
      tags: current.tags || [],
      colors: current.colors || {},
      model: current.code,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const href = `${API_ORIGIN}/#model=${encoded}`;
    if (!embedded) window.open(href, '_blank', 'noopener');
    else if (window.openai?.openExternal)
      await window.openai.openExternal({ href, redirectUrl: false });
    else if (bridge) {
      const response = await bridge.openLink({ url: href });
      if (response.isError) throw Error('Could not open the publish editor.');
    } else throw Error('Open this model in the app to publish.');
    $('status').textContent = 'Publish editor opened in browser';
  } catch (error) {
    $('status').textContent = error.message;
  }
};
async function start() {
  createIcons({
    icons: { Scan, Rotate3d, Download, WandSparkles, Upload, Play },
    attrs: { 'aria-hidden': 'true', focusable: 'false' },
  });
  rendererReady = initializeRenderer();
  if (embedded) {
    bridge = new App({ name: 'Sillygon', version: '5.1.0' }, {});
    bridge.ontoolresult = (result) => {
      diagnostics.bridgeResults++;
      void receiveResult(result).catch(report);
    };
    bridge.ontoolcancelled = () => report(Error('Model generation cancelled.'));
    bridge.onhostcontextchanged = theme;
    await bridge.connect();
    theme(bridge.getHostContext());
    receiveGlobals();
    const saved =
      window.openai?.widgetState?.structuredContent || window.openai?.widgetState?.model;
    if (!pendingCode && !current && saved?.code) await receiveResult({ structuredContent: saved });
    if (!pendingCode && !current && !failedAttempt) {
      $('loading').textContent = 'Ask ChatGPT to create a model';
      $('status').textContent = 'Ready for a model';
    }
  } else {
    const params = new URLSearchParams(location.hash.slice(1));
    const shared = params.get('model');
    const model = shared
      ? await decodeModel(shared)
      : { code: DEMO_SOURCE, title: 'Mounting plate', revision: 1 };
    await receiveResult({ structuredContent: model });
    const format = params.get('download');
    if (['glb', 'stl', 'obj'].includes(format) && assets[format] && !failedAttempt) {
      // Remove the action so refreshing the page does not download repeatedly.
      params.delete('download');
      history.replaceState(null, '', `${location.pathname}${location.search}#${params}`);
      downloadLocal(format);
      $('status').textContent =
        `${format.toUpperCase()} download requested · click ${format.toUpperCase()} to download again`;
    }
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => theme({}));
if (document.readyState === 'complete') start().catch(report);
else window.addEventListener('load', () => start().catch(report), { once: true });
