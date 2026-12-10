import { describe, expect, it } from 'vitest';
import {
  blendshapeJawOpen,
  blendshapeSmile,
  coverMap,
  detectInAppBrowser,
  eulerFromMatrix,
  fitScale,
  initialSmileGate,
  INNER_LIP_CONTOUR,
  landmarkTurnSign,
  lerpTowards,
  mouthGeometry,
  normaliseOpen,
  normaliseOpenScaled,
  smileRatio,
  TRYON_TUNING,
  updateSmileGate,
  type Landmark,
  type SmileGate,
} from './fit';

/** A face's worth of landmarks with only the indices the fit reads filled in. */
function landmarks(patch: Partial<Record<number, { x: number; y: number }>>): Landmark[] {
  const list: Landmark[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  for (const [index, point] of Object.entries(patch)) {
    if (!point) continue;
    list[Number(index)] = { x: point.x ?? 0.5, y: point.y ?? 0.5, z: 0 };
  }
  return list;
}

describe('mouthGeometry', () => {
  it('measures centre, width, roll and gap from the lip landmarks', () => {
    // Mouth corners at (0.4, 0.5) and (0.6, 0.5) of a 1000x500 frame;
    // upper lip (0.5, 0.45), lower lip (0.5, 0.55).
    const geometry = mouthGeometry(
      landmarks({ 61: { x: 0.4, y: 0.5 }, 291: { x: 0.6, y: 0.5 }, 13: { x: 0.5, y: 0.45 }, 14: { x: 0.5, y: 0.55 } }),
      1000,
      500,
    );
    expect(geometry.centreX).toBe(500);
    expect(geometry.centreY).toBe(250);
    expect(geometry.widthPx).toBe(200);
    expect(geometry.rollRad).toBe(0);
    expect(geometry.gapPx).toBe(50);
  });

  it('anchors the bite line below the opening centre (FIX_PLAN §1.3 step 3)', () => {
    // Upper lip y=225, gap=50: biteY = 225 + 0.55 × 50 = 252.5, below the
    // opening centre (250) — upper crowns are taller than lower crowns.
    const geometry = mouthGeometry(
      landmarks({ 61: { x: 0.4, y: 0.5 }, 291: { x: 0.6, y: 0.5 }, 13: { x: 0.5, y: 0.45 }, 14: { x: 0.5, y: 0.55 } }),
      1000,
      500,
    );
    expect(geometry.biteY).toBeCloseTo(252.5);
    expect(geometry.biteY).toBeGreaterThan(geometry.centreY);
  });

  it('rolls with the mouth corners', () => {
    const geometry = mouthGeometry(
      landmarks({ 61: { x: 0.4, y: 0.6 }, 291: { x: 0.6, y: 0.4 }, 13: { x: 0.5, y: 0.5 }, 14: { x: 0.5, y: 0.5 } }),
      1000,
      1000,
    );
    expect(geometry.rollRad).toBeCloseTo(Math.atan2(-200, 200));
  });
});

describe('normaliseOpen', () => {
  it('is 0 closed, 1 open, clamped outside', () => {
    expect(normaliseOpen(2, 2, 30)).toBe(0);
    expect(normaliseOpen(30, 2, 30)).toBe(1);
    expect(normaliseOpen(16, 2, 30)).toBeCloseTo(0.5);
    expect(normaliseOpen(0, 2, 30)).toBe(0);
    expect(normaliseOpen(99, 2, 30)).toBe(1);
  });

  it('scales with mouth width', () => {
    expect(normaliseOpenScaled(50, 200)).toBe(1);
    expect(normaliseOpenScaled(4, 200)).toBe(0);
    expect(normaliseOpenScaled(27, 200)).toBeCloseTo(0.5);
  });
});

describe('blendshapeJawOpen', () => {
  it('finds jawOpen and returns null when absent', () => {
    expect(blendshapeJawOpen([{ categoryName: 'jawOpen', score: 0.42 }])).toBe(0.42);
    expect(blendshapeJawOpen([{ categoryName: 'mouthSmileLeft', score: 0.9 }])).toBeNull();
    expect(blendshapeJawOpen(undefined)).toBeNull();
  });
});

describe('blendshapeSmile', () => {
  it('finds mouthSmileLeft/Right and returns nulls when absent', () => {
    expect(blendshapeSmile([{ categoryName: 'mouthSmileLeft', score: 0.8 }, { categoryName: 'mouthSmileRight', score: 0.7 }])).toEqual({ left: 0.8, right: 0.7 });
    expect(blendshapeSmile([{ categoryName: 'jawOpen', score: 0.42 }])).toEqual({ left: null, right: null });
    expect(blendshapeSmile(undefined)).toEqual({ left: null, right: null });
  });
});

describe('smileRatio', () => {
  it('is the lip gap over the mouth width, 0 on a zero width', () => {
    expect(smileRatio(24, 200)).toBeCloseTo(0.12);
    expect(smileRatio(16, 200)).toBeCloseTo(0.08);
    expect(smileRatio(24, 0)).toBe(0);
  });
});

describe('INNER_LIP_CONTOUR', () => {
  it('is the 20-point inner-lip loop including 13 and 14', () => {
    expect(INNER_LIP_CONTOUR).toHaveLength(20);
    expect(INNER_LIP_CONTOUR).toContain(13);
    expect(INNER_LIP_CONTOUR).toContain(14);
  });
});

describe('eulerFromMatrix', () => {
  /** Column-major 4x4 for Rz(roll) · Ry(yaw) · Rx(pitch), built by hand. */
  const matrix = (pitch: number, yaw: number, roll: number) => {
    const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
    // R = Rz·Ry·Rx, rows:
    // [cr*cy, cr*sy*sp - sr*cp, cr*sy*cp + sr*sp]
    // [sr*cy, sr*sy*sp + cr*cp, sr*sy*cp - cr*sp]
    // [-sy,   cy*sp,            cy*cp]
    const rows = [
      [cr * cy, cr * sy * sp - sr * cp, cr * sy * cp + sr * sp],
      [sr * cy, sr * sy * sp + cr * cp, sr * sy * cp - cr * sp],
      [-sy, cy * sp, cy * cp],
    ];
    const data = new Array(16).fill(0);
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) data[col * 4 + row] = rows[row][col];
    data[15] = 1;
    return data;
  };

  it('recovers yaw, pitch and roll', () => {
    const { yaw, pitch, roll } = eulerFromMatrix(matrix(0.2, 0.5, 0.3));
    expect(pitch).toBeCloseTo(0.2);
    expect(yaw).toBeCloseTo(0.5);
    expect(roll).toBeCloseTo(0.3);
  });

  it('is identity for a frontal face', () => {
    const { yaw, pitch, roll } = eulerFromMatrix(matrix(0, 0, 0));
    expect(yaw).toBe(0);
    expect(pitch).toBe(0);
    expect(roll).toBe(0);
  });

  it('tolerates the matrix scale (canonical metres → image space)', () => {
    const scaled = matrix(0.1, -0.4, 0).map((value, index) => (index < 12 && index % 4 < 3 ? value * 120 : value));
    const { yaw, pitch } = eulerFromMatrix(scaled);
    expect(yaw).toBeCloseTo(-0.4);
    expect(pitch).toBeCloseTo(0.1);
  });
});

describe('landmarkTurnSign', () => {
  it('reads the nose shift against the face centre', () => {
    const turned = landmarks({ 1: { x: 0.6, y: 0.5 }, 234: { x: 0.3, y: 0.5 }, 454: { x: 0.7, y: 0.5 } });
    expect(landmarkTurnSign(turned)).toBe(1);
    const frontal = landmarks({ 1: { x: 0.5, y: 0.5 }, 234: { x: 0.3, y: 0.5 }, 454: { x: 0.7, y: 0.5 } });
    expect(landmarkTurnSign(frontal)).toBe(0);
  });
});

describe('updateSmileGate', () => {
  const smile = (nowMs: number) => ({ r: 0.2, facePresent: true, yawOk: true, nowMs });
  const closed = (nowMs: number) => ({ r: 0.02, facePresent: true, yawOk: true, nowMs });

  it('stays hidden on a closed mouth', () => {
    let gate = initialSmileGate;
    for (let frame = 0; frame < 10; frame++) gate = updateSmileGate(gate, closed(frame * 16));
    expect(gate.state).toBe('hidden');
    expect(gate.showCount).toBe(0);
  });

  it('needs 3 consecutive frames at/above showSmileR to start fading in', () => {
    let gate = initialSmileGate;
    gate = updateSmileGate(gate, smile(0));
    gate = updateSmileGate(gate, smile(16));
    expect(gate.state).toBe('hidden');
    expect(gate.showCount).toBe(2);
    gate = updateSmileGate(gate, smile(32));
    expect(gate.state).toBe('fading-in');
    expect(gate.transitionAtMs).toBe(32);
  });

  it('resets the show count when the smile drops before the 3rd frame', () => {
    let gate = initialSmileGate;
    gate = updateSmileGate(gate, smile(0));
    gate = updateSmileGate(gate, smile(16));
    gate = updateSmileGate(gate, closed(32));
    expect(gate.state).toBe('hidden');
    expect(gate.showCount).toBe(0);
  });

  it('fades in to visible after fadeInMs', () => {
    let gate: SmileGate = { ...initialSmileGate, state: 'fading-in' as const, transitionAtMs: 100 };
    gate = updateSmileGate(gate, smile(100 + TRYON_TUNING.fadeInMs - 1));
    expect(gate.state).toBe('fading-in');
    gate = updateSmileGate(gate, smile(100 + TRYON_TUNING.fadeInMs));
    expect(gate.state).toBe('visible');
  });

  it('rides through a mid-band dip while visible (hysteresis)', () => {
    // r = 0.10 sits between hide (0.08) and show (0.12): neither condition.
    let gate: SmileGate = { ...initialSmileGate, state: 'visible' as const };
    for (let frame = 0; frame < 10; frame++) {
      gate = updateSmileGate(gate, { r: 0.1, facePresent: true, yawOk: true, nowMs: frame * 16 });
    }
    expect(gate.state).toBe('visible');
    expect(gate.hideCount).toBe(0);
  });

  it('needs 5 consecutive frames at/below hideSmileR to start fading out', () => {
    let gate: SmileGate = { ...initialSmileGate, state: 'visible' as const };
    for (let frame = 0; frame < 4; frame++) {
      gate = updateSmileGate(gate, closed(frame * 16));
      expect(gate.state).toBe('visible');
    }
    expect(gate.hideCount).toBe(4);
    gate = updateSmileGate(gate, closed(4 * 16));
    expect(gate.state).toBe('fading-out');
  });

  it('fades out to hidden after fadeOutMs', () => {
    let gate: SmileGate = { ...initialSmileGate, state: 'fading-out' as const, transitionAtMs: 100 };
    gate = updateSmileGate(gate, closed(100 + TRYON_TUNING.fadeOutMs - 1));
    expect(gate.state).toBe('fading-out');
    gate = updateSmileGate(gate, closed(100 + TRYON_TUNING.fadeOutMs));
    expect(gate.state).toBe('hidden');
  });

  it('treats a large turn like a closed mouth (yaw gate stays)', () => {
    let gate: SmileGate = { ...initialSmileGate, state: 'visible' as const };
    for (let frame = 0; frame < 5; frame++) {
      gate = updateSmileGate(gate, { r: 0.2, facePresent: true, yawOk: false, nowMs: frame * 16 });
    }
    expect(gate.state).toBe('fading-out');
    // And a turned face never starts fading in.
    gate = initialSmileGate;
    for (let frame = 0; frame < 5; frame++) {
      gate = updateSmileGate(gate, { r: 0.2, facePresent: true, yawOk: false, nowMs: frame * 16 });
    }
    expect(gate.state).toBe('hidden');
  });

  it('treats a lost face like a closed mouth', () => {
    let gate: SmileGate = { ...initialSmileGate, state: 'visible' as const };
    for (let frame = 0; frame < 5; frame++) {
      gate = updateSmileGate(gate, { r: 0.2, facePresent: false, yawOk: true, nowMs: frame * 16 });
    }
    expect(gate.state).toBe('fading-out');
  });

  it('stays hidden on a smile when the mask says no teeth (teeth confirmation)', () => {
    // Wide-open mouth, but the segmenter sees no teeth: the grillz must
    // not appear — r is only a proxy for teeth, the mask is direct.
    let gate = initialSmileGate;
    for (let frame = 0; frame < 10; frame++) {
      gate = updateSmileGate(gate, { ...smile(frame * 16), teeth: { known: true, present: false } });
    }
    expect(gate.state).toBe('hidden');
  });

  it('shows on a smile when the mask confirms teeth', () => {
    let gate = initialSmileGate;
    for (let frame = 0; frame < 3; frame++) {
      gate = updateSmileGate(gate, { ...smile(frame * 16), teeth: { known: true, present: true } });
    }
    expect(gate.state).toBe('fading-in');
  });

  it('is fail-open while the segmenter is unknown (behaves exactly as before)', () => {
    let gate = initialSmileGate;
    for (let frame = 0; frame < 3; frame++) {
      gate = updateSmileGate(gate, { ...smile(frame * 16), teeth: { known: false, present: false } });
    }
    expect(gate.state).toBe('fading-in');
    // And omitting the field entirely is the same.
    gate = initialSmileGate;
    for (let frame = 0; frame < 3; frame++) gate = updateSmileGate(gate, smile(frame * 16));
    expect(gate.state).toBe('fading-in');
  });

  it('hides when the mask empties while visible, even if the mouth stays open', () => {
    let gate: SmileGate = { ...initialSmileGate, state: 'visible' as const };
    for (let frame = 0; frame < 5; frame++) {
      gate = updateSmileGate(gate, { ...smile(frame * 16), teeth: { known: true, present: false } });
    }
    expect(gate.state).toBe('fading-out');
  });
});

describe('fitScale', () => {
  it('scales piece width to mouth width, and never divides by zero', () => {
    expect(fitScale(200, 100)).toBe(2);
    expect(fitScale(200, 0)).toBe(1);
  });
});

describe('lerpTowards', () => {
  it('moves a fraction of the way to the target', () => {
    expect(lerpTowards(0, 10, 0.5)).toBe(5);
    expect(lerpTowards(10, 10, 0.5)).toBe(10);
  });
});

describe('coverMap', () => {
  it('maps video pixels onto a cover-fitted element', () => {
    // 1280x720 video in a 400x800 portrait element: scale = 800/720, cropped left/right.
    const mapped = coverMap(640, 360, 1280, 720, 400, 800);
    expect(mapped.scale).toBeCloseTo(800 / 720);
    expect(mapped.x).toBeCloseTo(200);
    expect(mapped.y).toBeCloseTo(400);
  });
});

describe('detectInAppBrowser', () => {
  it('names Instagram, TikTok, Facebook, and plain Safari', () => {
    expect(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 1.0')).toBe('instagram');
    expect(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_1.0')).toBe('tiktok');
    expect(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS]')).toBe('facebook');
    expect(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1')).toBeNull();
  });
});
