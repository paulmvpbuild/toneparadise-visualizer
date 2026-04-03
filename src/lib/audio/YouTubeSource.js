export class YouTubeSource {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.audioEl = null;
    this.sourceNode = null;
    this._sourceCreated = false;
  }

  async loadUrl(youtubeUrl) {
    await this.engine.init();
    await this.engine.resume();
    this.stop();

    const videoId = this._extractVideoId(youtubeUrl);
    if (!videoId) {
      throw new Error('Invalid YouTube URL');
    }

    // Point audio element directly at our proxy stream endpoint
    // The proxy pipes YouTube audio through itself, avoiding CORS
    const proxyUrl = this._getProxyUrl();
    const streamUrl = `${proxyUrl}/stream?v=${videoId}`;

    this.audioEl = new Audio();
    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.src = streamUrl;
    this.audioEl.preload = 'auto';

    await new Promise((resolve, reject) => {
      this.audioEl.addEventListener('canplay', resolve, { once: true });
      this.audioEl.addEventListener('error', () => reject(new Error('Could not load audio stream. Is the proxy server running?')), { once: true });
    });

    this.sourceNode = this.engine.ctx.createMediaElementSource(this.audioEl);
    this._sourceCreated = true;
    this.engine.connectSource(this.sourceNode, true);
  }

  _extractVideoId(url) {
    try {
      const u = new URL(url);
      if (u.hostname.includes('youtube.com') && u.searchParams.has('v')) {
        return u.searchParams.get('v');
      }
      if (u.hostname === 'youtu.be') {
        return u.pathname.slice(1);
      }
      if (u.pathname.startsWith('/embed/')) {
        return u.pathname.split('/')[2];
      }
      return null;
    } catch {
      return null;
    }
  }

  _getProxyUrl() {
    return import.meta.env.VITE_PROXY_URL || 'http://localhost:3001';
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
      this.audioEl.src = '';
      this.audioEl = null;
    }
    this.engine.disconnectSource();
    this.sourceNode = null;
    this._sourceCreated = false;
  }
}
