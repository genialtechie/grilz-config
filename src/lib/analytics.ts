import mixpanel from 'mixpanel-browser';
import posthog from 'posthog-js';
import type { CaptureResult } from 'posthog-js';
import { scrubToken } from './emailSignIn';

const INTERNAL_TRAFFIC_KEY = 'magpollo_internal_traffic';
const CAMPAIGN_ATTRIBUTION_KEY = 'magpollo_campaign_attribution';

export const ANALYTICS_VERSION = 'commerce_v2';

type CampaignAttribution = {
  campaign_source: string;
  campaign_medium: string;
  campaign_name: string;
  campaign_content: string;
  campaign_term: string;
  landing_path: string;
};

const emptyAttribution = (landingPath: string): CampaignAttribution => ({
  campaign_source: 'direct',
  campaign_medium: 'none',
  campaign_name: 'none',
  campaign_content: 'none',
  campaign_term: 'none',
  landing_path: landingPath,
});

const readStoredAttribution = (): CampaignAttribution | null => {
  try {
    const value = window.sessionStorage.getItem(CAMPAIGN_ATTRIBUTION_KEY);
    return value ? (JSON.parse(value) as CampaignAttribution) : null;
  } catch {
    return null;
  }
};

const captureCampaignAttribution = (): CampaignAttribution => {
  const url = new URL(window.location.href);
  const hasCampaignParameters = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
  ].some((parameter) => url.searchParams.has(parameter));

  if (!hasCampaignParameters) {
    return readStoredAttribution() ?? emptyAttribution(url.pathname);
  }

  const attribution: CampaignAttribution = {
    campaign_source: url.searchParams.get('utm_source') || 'unknown',
    campaign_medium: url.searchParams.get('utm_medium') || 'unknown',
    campaign_name: url.searchParams.get('utm_campaign') || 'unknown',
    campaign_content: url.searchParams.get('utm_content') || 'none',
    campaign_term: url.searchParams.get('utm_term') || 'none',
    landing_path: url.pathname,
  };

  try {
    window.sessionStorage.setItem(
      CAMPAIGN_ATTRIBUTION_KEY,
      JSON.stringify(attribution),
    );
  } catch {
    // Attribution still applies to the current event when storage is unavailable.
  }

  return attribution;
};

const applyInternalTrafficControl = (): boolean => {
  const url = new URL(window.location.href);
  const control = url.searchParams.get('mp_internal');

  try {
    if (control === '1') {
      window.localStorage.setItem(INTERNAL_TRAFFIC_KEY, '1');
    } else if (control === '0') {
      window.localStorage.removeItem(INTERNAL_TRAFFIC_KEY);
    }
  } catch {
    // Development traffic is still excluded even when storage is unavailable.
  }

  if (control !== null) {
    url.searchParams.delete('mp_internal');
    window.history.replaceState(window.history.state, '', url);
  }

  if (import.meta.env.DEV) return true;
  // Automated browsers (Playwright, agents, uptime checks) never count as real visitors.
  if (navigator.webdriver) return true;

  try {
    return window.localStorage.getItem(INTERNAL_TRAFFIC_KEY) === '1';
  } catch {
    return false;
  }
};

export const isInternalTraffic = applyInternalTrafficControl();
const campaignAttribution = captureCampaignAttribution();

/**
 * What the server needs to join its own events (lead, signup, deposit) to this visitor (MAG-244): the PostHog
 * distinct id, whether this browser is internal traffic (never sent), and the campaign UTM values, when there are any.
 */
export const analyticsContext = (): {
  distinct_id?: string;
  internal: boolean;
  utm: Record<string, string>;
} => {
  let distinctId: string | undefined;
  try {
    distinctId = posthog.get_distinct_id() || undefined;
  } catch {
    // PostHog not ready: the server event goes out under its own id.
  }
  const utm: Record<string, string> = {};
  const pairs: [string, string][] = [
    ['utm_source', campaignAttribution.campaign_source],
    ['utm_medium', campaignAttribution.campaign_medium],
    ['utm_campaign', campaignAttribution.campaign_name],
    ['utm_content', campaignAttribution.campaign_content],
    ['utm_term', campaignAttribution.campaign_term],
  ];
  for (const [key, value] of pairs) {
    if (value && !['none', 'direct', 'unknown'].includes(value)) utm[key] = value;
  }
  return {
    ...(distinctId ? { distinct_id: distinctId } : {}),
    internal: isInternalTraffic,
    utm,
  };
};

/**
 * The properties every analytics event carries, shared by PostHog and
 * Mixpanel: UTM attribution, version/traffic/offer tags, and scrubbed URL
 * fields so a sign-in token never reaches either destination.
 */
export const enrichAnalyticsProperties = (
  properties: Record<string, unknown>,
): Record<string, unknown> => {
  const props = { ...properties };
  for (const key of ['$current_url', '$initial_current_url', '$referrer', '$initial_referrer', '$pathname']) {
    if (key in props) props[key] = scrubToken(props[key]);
  }
  // Mixpanel stamps $current_url at track time; pass a scrubbed one
  // explicitly so a sign-in token never reaches Mixpanel (main.tsx strips
  // it from the URL before anything reads it).
  if (!('$current_url' in props)) {
    try {
      props.$current_url = scrubToken(window.location.href);
    } catch {
      // No URL available — the event still goes out without it.
    }
  }
  // Same for $referrer: the SDK auto-adds document.referrer and only
  // redacts its own preview token, not our sign-in token. Pass a scrubbed
  // one explicitly so the guarantee rests on this helper, not on the
  // token-bearing page stripping its query at import.
  if (!('$referrer' in props)) {
    try {
      const ref = document.referrer;
      if (ref) props.$referrer = scrubToken(ref);
    } catch {
      // Keep the SDK value — the event still goes out without it.
    }
  }
  return {
    ...props,
    ...campaignAttribution,
    analytics_version: ANALYTICS_VERSION,
    traffic_type: 'external',
    // Separates this offer's events from other Magpollo projects in PostHog.
    offer: 'jeweler_builder',
  };
};

export const filterAndEnrichAnalyticsEvent = (
  event: CaptureResult | null,
): CaptureResult | null => {
  if (!event || isInternalTraffic) return null;

  return {
    ...event,
    properties: enrichAnalyticsProperties(event.properties ?? {}),
  };
};

// ---- Mixpanel ----

let mixpanelReady = false;

/** True once Mixpanel has been initialised with a project token. */
export const isMixpanelReady = (): boolean => mixpanelReady;

/**
 * Initialise Mixpanel from VITE_MIXPANEL_PROJECT_TOKEN. Safe to call when
 * the token is missing (local dev without the var, or before Vercel env
 * vars are set) — Mixpanel simply stays off and trackAnalyticsEvent only
 * sends to PostHog. US residency is the SDK default (api.mixpanel.com);
 * no autocapture and no automatic pageviews — this app mirrors its
 * explicit capture calls only.
 */
export const initMixpanel = (): void => {
  const token = import.meta.env.VITE_MIXPANEL_PROJECT_TOKEN;
  if (!token || mixpanelReady) return;
  try {
    mixpanel.init(token, {});
    mixpanelReady = true;
  } catch {
    // Analytics must never break the app.
    mixpanelReady = false;
  }
};

/**
 * Fan-out for every product event: same name, same enriched properties to
 * PostHog (existing) and Mixpanel (new). Internal traffic never leaves
 * the browser. Neither destination failing may break the app.
 */
export const trackAnalyticsEvent = (
  event: string,
  properties?: Record<string, unknown>,
): void => {
  if (isInternalTraffic) return;
  const enriched = enrichAnalyticsProperties(properties ?? {});
  try {
    posthog.capture(event, enriched);
  } catch {
    // PostHog failing must not drop the Mixpanel event (or break the app).
  }
  if (mixpanelReady) {
    try {
      mixpanel.track(event, enriched);
    } catch {
      // Mixpanel failing must not break the app.
    }
  }
};
