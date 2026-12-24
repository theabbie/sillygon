const $ = (id) => document.getElementById(id);
const RESET_CAMERA = { yaw: 0.5, pitch: 0.8, distance: 3 };
let fatal = false;
function fail(error) {
  document.getElementById('status').textContent = error.message;
}
export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.engine = Filament.Engine.create(canvas, { antialias: false, alpha: false });
    this.scene = this.engine.createScene();
    this.loader = this.engine.createAssetLoader();
    this.cameraEntity = Filament.EntityManager.get().create();
    this.camera = this.engine.createCamera(this.cameraEntity);
    this.camera.setExposure(16, 1 / 125, 100);
    this.swapChain = this.engine.createSwapChain();
    this.renderer = this.engine.createRenderer();
    this.renderer.setClearOptions({ clearColor: [0.92, 0.92, 0.92, 1], clear: true });
    this.view = this.engine.createView();
    this.view.setCamera(this.camera);
    this.view.setScene(this.scene);
    this.view.setAntiAliasing(Filament.View$AntiAliasing.FXAA);
    this.view.setAmbientOcclusionOptions({ enabled: true, radius: 0.15, intensity: 1.2 });
    this.lightEntities = [];
    for (const [direction, intensity, color] of [
      [[-1, -2, -1], 100000, [1, 0.96, 0.89]],
      [[1, -0.4, 0.8], 45000, [0.8, 0.9, 1]],
      [[0, 1, -1], 25000, [1, 1, 1]],
    ]) {
      const entity = Filament.EntityManager.get().create();
      Filament.LightManager.Builder(Filament.LightManager$Type.DIRECTIONAL)
        .direction(direction)
        .intensity(intensity)
        .color(color)
        .build(this.engine, entity);
      this.scene.addEntity(entity);
      this.lightEntities.push(entity);
    }
    this.ibl = Filament.IndirectLight.Builder()
      .irradianceSh(1, [0.65, 0.7, 0.6])
      .intensity(18000)
      .build(this.engine);
    this.scene.setIndirectLight(this.ibl);
    this.autoRotate = true;
    this.reset();
    this.bindControls();
    this.resizeObserver = new ResizeObserver(() => this.requestRender());
    this.resizeObserver.observe(canvas);
    document.addEventListener('visibilitychange', () => this.requestRender());
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      fatal = true;
      this.stopped = true;
      $('reset').disabled = $('rotate').disabled = true;
      fail(new Error('The graphics context was lost. Reload this page to restart the viewer.'));
    });
  }

  setTheme(dark) {
    this.renderer.setClearOptions({
      clearColor: dark ? [0.12, 0.12, 0.12, 1] : [0.92, 0.92, 0.92, 1],
      clear: true,
    });
    this.requestRender();
  }

  reset() {
    Object.assign(this, RESET_CAMERA);
    this.requestRender();
    this.onViewChange?.();
  }
  zoom(factor) {
    this.distance = Math.max(1.4, Math.min(8, this.distance * factor));
    this.requestRender();
    this.onViewChange?.();
  }
  orbit(dx, dy) {
    this.yaw -= dx * 0.008;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * 0.008));
    this.requestRender();
    this.onViewChange?.();
  }

  bindControls() {
    const pointers = new Map();
    let pinch;
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.focus({ preventScroll: true });
      this.canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      pinch = null;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const before = pointers.get(e.pointerId);
      if (!before) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch && distance > 0) this.zoom(pinch / distance);
        pinch = distance;
      } else this.orbit(e.clientX - before[0], e.clientY - before[1]);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.canvas.addEventListener(name, (e) => {
        pointers.delete(e.pointerId);
        pinch = null;
      });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(Math.max(-200, Math.min(200, e.deltaY)) * 0.002));
      },
      { passive: false },
    );
    this.canvas.addEventListener('keydown', (e) => {
      const directions = {
        ArrowLeft: [-8, 0],
        ArrowRight: [8, 0],
        ArrowUp: [0, -8],
        ArrowDown: [0, 8],
      };
      if (directions[e.key]) this.orbit(...directions[e.key]);
      else if (e.key === '+' || e.key === '=') this.zoom(0.9);
      else if (e.key === '-') this.zoom(1.1);
      else if (e.key === '0') this.reset();
      else return;
      e.preventDefault();
    });
  }

  async load(bytes, { preserveCamera = false } = {}) {
    const next = this.loader.createAsset(bytes);
    if (!next) throw new Error('Filament could not read the generated GLB.');
    try {
      // Forma's GLB is self-contained and texture-free, so no texture providers or external fetches are needed.
      const resources = new Filament.gltfio$ResourceLoader(this.engine, true);
      try {
        if (!resources.loadResources(next))
          throw new Error('Filament could not upload the model geometry.');
      } finally {
        resources.delete();
      }
      const { min, max } = next.getBoundingBox();
      const center = min.map((value, i) => (value + max[i]) / 2);
      const halfExtent = min.map((value, i) => (max[i] - value) / 2);
      const scale = 1 / Math.max(...halfExtent);
      const transform = [
        scale,
        0,
        0,
        0,
        0,
        scale,
        0,
        0,
        0,
        0,
        scale,
        0,
        -center[0] * scale,
        -center[1] * scale,
        -center[2] * scale,
        1,
      ];
      const root = next.getRoot();
      const manager = this.engine.getTransformManager();
      const instance = manager.getInstance(root);
      try {
        manager.setTransform(instance, transform);
      } finally {
        instance.delete();
        root.delete();
      }
      if (this.asset) this.destroyAsset(this.asset);
      this.asset = next;
      const entities = next.getEntities();
      this.scene.addEntities(entities);
      entities.forEach((entity) => entity.delete());
      next.releaseSourceData();
      if (!preserveCamera) this.reset();
      else this.requestRender();
      this.settleUntil = performance.now() + 1500;
    } catch (error) {
      this.loader.destroyAsset(next);
      throw error;
    }
  }

  capturePng(camera = {}) {
    const requested = {
      yaw: Number.isFinite(camera.yaw_degrees)
        ? (camera.yaw_degrees * Math.PI) / 180
        : RESET_CAMERA.yaw,
      pitch: Number.isFinite(camera.elevation_degrees)
        ? (Math.max(-89, Math.min(89, camera.elevation_degrees)) * Math.PI) / 180
        : RESET_CAMERA.pitch,
      distance: Number.isFinite(camera.distance)
        ? Math.max(1.4, Math.min(8, camera.distance))
        : RESET_CAMERA.distance,
    };
    return new Promise((resolve, reject) => {
      let attempts = 0;
      const capture = () => {
        const previous = {
          yaw: this.yaw,
          pitch: this.pitch,
          distance: this.distance,
          autoRotate: this.autoRotate,
        };
        try {
          if (this.stopped || document.hidden)
            throw Error('Open the viewer to capture a snapshot.');
          Object.assign(this, requested, { autoRotate: false });
          if (!this.render()) {
            if (++attempts > 30) throw Error('The renderer is not ready for a snapshot.');
            requestAnimationFrame(capture);
            return;
          }
          // Copy before WebGL clears its buffer, then restore the user's view.
          const copy = document.createElement('canvas');
          const scale = Math.min(1, 1024 / Math.max(this.canvas.width, this.canvas.height));
          copy.width = Math.max(1, Math.round(this.canvas.width * scale));
          copy.height = Math.max(1, Math.round(this.canvas.height * scale));
          copy.getContext('2d').drawImage(this.canvas, 0, 0, copy.width, copy.height);
          copy.toBlob(
            (blob) => (blob ? resolve(blob) : reject(Error('Could not encode the snapshot.'))),
            'image/png',
          );
        } catch (error) {
          reject(error);
        } finally {
          Object.assign(this, previous);
          this.lastFrame = performance.now();
          this.requestRender();
        }
      };
      requestAnimationFrame(capture);
    });
  }

  destroyAsset(asset) {
    const entities = asset.getEntities();
    this.scene.removeEntities(entities);
    entities.forEach((entity) => entity.delete());
    this.loader.destroyAsset(asset);
  }

  requestRender(continueFrames = false) {
    // Filament queues GPU uploads / shader compilation. Drain several frames after
    // a change; a single on-demand frame can otherwise show an empty viewport.
    if (!continueFrames)
      this.settleUntil = Math.max(this.settleUntil || 0, performance.now() + 250);
    if (this.frame || this.stopped || document.hidden) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      try {
        this.render();
      } catch (error) {
        this.stopped = true;
        fatal = true;
        fail(error);
      }
    });
  }

  render() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.view.setViewport([0, 0, width, height]);
    const now = performance.now();
    if (this.autoRotate) this.yaw += Math.min(now - (this.lastFrame || now), 50) * 0.00025;
    this.lastFrame = now;
    if (this.autoRotate && now - (this.lastStateSave || 0) > 1000) {
      this.lastStateSave = now;
      this.onViewChange?.(false);
    }
    const aspect = width / height;
    this.camera.setProjectionFov(
      45,
      aspect,
      0.05,
      100,
      aspect < 1 ? Filament.Camera$Fov.HORIZONTAL : Filament.Camera$Fov.VERTICAL,
    );
    this.camera.lookAt(
      [
        Math.sin(this.yaw) * Math.cos(this.pitch) * this.distance,
        Math.sin(this.pitch) * this.distance,
        Math.cos(this.yaw) * Math.cos(this.pitch) * this.distance,
      ],
      [0, 0, 0],
      [0, 1, 0],
    );
    const rendered = this.renderer.beginFrame(this.swapChain);
    if (rendered) {
      this.renderer.renderView(this.view);
      this.renderer.endFrame();
    }
    this.engine.execute();
    if (this.autoRotate || performance.now() < this.settleUntil) this.requestRender(true);
    return rendered;
  }
}
