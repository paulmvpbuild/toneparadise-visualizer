import { SpectrumBars } from './SpectrumBars.js';
import { Waveform } from './Waveform.js';
import { AmbienceWash } from './AmbienceWash.js';
import { MilkdropViz } from './MilkdropViz.js';
import { PianoRoll } from './PianoRoll.js';
import { SmokeFlow } from './SmokeFlow.js';
import { SamanthaOS } from './SamanthaOS.js';

const VISUALIZER_MAP = {
  spectrum: SpectrumBars,
  waveform: Waveform,
  ambience: AmbienceWash,
  milkdrop: MilkdropViz,
  pianoroll: PianoRoll,
  smoke: SmokeFlow,
  samantha: SamanthaOS,
};

export class VisualizerManager {
  constructor(container, audioEngine) {
    this.container = container;
    this.engine = audioEngine;
    this.currentViz = null;
    this.currentCanvas = null;
    this.currentType = null;

    // Listen for resize
    this.container.addEventListener('containerresize', () => this._handleResize());
  }

  async switch(type) {
    if (type === this.currentType && this.currentViz) return;

    this.destroy();

    const VizClass = VISUALIZER_MAP[type];
    if (!VizClass) {
      console.warn('Unknown visualizer type:', type);
      return;
    }

    // Create a fresh canvas for each visualizer
    this.currentCanvas = document.createElement('canvas');
    this.container.appendChild(this.currentCanvas);

    this.currentViz = new VizClass(this.currentCanvas, this.engine);
    this.currentType = type;

    // Resize first, then start (start may be async for Milkdrop)
    this._handleResize();
    await this.currentViz.start();
  }

  _handleResize() {
    if (this.currentViz?.resize) {
      this.currentViz.resize();
    }
  }

  destroy() {
    if (this.currentViz) {
      this.currentViz.destroy();
      this.currentViz = null;
    }
    if (this.currentCanvas) {
      this.currentCanvas.remove();
      this.currentCanvas = null;
    }
    this.currentType = null;
  }

  get active() {
    return this.currentViz !== null;
  }

  get canvas() {
    return this.currentCanvas;
  }
}
