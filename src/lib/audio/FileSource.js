export class FileSource {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.audioEl = null;
    this.sourceNode = null;
    this._sourceCreated = false;
  }

  async loadFile(file) {
    await this.engine.init();
    await this.engine.resume();
    this.stop();

    this.audioEl = new Audio();
    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.src = URL.createObjectURL(file);
    this.audioEl.preload = 'auto';

    await new Promise((resolve, reject) => {
      this.audioEl.addEventListener('canplay', resolve, { once: true });
      this.audioEl.addEventListener('error', reject, { once: true });
    });

    this.sourceNode = this.engine.ctx.createMediaElementSource(this.audioEl);
    this._sourceCreated = true;
    this.engine.connectSource(this.sourceNode, true);
  }

  play() {
    this.audioEl?.play();
  }

  pause() {
    this.audioEl?.pause();
  }

  get paused() {
    return this.audioEl?.paused ?? true;
  }

  get currentTime() {
    return this.audioEl?.currentTime ?? 0;
  }

  set currentTime(t) {
    if (this.audioEl) this.audioEl.currentTime = t;
  }

  get duration() {
    return this.audioEl?.duration ?? 0;
  }

  get element() {
    return this.audioEl;
  }

  stop() {
    if (this.audioEl) {
      this.audioEl.pause();
      if (!this._sourceCreated) {
        // Only revoke if we haven't created a media element source
        // (createMediaElementSource makes the element permanent)
      }
      this.audioEl = null;
    }
    this.engine.disconnectSource();
    this.sourceNode = null;
    this._sourceCreated = false;
  }
}
