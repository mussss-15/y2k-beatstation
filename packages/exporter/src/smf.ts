import type { NoteEvent, ProjectV1 } from '@y2k/contracts';

export const SMF_PPQ = 960 as const;

/** MID-03: Canonical GM Channel 10 drum pitch mapping per drum track (1..8). */
export const GM_DRUM_NOTE_MAP: Record<number, number> = {
  1: 36, // Kick
  2: 38, // Snare
  3: 39, // Clap
  4: 37, // Rim
  5: 42, // Closed Hat
  6: 46, // Open Hat
  7: 70, // Shaker
  8: 49, // Crash / FX
};

const KEY_SIG_FIFTHS: Record<string, number> = {
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  'F#': 6,
  Gb: -6,
  Db: -5,
  'C#': 7,
  Ab: -4,
  Eb: -3,
  Bb: -2,
  F: -1,
};

const TRACK_LABELS_UTF8: readonly string[] = [
  '01 Kick',
  '02 Snare',
  '03 Clap',
  '04 Rim',
  '05 Closed Hat',
  '06 Open Hat',
  '07 Shaker',
  '08 FX & Crash',
  '09 Bass',
  '10 Chords (EP)',
  '11 Pluck / Clav',
  '12 Lead',
  '13 Strings / Pad',
  '14 Arp',
  '15 Texture',
  '16 Extra / Resample',
];

/**
 * MID-02: Encodes detune cents into 14-bit RPN 0,1 Fine Tuning (CC6 MSB, CC38 LSB).
 * Spec formula: `14-bit = 8192 + cents * 81.92`, clamped to [0, 16383].
 * Check: `-50c` -> `8192 - 4096 = 4096` -> `MSB = 32 (CC6), LSB = 0 (CC38)`.
 */
export function encodeRpnFineTuningCents(cents: number): { value14: number; msb: number; lsb: number } {
  const value14 = Math.max(0, Math.min(16383, Math.round(8192 + cents * 81.92)));
  return {
    value14,
    msb: (value14 >> 7) & 0x7f,
    lsb: value14 & 0x7f,
  };
}

function writeVarLen(val: number, out: number[]): void {
  let v = Math.max(0, Math.round(val)) >>> 0;
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>= 7;
  }
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    out.push(bytes[i] ?? 0);
  }
}

interface RawMidiEvent {
  readonly tick: number;
  readonly order: number;
  readonly bytes: readonly number[];
}

function buildTrackChunk(events: readonly RawMidiEvent[]): Uint8Array {
  const sorted = [...events].sort((a, b) => (a.tick !== b.tick ? a.tick - b.tick : a.order - b.order));
  const body: number[] = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const t = Math.max(prevTick, Math.round(ev.tick));
    writeVarLen(t - prevTick, body);
    for (const b of ev.bytes) body.push(b & 0xff);
    prevTick = t;
  }
  // End of Track meta event (FF 2F 00)
  writeVarLen(0, body);
  body.push(0xff, 0x2f, 0x00);

  const chunk = new Uint8Array(8 + body.length);
  // "MTrk"
  chunk[0] = 0x4d;
  chunk[1] = 0x54;
  chunk[2] = 0x72;
  chunk[3] = 0x6b;
  const v = new DataView(chunk.buffer);
  v.setUint32(4, body.length, false);
  chunk.set(body, 8);
  return chunk;
}

function metaTextEvent(metaType: number, text: string): number[] {
  const utf8 = new TextEncoder().encode(text);
  const out = [0xff, metaType];
  writeVarLen(utf8.byteLength, out);
  for (let i = 0; i < utf8.byteLength; i += 1) out.push(utf8[i] ?? 0);
  return out;
}

function buildTempoConductorTrack(project: ProjectV1): Uint8Array {
  const events: RawMidiEvent[] = [];
  events.push({ tick: 0, order: 0, bytes: metaTextEvent(0x03, `${project.title} — Conductor`) });

  // Tempo meta event (FF 51 03 tt tt tt)
  const usPerQuarter = Math.max(100_000, Math.round(60_000_000 / Math.max(40, project.bpm)));
  events.push({
    tick: 0,
    order: 1,
    bytes: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff],
  });

  // Time Signature 4/4 (FF 58 04 04 02 18 08)
  events.push({ tick: 0, order: 2, bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] });

  // Key Signature (FF 59 02 sf mi)
  const isMinor = project.scale !== 'major';
  const sf = KEY_SIG_FIFTHS[project.keyRoot] ?? 0;
  const sfByte = sf < 0 ? 256 + sf : sf;
  events.push({ tick: 0, order: 3, bytes: [0xff, 0x59, 0x02, sfByte & 0xff, isMinor ? 1 : 0] });

  // MID-02: Text meta event documenting exact song detune cents
  events.push({
    tick: 0,
    order: 4,
    bytes: metaTextEvent(
      0x01,
      `Tuning Offset: ${project.detuneCents >= 0 ? `+${project.detuneCents}` : `${project.detuneCents}`} cents (RPN 0,1 embedded; note many DAWs ignore RPN fine tuning)`,
    ),
  });

  // Section markers (FF 06)
  for (const sec of project.sections) {
    const startTick = sec.startBar * 4 * SMF_PPQ;
    events.push({
      tick: startTick,
      order: 5,
      bytes: metaTextEvent(0x06, `${sec.name} (${sec.lengthBars} bars)`),
    });
  }

  return buildTrackChunk(events);
}

function buildInstrumentTrackChunk(
  project: ProjectV1,
  trackIndex1Based: number,
  trackNotes: readonly NoteEvent[],
): Uint8Array {
  const isDrum = trackIndex1Based <= 8;
  // Channel 10 (0-based index 9) for drums (MID-03); channels 0..8, 10..15 for melodic tracks
  const melodicChannels = [0, 1, 2, 3, 4, 5, 6, 7];
  const ch = isDrum ? 9 : (melodicChannels[(trackIndex1Based - 9) % melodicChannels.length] ?? 0);
  const name = TRACK_LABELS_UTF8[trackIndex1Based - 1] ?? `Track ${trackIndex1Based}`;

  const events: RawMidiEvent[] = [];
  events.push({ tick: 0, order: 0, bytes: metaTextEvent(0x03, name) });

  // MID-02: Embed RPN 0,1 Fine Tuning on melodic tracks (and text meta event)
  if (!isDrum) {
    const { msb, lsb } = encodeRpnFineTuningCents(project.detuneCents);
    events.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 101, 0] }); // RPN MSB = 0
    events.push({ tick: 0, order: 2, bytes: [0xb0 | ch, 100, 1] }); // RPN LSB = 1 (Fine Tuning)
    events.push({ tick: 0, order: 3, bytes: [0xb0 | ch, 6, msb] }); // Data Entry MSB
    events.push({ tick: 0, order: 4, bytes: [0xb0 | ch, 38, lsb] }); // Data Entry LSB
    events.push({ tick: 0, order: 5, bytes: [0xb0 | ch, 101, 127] }); // RPN Null
    events.push({ tick: 0, order: 6, bytes: [0xb0 | ch, 100, 127] });
  }

  if (trackNotes.length === 0) {
    events.push({
      tick: 0,
      order: 7,
      bytes: metaTextEvent(0x01, `Track ${trackIndex1Based} (${name}) has no MIDI notes in this arrangement`),
    });
    return buildTrackChunk(events);
  }

  const ticksPerMs = ((project.bpm / 60) * SMF_PPQ) / 1000;

  for (const n of trackNotes) {
    const microTicks = Math.round(n.microTimingMs * ticksPerMs);
    const startTick = Math.max(0, Math.round(n.tick + microTicks));
    const endTick = Math.max(startTick + 16, startTick + Math.round(n.durationTicks));
    const pitch = isDrum ? (GM_DRUM_NOTE_MAP[trackIndex1Based] ?? n.pitch) : Math.max(0, Math.min(127, n.pitch));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));

    events.push({ tick: startTick, order: 20, bytes: [0x90 | ch, pitch, vel] });
    events.push({ tick: endTick, order: 10, bytes: [0x80 | ch, pitch, 0] });
  }

  return buildTrackChunk(events);
}

function assembleSmfType1(chunks: readonly Uint8Array[]): Uint8Array {
  const header = new Uint8Array(14);
  // "MThd"
  header[0] = 0x4d;
  header[1] = 0x54;
  header[2] = 0x68;
  header[3] = 0x64;
  const v = new DataView(header.buffer);
  v.setUint32(4, 6, false);
  v.setUint16(8, 1, false); // Format 1 (multi-track synchronous)
  v.setUint16(10, chunks.length, false);
  v.setUint16(12, SMF_PPQ, false); // PPQ = 960

  let total = header.byteLength;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  out.set(header, 0);
  let off = header.byteLength;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/**
 * MID-01..04: Writes `00_Full_Arrangement.mid` (Track 0 conductor + all 16 tracks).
 */
export function writeFullArrangementMidi(project: ProjectV1): Uint8Array {
  const chunks: Uint8Array[] = [buildTempoConductorTrack(project)];
  for (let t = 1; t <= 16; t += 1) {
    const notes = project.notes.filter((n) => n.trackIndex === t);
    chunks.push(buildInstrumentTrackChunk(project, t, notes));
  }
  return assembleSmfType1(chunks);
}

/**
 * MID-04: Writes an individual valid SMF Type-1 file for track 1..16 (Android BandLab compatible).
 */
export function writeSingleTrackMidi(project: ProjectV1, trackIndex1Based: number): Uint8Array {
  const notes = project.notes.filter((n) => n.trackIndex === trackIndex1Based);
  return assembleSmfType1([
    buildTempoConductorTrack(project),
    buildInstrumentTrackChunk(project, trackIndex1Based, notes),
  ]);
}

export interface ParsedSmfSummary {
  readonly format: number;
  readonly numTracks: number;
  readonly ppq: number;
  readonly bpm: number | null;
  readonly markers: readonly string[];
  readonly trackNames: readonly string[];
  readonly noteCount: number;
  readonly rpnFineTuning: ReadonlyArray<{ readonly channel: number; readonly cc6: number; readonly cc38: number }>;
  readonly drumNotes: readonly number[];
}

/**
 * Independent SMF Type-1 binary parser for automated verification (MID-01..04, QA-05).
 */
export function parseSmfIndependent(bytes: Uint8Array): ParsedSmfSummary {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
  if (magic !== 'MThd') {
    throw new Error(`Invalid MIDI header: ${magic}`);
  }
  const headerLen = view.getUint32(4, false);
  const format = view.getUint16(8, false);
  const numTracks = view.getUint16(10, false);
  const ppq = view.getUint16(12, false);

  let pos = 8 + headerLen;
  let bpm: number | null = null;
  const markers: string[] = [];
  const trackNames: string[] = [];
  let noteCount = 0;
  const rpnFineTuning: Array<{ channel: number; cc6: number; cc38: number }> = [];
  const drumNoteSet = new Set<number>();

  for (let tr = 0; tr < numTracks && pos + 8 <= bytes.byteLength; tr += 1) {
    const trMagic = String.fromCharCode(
      bytes[pos] ?? 0,
      bytes[pos + 1] ?? 0,
      bytes[pos + 2] ?? 0,
      bytes[pos + 3] ?? 0,
    );
    if (trMagic !== 'MTrk') {
      throw new Error(`Invalid track chunk magic at track ${tr}: ${trMagic}`);
    }
    const trLen = view.getUint32(pos + 4, false);
    const trEnd = pos + 8 + trLen;
    let p = pos + 8;

    let runningStatus = 0;
    const rpnState = new Map<number, { rpnMsb: number; rpnLsb: number; cc6: number; cc38: number }>();

    const readVlq = (): number => {
      let val = 0;
      while (p < trEnd) {
        const b = bytes[p] ?? 0;
        p += 1;
        val = (val << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      return val;
    };

    while (p < trEnd) {
      readVlq(); // delta time
      if (p >= trEnd) break;
      let status = bytes[p] ?? 0;
      if (status < 0x80) {
        status = runningStatus;
      } else {
        p += 1;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        const metaType = bytes[p] ?? 0;
        p += 1;
        const len = readVlq();
        const data = bytes.subarray(p, p + len);
        p += len;
        if (metaType === 0x51 && len === 3) {
          const us = ((data[0] ?? 0) << 16) | ((data[1] ?? 0) << 8) | (data[2] ?? 0);
          if (us > 0) bpm = Number((60_000_000 / us).toFixed(2));
        } else if (metaType === 0x06) {
          markers.push(dec.decode(data));
        } else if (metaType === 0x03) {
          trackNames.push(dec.decode(data));
        }
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVlq();
        p += len;
      } else {
        const cmd = status & 0xf0;
        const ch = status & 0x0f;
        const d1 = bytes[p] ?? 0;
        p += 1;
        let d2 = 0;
        if (cmd !== 0xc0 && cmd !== 0xd0) {
          d2 = bytes[p] ?? 0;
          p += 1;
        }
        if (cmd === 0x90 && d2 > 0) {
          noteCount += 1;
          if (ch === 9) drumNoteSet.add(d1);
        } else if (cmd === 0xb0) {
          const cur = rpnState.get(ch) ?? { rpnMsb: 127, rpnLsb: 127, cc6: -1, cc38: -1 };
          if (d1 === 101) cur.rpnMsb = d2;
          else if (d1 === 100) cur.rpnLsb = d2;
          else if (d1 === 6 && cur.rpnMsb === 0 && cur.rpnLsb === 1) cur.cc6 = d2;
          else if (d1 === 38 && cur.rpnMsb === 0 && cur.rpnLsb === 1) {
            cur.cc38 = d2;
            rpnFineTuning.push({ channel: ch, cc6: cur.cc6, cc38: cur.cc38 });
          }
          rpnState.set(ch, cur);
        }
      }
    }
    pos = trEnd;
  }

  return {
    format,
    numTracks,
    ppq,
    bpm,
    markers,
    trackNames,
    noteCount,
    rpnFineTuning,
    drumNotes: Array.from(drumNoteSet).sort((a, b) => a - b),
  };
}
