import { currentRow, getTenant, insertDraft, publishAsMember, saveDraft, type ConfigRow, type TenantRow } from '../admin/data';
import { describeChanges } from '../lib/tenant/diff';
import { parseTenantConfig, type TenantConfig } from '../lib/tenant/schema';

export type Loaded = { tenant: TenantRow; configs: ConfigRow[]; config: TenantConfig };

/** The shop's prices can be set the quick way: the starting prices, or prices it set with the questions. */
export const quickPricingFits = (config: TenantConfig | null) => config?.pricing.source === 'default' || config?.pricing.source === 'quick';

const parseRow = (row: ConfigRow | undefined): TenantConfig | null => {
  const parsed = row ? parseTenantConfig(row.config) : null;
  return parsed?.ok ? parsed.config : null;
};

const inFlight = new Map<string, ReturnType<typeof getTenant>>();

/** The shop's row and configs. The cards on a tab ask at the same moment, so they share one request; nothing is kept once it answers. */
export function loadTenantOnce(slug: string): ReturnType<typeof getTenant> {
  const open = inFlight.get(slug);
  if (open) return open;
  const request = getTenant(slug).finally(() => inFlight.delete(slug));
  inFlight.set(slug, request);
  return request;
}

/** The config being worked on: a draft being edited, or the published one. `fresh`: a read of its own, for just before a save. */
export async function loadShopConfig(slug: string, fresh = false): Promise<Loaded | null> {
  const result = await (fresh ? getTenant(slug) : loadTenantOnce(slug));
  const config = result ? parseRow(currentRow(result.configs)) : null;
  return result && config ? { ...result, config } : null;
}

/**
 * Publishes one change (a logo, the quick prices) on top of what customers see
 * now. Edits waiting in an open draft stay unpublished: the draft gets the same
 * change, so publishing it later keeps it.
 */
export async function publishChange(slug: string, change: (config: TenantConfig) => TenantConfig): Promise<Loaded> {
  const fresh = await loadShopConfig(slug, true);
  if (!fresh) throw new Error('Something went wrong. Try again.');
  const { tenant, configs } = fresh;
  const config = change(fresh.config);
  const live = parseRow(configs.find((row) => row.status === 'published'));
  const waiting = live && configs.some((row) => row.status === 'draft') && describeChanges(live, fresh.config).length > 0;
  // The open draft is saved first and never replaced, so a failure on the way can't lose its edits.
  const saved = await saveDraft(tenant, configs, config, false);
  if (!waiting) {
    await publishAsMember(saved.id);
    return { ...fresh, config };
  }
  // A second draft is left from a publish that failed: it's used up here, or it would come back as unpublished changes later.
  const spare = configs.filter((item) => item.status === 'draft')[1];
  const row = spare ? await saveDraft(tenant, [spare], change(live), false) : await insertDraft(tenant.id, change(live));
  try {
    await publishAsMember(row.id);
  } catch (reason) {
    // Not published, and now the newest draft, which is the one the editor opens: it gets the waiting edits.
    await saveDraft(tenant, [row], config, false).catch(() => undefined);
    throw reason;
  }
  return { ...fresh, config };
}

/** The prices the quick questions set, on top of a config: everything else in it, other prices included, stays. */
export const withQuickPrices = (config: TenantConfig, quick: TenantConfig['pricing']): TenantConfig => ({
  ...config,
  pricing: {
    ...config.pricing,
    source: 'quick',
    base: quick.base,
    minimumOrder: quick.minimumOrder,
    metalPerTooth: quick.metalPerTooth,
    karatMultiplier: quick.karatMultiplier,
    stylePerTooth: quick.stylePerTooth,
    stonePerTooth: quick.stonePerTooth,
    settingPerTooth: quick.settingPerTooth,
    extras: { ...config.pricing.extras, fangs: quick.extras.fangs },
  },
});
