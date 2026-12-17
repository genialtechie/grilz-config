// Pure helpers behind analytics.ts (no browser globals at import), so they can be tested on their own.

export type CampaignAttribution = {
  campaign_source: string;
  campaign_medium: string;
  campaign_name: string;
  campaign_content: string;
  campaign_term: string;
  landing_path: string;
  /** utm: tagged link. inferred: no tags, read from a click id or the referring site. direct: neither. */
  attribution_type?: 'utm' | 'inferred' | 'direct';
};

export const emptyAttribution = (landingPath: string): CampaignAttribution => ({
  campaign_source: 'direct',
  campaign_medium: 'none',
  campaign_name: 'none',
  campaign_content: 'none',
  campaign_term: 'none',
  landing_path: landingPath,
  attribution_type: 'direct',
});

const SOCIAL_HOSTS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'x'],
  [/(^|\.)youtube\.com$/, 'youtube'],
  [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)snapchat\.com$/, 'snapchat'],
];

/**
 * An untagged visit still says where it came from: Instagram and TikTok add click ids, and most sites send a
 * referrer. Reads that so a bio link someone posts without UTMs isn't counted as direct.
 */
export const inferAttribution = (url: URL, referrer: string, ownHost: string): CampaignAttribution | null => {
  let host = '';
  try {
    host = referrer ? new URL(referrer).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }
  // Moving between our own pages is not a new source.
  if (host && (host === ownHost || host.endsWith(`.${ownHost}`))) host = '';
  const params = url.searchParams;
  let source = '';
  let medium = '';
  if (params.has('ttclid')) {
    source = 'tiktok';
    medium = 'paid';
  } else if (params.has('igshid') || params.has('fbclid')) {
    source = params.has('igshid') || /instagram/.test(host) ? 'instagram' : 'facebook';
    medium = 'social';
  } else if (params.has('gclid') || params.has('gbraid') || params.has('wbraid')) {
    source = 'google';
    medium = 'paid';
  } else if (host) {
    const social = SOCIAL_HOSTS.find(([pattern]) => pattern.test(host));
    if (social) {
      source = social[1];
      medium = 'social';
    } else if (/(^|\.)google\./.test(host) || /(^|\.)bing\.com$/.test(host)) {
      source = host.includes('google') ? 'google' : 'bing';
      medium = 'organic';
    } else {
      source = host.slice(0, 120);
      medium = 'referral';
    }
  }
  if (!source) return null;
  return { ...emptyAttribution(url.pathname), campaign_source: source, campaign_medium: medium, attribution_type: 'inferred' };
};

/** A new visit starts after 30 minutes without activity, the usual analytics session length. */
export const VISIT_GAP_MS = 30 * 60 * 1000;

export type Visits = { count: number; first_at: number; last_at: number };

/** Counts visits: a new one after 30 minutes of nothing. Called on load and with every event. */
export const nextVisits = (stored: Visits | null, now: number): Visits => {
  if (!stored || !Number.isFinite(stored.count) || stored.count < 1) return { count: 1, first_at: now, last_at: now };
  const count = now - stored.last_at > VISIT_GAP_MS ? stored.count + 1 : stored.count;
  return { count, first_at: stored.first_at, last_at: now };
};

/**
 * The shopper's stable id from their Firebase phone sign-in (the token's user id), never the phone itself.
 * Null for local dev tokens or anything that isn't a Firebase ID token.
 */
export const shopperIdFromToken = (token: string | undefined | null): string | null => {
  if (!token || token.startsWith('dev:')) return null;
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { user_id?: string; sub?: string };
    const uid = payload.user_id || payload.sub;
    return typeof uid === 'string' && /^[A-Za-z0-9_-]{6,128}$/.test(uid) ? `shopper_${uid}` : null;
  } catch {
    return null;
  }
};
