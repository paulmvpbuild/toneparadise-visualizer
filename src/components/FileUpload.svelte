<script>
  let { onFileSelected } = $props();
  let dragging = $state(false);
  let fileInput;

  function handleDrop(e) {
    e.preventDefault();
    dragging = false;
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('audio/')) {
      onFileSelected(file);
    }
  }

  function handleDragOver(e) {
    e.preventDefault();
    dragging = true;
  }

  function handleDragLeave() {
    dragging = false;
  }

  function handleFileInput(e) {
    const file = e.target.files[0];
    if (file) onFileSelected(file);
  }

  function openPicker() {
    fileInput.click();
  }
</script>

<div
  class="file-upload"
  class:dragging
  role="button"
  tabindex="0"
  ondrop={handleDrop}
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  onclick={openPicker}
  onkeydown={(e) => e.key === 'Enter' && openPicker()}
>
  <input
    bind:this={fileInput}
    type="file"
    accept="audio/*"
    onchange={handleFileInput}
    hidden
  />
  <p class="label">Drop an audio file here or click to browse</p>
  <p class="hint">MP3, WAV, OGG, FLAC</p>
</div>

<style>
  .file-upload {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    border: 2px dashed var(--border);
    border-radius: var(--radius);
    margin: 20px;
    cursor: pointer;
    transition: all 0.2s ease;
    z-index: 5;
  }

  .file-upload:hover,
  .file-upload.dragging {
    border-color: var(--primary);
    background: rgba(0, 240, 255, 0.03);
  }

  .label {
    color: var(--text);
    font-size: 16px;
    margin-bottom: 8px;
  }

  .hint {
    color: var(--text-dim);
    font-size: 13px;
  }
</style>
