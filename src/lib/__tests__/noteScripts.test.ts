import { describe, expect, it } from 'vitest';
import { parseRenderSpec } from '../renderSpec';
import { DESIGNS } from './designs';

// The jeweler reads the customer's note as it was typed, in any script.
const note = (vision: string) => parseRenderSpec({ ...DESIGNS.plain6x6, vision })?.vision;

describe('the customer’s note', () => {
  it.each(['मेरी ग्रिल', 'ทำฟันให้', 'cafe\u0301', 'می\u200Cخواهم'])('keeps %s', (text) => expect(note(text)).toBe(text));
  it('still drops emoji and control characters', () => {
    expect(note('gold ❤\uFE0F please\u0007')).toBe('gold   please');
    // A joined emoji leaves no invisible joiner behind, which would count as a note.
    expect(note('👨\u200D👩\u200D👧')).toBe('');
  });
});
