import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { mount, settle } from '../creator/after/__tests__/mount';

vi.mock('../../lib/turnstile', () => ({ TURNSTILE_SITE_KEY: 'site-key' }));
vi.mock('../../lib/analytics', () => ({ analyticsContext: () => ({}), trackAnalyticsEvent: () => undefined }));
vi.mock('../../lib/openShop', () => ({ openShop: async () => false, openSetup: async () => false }));
vi.mock('../../lib/emailSignIn', () => ({ claimToken: () => 'claim' }));
vi.mock('../auth/AuthPage', () => ({ AuthPage: ({ lead, children }: { lead: ReactNode; children?: ReactNode }) => <div>{lead}{children}</div> }));

import { LeadCapture } from '../AiRender';
import ClaimPage from '../claim/ClaimPage';
import SignupPage from '../signup/SignupPage';

// Cloudflare takes each token once: a form that failed must send a new one.
let issued = 0;
/** The first widget can't make a token (the script or Cloudflare failed). */
let broken = false;
beforeEach(() => {
  issued = 0;
  broken = false;
  vi.stubGlobal('document', { title: '' });
  vi.stubGlobal('window', {
    location: { host: 'vvslab.io', origin: 'https://vvslab.io' },
    // The wait for a token is seconds long: shortened here.
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms > 1000 ? 5 : ms),
    clearTimeout,
    turnstile: { render: (_: unknown, options: Record<string, (token?: string) => void>) => void setTimeout(() => (broken ? ((broken = false), options['error-callback']()) : options.callback(`token-${++issued}`)), 0), remove: () => undefined },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const submit = async (page: ReturnType<typeof mount>) => {
  const form = page.find((node) => node.type === 'form')!;
  (form.props.onSubmit as (event: unknown) => void)({ preventDefault: () => undefined });
  await settle();
};
const refusingServer = () => {
  const posted: { turnstile?: string }[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (!init?.body) return new Response(JSON.stringify({ state: 'open', shop: { name: 'Test Shop', slug: 'test' } }));
    posted.push(JSON.parse(init.body as string));
    return new Response(JSON.stringify({ message: 'Try again.' }), { status: 503 });
  });
  return posted;
};

describe('a form sent again after a failure', () => {
  it('signup sends a new human check', async () => {
    const posted = refusingServer();
    const page = mount(<SignupPage />);
    await settle();
    await submit(page);
    await submit(page);
    expect(posted.map((body) => body.turnstile)).toEqual(['token-1', 'token-2']);
  });

  it('makes a new widget when the first one couldn’t load', async () => {
    const posted = refusingServer();
    broken = true;
    const signup = mount(<SignupPage />);
    await settle();
    await submit(signup);
    await submit(signup);
    expect(posted.map((body) => body.turnstile)).toEqual([undefined, 'token-1']);
  });

  it('claiming a shop sends a new human check', async () => {
    const posted = refusingServer();
    const page = mount(<ClaimPage />);
    await settle();
    await submit(page);
    await submit(page);
    expect(posted.map((body) => body.turnstile)).toEqual(['token-1', 'token-2']);
  });

  it('the first builder’s lead form sends a new human check', async () => {
    const tokens: (string | null)[] = [];
    const onSubmit = async (_lead: unknown, extras: { turnstile: string | null }) => {
      tokens.push(extras.turnstile);
      return 'Try again.';
    };
    const page = mount(
      <LeadCapture renderStatus="idle" renderImage={null} renderPreview={null} lead={null} designLines={[]} total="$100" demo={false} shopName="Test Shop" onSubmit={onSubmit} onShowPhoto={() => undefined} />,
    );
    await settle();
    page.type('name', 'Marcus');
    page.type('tel', '(555) 555-0123');
    await settle();
    await submit(page);
    await submit(page);
    expect(tokens).toEqual(['token-1', 'token-2']);
  });
});
