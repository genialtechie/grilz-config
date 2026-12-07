import { isPlatformHost } from './platformHost';

// The "confirm you're human" check on shop domains (MAG-242). Cloudflare Turnstile only works on hostnames
// listed on its widget, so a shop's own domain can't run it directly. Instead the widget runs on our domain,
// inside an iframe on the shop's page, and the token comes back by postMessage.

/** Our domain, where the check page lives. The widget only ever sees this origin. */
export const HUMAN_CHECK_ORIGIN = 'https://vvslab.io';
/** The message type the check page posts with the token. */
export const HUMAN_CHECK_MESSAGE = 'vvs-human-check';

/** A page on one of our own hosts shows the widget itself; any other host (a shop's domain) uses the iframe. */
export const needsHumanCheckFrame = (host: string) => !isPlatformHost(host);

/** The check page's address for this parent origin. The page only posts back to that origin if it's allowed. */
export const humanCheckFrameSrc = (parentOrigin: string) => `${HUMAN_CHECK_ORIGIN}/human-check?origin=${encodeURIComponent(parentOrigin)}`;

/**
 * Reads a message from the check page. Only our domain, and only our message type, count. Returns the token
 * (null once it has expired), or undefined for anything else.
 */
export const readHumanCheckMessage = (origin: string, data: unknown): { token: string | null } | undefined => {
  if (origin !== HUMAN_CHECK_ORIGIN || !data || typeof data !== 'object') return undefined;
  const { type, token } = data as { type?: unknown; token?: unknown };
  if (type !== HUMAN_CHECK_MESSAGE) return undefined;
  if (token === null) return { token: null };
  if (typeof token === 'string' && token.length >= 10 && token.length <= 4096) return { token };
  return undefined;
};
