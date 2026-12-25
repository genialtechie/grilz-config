import { describe, expect, it } from 'vitest';
import { baseToothState } from '../../../lib/hooks/useGrillzCustomization';
import { DEFAULT_SET, DEFAULT_TOOTH, type ToothDesign } from '../../../lib/renderSpec';
import { toothCustomization } from '../../../lib/toothCustomization';
import { photoLayoutKey } from '../photoDecals';
import { toothLook } from '../redesign/dress';

const key = (teeth: Record<number, Partial<ToothDesign>>, set = DEFAULT_SET) =>
  photoLayoutKey(Array.from({ length: 32 }, (_, i) => toothLook(teeth[i] ? toothCustomization({ ...DEFAULT_TOOTH, ...teeth[i] }, set, i) : baseToothState)));

describe('when the photo panels are laid again', () => {
  const photo = { type: 'photo' } as const;
  it('not for a change of metal, or a change to another tooth', () => {
    const before = key({ 5: {}, 7: photo, 8: photo });
    expect(key({ 5: { metal: 'rose' }, 7: photo, 8: photo })).toBe(before);
    expect(key({ 7: { ...photo, metal: 'white' }, 8: photo })).toBe(before);
  });
  it('for a photo tooth added, taken away, or changed in shape', () => {
    const before = key({ 5: photo, 6: photo });
    expect(key({ 5: photo })).not.toBe(before);
    expect(key({ 5: photo, 6: photo }, { ...DEFAULT_SET, cut: 'permanent' })).not.toBe(before);
    expect(key({ 5: photo, 6: photo }, { ...DEFAULT_SET, fangs: true })).not.toBe(before);
  });
});
