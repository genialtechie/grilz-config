import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { chosen } from '../../components/creator/model';
import { buildShape, shapeCapMask } from '../../components/three/redesign/shapes';
import { fangOf, LOWER, SIDE, UPPER } from '../../components/three/redesign/sculpt';
import { buildPhotoPrompt, DEFAULT_SET, SHAPES, shapeOf, type ExtraId, type ShapeLook, type ToothDesign } from '../renderSpec';
import { toothCustomization } from '../toothCustomization';

const plain: ToothDesign = { metal: 'yellow', karat: '14k', type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite' };
const withExtras = (extras: ExtraId[], patch: Partial<ToothDesign> = {}): ToothDesign => ({ ...plain, extras, ...patch });

describe('hearts, stars and crosses (MAG-201)', () => {
  it('are made the way the tooth allows', () => {
    expect(shapeOf(withExtras(['heart']))).toEqual({ id: 'heart', look: 'cutout' });
    expect(shapeOf(withExtras(['star'], { style: 'open-face' }))).toEqual({ id: 'star', look: 'framed' });
    expect(shapeOf(withExtras(['cross', '3d'], { style: 'open-face' }))).toEqual({ id: 'cross', look: 'piece' });
    expect(shapeOf(withExtras(['heart'], { type: 'photo' }))?.look).toBe('raised');
    expect(shapeOf(withExtras(['heart'], { style: 'opals' }))?.look).toBe('raised');
    expect(shapeOf(withExtras(['heart'], { type: 'iced' }))).toBeNull();
    expect(shapeOf(withExtras(['3d', 'nugget']))).toBeNull();
    expect(toothCustomization(withExtras(['heart']), DEFAULT_SET, 7).shape).toEqual({ id: 'heart', look: 'cutout' });
  });

  it('go one to a tooth, so nobody pays for a shape that is not there', () => {
    const star = chosen(chosen(withExtras(['3d']), { g: 'extra', k: 'heart' }), { g: 'extra', k: 'star' });
    expect([...star.extras!].sort()).toEqual(['3d', 'star']);
    expect(chosen(star, { g: 'extra', k: 'star' }).extras).toEqual(['3d']);
  });

  it('fit every tooth, top and bottom, with no broken geometry', () => {
    for (const [defs, upper] of [[[...UPPER, fangOf(UPPER[2])], true], [LOWER, false]] as const) {
      for (const def of defs) {
        for (const id of SHAPES) {
          for (const look of ['cutout', 'framed', 'piece', 'raised'] as ShapeLook[]) {
            const [mesh] = buildShape(def, SIDE.deep, upper, id, look, new THREE.MeshBasicMaterial());
            const name = `${def[4]} ${id} ${look}`;
            const position = mesh.geometry.getAttribute('position');
            expect(position.count, name).toBeGreaterThan(0);
            expect(Array.from(position.array).every(Number.isFinite), name).toBe(true);
            mesh.geometry.computeBoundingBox();
            const size = mesh.geometry.boundingBox!.getSize(new THREE.Vector3());
            expect(size.x, name).toBeGreaterThan(0);
            expect(size.y, name).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('opens the cap for a cut-out and keeps most of the metal', () => {
    for (const id of SHAPES) {
      const data = shapeCapMask(UPPER[0], SIDE.deep, true, id, 'cutout')!.image.data as Uint8Array;
      let open = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 128) open += 1;
      expect(open / (data.length / 4), id).toBeGreaterThan(0.03);
      expect(open / (data.length / 4), id).toBeLessThan(0.3);
    }
    expect(shapeCapMask(UPPER[0], SIDE.deep, true, 'heart', 'framed')).toBeNull();
  });

  it('are described to the photo as they are made', () => {
    const prompt = (tooth: ToothDesign) => buildPhotoPrompt({ ...DEFAULT_SET, teeth: [{ index: 7, ...tooth }] });
    expect(prompt(withExtras(['heart']))).toContain('a heart cut clean through the middle of the metal cap');
    expect(prompt(withExtras(['cross'], { style: 'open-face' }))).toContain('a plain Latin cross in solid rounded polished metal standing in the open window');
    const piece = prompt(withExtras(['star', '3d']));
    expect(piece).toContain('a five-pointed star as the piece itself instead of a cap');
    expect(piece).not.toContain('raised three-dimensional shape');
    expect(prompt(plain)).not.toContain('every heart, star and cross');
  });
});
