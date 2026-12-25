import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { tapPiece } from '../taps';

const tooth = new THREE.Group();
tooth.name = 'bottom_teeth003';
const cap = new THREE.Mesh();
tooth.add(cap);

const click = (delta: number, pointerType: string, object: THREE.Object3D = cap) => {
  const stopPropagation = vi.fn();
  return { delta, object, point: new THREE.Vector3(1, 2, 3), stopPropagation, nativeEvent: { pointerType } as unknown as MouseEvent };
};
const actions = (isSelectionMode: boolean) => ({ isSelectionMode, toggleToothSelection: vi.fn(), onFocusTooth: vi.fn() });

describe('a tap on the piece', () => {
  it('picks the tooth while picking teeth, and looks closer otherwise', () => {
    const picking = actions(true);
    tapPiece(click(1, 'mouse'), picking);
    expect(picking.toggleToothSelection).toHaveBeenCalledWith(18);
    const looking = actions(false);
    tapPiece(click(1, 'mouse'), looking);
    expect(looking.onFocusTooth).toHaveBeenCalledTimes(1);
  });

  it('does nothing at the end of a drag', () => {
    for (const isSelectionMode of [true, false]) {
      const act = actions(isSelectionMode);
      const event = click(100, 'mouse');
      tapPiece(event, act);
      expect(act.toggleToothSelection).not.toHaveBeenCalled();
      expect(act.onFocusTooth).not.toHaveBeenCalled();
      expect(event.stopPropagation).toHaveBeenCalled();
    }
  });

  it('still counts a finger that rolled a few pixels', () => {
    const act = actions(true);
    tapPiece(click(9, 'touch'), act);
    expect(act.toggleToothSelection).toHaveBeenCalledWith(18);
  });

  it('lets a tap on the holder carry on to the tooth behind it', () => {
    const act = actions(true);
    const event = click(0, 'mouse', new THREE.Mesh());
    tapPiece(event, act);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(act.toggleToothSelection).not.toHaveBeenCalled();
  });
});
