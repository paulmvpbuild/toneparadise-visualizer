export class MilkdropViz {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.engine = audioEngine;
    this.visualizer = null;
    this.animationId = null;
    this.running = false;
    this.presets = {};
    this.presetKeys = [];
    this.currentPresetIndex = 0;
    this.presetCycleInterval = null;
  }

  async init() {
    // Set canvas size BEFORE creating the visualizer
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(Math.floor(rect.width), 100);
    const h = Math.max(Math.floor(rect.height), 100);
    this.canvas.width = w;
    this.canvas.height = h;

    const [butterchurnModule, presetsModule] = await Promise.all([
      import('butterchurn'),
      import('butterchurn-presets'),
    ]);

    // Resolve the actual butterchurn class from CJS/UMD wrapping
    // Vite wraps CJS as { default: { default: ActualClass } } or similar
    let butterchurn = butterchurnModule.default || butterchurnModule;
    // If .default is another module/object without createVisualizer, go one deeper
    if (butterchurn && !butterchurn.createVisualizer && butterchurn.default) {
      butterchurn = butterchurn.default;
    }

    // Presets: exported as a class with getPresets() method
    let presetObj = presetsModule.default || presetsModule;
    // If it's a class/function, try getPresets() or instantiate
    if (typeof presetObj === 'function') {
      if (typeof presetObj.getPresets === 'function') {
        presetObj = presetObj.getPresets();
      } else {
        const instance = new presetObj();
        presetObj = instance.getPresets ? instance.getPresets() : instance;
      }
    }
    // One more unwrap if needed
    if (presetObj && presetObj.default && typeof presetObj.default !== 'string') {
      presetObj = presetObj.default;
    }

    this.presets = presetObj || {};
    this.presetKeys = Object.keys(this.presets);

    console.log('[Milkdrop] createVisualizer:', typeof butterchurn?.createVisualizer);
    console.log('[Milkdrop] preset count:', this.presetKeys.length);
    console.log('[Milkdrop] canvas:', w, 'x', h);

    if (this.presetKeys.length === 0) {
      console.error('[Milkdrop] No presets loaded!');
      return;
    }

    if (typeof butterchurn?.createVisualizer !== 'function') {
      console.error('[Milkdrop] createVisualizer not found. Keys:', Object.keys(butterchurn || {}));
      return;
    }

    try {
      this.visualizer = butterchurn.createVisualizer(
        this.engine.ctx,
        this.canvas,
        { width: w, height: h }
      );

      this.visualizer.connectAudio(this.engine.analyser);

      this.currentPresetIndex = Math.floor(Math.random() * this.presetKeys.length);
      this._loadCurrentPreset();
      console.log('[Milkdrop] Ready! Preset:', this.presetKeys[this.currentPresetIndex]);
    } catch (e) {
      console.error('[Milkdrop] init error:', e);
    }
  }

  _loadCurrentPreset() {
    if (!this.visualizer || this.presetKeys.length === 0) return;
    const key = this.presetKeys[this.currentPresetIndex];
    this.visualizer.loadPreset(this.presets[key], 2.0);
  }

  nextPreset() {
    this.currentPresetIndex = (this.currentPresetIndex + 1) % this.presetKeys.length;
    this._loadCurrentPreset();
  }

  get currentPresetName() {
    return this.presetKeys[this.currentPresetIndex] || '';
  }

  async start() {
    this.running = true;
    await this.init();

    if (!this.running) return;

    this.presetCycleInterval = setInterval(() => {
      this.currentPresetIndex = Math.floor(Math.random() * this.presetKeys.length);
      this._loadCurrentPreset();
    }, 20000);

    this._render();
  }

  stop() {
    this.running = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    if (this.presetCycleInterval) {
      clearInterval(this.presetCycleInterval);
      this.presetCycleInterval = null;
    }
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(Math.floor(rect.width), 1);
    const h = Math.max(Math.floor(rect.height), 1);
    this.canvas.width = w;
    this.canvas.height = h;
    if (this.visualizer) {
      this.visualizer.setRendererSize(w, h);
    }
  }

  _render() {
    if (!this.running) return;
    this.animationId = requestAnimationFrame(() => this._render());

    if (this.visualizer) {
      this.visualizer.render();
    }
  }

  destroy() {
    this.stop();
    this.visualizer = null;
  }
}
