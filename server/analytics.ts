import { randomUUID } from 'node:crypto';

// Server-side product events (MAG-244): lead, signup, deposit and subscription events go from the server, so ad
// blockers and bot filters in the browser can't drop them. The same names go to PostHog and Mixpanel. A visitor's
// PostHog distinct id comes from the browser when it's sent, so the event joins the same person's builder session.
// Internal traffic (the browser's mp_internal flag, sent as analytics.internal) is never sent.

export type AnalyticsEnv = { POSTHOG_PROJECT_TOKEN?: string; POSTHOG_HOST?: string; MIXPANEL_PROJECT_TOKEN?: string };

/** What the browser sends along with a lead or a signup. */
export type AnalyticsContext = { distinctId?: string; internal: boolean; utm: Record<string, string> };

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Reads the browser's analytics block. Anything unexpected is dropped: nothing here is trusted as-is. */
export function analyticsContextFrom(value: unknown): AnalyticsContext {
  const block = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const distinctId = text(block.distinct_id, 200);
  const utm: Record<string, string> = {};
  const source = block.utm && typeof block.utm === 'object' ? (block.utm as Record<string, unknown>) : {};
  for (const key of UTM_KEYS) {
    const v = text(source[key], 120);
    if (v) utm[key] = v;
  }
  return { ...(distinctId ? { distinctId } : {}), internal: block.internal === true, utm };
}

/** The PostHog distinct id for a server event: the visitor's when the browser sent one, else a stable id for the record. */
const distinctFor = (context: AnalyticsContext | undefined, fallback: string) => context?.distinctId || fallback;

/**
 * Sends one event to PostHog and to Mixpanel, whichever tokens are set. Never throws, never waits longer than a few
 * seconds: an analytics outage must not fail a lead, a signup or a payment.
 */
export async function trackServerEvent(
  env: AnalyticsEnv,
  event: string,
  properties: Record<string, unknown>,
  context: AnalyticsContext | undefined,
  fallbackId: string,
): Promise<void> {
  if (context?.internal) return;
  const distinctId = distinctFor(context, fallbackId);
  const utm = context?.utm ?? {};
  const props = { ...properties, ...utm, analytics_version: 'server_v1', offer: 'jeweler_builder', traffic_type: 'external' };
  const work: Promise<unknown>[] = [];
  if (env.POSTHOG_PROJECT_TOKEN) {
    const host = (env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
    work.push(
      fetch(`${host}/i/v0/e/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: env.POSTHOG_PROJECT_TOKEN, event, distinct_id: distinctId, properties: { ...props, $lib: 'vvs-server' }, timestamp: new Date().toISOString() }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => undefined),
    );
  }
  if (env.MIXPANEL_PROJECT_TOKEN) {
    const data = [{ event, properties: { ...props, token: env.MIXPANEL_PROJECT_TOKEN, distinct_id: distinctId, time: Math.floor(Date.now() / 1000), $insert_id: randomUUID(), ip: 0 } }];
    work.push(
      fetch('https://api.mixpanel.com/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: Buffer.from(JSON.stringify(data)).toString('base64'), verbose: '1' }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => undefined),
    );
  }
  await Promise.all(work);
}
