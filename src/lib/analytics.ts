import type { OverridedMixpanel } from 'mixpanel-browser';
import posthog from 'posthog-js';
import type { CaptureResult } from 'posthog-js';
import {
  emptyAttribution,
  inferAttribution,
  nextVisits,
  shopperIdFromToken,
  type CampaignAttribution,
  type Visits,
} from './attribution';
import { scrubToken } from './emailSignIn';

export { inferAttribution, nextVisits, shopperIdFromToken } from './attribution';

const INTERNAL_TRAFFIC_KEY = 'magpollo_internal_traffic';
const CAMPAIGN_ATTRIBUTION_KEY = 'magpollo_campaign_attribution';
const FIRST_TOUCH_KEY = 'magpollo_first_touch';
const VISITS_KEY = 'magpollo_visits';

export const ANALYTICS_VERSION = 'commerce_v2';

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
    const stored = readStoredAttribution();
    if (stored) return stored;
    const inferred = inferAttribution(url, document.referrer, window.location.hostname);
    if (!inferred) return emptyAttribution(url.pathname);
    try {
      window.sessionStorage.setItem(CAMPAIGN_ATTRIBUTION_KEY, JSON.stringify(inferred));
    } catch {
      // The current page still gets it.
    }
    return inferred;
  }

  const attribution: CampaignAttribution = {
    campaign_source: url.searchParams.get('utm_source') || 'unknown',
    campaign_medium: url.searchParams.get('utm_medium') || 'unknown',
    campaign_name: url.searchParams.get('utm_campaign') || 'unknown',
    campaign_content: url.searchParams.get('utm_content') || 'none',
    campaign_term: url.searchParams.get('utm_term') || 'none',
    landing_path: url.pathname,
    attribution_type: 'utm',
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

// ---- First touch and repeat visits ----

type FirstTouch = {
  first_source: string;
  first_medium: string;
  first_campaign: string;
  first_content: string;
  first_term: string;
  first_landing_path: string;
  first_seen_at: string;
};

/** The first source this browser ever came from. Kept for good, so a returning visitor keeps their origin. */
const readFirstTouch = (): FirstTouch => {
  try {
    const stored = window.localStorage.getItem(FIRST_TOUCH_KEY);
    if (stored) return JSON.parse(stored) as FirstTouch;
  } catch {
    // Fall through: this visit becomes the first touch.
  }
  const first: FirstTouch = {
    first_source: campaignAttribution.campaign_source,
    first_medium: campaignAttribution.campaign_medium,
    first_campaign: campaignAttribution.campaign_name,
    first_content: campaignAttribution.campaign_content,
    first_term: campaignAttribution.campaign_term,
    first_landing_path: campaignAttribution.landing_path,
    first_seen_at: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(first));
  } catch {
    // Private mode: first touch lasts this page only.
  }
  return first;
};

const firstTouch = readFirstTouch();

let visits: Visits = { count: 1, first_at: Date.now(), last_at: Date.now() };
const touchVisit = (): Visits => {
  let stored: Visits | null = null;
  try {
    const raw = window.localStorage.getItem(VISITS_KEY);
    stored = raw ? (JSON.parse(raw) as Visits) : null;
  } catch {
    stored = visits;
  }
  visits = nextVisits(stored ?? (visits.count > 1 ? visits : null), Date.now());
  try {
    window.localStorage.setItem(VISITS_KEY, JSON.stringify(visits));
  } catch {
    // Counted for this page only.
  }
  return visits;
};
touchVisit();

const visitProperties = (v: Visits) => ({
  visit_number: v.count,
  returning_visitor: v.count > 1,
  days_since_first_visit: Math.floor((v.last_at - v.first_at) / 86_400_000),
});

/** Person properties: where they first came from never changes; the latest source and visit count do. */
const personProperties = () => ({
  $set_once: {
    first_utm_source: firstTouch.first_source,
    first_utm_medium: firstTouch.first_medium,
    first_utm_campaign: firstTouch.first_campaign,
    first_utm_content: firstTouch.first_content,
    first_utm_term: firstTouch.first_term,
    first_landing_path: firstTouch.first_landing_path,
    first_seen_at: firstTouch.first_seen_at,
  },
  $set: {
    last_utm_source: campaignAttribution.campaign_source,
    last_utm_medium: campaignAttribution.campaign_medium,
    last_utm_campaign: campaignAttribution.campaign_name,
    last_utm_content: campaignAttribution.campaign_content,
    visit_count: visits.count,
    last_seen_at: new Date(visits.last_at).toISOString(),
  },
});

/**
 * What the server needs to join its own events (lead, signup, deposit) to this visitor (MAG-244): the PostHog
 * distinct id, whether this browser is internal traffic (never sent), and the campaign UTM values, when there are any.
 */
export const analyticsContext = (): {
  distinct_id?: string;
  internal: boolean;
  utm: Record<string, string>;
  first_touch: Record<string, string>;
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
  const first: Record<string, string> = {};
  const firstPairs: [string, string][] = [
    ['first_utm_source', firstTouch.first_source],
    ['first_utm_medium', firstTouch.first_medium],
    ['first_utm_campaign', firstTouch.first_campaign],
    ['first_utm_content', firstTouch.first_content],
  ];
  for (const [key, value] of firstPairs) {
    if (value && !['none', 'unknown'].includes(value)) first[key] = value;
  }
  return {
    ...(distinctId ? { distinct_id: distinctId } : {}),
    internal: isInternalTraffic,
    utm,
    first_touch: first,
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
    ...firstTouch,
    ...visitProperties(visits),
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
  touchVisit();
  const properties = enrichAnalyticsProperties(event.properties ?? {});
  // Every PostHog event keeps the person's profile current: first touch once, latest source and visits always.
  const person = personProperties();
  return {
    ...event,
    properties: {
      ...properties,
      // $identify carries its own $set/$set_once at the top of the event: keep those on top of ours.
      $set_once: { ...person.$set_once, ...(event.$set_once ?? {}), ...((properties.$set_once as Record<string, unknown>) ?? {}) },
      $set: { ...person.$set, ...(event.$set ?? {}), ...((properties.$set as Record<string, unknown>) ?? {}) },
    },
  };
};

// ---- Mixpanel ----

// The SDK is almost half of the page's main script, so it downloads after the page has loaded. Calls made
// before then wait in line, in order, and run once it's here.
let mixpanel: OverridedMixpanel | null = null;
let mixpanelOn = false;
let mixpanelQueue: ((mp: OverridedMixpanel) => void)[] = [];

/** Runs a Mixpanel call now, or as soon as the SDK has loaded. Does nothing when Mixpanel is off. */
export const withMixpanel = (call: (mp: OverridedMixpanel) => void): void => {
  if (!mixpanelOn) return;
  if (!mixpanel) {
    mixpanelQueue.push(call);
    return;
  }
  try {
    call(mixpanel);
  } catch {
    // Analytics must never break the app.
  }
};

const loadMixpanel = async (token: string): Promise<void> => {
  try {
    const { default: sdk } = await import('mixpanel-browser');
    sdk.init(token, {});
    mixpanel = sdk;
  } catch {
    // Blocked or offline: Mixpanel stays off, PostHog still has every event.
    mixpanelOn = false;
  }
  const waiting = mixpanelQueue;
  mixpanelQueue = [];
  waiting.forEach(withMixpanel);
};

/**
 * Turns Mixpanel on from VITE_MIXPANEL_PROJECT_TOKEN. Safe to call when
 * the token is missing (local dev without the var, or before Vercel env
 * vars are set) — Mixpanel simply stays off and trackAnalyticsEvent only
 * sends to PostHog. Internal traffic never sends, so it never downloads it.
 * US residency is the SDK default (api.mixpanel.com); no autocapture and no
 * automatic pageviews — this app mirrors its explicit capture calls only.
 */
export const initMixpanel = (): void => {
  const token = import.meta.env.VITE_MIXPANEL_PROJECT_TOKEN;
  if (!token || mixpanelOn || isInternalTraffic) return;
  mixpanelOn = true;
  const person = personProperties();
  withMixpanel((mp) => {
    mp.people.set_once(person.$set_once);
    mp.people.set(person.$set);
  });
  const start = () => void loadMixpanel(token);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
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
  touchVisit();
  const enriched = enrichAnalyticsProperties(properties ?? {});
  try {
    posthog.capture(event, enriched);
  } catch {
    // PostHog failing must not drop the Mixpanel event (or break the app).
  }
  // The event's own time: it may wait for the SDK.
  const time = Date.now() / 1000;
  withMixpanel((mp) => mp.track(event, { time, ...enriched }));
};

// ---- Shoppers: one profile per verified phone ----

/**
 * Ties this browser to the shopper once their phone is verified, so their earlier anonymous visits, later
 * visits and other devices all join one profile in PostHog and Mixpanel. Safe to call again: same id, no-op.
 */
export const identifyShopper = (token: string | undefined | null, properties: Record<string, unknown> = {}): void => {
  if (isInternalTraffic) return;
  const id = shopperIdFromToken(token);
  if (!id) return;
  const set = { shopper: true, phone_verified: true, ...properties };
  try {
    if (posthog.get_distinct_id() !== id) posthog.identify(id, set, { first_verified_at: new Date().toISOString() });
    else posthog.setPersonProperties(set);
  } catch {
    // Analytics must never break the app.
  }
  const verifiedAt = new Date().toISOString();
  withMixpanel((mp) => {
    mp.identify(id);
    mp.people.set(set);
    mp.people.set_once({ first_verified_at: verifiedAt });
  });
};
