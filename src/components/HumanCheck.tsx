import { useEffect, useState } from 'react';
import { HUMAN_CHECK_MESSAGE } from '../lib/humanCheck';
import { Turnstile } from './Turnstile';

// The check page (MAG-242), on vvslab.io: it runs Cloudflare's widget for a shop's page, which shows it in an
// iframe. It first asks the server whether the parent origin is a verified shop domain or one of ours. Only then
// does it show the widget, and it posts the token to that origin and nowhere else.
export default function HumanCheck() {
  const [origin] = useState(() => new URLSearchParams(window.location.search).get('origin') ?? '');
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!origin) {
      setAllowed(false);
      return;
    }
    let cancelled = false;
    fetch(`/api/human-check?origin=${encodeURIComponent(origin)}`, { headers: { accept: 'application/json' } })
      .then((response) => (response.ok ? (response.json() as Promise<{ allowed?: boolean }>) : { allowed: false }))
      .then((body) => {
        if (!cancelled) setAllowed(body.allowed === true);
      })
      .catch(() => {
        if (!cancelled) setAllowed(false);
      });
    return () => {
      cancelled = true;
    };
  }, [origin]);

  if (!allowed) return null;
  return (
    <Turnstile
      onToken={(token) => {
        try {
          window.parent.postMessage({ type: HUMAN_CHECK_MESSAGE, token }, origin);
        } catch {
          // Not a valid origin, or no parent page: nothing to tell.
        }
      }}
    />
  );
}
