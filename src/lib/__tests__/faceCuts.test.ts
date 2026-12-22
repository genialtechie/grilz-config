import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { chosen } from '../../components/creator/model';
import { faceCut } from '../../components/three/redesign/faceCuts';
import { mirrorOf, UPPER } from '../../components/three/redesign/sculpt';
import { buildPhotoPrompt, DEFAULT_SET, FACE_CUTS, faceCutOf, onePerTooth, type ExtraId, type ToothDesign } from '../renderSpec';
import { toothCustomization } from '../toothCustomization';

const plain: ToothDesign = { metal: 'yellow', karat: '14k', type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite' };
const withExtras = (extras: ExtraId[], patch: Partial<ToothDesign> = {}): ToothDesign => ({ ...plain, extras, ...patch });

describe('princess, pineapple and nugget (MAG-201)', () => {
  it('reach the 3D on metal teeth, never on iced ones', () => {
    for (const id of FACE_CUTS) {
      expect(toothCustomization(withExtras([id]), DEFAULT_SET, 7).faceCut).toBe(id);
      expect(toothCustomization(withExtras([id], { type: 'iced' }), DEFAULT_SET, 7).faceCut).toBeUndefined();
    }
    expect(faceCutOf(plain)).toBeNull();
  });

  it('go one to a tooth, and keep a heart picked with them', () => {
    const nugget = chosen(chosen(withExtras(['heart']), { g: 'extra', k: 'princess' }), { g: 'extra', k: 'nugget' });
    expect([...nugget.extras!].sort()).toEqual(['heart', 'nugget']);
    expect(chosen(nugget, { g: 'extra', k: 'nugget' }).extras).toEqual(['heart']);
    expect(onePerTooth(['heart', 'star', '3d', 'princess', 'nugget'])).toEqual(['heart', '3d', 'princess']);
  });

  it('are cut into the metal shader, a different pattern on each tooth', () => {
    const base = () => ({ uniforms: {}, vertexShader: 'varying vec3 vObj;\nvObj = position;', fragmentShader: 'varying vec3 vObj;\n#include <color_fragment>\n#include <normal_fragment_maps>' });
    for (const id of FACE_CUTS) {
      const sh = base();
      faceCut(UPPER[0], id).apply(sh as unknown as THREE.WebGLProgramParametersWithUniforms);
      expect(sh.fragmentShader).toContain('vvsCut(cutUv, cutLean, cutDip)');
      expect(sh.fragmentShader).toContain('normal = normalize(normal + (cutX');
      expect(sh.vertexShader).toContain('vObjN = normal');
      expect(new Set([UPPER[0], UPPER[1], mirrorOf(UPPER[0])].map((def) => faceCut(def, id).key)).size).toBe(3);
    }
  });

  it('are described to the photo', () => {
    const prompt = (tooth: ToothDesign) => buildPhotoPrompt({ ...DEFAULT_SET, teeth: [{ index: 7, ...tooth }] });
    expect(prompt(withExtras(['nugget']))).toContain('every pattern cut into the metal kept exactly as the render shows it');
    expect(prompt(withExtras(['heart']))).not.toContain('every pattern cut into the metal');
  });
});
