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
// Nothing is drawn: the meshes sit in a private scene that is only compiled.
// The materials are the look's own (cached), so the compiled programs are the
// ones the real teeth use and the look is unchanged. The warm scene is kept for
// the renderer's life so those programs are not released when a tooth is
// cleared.

type Compiler = Pick<THREE.WebGLRenderer, 'compile'> & { compileAsync?: THREE.WebGLRenderer['compileAsync'] };

const warmed = new WeakMap<object, THREE.Scene>();

/** The meshes whose shaders are worth having ready: stones and beads (instanced), each finish, and each opal. */
export function warmScene(look: Look): THREE.Scene {
  const scene = new THREE.Scene();
  const add = (m: THREE.Object3D) => {
    m.frustumCulled = false;
    scene.add(m);
  };
  const flat = new THREE.PlaneGeometry(0.001, 0.001);
  const gold = look.matFor('yellow', '10k', 'solid');
  // Instanced, as dress.ts draws them.
  add(new THREE.InstancedMesh(gemGeo, look.diamondMat, 1));
  add(new THREE.InstancedMesh(beadGeo, gold, 1));
  // Plain meshes: each cap finish, and the three opals (physical, with a clear coat: the costliest compile).
  (['solid', 'cut', 'dust', 'engr'] as const).forEach((finish) => add(new THREE.Mesh(flat, look.matFor('yellow', '10k', finish))));
  (['white', 'fire', 'blue'] as const).forEach((id) => add(new THREE.Mesh(flat, look.opalMat(id))));
  // An open face's cut-away: a cap with an alpha mask is its own shader.
  const mask = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  mask.needsUpdate = true;
  add(new THREE.Mesh(flat, look.matFor('yellow', '10k', 'solid', mask)));
  return scene;
}

/** Compiles the warm scene once per renderer. Safe to call again; never throws (a failed warm-up costs only the freeze it was meant to save). */
export function warmLook(gl: Compiler, look: Look): Promise<void> {
  if (warmed.has(gl)) return Promise.resolve();
  const scene = warmScene(look);
  warmed.set(gl, scene);
  const camera = new THREE.PerspectiveCamera();
  try {
    if (gl.compileAsync) return gl.compileAsync(scene, camera).then(() => {}, () => {});
    gl.compile(scene, camera);
  } catch {
    // Ignored: the shaders then compile when first drawn, as before.
  }
  return Promise.resolve();
}
