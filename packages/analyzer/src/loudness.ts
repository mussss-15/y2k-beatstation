/**
 * MST-02, MST-03, MST-05: ITU-R BS.1770-4 Loudness Meter, 4x Oversampled True Peak,
 * Stereo Correlation, Vectorscope Points, and Loudness-Matched A/B Gain.
 */

export interface LoudnessMetrics {
  integratedLufs: number;
  momentaryMaxLufs: number;
  shortTermMaxLufs: number;
  lra: number;
  truePeakDbtp: number;
  rmsDbfs: number;
  correlation: number;
  lowBandCorrelation120Hz: number;
  monoCollapseLossLu: number;
}

class Biquad64 {
  private z1 = 0;
  private z2 = 0;

  constructor(
    private readonly b0: number,
    private readonly b1: number,
    private readonly b2: number,
    private readonly a1: number,
    private readonly a2: number,
  ) {}

  process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

function makeKFilters(sampleRate: number): [Biquad64, Biquad64] {
  if (Math.abs(sampleRate - 48_000) < 1) {
    return [
      new Biquad64(
        1.53512485958697,
        -2.69169618940638,
        1.19839281085285,
        -1.69065929318241,
        0.73248077421585,
      ),
      new Biquad64(1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621),
    ];
  }
  const f0 = 1681.974450955533;
  const g = 3.999843853973347;
  const q = 0.7071752369554196;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const vh = Math.pow(10, g / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k / q + k * k;

  const f0Hp = 38.13547087602444;
  const qHp = 0.5003270373238773;
  const k2 = Math.tan((Math.PI * f0Hp) / sampleRate);
  const hpA0 = 1 + k2 / qHp + k2 * k2;

  return [
    new Biquad64(
      (vh + (vb * k) / q + k * k) / a0,
      (2 * (k * k - vh)) / a0,
      (vh - (vb * k) / q + k * k) / a0,
      (2 * (k * k - 1)) / a0,
      (1 - k / q + k * k) / a0,
    ),
    new Biquad64(
      1 / hpA0,
      -2 / hpA0,
      1 / hpA0,
      (2 * (k2 * k2 - 1)) / hpA0,
      (1 - k2 / qHp + k2 * k2) / hpA0,
    ),
  ];
}

function peak4x(y0: number, y1: number, y2: number, y3: number): number {
  let p = Math.max(Math.abs(y1), Math.abs(y2));
  const c0 = y1;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  for (let k = 1; k < 4; k += 1) {
    const t = k * 0.25;
    const v = Math.abs(((c3 * t + c2) * t + c1) * t + c0);
    if (v > p) p = v;
  }
  return p;
}

function makeLp120(sr: number): Biquad64 {
  const w0 = (2 * Math.PI * 120) / sr;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / Math.SQRT2;
  const a0 = 1 + alpha;
  return new Biquad64(
    (1 - cw) / 2 / a0,
    (1 - cw) / a0,
    (1 - cw) / 2 / a0,
    (-2 * cw) / a0,
    (1 - alpha) / a0,
  );
}

/**
 * Full ITU-R BS.1770-4 loudness, 4x True Peak, correlation, and mono-collapse analyzer (MST-02, MST-03).
 */
export function measureBs1770Stereo(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): LoudnessMetrics {
  const n = Math.min(left.length, right.length);
  if (n === 0) {
    return {
      integratedLufs: -70,
      momentaryMaxLufs: -70,
      shortTermMaxLufs: -70,
      lra: 0,
      truePeakDbtp: -120,
      rmsDbfs: -120,
      correlation: 1,
      lowBandCorrelation120Hz: 1,
      monoCollapseLossLu: 0,
    };
  }

  const [fl1, fl2] = makeKFilters(sampleRate);
  const [fr1, fr2] = makeKFilters(sampleRate);
  const [fm1, fm2] = makeKFilters(sampleRate);
  const lpL = makeLp120(sampleRate);
  const lpR = makeLp120(sampleRate);

  const kl = new Float64Array(n);
  const kr = new Float64Array(n);
  const km = new Float64Array(n);

  let maxTp = 1e-9;
  let sumSq = 0;
  let dot = 0;
  let eL = 0;
  let eR = 0;
  let lowDot = 0;
  let lowEL = 0;
  let lowER = 0;

  let l0 = 0;
  let l1 = 0;
  let l2 = 0;
  let r0 = 0;
  let r1 = 0;
  let r2 = 0;

  for (let i = 0; i < n; i += 1) {
    const sl = left[i] ?? 0;
    const srV = right[i] ?? 0;
    const mono = 0.5 * (sl + srV);
    kl[i] = fl2.process(fl1.process(sl));
    kr[i] = fr2.process(fr1.process(srV));
    km[i] = fm2.process(fm1.process(mono));

    const tp =
      i >= 3
        ? Math.max(peak4x(l2, l1, l0, sl), peak4x(r2, r1, r0, srV))
        : Math.max(Math.abs(sl), Math.abs(srV));
    if (tp > maxTp) maxTp = tp;
    l2 = l1;
    l1 = l0;
    l0 = sl;
    r2 = r1;
    r1 = r0;
    r0 = srV;

    sumSq += 0.5 * (sl * sl + srV * srV);
    dot += sl * srV;
    eL += sl * sl;
    eR += srV * srV;

    const ll = lpL.process(sl);
    const lr = lpR.process(srV);
    lowDot += ll * lr;
    lowEL += ll * ll;
    lowER += lr * lr;
  }

  const blockLen = Math.max(1, Math.round(sampleRate * 0.4));
  const hop = Math.max(1, Math.round(sampleRate * 0.1));
  const blockZ: number[] = [];
  const monoBlockZ: number[] = [];
  let momentaryMaxLufs = -70;

  for (let pos = 0; pos + blockLen <= n; pos += hop) {
    let zStereo = 0;
    let zMono = 0;
    for (let i = pos; i < pos + blockLen; i += 1) {
      const a = kl[i] ?? 0;
      const b = kr[i] ?? 0;
      const m = km[i] ?? 0;
      zStereo += a * a + b * b;
      zMono += 2 * m * m;
    }
    zStereo /= blockLen;
    zMono /= blockLen;
    const lufs = -0.691 + 10 * Math.log10(Math.max(1e-18, zStereo));
    if (lufs > momentaryMaxLufs) momentaryMaxLufs = lufs;
    if (lufs > -70) {
      blockZ.push(zStereo);
      monoBlockZ.push(zMono);
    }
  }

  // Short-term max (3s = 30 hops of 100ms)
  let shortTermMaxLufs = momentaryMaxLufs;
  const stLen = Math.round(sampleRate * 3.0);
  if (n >= stLen) {
    shortTermMaxLufs = -70;
    for (let pos = 0; pos + stLen <= n; pos += hop * 5) {
      let z = 0;
      for (let i = pos; i < pos + stLen; i += 1) {
        const a = kl[i] ?? 0;
        const b = kr[i] ?? 0;
        z += a * a + b * b;
      }
      const stLufs = -0.691 + 10 * Math.log10(Math.max(1e-18, z / stLen));
      if (stLufs > shortTermMaxLufs) shortTermMaxLufs = stLufs;
    }
  }

  let integratedLufs = -70;
  let monoIntegratedLufs = -70;
  let lra = 0;

  if (blockZ.length > 0) {
    const meanAbs = blockZ.reduce((a, b) => a + b, 0) / blockZ.length;
    const relThreshLufs = -0.691 + 10 * Math.log10(Math.max(1e-18, meanAbs)) - 10;
    const relThreshZ = Math.pow(10, (relThreshLufs + 0.691) / 10);

    const gated: number[] = [];
    const monoGated: number[] = [];
    for (let i = 0; i < blockZ.length; i += 1) {
      const z = blockZ[i] ?? 0;
      if (z >= relThreshZ) {
        gated.push(z);
        monoGated.push(monoBlockZ[i] ?? 0);
      }
    }
    const useZ = gated.length > 0 ? gated : blockZ;
    const useM = monoGated.length > 0 ? monoGated : monoBlockZ;
    const finalZ = useZ.reduce((a, b) => a + b, 0) / useZ.length;
    const finalM = useM.reduce((a, b) => a + b, 0) / useM.length;
    integratedLufs = -0.691 + 10 * Math.log10(Math.max(1e-18, finalZ));
    monoIntegratedLufs = -0.691 + 10 * Math.log10(Math.max(1e-18, finalM));

    const lufsList = useZ
      .map((z) => -0.691 + 10 * Math.log10(Math.max(1e-18, z)))
      .sort((a, b) => a - b);
    if (lufsList.length >= 2) {
      const p10 = lufsList[Math.floor(lufsList.length * 0.1)] ?? 0;
      const p95 = lufsList[Math.min(lufsList.length - 1, Math.floor(lufsList.length * 0.95))] ?? 0;
      lra = Math.max(0, p95 - p10);
    }
  }

  return {
    integratedLufs,
    momentaryMaxLufs,
    shortTermMaxLufs,
    lra,
    truePeakDbtp: 20 * Math.log10(maxTp),
    rmsDbfs: 20 * Math.log10(Math.max(1e-12, Math.sqrt(sumSq / n))),
    correlation: eL > 1e-12 && eR > 1e-12 ? dot / Math.sqrt(eL * eR) : 1,
    lowBandCorrelation120Hz: lowEL > 1e-12 && lowER > 1e-12 ? lowDot / Math.sqrt(lowEL * lowER) : 1,
    monoCollapseLossLu: Math.max(0, integratedLufs - monoIntegratedLufs),
  };
}

/**
 * MST-05: Computes linear gain trim to loudness-match signal B to signal A (equal LUFS A/B).
 */
export function computeLoudnessMatchGain(targetLufs: number, sourceLufs: number): number {
  const diffDb = Math.max(-24, Math.min(24, targetLufs - sourceLufs));
  return Math.pow(10, diffDb / 20);
}
