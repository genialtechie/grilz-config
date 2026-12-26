// Kept apart from schema.ts so pages that only need this rule don't download the schema library.
type Offered = { charms?: { enabled: boolean; ids: string[] } };
type Priced = { charms?: { each?: number; byId?: Record<string, number | undefined> } };

/**
 * Only charms with a price are offered (Haleem, Dec 22: no price, no option). Unpriced ones are dropped
 * rather than refused, so a shop saved before this rule still loads; with none priced, charms are off.
 */
export const offerPricedCharms = <C extends Offered>(catalog: C, pricing: Priced): C => {
  if (!catalog.charms?.enabled) return catalog;
  const ids = catalog.charms.ids.filter((id) => (pricing.charms?.byId?.[id] ?? pricing.charms?.each) !== undefined);
  // The list is kept when charms go off, so turning them on with a price brings the shop's own picks back.
  return { ...catalog, charms: ids.length ? { enabled: true, ids } : { ...catalog.charms, enabled: false } };
};
