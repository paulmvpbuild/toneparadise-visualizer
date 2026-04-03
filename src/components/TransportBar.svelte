<script>
  let { audioElement, onPlayPause } = $props();
  let currentTime = $state(0);
  let duration = $state(0);
  let playing = $state(false);
  let intervalId;

  $effect(() => {
    if (!audioElement) return;

    const updateTime = () => {
      currentTime = audioElement.currentTime || 0;
      duration = audioElement.duration || 0;
      playing = !audioElement.paused;
    };

    audioElement.addEventListener('timeupdate', updateTime);
    audioElement.addEventListener('play', updateTime);
    audioElement.addEventListener('pause', updateTime);
    audioElement.addEventListener('loadedmetadata', updateTime);

    return () => {
      audioElement.removeEventListener('timeupdate', updateTime);
      audioElement.removeEventListener('play', updateTime);
      audioElement.removeEventListener('pause', updateTime);
      audioElement.removeEventListener('loadedmetadata', updateTime);
    };
  });

  function formatTime(s) {
    if (!s || !isFinite(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  function handleSeek(e) {
    if (!audioElement || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audioElement.currentTime = ratio * duration;
  }

  function togglePlay() {
    if (onPlayPause) onPlayPause();
  }

  $effect(() => {
    // Progress animation via interval for smoother updates
    if (playing) {
      intervalId = setInterval(() => {
        if (audioElement) currentTime = audioElement.currentTime;
      }, 50);
    } else {
      clearInterval(intervalId);
    }
    return () => clearInterval(intervalId);
  });
</script>

<div class="transport">
  <button class="play-btn" onclick={togglePlay}>
    {#if playing}
      <svg width="14" height="14" viewBox="0 0 14 14"><rect x="2" y="1" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="8.5" y="1" width="3.5" height="12" rx="1" fill="currentColor"/></svg>
    {:else}
      <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>
    {/if}
  </button>

  <span class="time">{formatTime(currentTime)}</span>

  <div class="seekbar" role="slider" tabindex="0"
    aria-valuenow={currentTime}
    aria-valuemin={0}
    aria-valuemax={duration}
    onclick={handleSeek}
    onkeydown={(e) => {
      if (!audioElement || !duration) return;
      if (e.key === 'ArrowRight') audioElement.currentTime = Math.min(duration, audioElement.currentTime + 5);
      if (e.key === 'ArrowLeft') audioElement.currentTime = Math.max(0, audioElement.currentTime - 5);
    }}
  >
    <div class="seekbar-track">
      <div class="seekbar-fill" style="width: {duration ? (currentTime / duration) * 100 : 0}%"></div>
    </div>
  </div>

  <span class="time">{formatTime(duration)}</span>
</div>

<style>
  .transport {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 20px;
    background: var(--bg-surface);
    border-top: 1px solid var(--border);
    flex-shrink: 0;
  }

  .play-btn {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .time {
    font-size: 12px;
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
    min-width: 36px;
    flex-shrink: 0;
  }

  .seekbar {
    flex: 1;
    cursor: pointer;
    padding: 6px 0;
  }

  .seekbar-track {
    height: 4px;
    background: var(--bg-elevated);
    border-radius: 2px;
    overflow: hidden;
  }

  .seekbar-fill {
    height: 100%;
    background: var(--primary);
    border-radius: 2px;
    transition: width 0.05s linear;
  }
</style>
