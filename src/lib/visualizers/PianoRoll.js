import { frequencyToMidi, midiToFrequency, midiToNoteName, isBlackKey, getKeyLayout } from '../utils/noteMapping.js';

const PIANO_START = 36; // C2
const PIANO_END = 96;   // C7
const KEYBOARD_HEIGHT_RATIO = 0.18;
const NOTE_SPEED = 200; // pixels per second
const PARTICLE_COUNT = 12;

export class PianoRoll {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = audioEngine;
    this.animationId = null;
    this.running = false;

    // Piano layout
    const layout = getKeyLayout(PIANO_START, PIANO_END);
    this.keys = layout.keys;
    this.whiteKeyCount = layout.whiteKeyCount;

    // Active notes tracking
    this.activeNotes = new Map(); // midi -> { startTime, color }
    this.noteHistory = []; // { midi, startTime, endTime, color }
    this.particles = [];

    // --- Perceptual pitch detection state ---
    this.lastDetectedNotes = new Set();

    // Smoothed energy per MIDI note (persists across frames)
    this.noteEnergy = new Float32Array(128); // smoothed magnitude per MIDI note
    this.prevNoteEnergy = new Float32Array(128);

    // Note state machine per MIDI note
    // States: 'off' | 'onset' | 'sustain' | 'release'
    this.noteState = new Array(128).fill('off');
    this.noteOnsetTime = new Float64Array(128);
    this.noteReleaseTime = new Float64Array(128);

    // Tuning — these are the defaults, adjustable via setSensitivity()
    this.ENERGY_ATTACK = 0.7;
    this.ENERGY_DECAY = 0.78;
    this.ONSET_THRESHOLD = 75;
    this.RELEASE_THRESHOLD = 50;
    this.MIN_NOTE_MS = 55;
    this.RELEASE_HOLD_MS = 60;
    this.MAX_NOTES = 6;
    this.TONALITY_WINDOW = 4;
    this.ONSET_BOOST = 1.8;
    this.SHARPNESS_MIN = 12;
    this.SNR_MIN = 1.3;

    // Adaptive noise floor
    this.noiseFloor = new Float32Array(128);
    this.NOISE_ADAPT_RATE = 0.02;

    // User-adjustable sensitivity (0-100)
    this._ampSensitivity = 50;   // amplitude sensitivity
    this._freqSensitivity = 50;  // frequency/tonality strictness

    // Colors per octave
    this.noteColors = [
      '#ff2d55', '#ff6b35', '#ffcc00', '#4cd964',
      '#00f0ff', '#5ac8fa', '#7b2dff', '#ff00aa',
      '#ff6b6b', '#ffa07a', '#98fb98', '#87ceeb',
    ];
  }

  // amplitude: 0=least sensitive, 100=most sensitive
  setAmpSensitivity(val) {
    this._ampSensitivity = val;
    // Map 0-100 to threshold range: 0=threshold 160 (strict), 100=threshold 30 (loose)
    const t = val / 100;
    this.ONSET_THRESHOLD = 160 - t * 130;    // 160 → 30
    this.RELEASE_THRESHOLD = this.ONSET_THRESHOLD * 0.65;
    this.MAX_NOTES = Math.round(3 + t * 7);  // 3 → 10
    this.ENERGY_DECAY = 0.82 - t * 0.12;     // 0.82 → 0.70 (more sensitive = faster decay keeps it clean)
    this.NOISE_ADAPT_RATE = 0.04 - t * 0.03; // 0.04 → 0.01
  }

  // frequency: 0=strict (only sharpest peaks), 100=loose (allow broader peaks)
  setFreqSensitivity(val) {
    this._freqSensitivity = val;
    const t = val / 100;
    this.SHARPNESS_MIN = 25 - t * 20;  // 25 → 5
    this.SNR_MIN = 1.6 - t * 0.5;      // 1.6 → 1.1
    this.TONALITY_WINDOW = Math.round(6 - t * 3); // 6 → 3
  }

  get ampSensitivity() { return this._ampSensitivity; }
  get freqSensitivity() { return this._freqSensitivity; }

  start() {
    this.running = true;
    this.noteHistory = [];
    this.particles = [];
    this.activeNotes.clear();
    this.noteEnergy.fill(0);
    this.prevNoteEnergy.fill(0);
    this.noiseFloor.fill(0);
    this.noteState.fill('off');
    this.noteOnsetTime.fill(0);
    this.noteReleaseTime.fill(0);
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

  // Build a smoothed energy-per-MIDI-note map from raw FFT data
  // Uses adaptive noise floor and strict peak detection for live recordings
  _buildNoteEnergy() {
    const freqData = this.engine.getFrequencyData();
    if (!freqData || freqData.length === 0) return;

    const sampleRate = this.engine.sampleRate;
    const binCount = freqData.length;
    const binHz = sampleRate / (binCount * 2);

    // Save previous frame
    this.prevNoteEnergy.set(this.noteEnergy);

    // Decay all note energies
    for (let n = 0; n < 128; n++) {
      this.noteEnergy[n] *= this.ENERGY_DECAY;
    }

    // Compute overall spectral energy to gauge how "busy" the signal is
    let totalEnergy = 0;
    for (let i = 0; i < binCount; i++) totalEnergy += freqData[i];
    const avgBinEnergy = totalEnergy / binCount;

    // Dynamic noise floor: in a busy mix, raise the bar
    const dynamicFloor = Math.max(60, avgBinEnergy * 1.2);

    // Build raw energy per MIDI note from FFT bins
    const rawEnergy = new Float32Array(128);
    const rawSharpness = new Float32Array(128);

    for (let i = 2; i < binCount - 2; i++) {
      const val = freqData[i];
      if (val < dynamicFloor) continue;

      // Must be a strict local peak
      if (val <= freqData[i - 1] || val <= freqData[i + 1]) continue;
      if (val <= freqData[i - 2] || val <= freqData[i + 2]) continue;

      const freq = i * binHz;
      const midi = frequencyToMidi(freq);
      if (midi < PIANO_START || midi > PIANO_END) continue;

      // Measure tonality: compare peak to surrounding energy
      // A real note peak stands well above its neighbors
      const w = this.TONALITY_WINDOW;
      let surroundSum = 0;
      let surroundCount = 0;
      for (let j = -w; j <= w; j++) {
        if (j === 0) continue;
        const idx = Math.max(0, Math.min(binCount - 1, i + j));
        surroundSum += freqData[idx];
        surroundCount++;
      }
      const surroundAvg = surroundSum / surroundCount;
      const sharpness = val - surroundAvg;

      // Peak must stand above surroundings (controlled by freq sensitivity slider)
      if (sharpness < this.SHARPNESS_MIN) continue;

      // Signal-to-local-noise ratio (controlled by freq sensitivity slider)
      const snr = val / Math.max(surroundAvg, 1);
      if (snr < this.SNR_MIN) continue;

      const weighted = val * (sharpness / 150);

      if (weighted > rawEnergy[midi]) {
        rawEnergy[midi] = weighted;
        rawSharpness[midi] = sharpness;
      }
    }

    // Update adaptive noise floor per note
    for (let n = PIANO_START; n <= PIANO_END; n++) {
      if (rawEnergy[n] > 0) {
        // Slowly track the minimum energy seen for each note
        this.noiseFloor[n] += (rawEnergy[n] - this.noiseFloor[n]) * this.NOISE_ADAPT_RATE;
      } else {
        this.noiseFloor[n] *= 0.99; // slowly decay noise floor when silent
      }
    }

    // Apply to smoothed energy — only if above the adaptive noise floor
    for (let n = PIANO_START; n <= PIANO_END; n++) {
      const raw = rawEnergy[n];
      if (raw <= 0) continue;

      // Must be significantly above the noise floor for this note
      if (raw < this.noiseFloor[n] * 1.5) continue;

      const current = this.noteEnergy[n];
      if (raw > current) {
        const rise = raw - current;
        this.noteEnergy[n] = current + rise * this.ENERGY_ATTACK * this.ONSET_BOOST;
      }
    }
  }

  _updateNotes(now) {
    this._buildNoteEnergy();

    // Collect candidate notes above onset threshold
    const candidates = [];
    for (let midi = PIANO_START; midi <= PIANO_END; midi++) {
      const energy = this.noteEnergy[midi];
      const state = this.noteState[midi];

      if (state === 'off' || state === 'release') {
        if (energy >= this.ONSET_THRESHOLD) {
          candidates.push({ midi, energy });
        }
      } else {
        // Already sounding — keep it if above release threshold
        if (energy >= this.RELEASE_THRESHOLD) {
          candidates.push({ midi, energy });
        }
      }
    }

    // Sort by energy, take strongest notes
    candidates.sort((a, b) => b.energy - a.energy);

    // Filter harmonics: if a candidate's frequency is ~Nx of a stronger one, skip
    const confirmed = [];
    for (const cand of candidates) {
      const candFreq = midiToFrequency(cand.midi);
      let isHarmonic = false;
      for (const fund of confirmed) {
        const fundFreq = midiToFrequency(fund.midi);
        const ratio = candFreq / fundFreq;
        for (let h = 2; h <= 6; h++) {
          if (Math.abs(ratio - h) < 0.08) {
            isHarmonic = true;
            break;
          }
        }
        if (isHarmonic) break;
      }
      if (!isHarmonic) {
        confirmed.push(cand);
      }
      if (confirmed.length >= this.MAX_NOTES) break;
    }

    // Only keep notes that are strong relative to the loudest — tighter ratio for live audio
    const maxEnergy = confirmed[0]?.energy || 0;
    const confirmedSet = new Set(
      confirmed.filter(c => c.energy >= maxEnergy * 0.35).map(c => c.midi)
    );

    // Update note state machine for every MIDI note
    for (let midi = PIANO_START; midi <= PIANO_END; midi++) {
      const wasActive = this.noteState[midi] === 'sustain' || this.noteState[midi] === 'onset';
      const isConfirmed = confirmedSet.has(midi);

      switch (this.noteState[midi]) {
        case 'off':
          if (isConfirmed) {
            this.noteState[midi] = 'onset';
            this.noteOnsetTime[midi] = now;
            if (!this.activeNotes.has(midi)) {
              const color = this._getNoteColor(midi);
              this.activeNotes.set(midi, { startTime: now, color });
              this._spawnParticles(midi, color);
              // debug: console.log(`[PianoRoll] ON: ${midiToNoteName(midi)} (${midi}) energy=${this.noteEnergy[midi].toFixed(1)}`);
            }
          }
          break;

        case 'onset':
          if (isConfirmed) {
            this.noteState[midi] = 'sustain';
          } else {
            // Brief onset that disappeared — hold for MIN_NOTE_MS
            if (now - this.noteOnsetTime[midi] > this.MIN_NOTE_MS) {
              this.noteState[midi] = 'release';
              this.noteReleaseTime[midi] = now;
            }
          }
          break;

        case 'sustain':
          if (!isConfirmed) {
            // Don't release immediately — check minimum duration
            if (now - this.noteOnsetTime[midi] > this.MIN_NOTE_MS) {
              this.noteState[midi] = 'release';
              this.noteReleaseTime[midi] = now;
            }
            // else: hold in sustain until MIN_NOTE_MS passes
          }
          break;

        case 'release':
          if (isConfirmed) {
            // Re-detected — go back to sustain (legato / re-attack)
            this.noteState[midi] = 'sustain';
          } else if (now - this.noteReleaseTime[midi] > this.RELEASE_HOLD_MS) {
            // Release hold expired — note is truly off
            this.noteState[midi] = 'off';
            const note = this.activeNotes.get(midi);
            if (note) {
              this.noteHistory.push({
                midi,
                startTime: note.startTime,
                endTime: now,
                color: note.color,
              });
              this.activeNotes.delete(midi);
            }
          }
          break;
      }
    }

    // Prune old history (keep last 10 seconds)
    const cutoff = now - 10000;
    this.noteHistory = this.noteHistory.filter(n => n.endTime > cutoff);

    // Build set for keyboard highlighting (onset + sustain only, not release)
    this.lastDetectedNotes = new Set();
    for (let midi = PIANO_START; midi <= PIANO_END; midi++) {
      if (this.noteState[midi] === 'onset' || this.noteState[midi] === 'sustain') {
        this.lastDetectedNotes.add(midi);
      }
    }
  }

  _getNoteColor(midi) {
    return this.noteColors[midi % 12];
  }

  _getKeyX(midi) {
    // Find the x position for a given MIDI note on the keyboard
    const key = this.keys.find(k => k.midi === midi);
    if (!key) return -1;

    const keyboardWidth = this.displayWidth;
    const whiteKeyWidth = keyboardWidth / this.whiteKeyCount;

    if (!key.isBlack) {
      return key.whiteIndex * whiteKeyWidth + whiteKeyWidth / 2;
    } else {
      // Black key position: between the two surrounding white keys
      const idx = this.keys.indexOf(key);
      const prevWhite = this.keys.slice(0, idx).reverse().find(k => !k.isBlack);
      if (prevWhite) {
        return (prevWhite.whiteIndex + 1) * whiteKeyWidth;
      }
      return -1;
    }
  }

  _getKeyWidth(midi) {
    const keyboardWidth = this.displayWidth;
    const whiteKeyWidth = keyboardWidth / this.whiteKeyCount;
    return isBlackKey(midi) ? whiteKeyWidth * 0.6 : whiteKeyWidth;
  }

  _spawnParticles(midi, color) {
    const x = this._getKeyX(midi);
    if (x < 0) return;

    const kbTop = this.displayHeight * (1 - KEYBOARD_HEIGHT_RATIO);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: kbTop,
        vx: (Math.random() - 0.5) * 3,
        vy: -Math.random() * 4 - 2,
        alpha: 1,
        size: Math.random() * 4 + 2,
        color,
      });
    }
  }

  _updateParticles() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05; // slight gravity
      p.alpha -= 0.02;
      p.size *= 0.98;
      if (p.alpha <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  _render() {
    if (!this.running) return;
    this.animationId = requestAnimationFrame(() => this._render());

    const now = performance.now();
    const { ctx, displayWidth: w, displayHeight: h } = this;

    this._updateNotes(now);
    this._updateParticles();

    // Clear
    ctx.fillStyle = '#0a0a0f';
    ctx.fillRect(0, 0, w, h);

    const kbHeight = h * KEYBOARD_HEIGHT_RATIO;
    const kbTop = h - kbHeight;
    const rollHeight = kbTop;

    // Draw falling notes
    this._drawFallingNotes(ctx, w, rollHeight, kbTop, now);

    // Draw particles (above keyboard)
    this._drawParticles(ctx);

    // Draw keyboard
    this._drawKeyboard(ctx, w, kbTop, kbHeight);
  }

  _drawFallingNotes(ctx, w, rollHeight, kbTop, now) {
    const allNotes = [
      ...this.noteHistory.map(n => ({ ...n, active: false })),
      ...[...this.activeNotes.entries()].map(([midi, n]) => ({
        midi, startTime: n.startTime, endTime: now, color: n.color, active: true,
      })),
    ];

    for (const note of allNotes) {
      const x = this._getKeyX(note.midi);
      if (x < 0) continue;

      const noteWidth = this._getKeyWidth(note.midi) * 0.8;
      const startY = kbTop - ((now - note.startTime) / 1000) * NOTE_SPEED;
      const endY = kbTop - ((now - note.endTime) / 1000) * NOTE_SPEED;

      // Only draw if visible
      if (startY > rollHeight && endY > rollHeight) continue;
      if (endY < 0 && startY < 0) continue;

      const drawStartY = Math.max(0, Math.min(endY, kbTop));
      const drawEndY = Math.min(kbTop, Math.max(startY, 0));
      const barHeight = Math.max(4, drawEndY - drawStartY);

      // Glow
      ctx.shadowColor = note.color;
      ctx.shadowBlur = note.active ? 15 : 6;

      // Note bar
      ctx.fillStyle = note.color;
      const radius = Math.min(noteWidth / 2, 4);
      this._roundRect(ctx, x - noteWidth / 2, drawStartY, noteWidth, barHeight, radius);

      ctx.shadowBlur = 0;
    }
  }

  _drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  _drawKeyboard(ctx, w, kbTop, kbHeight) {
    const whiteKeyWidth = w / this.whiteKeyCount;
    const blackKeyHeight = kbHeight * 0.6;

    // Draw white keys
    for (const key of this.keys) {
      if (key.isBlack) continue;
      const x = key.whiteIndex * whiteKeyWidth;
      const active = this.lastDetectedNotes.has(key.midi);

      ctx.fillStyle = active ? '#1a1a3e' : '#1a1a2e';
      ctx.strokeStyle = '#2a2a3e';
      ctx.lineWidth = 1;
      ctx.fillRect(x, kbTop, whiteKeyWidth - 1, kbHeight);
      ctx.strokeRect(x, kbTop, whiteKeyWidth - 1, kbHeight);

      if (active) {
        const color = this._getNoteColor(key.midi);
        ctx.shadowColor = color;
        ctx.shadowBlur = 20;
        ctx.fillStyle = color + '33';
        ctx.fillRect(x, kbTop, whiteKeyWidth - 1, kbHeight);
        ctx.shadowBlur = 0;

        // Bright top edge
        ctx.fillStyle = color;
        ctx.fillRect(x, kbTop, whiteKeyWidth - 1, 3);
      }
    }

    // Draw black keys
    for (const key of this.keys) {
      if (!key.isBlack) continue;
      const idx = this.keys.indexOf(key);
      const prevWhite = this.keys.slice(0, idx).reverse().find(k => !k.isBlack);
      if (!prevWhite) continue;

      const x = (prevWhite.whiteIndex + 1) * whiteKeyWidth - (whiteKeyWidth * 0.3);
      const bkWidth = whiteKeyWidth * 0.6;
      const active = this.lastDetectedNotes.has(key.midi);

      ctx.fillStyle = active ? '#0a0a1e' : '#0a0a12';
      ctx.fillRect(x, kbTop, bkWidth, blackKeyHeight);

      if (active) {
        const color = this._getNoteColor(key.midi);
        ctx.shadowColor = color;
        ctx.shadowBlur = 15;
        ctx.fillStyle = color + '44';
        ctx.fillRect(x, kbTop, bkWidth, blackKeyHeight);
        ctx.shadowBlur = 0;

        ctx.fillStyle = color;
        ctx.fillRect(x, kbTop, bkWidth, 3);
      }
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.fill();
  }

  destroy() {
    this.stop();
    this.noteHistory = [];
    this.particles = [];
    this.activeNotes.clear();
  }
}
