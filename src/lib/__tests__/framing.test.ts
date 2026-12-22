import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { captureSide, fitDistance, frameTargetYOffset, MODEL_SIZE, VIEW_FRACTION, withCaptureFraming } from '../framing';

describe('framing', () => {
  const camera = () => new THREE.PerspectiveCamera(44, 1, 0.1, 100);

  it('fits the model inside the canvas on phones and wide screens', () => {
    const tan = Math.tan(THREE.MathUtils.degToRad(22));
    for (const [width, height] of [[390, 300], [1000, 800], [390, 700]]) {
      const distance = fitDistance(camera(), width, height, 0.82);
      // At the model's centre plane it never takes more than the asked share of either side.
      const visibleHeight = 2 * distance * tan;
      expect(MODEL_SIZE.height / visibleHeight).toBeLessThanOrEqual(0.82);
      expect(MODEL_SIZE.width / (visibleHeight * (width / height))).toBeLessThanOrEqual(0.82);
    }
  });

  it('captures from the original framing and gives the camera back', () => {
    const cam = camera();
    cam.position.set(1.2, 0.4, 3.1);
    cam.lookAt(0.3, 0.2, 0);
    const before = cam.position.clone();
    const seen = withCaptureFraming(cam, () => cam.position.length());
    expect(seen).toBeCloseTo(10, 5);
    expect(cam.position.equals(before)).toBe(true);
  });

  it('captures without the slide that makes room for the panel, then puts it back', () => {
    const cam = camera();
    cam.position.set(0, 0, 5);
    cam.setViewOffset(1200, 782, 196, 0, 1200, 782);
    const slid = cam.projectionMatrix.clone();
    const straight = withCaptureFraming(cam, () => cam.projectionMatrix.elements[8]);
    expect(straight).toBeCloseTo(0, 10);
    expect(slid.elements[8]).not.toBeCloseTo(0, 2);
    expect(cam.view).toMatchObject({ enabled: true, offsetX: 196 });
    expect(cam.projectionMatrix.equals(slid)).toBe(true);
  });

  it('crops the same square as before', () => {
    expect(captureSide(390, 235)).toBeCloseTo(145.7, 1);
    expect(captureSide(1000, 800)).toBeCloseTo(496, 1);
  });

  it('centres the piece in its band, as the shipped formula did', () => {
    const H = 400;
    const span = 12;
    const tan = Math.tan(THREE.MathUtils.degToRad(13));
    // The band the creator frames in: 60px down from the canvas top to 40px up from its bottom.
    const top = 60;
    const bottom = 360;
    const offset = frameTargetYOffset({ top, bottom, height: H, span, tan });
    // The old formula, in shares: -(bottomShare - topShare) * span * tan.
    const old = -((1 - bottom / H) - top / H) * span * tan;
    expect(offset).toBeCloseTo(old, 10);
    // And that offset puts the piece's centre on the band's centre on screen.
    const screenY = H / 2 + (offset * H) / (2 * span * tan);
    expect(screenY).toBeCloseTo((top + bottom) / 2, 6);
  });

  it('bottom-anchors the piece a fixed gap above the band’s bottom edge', () => {
    const H = 384;
    const span = 12.7;
    const tan = Math.tan(THREE.MathUtils.degToRad(13));
    const bottom = 384;
    const gapPx = 24;
    const offset = frameTargetYOffset({ top: 52, bottom, height: H, span, tan, anchor: 'bottom', gapPx });
    const screenY = H / 2 + (offset * H) / (2 * span * tan);
    const modelHalfPx = (MODEL_SIZE.height * H) / (4 * span * tan);
    expect(screenY).toBeCloseTo(bottom - gapPx - modelHalfPx, 6);
  });
});

describe('the opening poster', () => {
  it('has the model\'s own shape, so it lines up with the live view on any screen', async () => {
    const { POSTER_ASPECT } = await import('../poster');
    expect(POSTER_ASPECT).toBeCloseTo(MODEL_SIZE.width / MODEL_SIZE.height, 6);
  });

  it('is shown where the live piece will stand: same fill as the viewer, and the shell names the same file', async () => {
    const { POSTER_FILL, BAND_FILL, HOLDER_POSTER, posterRect } = await import('../poster');
    expect(POSTER_FILL).toBe(VIEW_FRACTION);
    const rect = posterRect({ top: 10, bottom: 110, left: 0, right: 300 });
    expect(rect.left + rect.width / 2).toBeCloseTo(150, 6);
    expect(rect.top + rect.height / 2).toBeCloseTo(60, 6);
    expect(rect.height).toBeCloseTo((100 * BAND_FILL) / POSTER_FILL, 6);
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/components/creator/CreatorShell.tsx', 'utf8')).toContain(HOLDER_POSTER);
  });

  it('exists only for the design the stills were taken of', async () => {
    const { posterFor } = await import('../poster');
    const tooth = { metal: 'rose', karat: '10k', type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite' } as const;
    expect(posterFor(tooth, { fangs: false, cut: 'deep' })).toBe('/assets/posters/set-rose.webp');
    expect(posterFor({ ...tooth, type: 'iced' }, { fangs: false, cut: 'deep' })).toBeNull();
    expect(posterFor({ ...tooth, style: 'open-face' }, { fangs: false, cut: 'deep' })).toBeNull();
    expect(posterFor(tooth, { fangs: false, cut: 'permanent' })).toBeNull();
  });
});
