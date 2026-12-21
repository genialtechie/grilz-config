import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Look } from '../look';
import { warmLook, warmScene } from '../warm';

// A stand-in for the look: real materials, so the test checks which ones get warmed.
const fakeLook = () => {
  const std = () => new THREE.MeshStandardMaterial();
  const phys = () => new THREE.MeshPhysicalMaterial({ clearcoat: 1 });
  const gold = new Map<string, THREE.MeshStandardMaterial>();
  return {
    diamondMat: std(),
    matFor: (m: string, k: string, f: string, mask: THREE.Texture | null = null) => {
      const key = `${m}${k}${f}${mask ? 'mask' : ''}`;
      if (!gold.has(key)) gold.set(key, std());
      return gold.get(key)!;
    },
    opalMat: () => phys(),
  } as unknown as Look;
};

describe('shader warm-up (MAG-246)', () => {
  it('covers the instanced stones and beads, every finish, the opals and the masked cap', () => {
    const scene = warmScene(fakeLook());
    const meshes = scene.children as THREE.Mesh[];
    expect(meshes.filter((m) => m instanceof THREE.InstancedMesh)).toHaveLength(2);
    expect(meshes.filter((m) => m.material instanceof THREE.MeshPhysicalMaterial)).toHaveLength(3);
    expect(meshes).toHaveLength(2 + 4 + 3 + 1);
    expect(meshes.every((m) => m.frustumCulled === false)).toBe(true);
  });

  it('compiles once per renderer, without drawing', async () => {
    const compile = vi.fn();
    const gl = { compile } as unknown as THREE.WebGLRenderer;
    const look = fakeLook();
    await warmLook(gl, look);
    await warmLook(gl, look);
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it('prefers the async compile and never throws', async () => {
    const compileAsync = vi.fn().mockRejectedValue(new Error('lost context'));
    const compile = vi.fn();
    await expect(warmLook({ compile, compileAsync } as unknown as THREE.WebGLRenderer, fakeLook())).resolves.toBeUndefined();
    expect(compileAsync).toHaveBeenCalledTimes(1);
    expect(compile).not.toHaveBeenCalled();
    const broken = { compile: () => { throw new Error('no gl'); } } as unknown as THREE.WebGLRenderer;
    await expect(warmLook(broken, fakeLook())).resolves.toBeUndefined();
  });
});
