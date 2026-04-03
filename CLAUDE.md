# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

ToneParadise Visualizer — a browser-based audio visualizer that renders real-time visuals from microphone input, uploaded audio files, or YouTube URLs. Built with Svelte 5 + Vite, using Web Audio API for analysis and Canvas 2D / WebGL for rendering.

## Commands

```bash
# Frontend dev server (http://localhost:5173)
npm run dev

# YouTube proxy server (http://localhost:3001) — requires yt-dlp installed
cd server && npm run dev

# Production build
npm run build

# Preview production build
npm run preview
```

Both servers must run simultaneously for YouTube source to work. The proxy requires `yt-dlp` at `/opt/homebrew/bin/yt-dlp` (override with `YTDLP_PATH` env var).

No test framework is configured.

## Architecture

### Audio Pipeline

All audio flows through a single `AudioEngine` (src/lib/audio/AudioEngine.js) which owns the `AudioContext` and `AnalyserNode`. Sources connect to it, visualizers read from it:

```
Source → AudioEngine.connectSource() → AnalyserNode → getFrequencyData() / getTimeDomainData()
                                            ↓
                                    ctx.destination (playthrough=true)
                                    or nothing (playthrough=false for mic)
```

FFT is configured at 8192 bins with 0.85 smoothing (src/lib/utils/constants.js). Changing these affects all visualizers.

### Visualizer System

`VisualizerManager` (src/lib/visualizers/VisualizerManager.js) handles lifecycle. Each visualizer switch destroys the old canvas and creates a fresh one — this is necessary because Canvas 2D and WebGL contexts can't coexist on the same element.

Visualizers implement: `constructor(canvas, audioEngine)`, `start()`, `stop()`, `resize()`, `destroy()`. The `start()` method may be async (Milkdrop loads butterchurn dynamically).

**Butterchurn/Milkdrop** requires special handling: it's a CJS/UMD bundle where `presetsModule.default` is a class needing `new X().getPresets()` to extract presets. The `createVisualizer` function may be nested at `.default.default`.

### Navier-Stokes Fluid Sim (SmokeFlow)

SmokeFlow (src/lib/visualizers/SmokeFlow.js) runs a full incompressible Navier-Stokes simulation on the GPU via WebGL2 with RGBA16F float textures:

1. Splat velocity/density → 2. Curl → 3. Vorticity confinement → 4. Divergence → 5. Pressure solve (30 Jacobi iterations) → 6. Gradient subtract → 7. Advect velocity → 8. Advect density → 9. Advect vapour → 10. Ventilator (coverage cap) → 11. Render

All framebuffers are double-buffered (ping-pong). The render shader flips Y (`1.0-v.y`) to orient smoke upward.

### PianoRoll Pitch Detection

PianoRoll (src/lib/visualizers/PianoRoll.js) uses a perceptual pitch detection system, not simple FFT peak picking:

- Per-MIDI-note smoothed energy tracking with adaptive noise floor
- Tonality filter (sharpness + SNR) rejects reverb and broadband noise
- State machine per note: off → onset → sustain → release → off
- Harmonic filtering removes overtones of stronger fundamentals
- User-adjustable via `setAmpSensitivity(0-100)` and `setFreqSensitivity(0-100)`

### Recording

Recording captures canvas video (no audio) via `MediaRecorder` at 60fps. A 16:9 offscreen canvas mirrors the source canvas with letterboxing. The `BlobExporter` offers save-as dialog via File System Access API, with optional FFmpeg WASM conversion to MP4 H.264.

### YouTube Proxy

The server (server/index.js) streams YouTube audio through itself to avoid CORS — it does not return the YouTube URL to the client. The `/stream?v=VIDEO_ID` endpoint pipes the audio with proper CORS headers on `reply.raw`.

## Vite Dev Server Headers

The dev server requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` headers (configured in vite.config.js) for FFmpeg WASM SharedArrayBuffer support.

## Svelte 5 Patterns

Uses runes: `$state()`, `$derived()`, `$props()`, `$effect()`. Components use `{@render children?.()}` for slots. The `onContainerReady` pattern passes a DOM element up from child to parent for imperative canvas/WebGL use.
