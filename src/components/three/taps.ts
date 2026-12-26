import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';

// What a tap on the piece does. The browser also sends a click at the end of a
// drag, and the 3D library only filters those when nothing was hit, so the
// distance travelled is checked here.

const toothNameRegex = /^(top|bottom)_teeth(\d{3})$/;

const getToothIndexFromName = (name: string): number | null => {
  const match = name.match(toothNameRegex);
  if (!match) return null;
  const [, row, numberString] = match;
  const toothNumber = Number.parseInt(numberString, 10) - 1;
  return row === 'top' ? toothNumber : 16 + toothNumber;
};

/** The tooth a picked object belongs to. */
const findTooth = (object: THREE.Object3D): number | null => {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    const index = getToothIndexFromName(current.name);
    if (index !== null) return index;
  }
  return null;
};

/** How far a press may travel and still be a tap, px. A finger rolls a little (browsers allow it about 15), a mouse doesn't. */
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 16;

type Tap = Pick<ThreeEvent<MouseEvent>, 'delta' | 'object' | 'point' | 'stopPropagation'> & { nativeEvent: MouseEvent };

export function tapPiece(
  event: Tap,
  { isSelectionMode, toggleToothSelection, onFocusTooth }: { isSelectionMode: boolean; toggleToothSelection: (index: number) => void; onFocusTooth?: (point: THREE.Vector3) => void },
) {
  // The end of a drag that turned the model, not a tap.
  if (event.delta > ((event.nativeEvent as PointerEvent).pointerType === 'mouse' ? MOUSE_SLOP : TOUCH_SLOP)) {
    event.stopPropagation();
    return;
  }
  if (!isSelectionMode) {
    // Outside selection, a tap on the set glides in for a closer look.
    event.stopPropagation();
    onFocusTooth?.(event.point.clone());
    return;
  }
  const toothIndex = findTooth(event.object);
  // The holder: let the tap carry on to whatever tooth lies behind it.
  if (toothIndex === null) return;
  event.stopPropagation();
  toggleToothSelection(toothIndex);
}
