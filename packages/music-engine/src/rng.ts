const MASK64 = 0xffffffffffffffffn;
const MASK32 = 0xffffffffn;
const MULT = 6364136223846793005n;

/**
 * Exact BigInt port of Rust `Pcg32` (ARC-05), ensuring identical PRNG streams
 * between the TypeScript music engine and the Rust DSP core.
 */
export class Pcg32 {
  private state: bigint;
  private readonly inc: bigint;

  constructor(seed: number | bigint, stream: number | bigint = 1n) {
    this.state = 0n;
    this.inc = ((BigInt(stream) << 1n) | 1n) & MASK64;
    this.nextU32();
    this.state = (this.state + (BigInt(seed) & MASK64)) & MASK64;
    this.nextU32();
  }

  nextU32(): number {
    const old = this.state;
    this.state = (old * MULT + this.inc) & MASK64;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & MASK32);
    const rot = Number((old >> 59n) & 31n);
    return ((xorshifted >>> rot) | (xorshifted << ((-rot) & 31))) >>> 0;
  }

  nextFloat(): number {
    return (this.nextU32() >>> 8) * (1 / 16_777_216);
  }

  nextRange(minInclusive: number, maxExclusive: number): number {
    return minInclusive + this.nextFloat() * (maxExclusive - minInclusive);
  }

  nextInt(minInclusive: number, maxInclusive: number): number {
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + (this.nextU32() % span);
  }
}
