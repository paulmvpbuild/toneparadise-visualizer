import { COLORS } from '../utils/constants.js';

export class SpectrumBars {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = audioEngine;
    this.barHeights = []; // Smoothed bar heights for decay effect
    this.animationId = null;
    this.running = false;
  }

  start() {
    this.running = true;
    this._render();
  }

  stop() {
    this.running = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.scale(dpr, dpr);
    this.displayWidth = rect.width;
    this.displayHeight = rect.height;
  }

  _render() {
    if (!this.running) return;
    this.animationId = requestAnimationFrame(() => this._render());

    const frequencyData = this.engine.getFrequencyData();
    if (!frequencyData || frequencyData.length === 0) return;

    const { ctx, displayWidth: w, displayHeight: h } = this;

    // Clear
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, w, h);

    // Group frequency bins logarithmically into visual bars
    const barCount = Math.min(128, Math.floor(w / 4));
    const bars = this._groupBins(frequencyData, barCount);

    // Initialize smoothed heights
    if (this.barHeights.length !== barCount) {
      this.barHeights = new Array(barCount).fill(0);
    }

    const barWidth = (w / barCount) * 0.8;
    const gap = (w / barCount) * 0.2;

    for (let i = 0; i < barCount; i++) {
      const normalized = bars[i] / 255;
      const targetHeight = normalized * h * 0.9;

      // Smooth decay
      this.barHeights[i] = Math.max(targetHeight, this.barHeights[i] * 0.92);
      const barHeight = this.barHeights[i];

      const x = i * (barWidth + gap);
      const y = h - barHeight;

      // Color gradient based on height
      const ratio = barHeight / (h * 0.9);
      const color = this._getBarColor(ratio);

      ctx.fillStyle = color;

      // Rounded top
      const radius = Math.min(barWidth / 2, 3);
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x, y + radius);
      ctx.quadraticCurveTo(x, y, x + radius, y);
      ctx.lineTo(x + barWidth - radius, y);
      ctx.quadraticCurveTo(x + barWidth, y, x + barWidth, y + radius);
      ctx.lineTo(x + barWidth, h);
      ctx.fill();

      // Glow effect for tall bars
      if (ratio > 0.5) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 8 * ratio;
        ctx.fillRect(x, y, barWidth, 2);
        ctx.shadowBlur = 0;
      }
    }
  }

  _groupBins(data, barCount) {
    const bars = new Float32Array(barCount);
    const binCount = data.length;

    // Logarithmic grouping: more bins for lower frequencies
    for (let i = 0; i < barCount; i++) {
      const startRatio = Math.pow(i / barCount, 2);
      const endRatio = Math.pow((i + 1) / barCount, 2);
      const start = Math.floor(startRatio * binCount);
      const end = Math.max(start + 1, Math.floor(endRatio * binCount));

      let sum = 0;
      let count = 0;
      for (let j = start; j < end && j < binCount; j++) {
        sum += data[j];
        count++;
      }
      bars[i] = count > 0 ? sum / count : 0;
    }
    return bars;
  }

  _getBarColor(ratio) {
    if (ratio < 0.33) {
      return this._lerpColor('#00ff88', '#ffff00', ratio / 0.33);
    } else if (ratio < 0.66) {
      return this._lerpColor('#ffff00', '#ff6622', (ratio - 0.33) / 0.33);
    } else {
      return this._lerpColor('#ff6622', '#ff2244', (ratio - 0.66) / 0.34);
    }
  }

  _lerpColor(a, b, t) {
    const ar = parseInt(a.slice(1, 3), 16);
    const ag = parseInt(a.slice(3, 5), 16);
    const ab = parseInt(a.slice(5, 7), 16);
    const br = parseInt(b.slice(1, 3), 16);
    const bg = parseInt(b.slice(3, 5), 16);
    const bb = parseInt(b.slice(5, 7), 16);
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const bl = Math.round(ab + (bb - ab) * t);
    return `rgb(${r},${g},${bl})`;
  }

  destroy() {
    this.stop();
  }
}
