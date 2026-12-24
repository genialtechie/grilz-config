import type { TenantConfig } from './schema.js';

/** Which builder a shop's customers get (MAG-212, per-shop opt-in). */
export const BUILDER_VERSIONS = ['v1', 'v2'] as const;
export type BuilderVersion = (typeof BUILDER_VERSIONS)[number];

export const BUILDER_VERSION_LABEL: Record<BuilderVersion, string> = {
  v1: 'Old builder (v1)',
  v2: 'New builder (v2)',
};

/** A shop that flipped to v2 can flip back to v1 inside this window. */
export const SWITCH_BACK_DAYS = 30;

/** Stored configs written before the flag default to the old builder. */
export const builderVersionOf = (config: Pick<TenantConfig, 'builderVersion'> | null | undefined): BuilderVersion => config?.builderVersion ?? 'v1';

/** The last day a shop that flipped to v2 on `flippedAt` may switch back. */
export const switchBackDeadline = (flippedAt: string | Date): Date => new Date(new Date(flippedAt).getTime() + SWITCH_BACK_DAYS * 86_400_000);

/** Whether a v2→v1 flip is still inside the 30-day window. No flip on record means no window has started. */
export const canSwitchBack = (flippedAt: string | Date | null | undefined, now: number = Date.now()): boolean =>
  flippedAt == null ? true : now <= switchBackDeadline(flippedAt).getTime();
