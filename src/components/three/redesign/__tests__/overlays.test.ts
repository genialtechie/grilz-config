import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Look } from '../look';
import { across } from '../overlays';
import { buildPiece, setJaw } from '../piece';
import { SIDE } from '../sculpt';

const plain = new THREE.MeshBasicMaterial();
const piece = buildPiece({ resinTooth: plain, resinBack: plain, resinGum: plain, resinBlock: plain, depthOnly: plain } as unknown as Look);

describe('laying letters and pictures across teeth', () => {
  it('measures the lower row as it sits with the mouth closed, and leaves the jaw as it was', () => {
    const run = [22, 23, 24, 25].map((index) => ({ slot: piece.teeth[index], def: piece.teeth[index].def, rise: SIDE.deep }));
    const box = () => {
      const { a0, a1, b0, b1 } = across(piece, run, 0.3, 0.09);
      return [a0, a1, b0, b1];
    };
    setJaw(piece, 0);
    const closed = box();
    setJaw(piece, 1);
    piece.root.updateMatrixWorld(true);
    const jaw = piece.jaw.matrixWorld.clone();
    box().forEach((side, k) => expect(side).toBeCloseTo(closed[k], 6));
    expect(piece.jaw.rotation.x).toBeGreaterThan(0);
    expect(piece.jaw.matrixWorld.equals(jaw)).toBe(true);
  });
});
