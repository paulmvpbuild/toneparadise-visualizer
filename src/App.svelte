<script>
  import { onDestroy } from 'svelte';
  import Header from './components/Header.svelte';
  import VisualizerCanvas from './components/VisualizerCanvas.svelte';
  import FileUpload from './components/FileUpload.svelte';
  import TransportBar from './components/TransportBar.svelte';
  import YouTubeInput from './components/YouTubeInput.svelte';
  import RecordButton from './components/RecordButton.svelte';
  import PianoRollControls from './components/PianoRollControls.svelte';
  import { AudioEngine } from './lib/audio/AudioEngine.js';
  import { MicrophoneSource } from './lib/audio/MicrophoneSource.js';
  import { FileSource } from './lib/audio/FileSource.js';
  import { SystemAudioSource } from './lib/audio/SystemAudioSource.js';
  import { YouTubeSource } from './lib/audio/YouTubeSource.js';
  import { VisualizerManager } from './lib/visualizers/VisualizerManager.js';

  let audioSource = $state('microphone');
  let visualizerType = $state('spectrum');
  let started = $state(false);
  let error = $state(null);
  let showFileUpload = $state(false);
  let showYouTubeInput = $state(false);
  let audioElement = $state(null);

  let engine = new AudioEngine();
  let currentSource = null;
  let vizManager = null;

  let showTransport = $derived(
    (audioSource === 'file' || audioSource === 'youtube') && audioElement
  );

  let showPianoControls = $derived(visualizerType === 'pianoroll' && started);

  async function stopCurrentSource() {
    if (currentSource) {
      currentSource.stop();
      currentSource = null;
    }
    audioElement = null;
    showFileUpload = false;
    showYouTubeInput = false;
  }

  async function startMic() {
    try {
      await stopCurrentSource();
      const mic = new MicrophoneSource(engine);
      await mic.start();
      currentSource = mic;
      started = true;
      error = null;
      await new Promise(r => requestAnimationFrame(r));
      startVisualizer();
    } catch (e) {
      error = e.message || 'Could not access microphone';
      console.error('Mic error:', e);
    }
  }

  async function startSystemAudio() {
    try {
      await stopCurrentSource();
      const sys = new SystemAudioSource(engine);
      await sys.start();
      currentSource = sys;
      started = true;
      error = null;
      await new Promise(r => requestAnimationFrame(r));
      startVisualizer();
    } catch (e) {
      error = e.message || 'System audio capture failed';
      console.error('System audio error:', e);
    }
  }

  function showFileMode() {
    stopCurrentSource();
    showFileUpload = true;
    started = true;
    error = null;
  }

  function showYouTubeMode() {
    stopCurrentSource();
    showYouTubeInput = true;
    started = true;
    error = null;
  }

  async function handleFileSelected(file) {
    try {
      const fileSrc = new FileSource(engine);
      await fileSrc.loadFile(file);
      currentSource = fileSrc;
      audioElement = fileSrc.element;
      showFileUpload = false;
      fileSrc.play();
      startVisualizer();
      error = null;
    } catch (e) {
      error = e.message || 'Could not load audio file';
      console.error('File error:', e);
    }
  }

  async function handleYouTubeUrl(url) {
    const ytSrc = new YouTubeSource(engine);
    await ytSrc.loadUrl(url);
    currentSource = ytSrc;
    audioElement = ytSrc.element;
    showYouTubeInput = false;
    ytSrc.play();
    startVisualizer();
    error = null;
  }

  function handlePlayPause() {
    if (!currentSource?.element) return;
    if (currentSource.paused) {
      currentSource.play();
    } else {
      currentSource.pause();
    }
  }

  function startVisualizer() {
    if (!vizManager) return;
    vizManager.switch(visualizerType);
  }

  function onContainerReady(container) {
    vizManager = new VisualizerManager(container, engine);
    startMic();
  }

  async function handleSourceChange(source) {
    audioSource = source;
    switch (source) {
      case 'microphone':
        startMic();
        break;
      case 'system':
        startSystemAudio();
        break;
      case 'file':
        showFileMode();
        break;
      case 'youtube':
        showYouTubeMode();
        break;
    }
  }

  function handleVisualizerChange(viz) {
    visualizerType = viz;
    if (started && !showFileUpload && !showYouTubeInput) {
      startVisualizer();
    }
  }

  onDestroy(() => {
    vizManager?.destroy();
    stopCurrentSource();
    engine.destroy();
  });
</script>

{#if !started}
  <div class="splash" role="button" tabindex="0"
    onclick={startMic}
    onkeydown={(e) => e.key === 'Enter' && startMic()}
  >
    <div class="splash-content">
      <h1>ToneParadise <span>Visualizer</span></h1>
      <p>Click anywhere to start</p>
      {#if error}
        <p class="error">{error}</p>
      {/if}
    </div>
  </div>
{/if}

<div class="app" class:hidden={!started}>
  <Header
    {audioSource}
    visualizer={visualizerType}
    onSourceChange={handleSourceChange}
    onVisualizerChange={handleVisualizerChange}
  >
    <RecordButton
      {audioSource}
      getCanvas={() => vizManager?.canvas}
      audioEngine={engine}
    />
  </Header>

  <div class="viz-area">
    <VisualizerCanvas {onContainerReady} />
    {#if showFileUpload}
      <FileUpload onFileSelected={handleFileSelected} />
    {/if}
    {#if showYouTubeInput}
      <YouTubeInput onUrlSubmit={handleYouTubeUrl} />
    {/if}
    {#if showPianoControls}
      <PianoRollControls visualizer={vizManager?.currentViz} />
    {/if}
  </div>

  {#if showTransport}
    <TransportBar {audioElement} onPlayPause={handlePlayPause} />
  {/if}

  {#if error && started}
    <div class="error-bar">{error}</div>
  {/if}
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
  }

  .app.hidden {
    display: none;
  }

  .viz-area {
    flex: 1;
    position: relative;
    overflow: hidden;
    min-height: 0;
  }

  .splash {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    cursor: pointer;
    z-index: 100;
  }

  .splash-content {
    text-align: center;
  }

  .splash-content h1 {
    font-size: 36px;
    font-weight: 300;
    color: var(--text);
    margin-bottom: 16px;
  }

  .splash-content h1 span {
    color: var(--primary);
    font-weight: 600;
  }

  .splash-content p {
    color: var(--text-dim);
    font-size: 16px;
  }

  .error {
    color: #ff4444;
    margin-top: 12px;
  }

  .error-bar {
    padding: 8px 20px;
    background: rgba(255, 68, 68, 0.15);
    color: #ff4444;
    font-size: 13px;
    text-align: center;
    flex-shrink: 0;
  }
</style>
