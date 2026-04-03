export class CanvasRecorder {
  constructor(canvas, audioContext) {
    this.sourceCanvas = canvas;
    this.audioContext = audioContext;
    this.mediaRecorder = null;
    this.chunks = [];
    this.recording = false;
    this.startTime = 0;
    this.recordCanvas = null; // 16:9 canvas for recording
    this.animationId = null;
  }

  // Create a 16:9 offscreen canvas that mirrors the source canvas
  _create16x9Canvas() {
    const sourceW = this.sourceCanvas.width || 1920;
    const sourceH = this.sourceCanvas.height || 1080;

    // Target 16:9 at the closest resolution
    let w, h;
    if (sourceW / sourceH > 16 / 9) {
      // Source is wider than 16:9 — fit to width
      w = sourceW;
      h = Math.round(sourceW * 9 / 16);
    } else {
      // Source is taller — fit to height
      h = sourceH;
      w = Math.round(sourceH * 16 / 9);
    }

    // Round to even numbers (required by H.264)
    w = w % 2 === 0 ? w : w + 1;
    h = h % 2 === 0 ? h : h + 1;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  // Copy source canvas into 16:9 canvas each frame (letterboxed/pillarboxed)
  _mirrorFrame() {
    if (!this.recording) return;
    this.animationId = requestAnimationFrame(() => this._mirrorFrame());

    const ctx = this.recordCanvas.getContext('2d');
    const rw = this.recordCanvas.width;
    const rh = this.recordCanvas.height;
    const sw = this.sourceCanvas.width;
    const sh = this.sourceCanvas.height;

    // Black background (letterbox)
    ctx.fillStyle = '#0a0a0f';
    ctx.fillRect(0, 0, rw, rh);

    // Scale source to fit within 16:9 preserving aspect ratio
    const scale = Math.min(rw / sw, rh / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (rw - dw) / 2;
    const dy = (rh - dh) / 2;

    ctx.drawImage(this.sourceCanvas, dx, dy, dw, dh);
  }

  startWithAudioStream(audioStream) {
    if (this.recording) return;

    this.recordCanvas = this._create16x9Canvas();

    const canvasStream = this.recordCanvas.captureStream(60);

    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...(audioStream ? audioStream.getAudioTracks() : []),
    ]);

    const mimeType = this._getSupportedMimeType();
    if (!mimeType) {
      throw new Error('Video recording is not supported in this browser');
    }

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: 8_000_000, // Higher bitrate for good H.264 conversion
    });

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    this.mediaRecorder.start(1000);
    this.recording = true;
    this.startTime = Date.now();

    // Start mirroring frames
    this._mirrorFrame();
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || !this.recording) {
        resolve(null);
        return;
      }

      this.recording = false;
      if (this.animationId) {
        cancelAnimationFrame(this.animationId);
        this.animationId = null;
      }

      this.mediaRecorder.onstop = () => {
        const mimeType = this.mediaRecorder.mimeType;
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        this.recordCanvas = null;
        resolve(blob);
      };

      this.mediaRecorder.stop();
    });
  }

  get elapsed() {
    if (!this.recording) return 0;
    return (Date.now() - this.startTime) / 1000;
  }

  _getSupportedMimeType() {
    const types = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    for (const type of types) {
      if (MediaRecorder.isTypeSupported(type)) return type;
    }
    return null;
  }

  static isSupported() {
    return typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function';
  }
}
