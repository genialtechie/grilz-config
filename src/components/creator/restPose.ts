import type * as THREE from 'three';

const TOOTH = /^(top|bottom)_teeth\d{3}$/;

/**
 * Runs `take` with the piece as it is worn: the mouth closed and picked teeth back in the arch (GrillzModel
 * opens and lifts them). The still, the preview and the masks all assume it. Put back afterwards.
 */
export function inRestPose<T>(scene: THREE.Object3D, take: () => T): T {
  const undo: (() => void)[] = [];
  const glints: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (object.name === 'stone_glints') glints.push(object);
    // A tooth's group: its parts carry the same name inside it.
    if (!TOOTH.test(object.name) || !object.parent || TOOTH.test(object.parent.name)) return;
    const base = (object.userData as { base?: THREE.Vector3 }).base;
    if (base && !base.equals(object.position)) {
      const at = object.position.clone();
      object.position.copy(base);
      undo.push(() => object.position.copy(at));
    }
    // The lower teeth hang from the jaw.
    const jaw = object.parent;
    if (object.name.startsWith('bottom') && jaw.rotation.x !== 0) {
      const open = jaw.rotation.x;
      jaw.rotation.x = 0;
      undo.push(() => (jaw.rotation.x = open));
    }
  });
  // The glints were placed for the moved teeth, and are only placed again on the next frame: leave them out.
  if (undo.length)
    glints.filter((object) => object.visible).forEach((object) => {
      object.visible = false;
      undo.push(() => (object.visible = true));
    });
  scene.updateMatrixWorld(true);
  try {
    return take();
  } finally {
    undo.forEach((back) => back());
    scene.updateMatrixWorld(true);
  }
}
