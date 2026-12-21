import * as THREE from 'three';
import type { Look } from './look';
import { beadGeo, gemGeo } from './sculpt';

// Shader warm-up (MAG-246). A material's shader is compiled the first time it
// is drawn; on a mid-range Android (Samsung) that one compile is a visible
// freeze, and it lands the first time someone adds iced stones, an opal or a
// finish. The stones are instanced meshes, which is a different shader from a
// plain mesh of the same material. So, once the model is up, the shaders a
// design is likely to reach for are compiled ahead, off the user's tap.
//
// Nothing is drawn: the meshes sit in private scenes that are only compiled,
// one mesh per idle callback, so no single slice of idle time holds a long
// compile. The materials are the look's own (cached), so the compiled programs
// are the ones the real teeth use and the look is unchanged. A program lives as
// long as a material using it is not disposed (three counts uses per program),
// and the look's materials are cached for the renderer's life, so clearing a
// tooth does not release them. The warm meshes are kept only so a repeat call
// is a no-op; they do not hold the programs.

type Compiler = Pick<THREE.WebGLRenderer, 'compile'> & { compileAsync?: THREE.WebGLRenderer['compileAsync'] };
/** Runs one step when the browser is idle; returns a canceller. */
export type Idle = (step: () => void) => () => void;

const warmed = new WeakSet<object>();

/** The meshes whose shaders are worth having ready: stones and beads (instanced), each finish, each opal, the charms' enamel and stones, and a printed photo. */
export function warmMeshes(look: Look): THREE.Mesh[] {
  const flat = new THREE.PlaneGeometry(0.001, 0.001);
  const gold = look.matFor('yellow', '10k', 'solid');
  const mask = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  mask.needsUpdate = true;
  const picture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  picture.needsUpdate = true;
  const meshes: THREE.Mesh[] = [
    // Instanced, as dress.ts draws them.
    new THREE.InstancedMesh(gemGeo, look.diamondMat, 1),
    new THREE.InstancedMesh(beadGeo, gold, 1),
    // Each cap finish.
    ...(['solid', 'cut', 'dust', 'engr'] as const).map((f) => new THREE.Mesh(flat, look.matFor('yellow', '10k', f))),
    // An open face's cut-away: a cap with an alpha mask is its own shader.
    new THREE.Mesh(flat, look.matFor('yellow', '10k', 'solid', mask)),
    // The three opals (physical, with a clear coat: the costliest compile).
    ...(['white', 'fire', 'blue'] as const).map((id) => new THREE.Mesh(flat, look.opalMat(id))),
    // Charms: enamel and cabochons share a physical shader, facets a standard one; a photo has a map.
    new THREE.Mesh(flat, look.enamelMat(0xffffff)),
    new THREE.Mesh(flat, look.facetMat(0xffffff)),
    new THREE.Mesh(flat, look.photoMat(picture)),
  ];
  meshes.forEach((m) => {
    m.frustumCulled = false;
  });
  return meshes;
}

/**
 * Compiles the warm meshes, one per idle step, once per renderer. Safe to call again; never throws
 * (a failed warm-up costs only the freeze it was meant to save). Resolves when all are done or cancelled.
 */
export function warmLook(gl: Compiler, look: Look, idle: Idle): { done: Promise<void>; cancel: () => void } {
  if (warmed.has(gl)) return { done: Promise.resolve(), cancel: () => {} };
  warmed.add(gl);
  const queue = warmMeshes(look);
  const camera = new THREE.PerspectiveCamera();
  let stop = () => {};
  let cancelled = false;
  const done = new Promise<void>((resolve) => {
    const step = () => {
      const mesh = queue.shift();
      if (!mesh || cancelled) return resolve();
      const scene = new THREE.Scene();
      scene.add(mesh);
      const next = () => {
        stop = idle(step);
      };
      try {
        if (gl.compileAsync) gl.compileAsync(scene, camera).then(next, next);
        else {
          gl.compile(scene, camera);
          next();
        }
      } catch {
        // Ignored: the shader then compiles when first drawn, as before.
        next();
      }
    };
    stop = idle(step);
  });
  return {
    done,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}
