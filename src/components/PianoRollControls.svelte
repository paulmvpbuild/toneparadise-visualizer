<script>
  let { visualizer } = $props();

  let ampVal = $state(50);
  let freqVal = $state(50);

  function handleAmp(e) {
    ampVal = Number(e.target.value);
    if (visualizer?.setAmpSensitivity) {
      visualizer.setAmpSensitivity(ampVal);
    }
  }

  function handleFreq(e) {
    freqVal = Number(e.target.value);
    if (visualizer?.setFreqSensitivity) {
      visualizer.setFreqSensitivity(freqVal);
    }
  }
</script>

<div class="controls">
  <div class="slider-group">
    <label>
      <span class="label">Amplitude</span>
      <span class="value">{ampVal}</span>
    </label>
    <input type="range" min="0" max="100" value={ampVal} oninput={handleAmp} />
    <div class="hint">
      <span>Strict</span>
      <span>Sensitive</span>
    </div>
  </div>
  <div class="slider-group">
    <label>
      <span class="label">Frequency</span>
      <span class="value">{freqVal}</span>
    </label>
    <input type="range" min="0" max="100" value={freqVal} oninput={handleFreq} />
    <div class="hint">
      <span>Strict</span>
      <span>Loose</span>
    </div>
  </div>
</div>

<style>
  .controls {
    position: absolute;
    bottom: 12px;
    right: 12px;
    display: flex;
    gap: 16px;
    background: rgba(10, 10, 15, 0.85);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 10px 14px;
    z-index: 6;
    backdrop-filter: blur(8px);
  }

  .slider-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 110px;
  }

  label {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--text-dim);
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }

  .value {
    color: var(--primary);
    font-variant-numeric: tabular-nums;
  }

  input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 4px;
    background: var(--bg-elevated);
    border-radius: 2px;
    outline: none;
    cursor: pointer;
  }

  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--primary);
    cursor: pointer;
  }

  .hint {
    display: flex;
    justify-content: space-between;
    font-size: 9px;
    color: var(--text-dim);
    opacity: 0.5;
  }
</style>
