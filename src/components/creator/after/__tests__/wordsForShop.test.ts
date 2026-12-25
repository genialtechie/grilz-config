import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../../../../admin/templates';
import { parseRenderSpec, type RenderSpec } from '../../../../lib/renderSpec';
import { wordsForShop } from '../afterLogic';

const catalogOf = (id: string) => TEMPLATES.find((template) => template.id === id)!.build('Test Shop').catalog;
const spec = (vision: string) =>
  ({
    teeth: [{ index: 7, metal: 'yellow', karat: '14k', type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite' }],
    cut: catalogOf('gold').cuts[0] ?? 'deep',
    fangs: false,
    inscriptions: [],
    vision,
  }) as unknown as RenderSpec;

describe('wordsForShop — words typed to the AI, at a shop with ideas on or off', () => {
  it('the Gold only template refuses a design with ideas on it, so the words go in the note', () => {
    const catalog = catalogOf('gold');
    expect(catalog.vision).toBe(false);
    expect(parseRenderSpec(spec('iced 6 top'), catalog)).toBeNull();
    const sent = wordsForShop('', 'iced 6 top', 'By Friday', catalog.vision);
    expect(sent).toEqual({ vision: '', note: 'By Friday / iced 6 top' });
    expect(parseRenderSpec(spec(sent.vision), catalog)).not.toBeNull();
  });

  it('keeps the note within the 300 the server stores, their own note first', () => {
    const { note } = wordsForShop('', 'x'.repeat(500), 'By Friday', false);
    expect(note).toHaveLength(300);
    expect(note.startsWith('By Friday / x')).toBe(true);
  });

  it('leaves a shop that takes ideas as it was', () => {
    expect(wordsForShop('', 'iced 6 top', ' By Friday ', true)).toEqual({ vision: 'iced 6 top', note: 'By Friday' });
    expect(wordsForShop('typed idea', 'iced 6 top / typed idea', '', true)).toEqual({ vision: 'typed idea', note: '' });
  });
});
