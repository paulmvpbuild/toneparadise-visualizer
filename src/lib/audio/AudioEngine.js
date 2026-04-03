import { FFT_SIZE, SMOOTHING } from '../utils/constants.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.gainNode = null;
    this.sourceNode = null;
    this.frequencyData = null;
    this.timeDomainData = null;
    this._initialized = false;
  }

  async init() {
    if (this._initialized) return;

    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = FFT_SIZE;
    this.analyser.smoothingTimeConstant = SMOOTHING;

    this.gainNode = this.ctx.createGain();
    this.gainNode.connect(this.analyser);

    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeDomainData = new Uint8Array(this.analyser.fftSize);

    this._initialized = true;
  }

  async resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  connectSource(sourceNode, playthrough = true) {
    this.disconnectSource();
    this.sourceNode = sourceNode;

    // Disconnect analyser from destination first
    try { this.analyser.disconnect(this.ctx.destination); } catch (e) {}

    if (playthrough) {
      // Source -> gain -> analyser -> destination (user hears audio)
      this.sourceNode.connect(this.gainNode);
      this.analyser.connect(this.ctx.destination);
    } else {
      // Source -> analyser only (no playback, avoids mic feedback)
      this.sourceNode.connect(this.analyser);
    }
  }

  disconnectSource() {
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch (e) {
        // Already disconnected
      }
      this.sourceNode = null;
    }
  }

  getFrequencyData() {
    if (!this.analyser) return this.frequencyData;
    this.analyser.getByteFrequencyData(this.frequencyData);
    return this.frequencyData;
  }

  getTimeDomainData() {
    if (!this.analyser) return this.timeDomainData;
    this.analyser.getByteTimeDomainData(this.timeDomainData);
    return this.timeDomainData;
  }

  get sampleRate() {
    return this.ctx?.sampleRate || 44100;
  }

  get frequencyBinCount() {
    return this.analyser?.frequencyBinCount || 0;
  }

  destroy() {
    this.disconnectSource();
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
    this._initialized = false;
  }
}
