export class SamanthaOS {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = audioEngine;
    this.animationId = null;
    this.running = false;
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothHigh = 0;
    this.smoothEnergy = 0;
    this.time = 0;
    this.phase = 0;
    this.phaseSpeed = 0;
    this.prevBass = 0;
    this.beatCooldown = 0;
    this.smoothAmplitude = 0;
  }

  start() {
    this.running = true;
    this.time = 0;
    this.phase = 0;
    this.phaseSpeed = 1.0;
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothHigh = 0;
    this.smoothEnergy = 0;
    this.prevBass = 0;
    this.beatCooldown = 0;
    this.smoothAmplitude = 0;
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

  _getAudio() {
    const freq = this.engine.getFrequencyData();
    if (!freq || !freq.length) return;
    const n = freq.length, t = Math.floor(n / 3);
    let b = 0, m = 0, h = 0;
    for (let i = 0; i < t; i++) b += freq[i];
    for (let i = t; i < t * 2; i++) m += freq[i];
    for (let i = t * 2; i < n; i++) h += freq[i];
    b /= t * 255; m /= t * 255; h /= (n - t * 2) * 255;
    const s = 0.12;
    this.smoothBass += (b - this.smoothBass) * s;
    this.smoothMid += (m - this.smoothMid) * s;
    this.smoothHigh += (h - this.smoothHigh) * s;
    this.smoothEnergy = (this.smoothBass + this.smoothMid + this.smoothHigh) / 3;

    // Note detection — responds to any energy rise across all bands, not just bass beats
    // Shorter cooldown = more responsive
    if (this.beatCooldown > 0) {
      this.beatCooldown--;
    } else {
      const totalRise = (b - this.prevBass) + (m - (this.smoothMid || 0)) * 0.5 + (h - (this.smoothHigh || 0)) * 0.3;
      if (totalRise > 0.015) {
        this.phaseSpeed += 5.0 + totalRise * 40.0;
        this.beatCooldown = 3; // short cooldown — reacts to individual notes
      }
    }
    this.prevBass = b;
  }

  _render() {
    if (!this.running) return;
    this.animationId = requestAnimationFrame(() => this._render());
    this._getAudio();

    const dt = 0.016;
    this.time += dt;

    const { ctx, displayWidth: w, displayHeight: h } = this;
    const cx = w / 2;
    const cy = h / 2;
    const energy = this.smoothEnergy;
    const bass = this.smoothBass;
    const mid = this.smoothMid;
    const high = this.smoothHigh;

    // Phase rotation: 5x-30x faster, scales with music intensity
    // Silence: ~5x original. Loud: ~30x original.
    const baseSpeed = 5.0 + energy * 25.0;
    this.phaseSpeed += (baseSpeed - this.phaseSpeed) * 0.06;
    this.phase += this.phaseSpeed * dt;

    // === Background ===
    ctx.fillStyle = '#B15133';
    ctx.fillRect(0, 0, w, h);

    // === Ribbon parameters ===
    const ribbonLength = w * 0.65;
    // Amplitude tracks sound — quiet = gentle shallow wave, loud = tall dramatic wave
    // 2-7x taller: quiet = ~6% of screen, loud = ~42% of screen
    // Fast smoothing (0.25) = responsive to the split second
    const activity = this.smoothActivity || energy;
    const targetAmp = Math.min(w, h) * (0.06 + activity * 0.18 + energy * 0.18);
    this.smoothAmplitude += (targetAmp - this.smoothAmplitude) * 0.25;
    const amplitude = this.smoothAmplitude;
    const ribbonThickness = Math.min(w, h) * (0.03 + energy * 0.015);
    const waves = 1.5; // number of full sine cycles visible
    const startX = cx - ribbonLength / 2;
    const steps = 400;

    // === Build ribbon segments for 2 interlocking strands ===
    // Strand 2 is offset by PI so they wrap around each other

    const segments = [];
    const strands = 2;

    for (let s = 0; s < strands; s++) {
      const strandPhaseOffset = s * Math.PI; // 180° apart = interlocking

      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;

        const x0 = startX + t0 * ribbonLength;
        const x1 = startX + t1 * ribbonLength;

        const theta0 = t0 * Math.PI * 2 * waves + this.phase + strandPhaseOffset;
        const theta1 = t1 * Math.PI * 2 * waves + this.phase + strandPhaseOffset;

        const y0 = cy + Math.sin(theta0) * amplitude;
        const y1 = cy + Math.sin(theta1) * amplitude;

        const z0 = Math.cos(theta0);
        const z1 = Math.cos(theta1);
        const zAvg = (z0 + z1) / 2;

        const thick0 = ribbonThickness * (0.3 + 0.7 * Math.abs(z0));
        const thick1 = ribbonThickness * (0.3 + 0.7 * Math.abs(z1));

        const taper0 = Math.sin(t0 * Math.PI);
        const taper1 = Math.sin(t1 * Math.PI);
        const w0 = thick0 * taper0;
        const w1 = thick1 * taper1;

        segments.push({
          x0, y0, x1, y1,
          w0, w1,
          z: zAvg,
          z0, z1,
          t: t0,
          strand: s,
        });
      }
    }

    // Sort by z — draw far segments first (painter's algorithm)
    segments.sort((a, b) => a.z - b.z);

    // === Draw ribbon segments ===
    for (const seg of segments) {
      if (seg.w0 < 0.5 && seg.w1 < 0.5) continue; // skip invisible tapered ends

      const depthFactor = (seg.z + 1) / 2; // 0 = far back, 1 = front

      // Color: warm cream tones, each strand subtly different
      // Strand 0: warm cream. Strand 1: slightly rosier/pinker
      const bright = depthFactor;
      const isSecond = seg.strand === 1;
      const r = Math.floor(180 + bright * 75);
      const g = Math.floor((isSecond ? 145 : 155) + bright * (isSecond ? 75 : 85));
      const b2 = Math.floor((isSecond ? 135 : 130) + bright * (isSecond ? 70 : 85));
      const alpha = 0.4 + bright * 0.6;

      // Draw as a filled quad (trapezoid between two ribbon edges)
      // Top edge = y - halfWidth, bottom edge = y + halfWidth
      const hw0 = seg.w0 / 2;
      const hw1 = seg.w1 / 2;

      ctx.fillStyle = `rgba(${r}, ${g}, ${b2}, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(seg.x0, seg.y0 - hw0);
      ctx.lineTo(seg.x1, seg.y1 - hw1);
      ctx.lineTo(seg.x1, seg.y1 + hw1);
      ctx.lineTo(seg.x0, seg.y0 + hw0);
      ctx.closePath();
      ctx.fill();

      // Highlight stripe on the top edge (3D shading — light from above)
      if (depthFactor > 0.3) {
        const highlightAlpha = (depthFactor - 0.3) * 0.5;
        const hlWidth = Math.max(1, (hw0 + hw1) * 0.3);
        ctx.fillStyle = `rgba(255, 248, 240, ${highlightAlpha})`;
        ctx.beginPath();
        ctx.moveTo(seg.x0, seg.y0 - hw0);
        ctx.lineTo(seg.x1, seg.y1 - hw1);
        ctx.lineTo(seg.x1, seg.y1 - hw1 + hlWidth);
        ctx.lineTo(seg.x0, seg.y0 - hw0 + hlWidth);
        ctx.closePath();
        ctx.fill();
      }

      // Subtle shadow on the bottom edge
      if (depthFactor > 0.2) {
        const shadowAlpha = depthFactor * 0.15;
        const shWidth = Math.max(1, (hw0 + hw1) * 0.2);
        ctx.fillStyle = `rgba(100, 50, 30, ${shadowAlpha})`;
        ctx.beginPath();
        ctx.moveTo(seg.x0, seg.y0 + hw0 - shWidth);
        ctx.lineTo(seg.x1, seg.y1 + hw1 - shWidth);
        ctx.lineTo(seg.x1, seg.y1 + hw1);
        ctx.lineTo(seg.x0, seg.y0 + hw0);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  destroy() {
    this.stop();
  }
}
