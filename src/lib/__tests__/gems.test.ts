import { describe, expect, it } from 'vitest';
import { chosen } from '../../components/creator/model';
import { SIDE, stoneLayout, UPPER, LOWER, fangOf, MM } from '../../components/three/redesign/sculpt';
import { gemPrice, priceBreakdown } from '../pricing';
import { buildPhotoPrompt, DEFAULT_SET, describeTooth, gemOf, groupTeeth, parseRenderSpec, type RenderTooth, type ToothDesign } from '../renderSpec';
import { describeChanges } from '../tenant/diff';
import { TenantConfigSchema } from '../tenant/schema';
import { VVSLAB_CONFIG } from '../tenant/vvslab';

const iced: ToothDesign = { metal: 'white', karat: '14k', type: 'iced', style: 'solid', setting: 'honeycomb', stone: 'moissanite' };
const set = (patch: (index: number) => Partial<ToothDesign>): RenderTooth[] => [5, 6, 7, 8, 9, 10].map((index) => ({ index, ...iced, ...patch(index) }));
const spec = (teeth: unknown[]) => ({ ...DEFAULT_SET, teeth });

describe('coloured stones on a tooth (MAG-201)', () => {
  it('sits in the centre by default, and is the whole border where there is no centre to fill', () => {
    expect(gemOf({ ...iced, gem: 'ruby' })).toEqual({ id: 'ruby', layout: 'centre' });
    expect(gemOf({ ...iced, gem: 'ruby', style: 'open-face' })).toEqual({ id: 'ruby', layout: 'full' });
    expect(gemOf({ ...iced, type: 'plain', gem: 'ruby' })).toBeNull();
  });
  it('is dropped with the stones, and kept when the setting changes', () => {
    const ruby = chosen(chosen(iced, { g: 'gem', k: 'ruby' }), { g: 'gemLayout', k: 'full' });
    expect(ruby).toMatchObject({ gem: 'ruby', gemLayout: 'full' });
    expect(chosen(ruby, { g: 'setting', k: 'mosaic' }).gem).toBe('ruby');
    expect(chosen(ruby, { g: 'setting', k: 'none' })).not.toHaveProperty('gem');
    expect(chosen(ruby, { g: 'gem', k: 'none' })).not.toHaveProperty('gemLayout');
    expect(chosen({ ...iced, type: 'plain' }, { g: 'gem', k: 'ruby' })).not.toHaveProperty('gem');
  });
  it('is checked at the server: unknown ids refused, plain teeth stripped, unsold stones refused', () => {
    expect(parseRenderSpec(spec(set(() => ({ gem: 'topaz' as never }))))).toBeNull();
    expect(parseRenderSpec(spec(set(() => ({ type: 'plain', gem: 'ruby' }))))!.teeth[0]).not.toHaveProperty('gem');
    const enabled = { ...VVSLAB_CONFIG.catalog, inscription: VVSLAB_CONFIG.catalog.inscription };
    expect(parseRenderSpec(spec(set(() => ({ gem: 'ruby' }))), enabled)).not.toBeNull();
    expect(parseRenderSpec(spec(set(() => ({ gem: 'ruby' }))), { ...enabled, gems: undefined })).toBeNull();
  });
  it('makes its own group, and says so in words and in the photo prompt', () => {
    const teeth = set((index) => ([5, 10].includes(index) ? { gem: 'ruby' } : {}));
    expect(groupTeeth(teeth).map((group) => group.length)).toEqual([4, 2]);
    expect(describeTooth(teeth[0])).toContain('Ruby centre stone');
    const prompt = buildPhotoPrompt(spec(teeth) as never);
    expect(prompt).toContain('a single larger round deep red ruby');
    expect(prompt).toContain('exactly 2 teeth are ICED OUT with ONE larger RUBY');
    expect(buildPhotoPrompt(spec(set(() => ({ gem: 'ruby', gemLayout: 'full' }))) as never)).toContain('sparkling deep red rubies');
  });
});

describe('coloured stone prices', () => {
  const rubies = set((index) => ([5, 10].includes(index) ? { gem: 'ruby' } : {}));
  it('is quoted by the shop, out of the total, until it has a price', () => {
    const plain = priceBreakdown(VVSLAB_CONFIG.pricing, set(() => ({})), DEFAULT_SET);
    const quoted = priceBreakdown(VVSLAB_CONFIG.pricing, rubies, DEFAULT_SET);
    expect(gemPrice(VVSLAB_CONFIG.pricing, 'ruby', 'centre')).toBeUndefined();
    expect(quoted.total).toBe(plain.total);
    expect(quoted.quoted).toEqual(['Ruby centre stone · 2 teeth']);
  });
  it('adds up per tooth once priced, by layout', () => {
    const pricing = { ...VVSLAB_CONFIG.pricing, gemPerTooth: { ruby: { centre: 60, full: 200 } } };
    const plain = priceBreakdown(pricing, set(() => ({})), DEFAULT_SET).total;
    expect(priceBreakdown(pricing, rubies, DEFAULT_SET).total).toBe(plain + 120);
    expect(priceBreakdown(pricing, set(() => ({ gem: 'ruby', gemLayout: 'full' })), DEFAULT_SET).total).toBe(plain + 1200);
    expect(priceBreakdown(pricing, rubies, DEFAULT_SET).quoted).toBeUndefined();
  });
  it('keeps prices only for stones on offer, needs none, and tells the shop what changed', () => {
    const priced = { ...VVSLAB_CONFIG, pricing: { ...VVSLAB_CONFIG.pricing, gemPerTooth: { ruby: { centre: 60 } } } };
    expect(TenantConfigSchema.parse(priced).pricing.gemPerTooth).toEqual({ ruby: { centre: 60 } });
    expect(TenantConfigSchema.parse({ ...priced, catalog: { ...priced.catalog, gems: ['emerald'] } }).pricing).not.toHaveProperty('gemPerTooth');
    expect(describeChanges(VVSLAB_CONFIG, priced).map((change) => change.text)).toContain('Ruby, one centre stone: quoted by you → $60 per tooth');
  });
});

describe('the centre stone in 3D', () => {
  it('fits every tooth, with four prongs, and no small stone sits under it', () => {
    for (const def of [...UPPER, ...LOWER, fangOf(UPPER[5])]) {
      const { centre, spots, beads } = stoneLayout(def, SIDE.deep, 'honeycomb', false, true);
      expect(centre, def[4]).not.toBeNull();
      expect(beads).toHaveLength(4);
      const [big, ...small] = spots;
      small.forEach((s) => expect(s.p.distanceTo(big.p), def[4]).toBeGreaterThan(big.r * MM));
    }
  });
  it('leaves every other layout as it was', () => {
    const { centre, stones, beads } = stoneLayout(UPPER[7], SIDE.deep, 'honeycomb', false);
    expect(centre).toBeNull();
    expect(beads).toHaveLength(0);
    expect(stones.length).toBeLessThan(stoneLayout(UPPER[7], SIDE.deep, 'honeycomb', false, true).stones.length + 40);
  });
});
