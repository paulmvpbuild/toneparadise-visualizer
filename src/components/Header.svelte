<script>
  let { audioSource, visualizer, onSourceChange, onVisualizerChange, children } = $props();

  import { AUDIO_SOURCES, VISUALIZERS } from '../lib/utils/constants.js';
</script>

<header class="header">
  <div class="brand">
    <span class="brand-name">ToneParadise</span>
    <span class="brand-module">Visualizer</span>
  </div>

  <div class="controls">
    <select
      id="audio-source"
      value={audioSource}
      onchange={(e) => onSourceChange(e.target.value)}
    >
      {#each AUDIO_SOURCES as source}
        <option value={source.id}>{source.name}</option>
      {/each}
    </select>

    <select
      id="visualizer"
      value={visualizer}
      onchange={(e) => onVisualizerChange(e.target.value)}
    >
      {#each VISUALIZERS as viz}
        <option value={viz.id}>{viz.name}</option>
      {/each}
    </select>

    {@render children?.()}
  </div>
</header>

<style>
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background: var(--bg-surface);
    border-bottom: 1px solid var(--border);
    z-index: 10;
    flex-shrink: 0;
    gap: 8px;
    flex-wrap: wrap;
  }

  .brand {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  .brand-name {
    font-size: 15px;
    font-weight: 700;
    color: var(--primary);
    letter-spacing: 0.5px;
  }

  .brand-module {
    font-size: 12px;
    color: var(--text-dim);
    font-weight: 400;
  }

  .controls {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }

  select {
    font-size: 13px;
    padding: 5px 24px 5px 8px;
  }

  @media (max-width: 520px) {
    .header {
      padding: 6px 8px;
    }

    .brand-module {
      display: none;
    }

    .brand-name {
      font-size: 13px;
    }

    select {
      font-size: 12px;
      padding: 4px 20px 4px 6px;
    }
  }
</style>
