<script>
  import { CanvasRecorder } from '../lib/recorder/CanvasRecorder.js';
  import { saveBlob, convertToMp4 } from '../lib/recorder/BlobExporter.js';

  let { audioSource, getCanvas, audioEngine } = $props();

  let recording = $state(false);
  let converting = $state(false);
  let showMp4Offer = $state(false);
  let elapsed = $state(0);
  let recorder = null;
  let timerInterval = null;
  let lastWebmBlob = null;
  let lastTimestamp = '';

  let isLiveMode = $derived(audioSource === 'microphone' || audioSource === 'system');
  let label = $derived(isLiveMode ? 'Record' : 'Save');
  let supported = $derived(CanvasRecorder.isSupported());
  let busy = $derived(recording || converting);
  let canRecord = $derived(!busy && (audioSource === 'microphone' || audioSource === 'system' || audioSource === 'file' || audioSource === 'youtube'));

  function formatTime(s) {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  async function toggleRecording() {
    if (recording) {
      // Stop
      clearInterval(timerInterval);
      const blob = await recorder.stop();

      recording = false;
      elapsed = 0;

      if (blob && blob.size > 0) {
        lastTimestamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
        const saved = await saveBlob(blob, `visualization-${lastTimestamp}.webm`, 'video/webm', 'webm');
        if (saved) {
          lastWebmBlob = blob;
          showMp4Offer = true;
        }
      }
    } else {
      // Start
      showMp4Offer = false;
      const canvas = getCanvas?.();
      const ctx = audioEngine?.ctx;
      if (!canvas || !ctx) return;

      recorder = new CanvasRecorder(canvas, ctx);
      recorder.startWithAudioStream(null); // video only, no audio
      recording = true;
      elapsed = 0;

      timerInterval = setInterval(() => {
        elapsed = recorder.elapsed;
      }, 100);
    }
  }

  async function convertAndSaveMp4() {
    if (!lastWebmBlob) return;
    converting = true;
    showMp4Offer = false;
    try {
      const mp4Blob = await convertToMp4(lastWebmBlob);
      await saveBlob(mp4Blob, `visualization-${lastTimestamp}.mp4`, 'video/mp4', 'mp4');
    } catch (e) {
      console.error('MP4 conversion failed:', e);
    } finally {
      converting = false;
      lastWebmBlob = null;
    }
  }

  function dismissMp4Offer() {
    showMp4Offer = false;
    lastWebmBlob = null;
  }
</script>

{#if supported}
  <div class="record-group">
    {#if converting}
      <button class="record-btn converting" disabled>
        <span class="spinner"></span>
        <span>Converting to MP4...</span>
      </button>
    {:else if showMp4Offer}
      <button class="record-btn mp4-offer" onclick={convertAndSaveMp4}>
        <span class="mp4-icon">MP4</span>
        <span>Also save as MP4?</span>
      </button>
      <button class="dismiss-btn" onclick={dismissMp4Offer} title="Dismiss">
        ✕
      </button>
    {:else}
      <button
        class="record-btn"
        class:recording
        onclick={toggleRecording}
        disabled={!canRecord && !recording}
        title={isLiveMode ? 'Record visualization' : 'Save visualization'}
      >
        {#if recording}
          <span class="record-dot pulse"></span>
          <span class="record-time">{formatTime(elapsed)}</span>
          <span>Stop</span>
        {:else}
          <span class="record-dot"></span>
          <span>{label}</span>
        {/if}
      </button>
    {/if}
  </div>
{/if}

<style>
  .record-group {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .record-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    font-size: 13px;
  }

  .record-btn.recording {
    border-color: #ff2d55;
    color: #ff2d55;
  }

  .record-btn.converting {
    border-color: var(--primary);
    color: var(--primary);
    cursor: wait;
  }

  .record-btn.mp4-offer {
    border-color: var(--primary);
    color: var(--primary);
    animation: fadeIn 0.2s ease;
  }

  .mp4-icon {
    font-size: 10px;
    font-weight: 700;
    background: var(--primary);
    color: var(--bg);
    padding: 1px 4px;
    border-radius: 3px;
    letter-spacing: 0.3px;
  }

  .dismiss-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    color: var(--text-dim);
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    cursor: pointer;
  }

  .dismiss-btn:hover {
    color: var(--text);
    border-color: var(--text-dim);
  }

  .record-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #ff2d55;
    flex-shrink: 0;
  }

  .record-dot.pulse {
    animation: pulse 1s infinite;
  }

  .record-time {
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    color: #ff2d55;
  }

  .spinner {
    width: 12px;
    height: 12px;
    border: 2px solid var(--border);
    border-top-color: var(--primary);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
    flex-shrink: 0;
  }

  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }
</style>
