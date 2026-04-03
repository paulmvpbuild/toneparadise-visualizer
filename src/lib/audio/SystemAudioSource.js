export class SystemAudioSource {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.stream = null;
    this.sourceNode = null;
    this.gainNode = null;
  }

  async start() {
    await this.engine.init();
    await this.engine.resume();

    // Use microphone to capture system audio playing through speakers
    // Optimized for picking up computer playback, not voice
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true, // Let browser boost quiet signals
        channelCount: 1,
      },
    });

    this.sourceNode = this.engine.ctx.createMediaStreamSource(this.stream);

    // High gain to pick up speaker output through the mic
    this.gainNode = this.engine.ctx.createGain();
    this.gainNode.gain.value = 5.0;
    this.sourceNode.connect(this.gainNode);

    // No playthrough — avoid feedback from mic capturing its own output
    this.engine.connectSource(this.gainNode, false);
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    this.engine.disconnectSource();
    this.sourceNode = null;
    this.gainNode = null;
  }
}
