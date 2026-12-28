/**
 * SMP-06: User file intake, header sniffing (iOS-safe, never relies on file extension or accept=".sf2"),
 * and automatic drum-piece mapping from filenames with user override support.
 */

export type DetectedAudioFileKind = 'sf2' | 'sf3' | 'wav' | 'zip' | 'compressed_audio' | 'unknown';

export type DrumSlotGuess =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'rim'
  | 'closed_hat'
  | 'open_hat'
  | 'shaker'
  | 'fx';

export function sniffFileHeader(bytes: Uint8Array, fileName = ''): DetectedAudioFileKind {
  if (bytes.byteLength >= 12) {
    const riff = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
    const form = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0);
    if (riff === 'RIFF' && form === 'sfbk') {
      if (fileName.toLowerCase().endsWith('.sf3')) return 'sf3';
      return 'sf2';
    }
    if (riff === 'RIFF' && form === 'WAVE') return 'wav';
  }
  if (bytes.byteLength >= 4) {
    // ZIP local header PK\x03\x04
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return 'zip';
    }
    // fLaC, OggS, ID3, MP3 sync, MP4/M4A ftyp
    const tag = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
    if (tag === 'fLaC' || tag === 'OggS' || tag.startsWith('ID3')) return 'compressed_audio';
    if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) return 'compressed_audio';
    if (
      bytes.byteLength >= 8 &&
      String.fromCharCode(bytes[4] ?? 0, bytes[5] ?? 0, bytes[6] ?? 0, bytes[7] ?? 0) === 'ftyp'
    ) {
      return 'compressed_audio';
    }
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.sf3')) return 'sf3';
  if (lower.endsWith('.mp3') || lower.endsWith('.m4a') || lower.endsWith('.ogg') || lower.endsWith('.flac')) {
    return 'compressed_audio';
  }
  return 'unknown';
}

const DRUM_PATTERNS: ReadonlyArray<{ slot: DrumSlotGuess; regex: RegExp }> = [
  { slot: 'kick', regex: /(?:^|[\s_\-.])(kick|kik|bd|bassdrum|808kick)(?:$|[\s_\-.\d])/i },
  { slot: 'snare', regex: /(?:^|[\s_\-.])(snare|snr|sd)(?:$|[\s_\-.\d])/i },
  { slot: 'clap', regex: /(?:^|[\s_\-.])(clap|clp|handclap)(?:$|[\s_\-.\d])/i },
  { slot: 'rim', regex: /(?:^|[\s_\-.])(rim|rimshot|clave|sidestick|wood)(?:$|[\s_\-.\d])/i },
  { slot: 'open_hat', regex: /(?:^|[\s_\-.])(oh|openhat|open_hat|ophat|hihat_open)(?:$|[\s_\-.\d])/i },
  { slot: 'closed_hat', regex: /(?:^|[\s_\-.])(hh|ch|hat|hihat|closedhat|closed_hat)(?:$|[\s_\-.\d])/i },
  { slot: 'shaker', regex: /(?:^|[\s_\-.])(shaker|shak|perc|conga|bongo|tamb|cabasa)(?:$|[\s_\-.\d])/i },
  { slot: 'fx', regex: /(?:^|[\s_\-.])(crash|cym|riser|fx|impact|sweep|rev)(?:$|[\s_\-.\d])/i },
];

export function guessDrumSlotFromFilename(filename: string): DrumSlotGuess {
  const base = filename.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  for (const p of DRUM_PATTERNS) {
    if (p.regex.test(base)) return p.slot;
  }
  const lower = base.toLowerCase();
  if (lower.includes('kick') || lower.includes('bd')) return 'kick';
  if (lower.includes('snare') || lower.includes('sd')) return 'snare';
  if (lower.includes('clap')) return 'clap';
  if (lower.includes('rim') || lower.includes('clave')) return 'rim';
  if (lower.includes('oh') || lower.includes('open')) return 'open_hat';
  if (lower.includes('hh') || lower.includes('hat')) return 'closed_hat';
  if (lower.includes('perc') || lower.includes('shak')) return 'shaker';
  return 'fx';
}
