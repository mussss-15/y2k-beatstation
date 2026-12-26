/**
 * Deterministic 64-bit FNV-1a PCM hash over stereo f32 samples (ARC-05, M0-02).
 * Works identically in Node, Web Worker, and AudioWorklet (zero WebCrypto dependency).
 */
export function hashStereoPcmF32(left: Float32Array, right: Float32Array): string {
  if (left.length !== right.length) {
    throw new Error(`Channel length mismatch: L=${left.length}, R=${right.length}`);
  }
  const u32L = new Uint32Array(left.buffer, left.byteOffset, left.length);
  const u32R = new Uint32Array(right.buffer, right.byteOffset, right.length);
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < u32L.length; i += 1) {
    // Normalize -0.0 (0x80000000) to +0.0 (0x00000000) for IEEE-754 stability
    const wl = u32L[i] === 0x80000000 ? 0 : (u32L[i] ?? 0);
    const wr = u32R[i] === 0x80000000 ? 0 : (u32R[i] ?? 0);
    h = ((h ^ BigInt(wl)) * prime) & mask;
    h = ((h ^ BigInt(wr)) * prime) & mask;
  }

  return h.toString(16).padStart(16, '0');
}
