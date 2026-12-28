/**
 * MST-06: Rule-based Thai Mix Doctor.
 * Every diagnosis strictly cites measured acoustic values (no guessing) and offers
 * an actionable, undoable parameter fix patch.
 */

import type { LoudnessMetrics } from './loudness.js';

export interface BandEnergiesDb {
  sub: number;   // 20-60 Hz
  low: number;   // 60-250 Hz
  mid: number;   // 250-2000 Hz
  hiMid: number; // 2000-6000 Hz
  air: number;   // 6000-16000 Hz
}

export interface MixDoctorFix {
  targetTrackIndex: number | 'master';
  param: string;
  deltaOrValue: number;
  labelTh: string;
}

export interface MixDoctorIssue {
  id: string;
  severity: 'warn' | 'critical';
  messageTh: string;
  measuredValue: string;
  fix: MixDoctorFix;
}

export function runMixDoctor(input: {
  loudness: LoudnessMetrics;
  bands: BandEnergiesDb;
  kickLowOverlapDb?: number;
  masterMode: 'vocal_ready' | 'loud_demo';
  dcOffset: number;
}): MixDoctorIssue[] {
  const issues: MixDoctorIssue[] = [];

  // 1. Kick/Bass low-end masking around 60 Hz
  if ((input.kickLowOverlapDb ?? -99) > -14) {
    const val = (input.kickLowOverlapDb ?? -14).toFixed(1);
    issues.push({
      id: 'kick-bass-collision',
      severity: 'warn',
      messageTh: `Kick กับ Bass ชนกันที่ย่าน ~60 Hz (พลังงานทับซ้อน ${val} dBFS) แนะนำเปิด Sidechain Kick→Bass`,
      measuredValue: `${val} dBFS`,
      fix: {
        targetTrackIndex: 9,
        param: 'sidechain_ratio',
        deltaOrValue: 4.5,
        labelTh: 'เพิ่ม Sidechain Kick→Bass (4.5:1)',
      },
    });
  }

  // 2. Sub-120 Hz stereo width issue
  if (input.loudness.lowBandCorrelation120Hz < 0.9) {
    const corr = input.loudness.lowBandCorrelation120Hz.toFixed(2);
    issues.push({
      id: 'sub-stereo-width',
      severity: 'critical',
      messageTh: `ย่านต่ำใต้ 120 Hz กว้างเกินไป (correlation ${corr} < 0.90) อาจหายเวลาเปิดบนลำโพงโมโน`,
      measuredValue: `corr=${corr}`,
      fix: {
        targetTrackIndex: 9,
        param: 'width',
        deltaOrValue: 0,
        labelTh: 'บีบเบสให้เป็นโมโนใต้ 120 Hz',
      },
    });
  }

  // 3. Stereo phase cancellation
  if (input.loudness.correlation < 0.2 || input.loudness.monoCollapseLossLu > 3.0) {
    const corr = input.loudness.correlation.toFixed(2);
    const loss = input.loudness.monoCollapseLossLu.toFixed(1);
    issues.push({
      id: 'stereo-phase',
      severity: 'critical',
      messageTh: `เฟสซ้าย-ขวาเริ่มหักล้างกัน (correlation ${corr}, รวมโมโนหาย ${loss} LU)`,
      measuredValue: `corr=${corr}, monoLoss=${loss} LU`,
      fix: {
        targetTrackIndex: 'master',
        param: 'width',
        deltaOrValue: 0.85,
        labelTh: 'ลด Master Width เหลือ 85%',
      },
    });
  }

  // 4. Harshness in 2-6 kHz
  if (input.bands.hiMid > -7.5) {
    const v = input.bands.hiMid.toFixed(1);
    issues.push({
      id: 'himid-harsh',
      severity: 'warn',
      messageTh: `ย่าน 2–6 kHz พุ่งสูง (${v} dB เทียบทั้งเพลง) อาจบาดหูบนลำโพงมือถือและทับเสียงร้อง`,
      measuredValue: `${v} dB`,
      fix: {
        targetTrackIndex: 'master',
        param: 'eq_mid_gain_db',
        deltaOrValue: -2.0,
        labelTh: 'ลด Master EQ ย่าน 2–4 kHz ลง 2 dB',
      },
    });
  }

  // 5. True peak ceiling / headroom
  const peakLimit = input.masterMode === 'vocal_ready' ? -3.0 : -0.8;
  if (input.loudness.truePeakDbtp > peakLimit) {
    const tp = input.loudness.truePeakDbtp.toFixed(2);
    issues.push({
      id: 'true-peak-ceiling',
      severity: 'critical',
      messageTh: `True Peak สูงเกินเกณฑ์ (${tp} dBTP > ${peakLimit.toFixed(1)} dBTP)`,
      measuredValue: `${tp} dBTP`,
      fix: {
        targetTrackIndex: 'master',
        param: 'ceiling_dbtp',
        deltaOrValue: peakLimit,
        labelTh: `ล็อกเพดาน Limiter ที่ ${peakLimit.toFixed(1)} dBTP`,
      },
    });
  }

  // 6. DC offset check
  if (Math.abs(input.dcOffset) > 0.001) {
    issues.push({
      id: 'dc-offset',
      severity: 'warn',
      messageTh: `พบ DC Offset (${input.dcOffset.toFixed(4)} > 0.001) แนะนำเปิด HPF 25 Hz`,
      measuredValue: input.dcOffset.toFixed(4),
      fix: {
        targetTrackIndex: 'master',
        param: 'hpf_hz',
        deltaOrValue: 25,
        labelTh: 'เปิด HPF 25 Hz ตัด DC',
      },
    });
  }

  return issues;
}
