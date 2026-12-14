import { createElement as h, Fragment, type ReactElement } from 'react';
import { render } from '@react-email/render';
import { createDb, hasDb } from './db.js';
import { vvsBrand } from './email/brand.js';
import { CTA, EmailFrame, Headline, Illustration, Paragraph, SignOff } from './email/components.js';
import type { RenderedEmail } from './emailTemplates.js';
import { marketingReplyTo, ownerEmail, sendMarketingEmail, type MarketingEnv, type MarketingResult } from './marketing.js';

// Product announcements (marketing, topic "news"), sent by the daily
// /api/cron/marketing run. An announcement is an entry below, so every send
// is reviewed in a pull request:
//   1. Add it with audience 'test' and a sendAt: only ANNOUNCE_TEST_TO gets it.
//   2. Check it in a real inbox. Then change audience to 'list' and set `to`:
//      only those addresses get it (MAG-245), or to 'all' for every shop owner (a new id is
//      not needed: each address gets each announcement once).
// It goes to every shop owner (not offboarded) who hasn't opted out of news,
// paced for Resend's rate limit; a big list finishes over the next runs,
// within 7 days of sendAt. One hero feature per email (playbook section 8).

export type Announcement = {
  id: string;
  /** ISO time; sent on the first daily run after it, for 7 days. */
  sendAt: string;
  /** 'test': ANNOUNCE_TEST_TO only. 'list': exactly the addresses in `to`. 'all': every shop owner. */
  audience: 'test' | 'list' | 'all';
  /** The named addresses for audience 'list'. Never used as a fallback: an empty list sends to nobody. */
  to?: string[];
  subject: string;
  preheader: string;
  /** Who it comes from. 'karat' (default): product news from the mascot.
   * 'founder': Haleem writing personally (offers), no headline art, replies to a person. */
  from?: 'karat' | 'founder';
  /** `*word*` sets one word in the accent italic. Optional for founder notes. */
  headline?: string;
  /** Mascot pose under the headline. Founder notes leave it out. */
  karat?: 'cool' | 'hype' | 'wink';
  /** `**text**` sets text in bold. */
  paragraphs: string[];
  cta: { label: string; path: string };
  /** Paragraphs after the button. */
  after?: string[];
  /** Muted line under the sign-off. */
  ps?: string;
};

const SENDERS = {
  karat: { fromName: 'Karat from VVS Lab', signOff: undefined },
  founder: { fromName: 'Haleem from VVS Lab', signOff: 'Haleem, founder of VVS Lab' },
} as const;

/** The display name an announcement is sent under. */
export const announcementSender = (item: Announcement) => SENDERS[item.from ?? 'karat'].fromName;

export const ANNOUNCEMENTS: Announcement[] = [
  {
    id: '2026-10-deposits-from-the-inbox',
    sendAt: '2026-10-19T00:00:00Z',
    audience: 'test',
    subject: 'Get the deposit, even after they close the tab',
    preheader: 'Customers can now pay your deposit from their confirmation email.',
    headline: 'Deposits, *from the inbox*',
    karat: 'hype',
    paragraphs: [
      'Hey there,',
      'When a customer sends a design, your shop emails them a confirmation. If you take card deposits, that email now has a Pay deposit button, so a customer who closed the tab can still hold their spot later. The link works for 30 days and opens your own Stripe checkout.',
      'And the moment a deposit is paid, you get an email: who paid, how much, and what’s left on the estimate.',
      'Not taking card deposits yet? Connect Stripe from the Shop tab in your dashboard. It takes about two minutes.',
    ],
    cta: { label: 'Open my dashboard', path: '/dashboard' },
  },
  {
    // MAG-245: the self-signup check-in, a personal note from the founder to the six jewelers who signed up on their
    // own Dec 4–11. Test first: only ANNOUNCE_TEST_TO gets it. Then switch to 'list' (Haleem approves the copy).
    // Haleem's own family address is deliberately not on the list.
    id: '2026-12-self-signup-checkin',
    sendAt: '2026-12-14T00:00:00Z',
    audience: 'test',
    from: 'founder',
    to: [
      'mohamedgabr8228@gmail.com',
      'geforcenowisa3@gmail.com',
      'baltimoregoldfronts@yahoo.com',
      'stlew23@gmail.com',
      'jordan.bilindi04@gmail.com',
      'lampho2001@gmail.com',
    ],
    subject: 'your vvs lab shop',
    preheader: 'two quick things so it brings you orders before your trial ends',
    paragraphs: [
      'hey,',
      'haleem here, i built vvs lab. saw you set up your shop, appreciate you.',
      'two quick things so it actually brings you orders before your trial ends:',
      '1. put your shop link in your ig bio. customers design their set there and you get the design, the price and their contact.',
      '2. double check your prices per tooth in your dashboard. if anything looks off, reply with your price list and ill set it for you.',
    ],
    cta: { label: 'Open my dashboard', path: '/dashboard' },
    after: ['whats the best number to reach you? id like 5 minutes to make sure its set up the way you want. just hit reply.'],
  },
  {
    // MAG-245: the holiday offer to Monty, whose trial ended Dec 13. Test first. Before 'list': HOLIDAY299 has to
    // work at checkout (Stripe promo code: 3 months for $299, then founding $149/mo).
    id: '2026-12-holiday-winback-monty',
    sendAt: '2026-12-14T00:00:00Z',
    audience: 'test',
    from: 'founder',
    to: ['lilmonty2008@icloud.com'],
    subject: 'early access, for you + one friend',
    preheader: '3 months of VVS Lab for $299, and the code works for one jeweler friend too.',
    paragraphs: [
      'hey,',
      'your trial ended yesterday so your builder is paused. this gets it back on.',
      'haleem here, the guy behind vvs lab.',
      'i dont usually do this, but im giving our regulars early access to the holidays. 3 months of vvs lab prepaid for **$299**. at $149 a month thats $447, so youre saving **$148**.',
      'your code is **HOLIDAY299**. it works right now, before the holiday rush.',
      'now the favor. we all know that one jeweler still taking orders in the dms. forward this to them. the code works for them too.',
    ],
    cta: { label: 'Claim 3 months for $299', path: '/' },
    after: ['not sure if its right for your shop? hit reply and tell me how youre taking orders right now. i read these myself.'],
    ps: 'p.s. this is early access, so HOLIDAY299 works right now, before the holiday rush. and yes, your jeweler friend can use it too.',
  },
  {
    // MAG-203: the holiday prepaid bundle, founder-personal (StrapsCo play).
    // Test first: only ANNOUNCE_TEST_TO gets it. Before 'all': the HOLIDAY299
    // code and its checkout have to exist in Stripe.
    id: '2026-12-holiday-prepaid-3mo',
    sendAt: '2026-12-01T00:00:00Z',
    audience: 'test',
    from: 'founder',
    subject: 'early access, for you + one friend',
    preheader: '3 months of VVS Lab for $299, and the code works for one jeweler friend too.',
    paragraphs: [
      'hey,',
      'haleem here, the guy behind vvs lab.',
      'i dont usually do this, but im giving our regulars early access to the holidays. 3 months of vvs lab prepaid for **$299**. at $149 a month thats $447, so youre saving **$148**.',
      'your code is **HOLIDAY299**. it works right now, before the holiday rush.',
      'now the favor. we all know that one jeweler still taking orders in the dms. forward this to them. the code works for them too.',
    ],
    cta: { label: 'Claim 3 months for $299', path: '/' },
    after: ['not sure if its right for your shop? hit reply and tell me how youre taking orders right now. i read these myself.'],
    ps: 'p.s. this is early access, so HOLIDAY299 works right now, before the holiday rush. and yes, your jeweler friend can use it too.',
  },
];

const WINDOW_DAYS = 7;
/** Resend allows 2 requests a second; each send is one request. */
const PACE_MS = 600;
/** Sends per run, to finish well inside the function's time limit. */
const MAX_PER_RUN = 80;

const html = (element: ReactElement) => render(element);
const base = (origin: string) => origin.replace(/\/$/, '');

/** Splits `**bold**` runs out of a paragraph. */
const rich = (text: string) =>
  text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? h('strong', { key: index }, part.slice(2, -2)) : h(Fragment, { key: index }, part));
const plain = (text: string) => text.replace(/\*\*/g, '');

export async function announcementEmail(item: Announcement, origin: string, unsubscribe: string): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const sender = SENDERS[item.from ?? 'karat'];
  const link = `${base(origin)}${item.cta.path}?utm_source=email&utm_medium=announcement&utm_campaign=${encodeURIComponent(item.id)}`;
  const after = item.after ?? [];
  const reason = item.from === 'founder'
    ? 'You’re getting this because you have a VVS Lab builder. Offers and news, a few times a year.'
    : 'You’re getting this because you have a VVS Lab builder. Product news, a few times a year.';
  const element = h(
    EmailFrame,
    { brand, title: item.subject, preheader: item.preheader, footer: { reason, unsubscribe } },
    item.headline ? h(Headline, { brand, align: 'center', size: 50, text: item.headline }) : null,
    item.karat ? h(Illustration, { src: `${base(origin)}/assets/mascot/karat-${item.karat}.png`, width: 168, alt: '' }) : null,
    ...item.paragraphs.map((text, index) => h(Paragraph, { key: `p${index}`, brand, margin: index === 0 && item.headline ? '18px 0 16px' : undefined }, ...rich(text))),
    h(CTA, { brand, href: link }, item.cta.label),
    ...after.map((text, index) => h(Paragraph, { key: `a${index}`, brand }, ...rich(text))),
    h(SignOff, { brand }, sender.signOff),
    item.ps ? h(Paragraph, { brand, muted: true, size: 15, margin: '20px 0 0' }, ...rich(item.ps)) : null,
  );
  const text = [
    ...item.paragraphs.map(plain),
    `${item.cta.label}: ${link}`,
    ...after.map(plain),
    sender.signOff ?? brand.signOff,
    ...(item.ps ? [plain(item.ps)] : []),
  ].join('\n\n');
  return { subject: item.subject, html: await html(element), text: `${text}\n\nUnsubscribe: ${unsubscribe}` };
}

/** Announcements whose send window is open. */
export const dueAnnouncements = (now = Date.now(), list = ANNOUNCEMENTS) =>
  list.filter((item) => {
    const at = new Date(item.sendAt).getTime();
    return at <= now && now < at + WINDOW_DAYS * 864e5;
  });

export type AnnouncementRun = { due: string[]; recipients: number; results: Partial<Record<MarketingResult, number>>; capped: boolean };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runAnnouncements(
  env: MarketingEnv & { ANNOUNCE_TEST_TO?: string; MARKETING_REPLY_TO?: string; PLATFORM_LEADS_EMAIL?: string },
  { dryRun = false, now = Date.now(), list = ANNOUNCEMENTS, paceMs = PACE_MS } = {},
): Promise<AnnouncementRun> {
  const due = dueAnnouncements(now, list);
  const run: AnnouncementRun = { due: due.map((item) => item.id), recipients: 0, results: {}, capped: false };
  if (!due.length || !hasDb(env)) return run;
  const db = createDb(env);
  const origin = env.PUBLIC_ORIGIN || 'https://vvslab.io';
  const testers = (env.ANNOUNCE_TEST_TO ?? '').split(',').map((address) => address.trim().toLowerCase()).filter(Boolean);

  let owners: string[] | null = null;
  const everyone = async () => {
    if (owners) return owners;
    const shops = await db.select<{ id: string }>('tenants', { kind: 'eq.shop', status: 'in.(draft,live,paused)', select: 'id' });
    const found = new Set<string>();
    for (const shop of shops) {
      const owner = await ownerEmail(db, shop.id);
      if (owner) found.add(owner);
    }
    owners = [...found];
    return owners;
  };

  // The named list for an announcement: lower-cased, each address once.
  const listed = (item: Announcement) => [...new Set((item.to ?? []).map((address) => address.trim().toLowerCase()).filter(Boolean))];

  let sends = 0;
  for (const item of due) {
    const recipients = item.audience === 'test' ? testers : item.audience === 'list' ? listed(item) : await everyone();
    run.recipients += recipients.length;
    if (dryRun) continue;
    for (const to of recipients) {
      if (sends >= MAX_PER_RUN) {
        run.capped = true;
        return run;
      }
      const result = await sendMarketingEmail(
        {
          to,
          topic: 'news',
          kind: `announcement-${item.id}`,
          dedupeKey: `announcement-${item.id}:${to}`,
          fromName: announcementSender(item),
          replyTo: marketingReplyTo(env),
          render: (unsubscribe) => announcementEmail(item, origin, unsubscribe),
        },
        env,
      ).catch((error: Error) => {
        console.error('announcement failed', item.id, error.message);
        return 'failed' as const;
      });
      run.results[result] = (run.results[result] ?? 0) + 1;
      if (result === 'sent' || result === 'failed') {
        sends += 1;
        await sleep(paceMs);
      }
    }
  }
  return run;
}
