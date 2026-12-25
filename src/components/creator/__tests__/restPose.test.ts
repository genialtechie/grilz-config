import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { inRestPose } from '../restPose';

/** The piece's shape (three/redesign/piece.ts): the upper teeth on the rig, the lower ones on the jaw. */
const piece = () => {
  const scene = new THREE.Scene();
  const rig = new THREE.Group();
  const jaw = new THREE.Group();
  jaw.position.set(0, 1, -2);
  scene.add(rig);
  rig.add(jaw);
  const tooth = (name: string, parent: THREE.Group) => {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(0.5, 0, 1);
    const part = new THREE.Mesh();
    part.name = name;
    group.add(part);
    parent.add(group);
    return group;
  };
  const upper = tooth('top_teeth008', rig);
  const lower = tooth('bottom_teeth008', jaw);
  const glints = new THREE.Points();
  glints.name = 'stone_glints';
  scene.add(glints);
  scene.updateMatrixWorld(true);
  return { scene, jaw, upper, lower, glints };
};
const at = (object: THREE.Object3D) => object.getWorldPosition(new THREE.Vector3()).toArray();

describe('inRestPose', () => {
  it('takes the picture with the mouth closed and picked teeth in the arch, then puts them back', () => {
    const rest = piece();
    const { scene, jaw, upper, lower, glints } = piece();
    jaw.rotation.x = 0.12;
    upper.userData.base = upper.position.clone();
    upper.position.z += 0.3;
    scene.updateMatrixWorld(true);
    const moved = [at(upper), at(lower)];

    const seen = inRestPose(scene, () => ({ teeth: [at(upper), at(lower)], glints: glints.visible }));
    expect(seen.teeth).toEqual([at(rest.upper), at(rest.lower)]);
    // They would float where the open jaw was.
    expect(seen.glints).toBe(false);
    expect([at(upper), at(lower)]).toEqual(moved);
    expect(glints.visible).toBe(true);
  });

  it('changes nothing when the piece is already at rest, and puts it back when the picture fails', () => {
    const { scene, jaw, glints } = piece();
    expect(inRestPose(scene, () => glints.visible)).toBe(true);
    jaw.rotation.x = 0.12;
    expect(() => inRestPose(scene, () => { throw new Error('no canvas'); })).toThrow('no canvas');
    expect(jaw.rotation.x).toBe(0.12);
  });
});
