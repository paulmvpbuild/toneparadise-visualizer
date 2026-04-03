export class MicrophoneSource {
  constructor(audioEngine) {
    this.engine = audioEngine;
    this.stream = null;
    this.sourceNode = null;
    this.micGain = null;
  }

  async start() {
    await this.engine.init();
    await this.engine.resume();

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        // Request high sensitivity for picking up ambient room audio
        channelCount: 1,
      },
    });

    this.sourceNode = this.engine.ctx.createMediaStreamSource(this.stream);

    // Boost mic gain so it picks up ambient music, not just close voice
    this.micGain = this.engine.ctx.createGain();
    this.micGain.gain.value = 3.0; // 3x amplification
    this.sourceNode.connect(this.micGain);

    // No playthrough — avoids feedback loop
    this.engine.connectSource(this.micGain, false);
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    this.engine.disconnectSource();
    this.sourceNode = null;
    this.micGain = null;
  }
}
