import {
  createIcons,
  Search,
  SquarePen,
  Play,
  X,
  Scan,
  Rotate3d,
  Download,
  PlugZap,
  Copy,
  Share2,
} from 'lucide';
import { Viewer } from './viewer.js';
import { compile } from './model.js';
import { modelPayload } from './model-format.js';
const $ = (id) => document.getElementById(id);
const icons = () =>
  createIcons({
    icons: { Search, SquarePen, Play, X, Scan, Rotate3d, Download, PlugZap, Copy, Share2 },
  });
icons();
$('open-setup').onclick = () => {
  $('copy-status').textContent = '';
  $('setup').showModal();
};
$('close-setup').onclick = () => $('setup').close();
$('setup').addEventListener('click', (event) => {
  if (event.target !== $('setup')) return;
  const r = $('setup').getBoundingClientRect();
  if (
    event.clientX < r.left ||
    event.clientX > r.right ||
    event.clientY < r.top ||
    event.clientY > r.bottom
  )
    $('setup').close();
});
for (const button of document.querySelectorAll('[data-copy]'))
  button.onclick = async () => {
    const input = $(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(input.value);
      $('copy-status').textContent = 'Copied';
    } catch {
      input.focus();
      input.select();
      $('copy-status').textContent = document.execCommand('copy')
        ? 'Copied'
        : 'Copy the selected URL';
    }
  };
let API, siteKey;
let fragmentOnLoad = location.hash;
if (fragmentOnLoad) history.replaceState(null, '', location.pathname + location.search);
let validEditorKey = null,
  captchaToken = '',
  captchaWidget = null,
  captchaPromise,
  publishing = false,
  publishedKey = null,
  editorEpoch = 0;
function editorKey() {
  return JSON.stringify([$('editor-source').value, $('publish-colors').value]);
}
function readEditorPayload() {
  return modelPayload({
    title: $('publish-title').value,
    description: $('publish-description').value,
    tags: $('publish-tags')
      .value.split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    colors: JSON.parse($('publish-colors').value || '{}'),
    model: $('editor-source').value,
  });
}
function updatePublish() {
  let payload;
  try {
    payload = readEditorPayload();
  } catch {}
  $('publish-submit').disabled =
    !editing ||
    publishing ||
    !captchaToken ||
    validEditorKey !== editorKey() ||
    !payload ||
    publishedKey === JSON.stringify(payload);
}
function resetCaptcha() {
  captchaToken = '';
  if (captchaWidget !== null && window.grecaptcha) grecaptcha.reset(captchaWidget);
  updatePublish();
}
async function ensureCaptcha() {
  if (captchaWidget !== null) return;
  try {
    if (!siteKey)
      siteKey = (await (await fetch('/config.json', { signal: AbortSignal.timeout(15000) })).json())
        .recaptchaSiteKey;
    if (!captchaPromise)
      captchaPromise = new Promise((resolve, reject) => {
        window.sillygonCaptchaReady = resolve;
        const script = document.createElement('script');
        script.src =
          'https://www.google.com/recaptcha/api.js?onload=sillygonCaptchaReady&render=explicit';
        script.async = true;
        script.onerror = () => {
          script.remove();
          captchaPromise = null;
          reject(Error('Unable to load reCAPTCHA'));
        };
        document.head.append(script);
      });
    await captchaPromise;
    if (captchaWidget !== null) return;
    captchaWidget = grecaptcha.render('captcha', {
      sitekey: siteKey,
      size: innerWidth < 370 ? 'compact' : 'normal',
      callback: (token) => {
        captchaToken = token;
        updatePublish();
      },
      'expired-callback': () => {
        captchaToken = '';
        updatePublish();
      },
      'error-callback': () => {
        captchaToken = '';
        $('publish-status').textContent = 'Verification failed; retry';
        updatePublish();
      },
    });
  } catch (e) {
    $('publish-status').textContent = '';
    console.error(e);
  }
}

let worker,
  job = 0,
  queue = Promise.resolve();
function generate(code, format) {
  const task = () =>
    new Promise((resolve, reject) => {
      worker ||= new Worker('/worker.js', { type: 'module' });
      const current = worker,
        id = ++job;
      const cleanup = () => {
        clearTimeout(timer);
        current.onmessage = null;
        current.onerror = null;
      };
      const timer = setTimeout(() => {
        cleanup();
        current.terminate();
        worker = null;
        reject(Error('Model generation timed out'));
      }, 30000);
      current.onmessage = ({ data }) => {
        if (data.id !== id) return;
        cleanup();
        data.error ? reject(Error(data.error)) : resolve(data.bytes);
      };
      current.onerror = () => {
        cleanup();
        current.terminate();
        worker = null;
        reject(Error('Unable to generate model'));
      };
      current.postMessage({ id, code, format });
    });
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}
const cache = new Map();
function asset(model, colors, format) {
  const code = compile(model, colors),
    key = format + ':' + code;
  if (!cache.has(key)) {
    const result = generate(code, format);
    cache.set(key, result);
    result.catch(() => cache.delete(key));
    if (cache.size > 60) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
let renderer, rendererPromise;
const canvas = $('viewport'),
  home = $('canvas-home');
function getViewer() {
  if (!rendererPromise)
    rendererPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Unable to load 3D viewer')), 20000);
      Filament.init([], () => {
        clearTimeout(timeout);
        try {
          renderer = new Viewer(canvas);
          renderer.autoRotate = false;
          renderer.stopped = true;
          resolve(renderer);
        } catch (e) {
          reject(e);
        }
      });
    });
  return rendererPromise;
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let visualToken = 0,
  activeStage = null,
  selected = null,
  selectedColors = {},
  colorVersion = 0,
  editing = false;
const downloadButtons = [...document.querySelectorAll('[data-format]')];
function editorDownloads(disabled) {
  for (const button of downloadButtons) button.disabled = disabled;
  updatePublish();
}
function park() {
  visualToken++;
  if (renderer) {
    renderer.autoRotate = false;
    renderer.stopped = true;
  }
  home.append(canvas);
  activeStage = null;
}
async function preview(model, stage, colors = {}, detail = false) {
  const token = ++visualToken;
  try {
    const [viewer, bytes] = await Promise.all([getViewer(), asset(model, colors, 'glb')]);
    if (token !== visualToken || (!detail && $('detail').open)) return;
    stage.append(canvas);
    activeStage = stage;
    viewer.stopped = false;
    viewer.autoRotate = detail ? $('rotate').getAttribute('aria-pressed') === 'true' : !reduced;
    await viewer.load(bytes, { preserveCamera: detail && viewer.modelId === model.id });
    viewer.modelId = model.id;
    if (token !== visualToken) return;
    viewer.requestRender();
    if (detail) {
      $('status').textContent = '';
      $('status').removeAttribute('data-error');
    }
    return true;
  } catch (e) {
    if (token !== visualToken) return;
    if (detail) {
      $('status').textContent = '';
      console.error(e);
      $('status').dataset.error = 'true';
    } else stage.querySelector('.thumb-status').textContent = '';
    console.error(e);
    return false;
  }
}
const thumbObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries)
      if (entry.isIntersecting) {
        thumbObserver.unobserve(entry.target);
        void thumbnail(entry.target);
      }
  },
  { rootMargin: '250px' },
);
async function thumbnail(stage) {
  try {
    const bytes = await asset(stage.model, {}, 'png');
    if (!stage.isConnected) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    stage.thumbUrl = url;
    const img = stage.querySelector('img');
    img.src = url;
    img.hidden = false;
    stage.querySelector('.thumb-status').textContent = '';
  } catch (e) {
    stage.querySelector('.thumb-status').textContent = '';
    console.error(e);
  }
}
function card(model) {
  const article = document.createElement('article');
  article.className = 'card';
  const stage = document.createElement('div');
  stage.className = 'stage';
  stage.model = model;
  const img = document.createElement('img');
  img.alt = model.title;
  img.hidden = true;
  img.decoding = 'async';
  stage.append(img);
  const message = document.createElement('span');
  message.className = 'thumb-status';
  message.textContent = 'Loading…';
  stage.append(message);
  const open = document.createElement('button');
  open.ariaLabel = `Open ${model.title}`;
  open.onclick = () => openDetail(model);
  stage.append(open);
  stage.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse' && !$('detail').open) void preview(model, stage);
  });
  stage.addEventListener('pointerleave', () => {
    if (!$('detail').open) {
      park();
    }
  });
  article.append(stage);
  const info = document.createElement('div');
  info.className = 'card-info';
  const title = document.createElement('button');
  title.className = 'card-name';
  title.textContent = model.title;
  title.onclick = () => openDetail(model);
  info.append(title);
  const swatches = document.createElement('div');
  swatches.className = 'swatches';
  for (const c of Object.values(model.colors || {})) {
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.backgroundColor = c.default;
    swatch.title = c.label;
    swatches.append(swatch);
  }
  info.append(swatches);
  article.append(info);
  thumbObserver.observe(stage);
  return article;
}
function openDetail(model, editor = false) {
  $('share-model').hidden = editor;
  if (!editor) {
    const path = `/models/${encodeURIComponent(model.id)}`;
    if (location.pathname !== path) history.pushState(null, '', path);
  } else if (location.pathname.startsWith('/models/')) history.replaceState(null, '', '/');
  editing = editor;
  $('model-license').hidden = editor || model.license !== 'CC-BY-4.0';
  editorEpoch++;
  validEditorKey = null;
  $('publish-panel').hidden = !editor;
  $('editor-overlay').hidden = !editor;
  document.querySelector('main').inert = editor;
  document.querySelector('.topbar').inert = editor;
  $('detail').classList.toggle('editor-panel', editor);
  $('code-editor').hidden = !editor;
  $('source-details').hidden = editor;
  $('run').hidden = !editor;
  $('edit-source').hidden = editor;
  $('description').hidden = editor;
  $('colors').hidden = false;
  editorDownloads(editor);
  $('status').removeAttribute('data-error');
  park();
  selected = model;
  selectedColors = {};
  colorVersion++;
  $('detail-title').textContent = model.title;
  $('description').textContent = model.description || '';
  $('colors').replaceChildren();
  $('rotate').setAttribute('aria-pressed', String(!reduced));
  for (const [key, c] of Object.entries(editor ? {} : model.colors || {})) {
    const label = document.createElement('label');
    label.className = 'color-row';
    const text = document.createElement('span');
    text.textContent = c.label;
    const input = document.createElement('input');
    input.type = 'color';
    input.value = c.default;
    input.ariaLabel = c.label;
    input.addEventListener('input', () => {
      selectedColors[key] = input.value;
      $('source').textContent = compile(selected, selectedColors);
    });
    input.addEventListener('change', () => {
      colorVersion++;
      $('status').textContent = 'Updating…';
      void preview(selected, $('detail-stage'), { ...selectedColors }, true);
    });
    label.append(text, input);
    $('colors').append(label);
  }
  $('source').textContent = editor ? '' : compile(model);
  $('status').textContent = 'Loading…';
  if (editor) {
    if ($('detail').matches(':modal')) $('detail').close();
    if (!$('detail').open) $('detail').show();
    $('editor-source').focus();
  } else if (!$('detail').open) $('detail').showModal();
  document.body.style.overflow = 'hidden';
  if (editor) {
    refreshEditorColors();
    void renderEditor();
  } else {
    void preview(model, $('detail-stage'), {}, true);
  }
}
const INITIAL_CODE =
  'units("mm")\nbody = box(60, 60, 45)\n  | mat("Body", color=(0.91, 0.63, 0.42), metallic=0.05, roughness=0.35)';
function saveDraft() {
  try {
    localStorage.setItem('sillygon:editor', $('editor-source').value);
    localStorage.setItem(
      'sillygon:editor-metadata',
      JSON.stringify({
        title: $('publish-title').value,
        description: $('publish-description').value,
        tags: $('publish-tags').value,
        colors: $('publish-colors').value,
      }),
    );
  } catch {}
}
function refreshEditorColors() {
  $('colors').replaceChildren();
  let colors;
  try {
    colors = JSON.parse($('publish-colors').value || '{}');
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return;
  } catch {
    return;
  }
  for (const [key, c] of Object.entries(colors).slice(0, 12)) {
    if (!c || !/^#[0-9a-f]{6}$/i.test(c.default)) continue;
    const label = document.createElement('label');
    label.className = 'color-row';
    const text = document.createElement('span');
    text.textContent = c.label || key;
    const input = document.createElement('input');
    input.type = 'color';
    input.value = c.default;
    input.ariaLabel = c.label || key;
    input.oninput = () => {
      colors[key].default = input.value;
      $('publish-colors').value = JSON.stringify(colors, null, 2);
      saveDraft();
      validEditorKey = null;
      editorDownloads(true);
    };
    input.onchange = () => {
      void renderEditor();
    };
    label.append(text, input);
    $('colors').append(label);
  }
}
function openEditor(input) {
  let payload = input && typeof input === 'object' ? input : null,
    code = typeof input === 'string' ? input : payload?.model,
    metadata = {};
  if (!code) {
    try {
      code = localStorage.getItem('sillygon:editor');
      metadata = JSON.parse(localStorage.getItem('sillygon:editor-metadata') || '{}');
    } catch {}
  }
  $('editor-source').value = code || INITIAL_CODE;
  $('publish-title').value = payload?.title || metadata.title || '';
  $('publish-description').value = payload?.description || metadata.description || '';
  $('publish-tags').value = payload?.tags?.join(', ') || metadata.tags || '';
  $('publish-colors').value = payload
    ? JSON.stringify(payload.colors || {}, null, 2)
    : metadata.colors || '{}';
  $('publish-status').textContent = '';
  publishedKey = null;
  resetCaptcha();
  saveDraft();
  openDetail({ id: 'custom-model', title: 'Editor', model: $('editor-source').value }, true);
}
async function renderEditor() {
  if (!editing) return;
  const epoch = editorEpoch,
    code = $('editor-source').value,
    key = editorKey();
  let colors;
  try {
    colors = JSON.parse($('publish-colors').value || '{}');
    modelPayload({ title: 'Editor', model: code, colors });
  } catch (e) {
    validEditorKey = null;
    $('status').textContent = '';
    console.error(e);
    $('status').dataset.error = 'true';
    editorDownloads(true);
    return;
  }
  const model = { id: 'custom-model', title: 'Editor', model: code, colors };
  validEditorKey = null;
  $('run').disabled = true;
  editorDownloads(true);
  $('status').textContent = 'Rendering…';
  $('status').removeAttribute('data-error');
  saveDraft();
  const success = await preview(model, $('detail-stage'), {}, true);
  if (!editing || epoch !== editorEpoch) return;
  $('run').disabled = false;
  if (success) {
    selected = model;
    selectedColors = {};
    colorVersion++;
  }
  const changed = editorKey() !== key;
  if (success && !changed) validEditorKey = key;
  editorDownloads(!success || changed);
  if (changed) {
    $('status').textContent = 'Run to update';
    $('status').removeAttribute('data-error');
  }
}
$('open-editor').onclick = () => openEditor();
$('edit-source').onclick = () => {
  if (selected) {
    const colors = Object.fromEntries(
      Object.entries(selected.colors || {}).map(([key, value]) => [
        key,
        { ...value, default: selectedColors[key] || value.default },
      ]),
    );
    openEditor({ ...selected, colors });
  }
};
$('run').onclick = () => {
  void renderEditor();
};
$('editor-source').addEventListener('input', () => {
  saveDraft();
  validEditorKey = null;
  editorDownloads(true);
  $('status').textContent = 'Run to update';
  $('status').removeAttribute('data-error');
});
$('editor-source').addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    if (!$('run').disabled) void renderEditor();
  }
  if (event.key === 'Tab' && !event.shiftKey) {
    event.preventDefault();
    const field = event.currentTarget;
    field.setRangeText('  ', field.selectionStart, field.selectionEnd, 'end');
    field.dispatchEvent(new Event('input'));
  }
});
$('close').onclick = () => $('detail').close();
$('detail').addEventListener('click', (e) => {
  if (e.target === $('detail')) {
    const rect = $('detail').getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    )
      $('detail').close();
  }
});
$('detail').addEventListener('close', () => {
  if ($('detail').open) return;
  if (location.pathname.startsWith('/models/')) history.replaceState(null, '', '/');
  editorEpoch++;
  $('run').disabled = false;
  $('editor-overlay').hidden = true;
  document.querySelector('main').inert = false;
  document.querySelector('.topbar').inert = false;
  resetCaptcha();
  park();
  selected = null;
  editing = false;
  colorVersion++;
  document.body.style.overflow = '';
});
$('share-model').onclick = async () => {
  if (!selected || editing) return;
  const url = new URL(`/models/${encodeURIComponent(selected.id)}`, location.origin).href;
  try {
    if (navigator.share) await navigator.share({ title: selected.title, url });
    else {
      await navigator.clipboard.writeText(url);
      $('status').textContent = 'Link copied';
    }
  } catch (e) {
    if (e.name !== 'AbortError') {
      try {
        await navigator.clipboard.writeText(url);
        $('status').textContent = 'Link copied';
      } catch (error) {
        console.error(error);
      }
    }
  }
};
$('reset').onclick = () => renderer?.reset();
$('rotate').onclick = () => {
  const on = $('rotate').getAttribute('aria-pressed') !== 'true';
  $('rotate').setAttribute('aria-pressed', String(on));
  if (renderer) {
    renderer.autoRotate = on;
    renderer.requestRender();
  }
};
for (const button of document.querySelectorAll('[data-format]'))
  button.onclick = async () => {
    if (!selected || (editing && validEditorKey !== editorKey())) return;
    const model = selected,
      colors = { ...selectedColors },
      version = colorVersion,
      format = button.dataset.format;
    button.disabled = true;
    $('status').textContent = 'Preparing download…';
    try {
      const bytes = await asset(model, colors, format);
      const url = URL.createObjectURL(
        new Blob([bytes], {
          type:
            format === 'glb'
              ? 'model/gltf-binary'
              : format === 'obj'
                ? 'text/plain'
                : 'application/octet-stream',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `${model.id}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      if (selected === model && version === colorVersion) $('status').textContent = '';
    } catch (e) {
      if (selected === model) $('status').textContent = '';
      console.error(e);
    } finally {
      button.disabled = editing && validEditorKey !== editorKey();
    }
  };
let cursor = null,
  loading = false,
  queryVersion = 0,
  abort,
  tag = '',
  tags = [];
function renderTags() {
  const values = [...new Set(['', ...tags, ...(tag ? [tag] : [])])];
  $('tags').replaceChildren();
  $('tag-select').replaceChildren();
  document.querySelector('.tag-filter').classList.toggle('many-tags', values.length > 7);
  for (const value of values) {
    const button = document.createElement('button');
    button.textContent = value || 'All';
    button.setAttribute('aria-pressed', String(tag === value));
    button.onclick = () => {
      tag = value;
      renderTags();
      void load(true);
    };
    $('tags').append(button);
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value || 'All tags';
    $('tag-select').append(option);
  }
  $('tag-select').value = tag;
}
$('tag-select').onchange = () => {
  tag = $('tag-select').value;
  renderTags();
  void load(true);
};

async function load(reset = false) {
  if (reset) {
    abort?.abort();
    queryVersion++;
    loading = false;
    cursor = null;
    if (!$('detail').open) park();
    for (const stage of document.querySelectorAll('.stage')) {
      thumbObserver.unobserve(stage);
      if (stage.thumbUrl) URL.revokeObjectURL(stage.thumbUrl);
    }
    $('grid').replaceChildren();
  }
  if (loading) return;
  loading = true;
  const version = queryVersion;
  abort = new AbortController();
  $('more').hidden = true;
  $('list-status').textContent = 'Loading…';
  const params = new URLSearchParams({ limit: '12', sort: $('sort').value });
  if (tag) params.set('tag', tag);
  const q = $('search').value.trim();
  if (q) params.set('q', q);
  if (cursor) params.set('cursor', cursor);
  try {
    const response = await fetch(`${API}/models?${params}`, {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) throw Error('Unable to load models');
    const data = await response.json();
    if (version !== queryVersion) return;
    cursor = data.next_cursor;
    tags = data.tags;
    renderTags();
    for (const model of data.items) $('grid').append(card(model));
    $('list-status').textContent = data.total ? '' : 'No models found';
    $('more').hidden = !cursor;
  } catch (e) {
    if (e.name !== 'AbortError' && version === queryVersion) {
      $('list-status').textContent = '';
      console.error(e);
      $('more').textContent = 'Retry';
      $('more').hidden = false;
    }
  } finally {
    if (version === queryVersion) loading = false;
  }
}
let debounce;
$('search').addEventListener('input', () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => load(true), 250);
});
$('sort').onchange = () => load(true);
$('more').onclick = () => {
  $('more').textContent = 'Load more';
  void load();
};
new IntersectionObserver(
  (entries) => {
    if (entries[0].isIntersecting && cursor && !loading) void load();
  },
  { rootMargin: '300px' },
).observe($('sentinel'));
try {
  const response = await fetch('/config.json', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error();
  const config = await response.json();
  API = config.api;
  siteKey = config.recaptchaSiteKey;
  renderTags();
  await load(true);
} catch (e) {
  console.error(e);
  $('list-status').textContent = '';
}

$('editor-overlay').onclick = () => $('detail').close();
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && editing && $('detail').open) {
    event.preventDefault();
    $('detail').close();
  }
});
$('publish-panel').addEventListener('toggle', () => {
  if ($('publish-panel').open) void ensureCaptcha();
});
for (const id of ['publish-title', 'publish-description', 'publish-tags'])
  $(id).addEventListener('input', () => {
    saveDraft();
    updatePublish();
  });
$('publish-colors').addEventListener('input', () => {
  validEditorKey = null;
  saveDraft();
  refreshEditorColors();
  editorDownloads(true);
  $('status').textContent = 'Run to update';
});
$('publish-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (publishing) return;
  let payload;
  try {
    payload = readEditorPayload();
  } catch (e) {
    $('publish-status').textContent = '';
    console.error(e);
    return;
  }
  if (validEditorKey !== editorKey()) {
    $('publish-status').textContent = 'Run valid code before publishing';
    return;
  }
  if (!captchaToken) {
    $('publish-status').textContent = 'Complete the checkbox';
    return;
  }
  const token = captchaToken;
  publishing = true;
  updatePublish();
  $('publish-status').textContent = 'Publishing…';
  try {
    const response = await fetch(`${API}/models`, {
      method: 'POST',
      signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, captcha: token, license: 'CC-BY-4.0' }),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Unable to publish');
    publishedKey = JSON.stringify(payload);
    $('publish-status').textContent = 'Published';
    // Show the accepted result immediately; KV replication may take time.
    if (![...$('grid').querySelectorAll('.stage')].some((stage) => stage.model.id === result.id))
      $('grid').prepend(card(result));
  } catch (e) {
    $('publish-status').textContent = '';
    console.error(e);
  } finally {
    publishing = false;
    resetCaptcha();
  }
});
async function openFragment(fragment) {
  if (!fragment) return;
  try {
    if (fragment.length > 70000) throw Error('Model link is too large');
    const params = new URLSearchParams(fragment.slice(1));
    const encoded = params.get('model');
    if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw Error('Invalid model link');
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    const payload = modelPayload(
      JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(
          Uint8Array.from(binary, (c) => c.charCodeAt(0)),
        ),
      ),
    );
    // Validate and export once before opening. The editor reuses the cached GLB.
    await asset({ id: 'custom-model', ...payload }, {}, 'glb');
    openEditor(payload);
  } catch (e) {
    $('list-status').textContent = '';
    console.error(e);
  }
}
window.addEventListener('hashchange', () => {
  const fragment = location.hash;
  if (fragment) history.replaceState(null, '', location.pathname + location.search);
  void openFragment(fragment);
});
await openFragment(fragmentOnLoad);
fragmentOnLoad = '';

let routeRequest = 0;
async function openModelRoute() {
  const requestId = ++routeRequest;
  const match = /^\/models\/([a-z0-9-]{1,80})\/?$/.exec(location.pathname);
  if (!match) {
    if (location.pathname === '/' && $('detail').open && !editing) $('detail').close();
    return;
  }
  if (!API) return;
  try {
    const response = await fetch(`${API}/models/${encodeURIComponent(match[1])}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error('Model unavailable');
    const model = await response.json();
    modelPayload(model);
    if (requestId !== routeRequest || !location.pathname.startsWith(`/models/${match[1]}`)) return;
    openDetail(model);
  } catch (e) {
    console.error(e);
    if (requestId === routeRequest) {
      history.replaceState(null, '', '/');
      if ($('detail').open) $('detail').close();
    }
  }
}
window.addEventListener('popstate', () => {
  void openModelRoute();
});
await openModelRoute();
