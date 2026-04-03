<script>
  import { onMount } from 'svelte';

  let { onContainerReady } = $props();
  let containerEl = $state(null);

  onMount(() => {
    if (containerEl) {
      onContainerReady(containerEl);
    }

    const handleResize = () => {
      if (containerEl) {
        containerEl.dispatchEvent(new CustomEvent('containerresize'));
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  });
</script>

<div class="canvas-container" bind:this={containerEl}></div>

<style>
  .canvas-container {
    width: 100%;
    height: 100%;
    position: relative;
    overflow: hidden;
    background: var(--bg);
  }

  .canvas-container :global(canvas) {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
