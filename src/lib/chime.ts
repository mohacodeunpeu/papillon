/** Soft notes for someone who is looking at their work and not at the screen. */
export function chime(pitches: readonly number[]) {
  try {
    const context = new AudioContext();
    pitches.forEach((pitch, index) => {
      const note = context.createOscillator();
      const volume = context.createGain();
      const start = context.currentTime + index * 0.16;
      note.type = "sine";
      note.frequency.value = pitch;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.12, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 1.5);
      note.connect(volume).connect(context.destination);
      note.start(start);
      note.stop(start + 1.6);
    });
    setTimeout(() => void context.close(), 3000);
  } catch {
    // Sound is optional. The screen says the same thing.
  }
}

export const TIME_IS_UP = [523.25, 783.99];
export const VERIFIED = [659.25, 987.77, 1318.51];
