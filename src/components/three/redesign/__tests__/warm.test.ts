import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Look } from '../look';
import { warmLook, warmMeshes } from '../warm';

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
    enamelMat: () => phys(),
    facetMat: () => std(),
    photoMat: () => phys(),
    cabMat: () => phys(),
  } as unknown as Look;
};

// An idle that runs its steps by hand, so the test can see them one at a time.
const manualIdle = () => {
  const steps: Array<() => void> = [];
  return { idle: (fn: () => void) => (steps.push(fn), () => {}), steps, run: async () => { steps.shift()?.(); await Promise.resolve(); await Promise.resolve(); } };
};

describe('shader warm-up (MAG-246)', () => {
  it('covers the instanced stones and beads, every finish, the opals, the masked cap, the charms, a cabochon and a photo', () => {
    const meshes = warmMeshes(fakeLook());
    expect(meshes.filter((m) => m instanceof THREE.InstancedMesh)).toHaveLength(2);
    expect(meshes.filter((m) => m.material instanceof THREE.MeshPhysicalMaterial)).toHaveLength(6);
    expect(meshes).toHaveLength(2 + 4 + 1 + 3 + 4);
    expect(meshes.every((m) => m.frustumCulled === false)).toBe(true);
  });

  it('compiles one mesh per idle step, once per renderer, without drawing', async () => {
    const compile = vi.fn();
    const gl = { compile } as unknown as THREE.WebGLRenderer;
    const look = fakeLook();
    const q = manualIdle();
    const { done } = warmLook(gl, look, q.idle);
    expect(compile).not.toHaveBeenCalled();
    await q.run();
    expect(compile).toHaveBeenCalledTimes(1);
    await q.run();
    expect(compile).toHaveBeenCalledTimes(2);
    while (q.steps.length) await q.run();
    await done;
    expect(compile).toHaveBeenCalledTimes(warmMeshes(look).length);
    const again = manualIdle();
    await warmLook(gl, look, again.idle).done;
    expect(again.steps).toHaveLength(0);
  });

  it('stops when cancelled', async () => {
    const compile = vi.fn();
    const q = manualIdle();
    const run = warmLook({ compile } as unknown as THREE.WebGLRenderer, fakeLook(), q.idle);
    await q.run();
    run.cancel();
    while (q.steps.length) await q.run();
    await run.done;
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it('prefers the async compile and never throws', async () => {
    const compileAsync = vi.fn().mockRejectedValue(new Error('lost context'));
    const compile = vi.fn();
    const q = manualIdle();
    const { done } = warmLook({ compile, compileAsync } as unknown as THREE.WebGLRenderer, fakeLook(), q.idle);
    while (q.steps.length) await q.run();
    await expect(done).resolves.toBeUndefined();
    expect(compileAsync).toHaveBeenCalled();
    expect(compile).not.toHaveBeenCalled();
    const broken = { compile: () => { throw new Error('no gl'); } } as unknown as THREE.WebGLRenderer;
    const q2 = manualIdle();
    const r = warmLook(broken, fakeLook(), q2.idle);
    while (q2.steps.length) await q2.run();
    await expect(r.done).resolves.toBeUndefined();
  });
});
