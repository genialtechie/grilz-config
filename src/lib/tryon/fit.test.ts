import { describe, expect, it } from 'vitest';
import {
  blendshapeJawOpen,
  coverMap,
  detectInAppBrowser,
  eulerFromMatrix,
  fitScale,
  landmarkTurnSign,
  lerpTowards,
  mouthGeometry,
  normaliseOpen,
  normaliseOpenScaled,
  shouldShowGrillz,
  TRYON_TUNING,
  type Landmark,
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

describe('shouldShowGrillz', () => {
  it('hides on closed mouth, large turn, or no face', () => {
    expect(shouldShowGrillz(true, 0.5, 0)).toBe(true);
    expect(shouldShowGrillz(true, 0.1, 0)).toBe(false);
    expect(shouldShowGrillz(true, 0.5, (31 * Math.PI) / 180)).toBe(false);
    expect(shouldShowGrillz(false, 0.5, 0)).toBe(false);
    expect(shouldShowGrillz(true, TRYON_TUNING.hideOpenThreshold, TRYON_TUNING.maxYawRad)).toBe(true);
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
