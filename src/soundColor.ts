// Один порядок с tracks. В терменвоксе дорожки ударных идут снизу вверх.
export const sounds = ['kick', 'snare', 'hat', 'clap', 'keys', 'bass', 'chords', 'sample'] as const
export type Sound = (typeof sounds)[number]
export const rhythmSounds = ['clap', 'hat', 'snare', 'kick'] as const
export const padSound = (pad: number, lane: number) => sounds[pad < 4 ? pad : lane]

export function commandSound(tool: number, arranging: boolean, armed: boolean, playing: boolean) {
  if (arranging) return
  if (tool === 0) return armed && !playing ? 'waiting' : 'record'
  if (tool === 1) return 'play'
  if (tool >= 2 && tool <= 5) return sounds[tool + 2]
}
