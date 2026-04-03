// MIDI note utilities
// MIDI note 69 = A4 = 440Hz
// MIDI note 60 = C4 (middle C)

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function frequencyToMidi(freq) {
  if (freq <= 0) return -1;
  return Math.round(12 * Math.log2(freq / 440) + 69);
}

export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi) {
  const name = NOTE_NAMES[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}

export function isBlackKey(midi) {
  const note = midi % 12;
  return [1, 3, 6, 8, 10].includes(note);
}

// Piano key layout for a range of MIDI notes
export function getKeyLayout(startMidi, endMidi) {
  const keys = [];
  let whiteIndex = 0;

  for (let midi = startMidi; midi <= endMidi; midi++) {
    const black = isBlackKey(midi);
    keys.push({
      midi,
      name: midiToNoteName(midi),
      isBlack: black,
      whiteIndex: black ? -1 : whiteIndex,
    });
    if (!black) whiteIndex++;
  }

  return { keys, whiteKeyCount: whiteIndex };
}
