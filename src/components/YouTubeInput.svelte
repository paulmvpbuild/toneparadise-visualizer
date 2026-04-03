<script>
  let { onUrlSubmit } = $props();
  let url = $state('');
  let loading = $state(false);
  let inputError = $state(null);

  async function handleSubmit() {
    const trimmed = url.trim();
    if (!trimmed) return;

    // Basic URL validation
    if (!trimmed.includes('youtube.com') && !trimmed.includes('youtu.be')) {
      inputError = 'Please enter a valid YouTube URL';
      return;
    }

    loading = true;
    inputError = null;
    try {
      await onUrlSubmit(trimmed);
    } catch (e) {
      inputError = e.message || 'Failed to load YouTube audio';
    } finally {
      loading = false;
    }
  }

  function handleKeydown(e) {
    if (e.key === 'Enter') handleSubmit();
  }
</script>

<div class="youtube-input">
  <div class="input-row">
    <input
      type="url"
      placeholder="Paste YouTube URL..."
      bind:value={url}
      onkeydown={handleKeydown}
      disabled={loading}
    />
    <button onclick={handleSubmit} disabled={loading || !url.trim()}>
      {#if loading}
        Loading...
      {:else}
        Load
      {/if}
    </button>
  </div>
  <a class="try-sample" href="#" onclick={(e) => { e.preventDefault(); url = 'https://www.youtube.com/watch?v=7gphiFVVtUI'; }}>or Try Sample</a>
  {#if inputError}
    <p class="input-error">{inputError}</p>
  {/if}
</div>

<style>
  .youtube-input {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    z-index: 5;
  }

  .input-row {
    display: flex;
    gap: 8px;
    width: 100%;
    max-width: 500px;
    padding: 0 20px;
  }

  input {
    flex: 1;
    background: var(--bg-elevated);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 10px 14px;
    font-size: 14px;
    outline: none;
  }

  input:focus {
    border-color: var(--primary);
    box-shadow: 0 0 0 2px rgba(0, 240, 255, 0.15);
  }

  input::placeholder {
    color: var(--text-dim);
  }

  input:disabled {
    opacity: 0.6;
  }

  button {
    padding: 10px 20px;
    white-space: nowrap;
  }

  .try-sample {
    color: var(--text-dim);
    font-size: 13px;
    margin-top: 10px;
    text-decoration: none;
    cursor: pointer;
  }

  .try-sample:hover {
    color: var(--primary);
  }

  .input-error {
    color: #ff4444;
    font-size: 13px;
    margin-top: 8px;
  }
</style>
