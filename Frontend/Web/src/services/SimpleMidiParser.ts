/**
 * Robust, Zero-Dependency Standard MIDI File (SMF Type 0 & 1) Binary Parser
 * Parses .mid / .midi ArrayBuffer into structured tracks and notes with beat timestamps.
 */

export interface ParsedMidiNote {
  note: number;
  velocity: number;
  startBeats: number;
  durationBeats: number;
  channel: number;
}

export interface ParsedMidiTrack {
  trackName: string;
  channel: number;
  notes: ParsedMidiNote[];
}

export interface ParsedMidiFile {
  format: number;
  numTracks: number;
  ticksPerQuarterNote: number;
  tracks: ParsedMidiTrack[];
}

export class SimpleMidiParser {
  /**
   * Parses an ArrayBuffer containing standard MIDI file data (.mid)
   */
  public static parse(buffer: ArrayBuffer): ParsedMidiFile {
    const data = new DataView(buffer);
    let offset = 0;

    // Check Header "MThd"
    const headerChunkId = SimpleMidiParser.readString(data, offset, 4);
    offset += 4;
    if (headerChunkId !== 'MThd') {
      throw new Error('Not a valid MIDI file: Missing MThd chunk');
    }

    const headerLength = data.getUint32(offset);
    offset += 4;
    const format = data.getUint16(offset);
    offset += 2;
    const numTracks = data.getUint16(offset);
    offset += 2;
    const timeDivision = data.getUint16(offset);
    offset += 2;

    const ticksPerQuarterNote = (timeDivision & 0x8000) === 0 ? timeDivision : 480;

    // Skip extra header bytes if any
    offset += (headerLength - 6);

    const parsedTracks: ParsedMidiTrack[] = [];

    // Parse Track Chunks "MTrk"
    for (let t = 0; t < numTracks && offset < data.byteLength; t++) {
      if (offset + 8 > data.byteLength) break;
      const chunkId = SimpleMidiParser.readString(data, offset, 4);
      offset += 4;
      const chunkLength = data.getUint32(offset);
      offset += 4;

      if (chunkId !== 'MTrk') {
        // Skip unknown chunk
        offset += chunkLength;
        continue;
      }

      const trackEnd = Math.min(offset + chunkLength, data.byteLength);
      const trackNotes: ParsedMidiNote[] = [];
      let trackName = `Track ${t + 1}`;
      let detectedChannel = 0;

      let currentTick = 0;
      let runningStatus = 0;

      // Active notes map for matching note-on with note-off: channel_pitch -> { startTick, velocity }
      const activeNotes = new Map<string, { startTick: number; velocity: number }>();

      while (offset < trackEnd) {
        // 1. Read Delta Time (Variable Length Quantity)
        const { value: deltaTicks, bytesRead: dtBytes } = SimpleMidiParser.readVLQ(data, offset);
        offset += dtBytes;
        currentTick += deltaTicks;

        if (offset >= trackEnd) break;

        // 2. Read Event Status Byte
        let status = data.getUint8(offset);

        if (status >= 0x80) {
          runningStatus = status;
          offset++;
        } else {
          // Running status
          status = runningStatus;
        }

        // Meta Events (0xFF)
        if (status === 0xFF) {
          const metaType = data.getUint8(offset++);
          const { value: metaLen, bytesRead: mlBytes } = SimpleMidiParser.readVLQ(data, offset);
          offset += mlBytes;

          if (metaType === 0x03) {
            // Track Name
            trackName = SimpleMidiParser.readString(data, offset, metaLen);
          }
          offset += metaLen;
          continue;
        }

        // SysEx Events (0xF0 or 0xF7)
        if (status === 0xF0 || status === 0xF7) {
          const { value: sysexLen, bytesRead: slBytes } = SimpleMidiParser.readVLQ(data, offset);
          offset += slBytes + sysexLen;
          continue;
        }

        // MIDI Channel Voice Messages
        const messageType = status & 0xF0;
        const channel = status & 0x0F;
        detectedChannel = channel;

        if (messageType === 0x90) {
          // Note On
          const noteNumber = data.getUint8(offset++);
          const velocity = data.getUint8(offset++);
          const key = `${channel}_${noteNumber}`;

          if (velocity > 0) {
            activeNotes.set(key, { startTick: currentTick, velocity });
          } else {
            // Velocity 0 is note-off
            const active = activeNotes.get(key);
            if (active) {
              const durTicks = Math.max(ticksPerQuarterNote / 8, currentTick - active.startTick);
              trackNotes.push({
                note: noteNumber,
                velocity: active.velocity,
                startBeats: active.startTick / ticksPerQuarterNote,
                durationBeats: durTicks / ticksPerQuarterNote,
                channel
              });
              activeNotes.delete(key);
            }
          }
        } else if (messageType === 0x80) {
          // Note Off
          const noteNumber = data.getUint8(offset++);
          offset++; // Skip release velocity
          const key = `${channel}_${noteNumber}`;
          const active = activeNotes.get(key);
          if (active) {
            const durTicks = Math.max(ticksPerQuarterNote / 8, currentTick - active.startTick);
            trackNotes.push({
              note: noteNumber,
              velocity: active.velocity,
              startBeats: active.startTick / ticksPerQuarterNote,
              durationBeats: durTicks / ticksPerQuarterNote,
              channel
            });
            activeNotes.delete(key);
          }
        } else if (messageType === 0xA0 || messageType === 0xB0 || messageType === 0xE0) {
          // Polyphonic key pressure, Control Change, Pitch Wheel (2 bytes)
          offset += 2;
        } else if (messageType === 0xC0 || messageType === 0xD0) {
          // Program Change, Channel Pressure (1 byte)
          offset += 1;
        }
      }

      // Close any hanging active notes
      activeNotes.forEach((active, key) => {
        const [chStr, noteStr] = key.split('_');
        trackNotes.push({
          note: Number(noteStr),
          velocity: active.velocity,
          startBeats: active.startTick / ticksPerQuarterNote,
          durationBeats: 1.0,
          channel: Number(chStr)
        });
      });

      if (trackNotes.length > 0 || parsedTracks.length === 0) {
        parsedTracks.push({
          trackName: trackName || `Track ${t + 1}`,
          channel: detectedChannel,
          notes: trackNotes
        });
      }
    }

    return {
      format,
      numTracks: parsedTracks.length,
      ticksPerQuarterNote,
      tracks: parsedTracks
    };
  }

  private static readString(data: DataView, offset: number, length: number): string {
    let str = '';
    for (let i = 0; i < length && offset + i < data.byteLength; i++) {
      str += String.fromCharCode(data.getUint8(offset + i));
    }
    return str;
  }

  private static readVLQ(data: DataView, offset: number): { value: number; bytesRead: number } {
    let value = 0;
    let bytesRead = 0;
    let byte = 0;
    do {
      if (offset + bytesRead >= data.byteLength) break;
      byte = data.getUint8(offset + bytesRead);
      value = (value << 7) | (byte & 0x7F);
      bytesRead++;
    } while ((byte & 0x80) !== 0 && bytesRead < 4);

    return { value, bytesRead };
  }
}

