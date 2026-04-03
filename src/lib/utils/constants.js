export const FFT_SIZE = 8192;
export const SMOOTHING = 0.85;

export const COLORS = {
  background: '#0a0a0f',
  backgroundGradient: '#0f0f1a',
  primary: '#00f0ff',
  secondary: '#ff00aa',
  accent: '#7b2dff',
  text: '#e0e0e0',
  textDim: '#666',
  barGradient: ['#00ff88', '#ffff00', '#ff4444'],
};

export const VISUALIZERS = [
  { id: 'spectrum', name: 'Spectrum Bars' },
  { id: 'waveform', name: 'Waveform Scope' },
  { id: 'ambience', name: 'Ambience Wash' },
  { id: 'milkdrop', name: 'Milkdrop' },
  { id: 'pianoroll', name: 'Piano Roll' },
  { id: 'smoke', name: 'Smoke Flow' },
  { id: 'samantha', name: 'Samantha OS' },
];

export const AUDIO_SOURCES = [
  { id: 'microphone', name: 'Microphone' },
  { id: 'file', name: 'Audio File' },
  { id: 'youtube', name: 'YouTube Video' },
];
