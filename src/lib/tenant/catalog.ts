import {
  CHARMS,
  CUTS,
  DEFAULT_SET,
  DEFAULT_TOOTH,
  DIAMOND_GRADES,
  GEMS,
  GRILLZ_TYPES,
  INSCRIPTION_STYLES,
  KARATS,
  METALS,
  MOLDS,
  SETTINGS,
  STONES,
  STYLES,
  TOOTH_EXTRAS,
  type SetOptions,
  type ToothDesign,
} from '../renderSpec.js';
import { cutPrice } from '../pricing.js';
import type { TenantCatalog, TenantPricing } from './schema.js';

// The platform catalog narrowed to what one shop sells, in the platform's order.

const only = <T extends { id: string }>(list: readonly T[], enabled: readonly string[]) => list.filter((item) => enabled.includes(item.id));

export const shopCatalog = (catalog: TenantCatalog) => ({
  metals: only(METALS, catalog.metals),
  karats: only(KARATS, catalog.karats),
  types: only(GRILLZ_TYPES, catalog.types),
  styles: only(STYLES, catalog.styles),
  settings: only(SETTINGS, catalog.settings),
  stones: only(STONES, catalog.stones),
  cuts: only(CUTS, catalog.cuts),
  molds: only(MOLDS, catalog.molds),
  extras: only(TOOTH_EXTRAS, catalog.extras ?? []),
  /** PVD colour coat (MAG-214): offered or not — colour costs nothing extra. */
  pvd: Boolean(catalog.pvd),
  grades: only(DIAMOND_GRADES, catalog.grades ?? []),
  gems: only(GEMS, catalog.gems ?? []),
  inscriptionStyles: catalog.inscription.enabled ? only(INSCRIPTION_STYLES, catalog.inscription.styles) : [],
  fangs: catalog.fangs,
  vision: catalog.vision,
  charms: catalog.charms?.enabled ? only(CHARMS, catalog.charms.ids) : [],
});

const pick = <T extends string>(preferred: T, enabled: readonly T[]) => (enabled.includes(preferred) ? preferred : enabled[0]);

/** The starting tooth design: the platform default, moved onto options the shop sells. */
export const defaultTooth = (catalog: TenantCatalog): ToothDesign => ({
  metal: pick(DEFAULT_TOOTH.metal, catalog.metals),
  karat: pick(DEFAULT_TOOTH.karat, catalog.karats),
  type: pick(DEFAULT_TOOTH.type, catalog.types),
  style: pick(DEFAULT_TOOTH.style, catalog.styles),
  setting: pick(DEFAULT_TOOTH.setting, catalog.settings),
  stone: pick(DEFAULT_TOOTH.stone, catalog.stones),
});

/**
 * The starting set. Cut: the first free cut in platform order; if every cut the
 * shop sells costs money, the platform default (deep) or the first one on, so no
 * free option is invented. With no cuts on the group is hidden and the design
 * just keeps the platform default (nothing is charged for it).
 */
export const defaultSet = (catalog: TenantCatalog, pricing: TenantPricing): SetOptions => {
  const free = only(CUTS, catalog.cuts).find((cut) => cutPrice(pricing, cut.id).amount === 0);
  const cut = free?.id ?? (catalog.cuts.length ? pick(DEFAULT_SET.cut, catalog.cuts) : DEFAULT_SET.cut);
  return { ...DEFAULT_SET, cut, mold: pick('kit', catalog.molds) };
};
