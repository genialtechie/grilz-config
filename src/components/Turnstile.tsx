import { useCallback, useEffect, useRef, useState } from 'react';
import { TURNSTILE_SITE_KEY } from '../lib/turnstile';
import { humanCheckFrameSrc, needsHumanCheckFrame, readHumanCheckMessage } from '../lib/humanCheck';

// Cloudflare Turnstile, rendered only when VITE_TURNSTILE_SITE_KEY is set.
// "Managed" mode: most people never see a challenge. On a shop's own domain the
// widget runs on vvslab.io in an iframe (MAG-242), so the shop's domain never
// has to be on the widget's hostname list.

type TurnstileApi = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}


let loading: Promise<TurnstileApi> | null = null;
const loadTurnstile = () => {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing')));
    script.onerror = () => {
      loading = null;
      reject(new Error('turnstile failed to load'));
    };
    document.head.appendChild(script);
  });
  return loading;
};

/** How long a send waits for a token still being made; after that the server answers, and its words are shown. */
const TOKEN_WAIT_MS = 8_000;

/**
 * A form's side of the check. Cloudflare takes each token once, so a form that wasn't accepted needs a new one:
 * `take()` before every send (it waits for a token still being made), `renew()` after every send that failed.
 * Render `<Turnstile key={human.widget} onToken={human.onToken} />`; the new key makes a new widget, or iframe.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useTurnstile() {
  const [widget, setWidget] = useState(0);
  const token = useRef<string | null>(null);
  // This widget's token was used, or it couldn't make one: only a new widget helps.
  const spent = useRef(false);
  const waiting = useRef<((token: string) => void) | null>(null);

  const onToken = useCallback((next: string | null) => {
    token.current = next;
    spent.current = !next;
    if (next) waiting.current?.(next);
  }, []);

  const take = useCallback(async (): Promise<string | undefined> => {
    if (!TURNSTILE_SITE_KEY) return undefined;
    const got =
      token.current ??
      (await new Promise<string | undefined>((resolve) => {
        const timer = window.setTimeout(() => resolve(undefined), TOKEN_WAIT_MS);
        waiting.current = (next) => {
          window.clearTimeout(timer);
          resolve(next);
        };
      }));
    waiting.current = null;
    token.current = null;
    if (got) spent.current = true;
    return got;
  }, []);

  const renew = useCallback(() => {
    // Still making its token, asking them to tick a box, or a new token is already here: leave it.
    if (!spent.current) return;
    spent.current = false;
    token.current = null;
    setWidget((n) => n + 1);
  }, []);

  return { widget, onToken, take, renew };
}

export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const container = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const callback = useRef(onToken);
  callback.current = onToken;
  const framed = typeof window !== 'undefined' && needsHumanCheckFrame(window.location.host);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    if (framed) {
      // Only the check page's own messages count: from our domain, and from our iframe.
      const onMessage = (event: MessageEvent) => {
        if (!frame.current || event.source !== frame.current.contentWindow) return;
        const message = readHumanCheckMessage(event.origin, event.data);
        if (message) callback.current(message.token);
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }
    if (!container.current) return;
    let widget: string | null = null;
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !container.current) return;
        widget = api.render(container.current, {
          sitekey: TURNSTILE_SITE_KEY,
          appearance: 'interaction-only',
          callback: (token: string) => callback.current(token),
          'expired-callback': () => callback.current(null),
          'error-callback': () => callback.current(null),
        });
      })
      .catch(() => callback.current(null));
    return () => {
      cancelled = true;
      if (widget && window.turnstile) window.turnstile.remove(widget);
    };
  }, [framed]);

  if (!TURNSTILE_SITE_KEY) return null;
  if (framed) {
    return (
      <iframe
        ref={frame}
        className="turnstile"
        title="Confirm you’re human"
        src={humanCheckFrameSrc(window.location.origin)}
        width={300}
        height={80}
        style={{ border: 0 }}
        loading="eager"
      />
    );
  }
  return <div ref={container} className="turnstile" />;
}
