import { describe, expect, it } from 'vitest';
import { chosen } from '../../components/creator/model';
import { SIDE, stoneLayout, UPPER, LOWER, fangOf, MM } from '../../components/three/redesign/sculpt';
import { priceBreakdown } from '../pricing';
import { buildPhotoPrompt, DEFAULT_SET, describeTooth, gemOf, groupTeeth, parseRenderSpec, type RenderTooth, type ToothDesign } from '../renderSpec';
import { describeChanges } from '../tenant/diff';
import { shopCatalog } from '../tenant/catalog';
import { TenantConfigSchema } from '../tenant/schema';
import { OWN_SITE_CONFIG, VVSLAB_CONFIG } from '../tenant/vvslab';

const GEMS_ON = { ...VVSLAB_CONFIG, catalog: { ...VVSLAB_CONFIG.catalog, gems: ['ruby' as const] }, pricing: { ...VVSLAB_CONFIG.pricing, gemPerTooth: { ruby: { centre: 60, full: 200 } } } };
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
    const enabled = GEMS_ON.catalog;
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
  it('is not offered anywhere until a shop turns it on, and cannot be saved without both prices', () => {
    expect(shopCatalog(VVSLAB_CONFIG.catalog).gems).toEqual([]);
    const save = (gemPerTooth: unknown) => TenantConfigSchema.safeParse({ ...GEMS_ON, pricing: { ...GEMS_ON.pricing, gemPerTooth } }).success;
    expect(save(undefined)).toBe(false);
    expect(save({ ruby: { centre: 60 } })).toBe(false);
    expect(save({ ruby: { centre: 60, full: 200 } })).toBe(true);
  });
  it('adds up per tooth once priced, by layout', () => {
    const pricing = { ...VVSLAB_CONFIG.pricing, gemPerTooth: { ruby: { centre: 60, full: 200 } } };
    const plain = priceBreakdown(pricing, set(() => ({})), DEFAULT_SET).total;
    expect(priceBreakdown(pricing, rubies, DEFAULT_SET).total).toBe(plain + 120);
    expect(priceBreakdown(pricing, set(() => ({ gem: 'ruby', gemLayout: 'full' })), DEFAULT_SET).total).toBe(plain + 1200);
    expect(priceBreakdown(pricing, rubies, DEFAULT_SET).quoted).toBeUndefined();
  });
  it('keeps prices only for stones on offer, and tells the shop what changed', () => {
    expect(TenantConfigSchema.parse(GEMS_ON).pricing.gemPerTooth).toEqual({ ruby: { centre: 60, full: 200 } });
    expect(TenantConfigSchema.parse({ ...GEMS_ON, catalog: VVSLAB_CONFIG.catalog }).pricing).not.toHaveProperty('gemPerTooth');
    expect(describeChanges(VVSLAB_CONFIG, GEMS_ON).map((change) => change.text)).toContain('Ruby, one centre stone: — → $60 per tooth');
  });
});

describe('the own site', () => {
  it('sells the coloured stones it prices: a whole sapphire tooth costs the same as a lab diamond one, a ruby one $222', () => {
    expect(shopCatalog(OWN_SITE_CONFIG.catalog).gems.map((gem) => gem.id)).toEqual(['ruby', 'sapphire', 'emerald']);
    expect(TenantConfigSchema.safeParse(OWN_SITE_CONFIG).success).toBe(true);
    const total = (patch: Partial<ToothDesign>) => priceBreakdown(OWN_SITE_CONFIG.pricing, set(() => ({ karat: '10k', ...patch })), DEFAULT_SET).total;
    expect(total({ gem: 'sapphire', gemLayout: 'full' })).toBe(total({ stone: 'lab' }));
    // A live jeweler's price, Nov 25: rubies are $222 a tooth, all in.
    expect(OWN_SITE_CONFIG.pricing.icedPerTooth!.moissanite!['10k']! + (total({ gem: 'ruby', gemLayout: 'full' }) - total({})) / 6).toBe(222);
    expect(total({ gem: 'ruby' })).toBe(total({}) + 6 * 35);
  });
});

describe('the centre stone in 3D', () => {
  it('fits every tooth, with four prongs, and no small stone sits under it', () => {
    for (const def of [...UPPER, ...LOWER, fangOf(UPPER[2])]) {
      const { centre, spots, beads } = stoneLayout(def, SIDE.deep, 'honeycomb', false, true);
      expect(centre, def[4]).not.toBeNull();
      expect(beads).toHaveLength(4);
      const [big, ...small] = spots;
      small.forEach((s) => expect(s.p.distanceTo(big.p), def[4]).toBeGreaterThan(big.r * MM));
    }
  });
  it('is only there when asked for', () => {
    const { centre, beads } = stoneLayout(UPPER[0], SIDE.deep, 'honeycomb', false);
    expect(centre).toBeNull();
    expect(beads).toHaveLength(0);
  });
});
