import { createElement as h, Fragment, type ReactElement } from 'react';
import { render } from '@react-email/render';
import { displayContact } from '../src/lib/contact.js';
import { displayTotal, type PriceBreakdown } from '../src/lib/pricing.js';
import type { TenantConfig } from '../src/lib/tenant/schema.js';
import { shopBrand, vvsBrand, type Brand } from './email/brand.js';
import { CTA, Details, EmailFrame, Headline, Illustration, InlineLink, Paragraph, Photo, Quote, SectionLabel, SignOff, Steps } from './email/components.js';

// Every email we send, built from the kit in server/email/ (React Email,
// written with createElement so Vercel bundles it). Design photos are inline
// attachments (cid:) so they show without "load remote images" and never
// expire; artwork and logos load from our origin.

export type LeadForEmail = {
  id: string;
  name: string;
  contact: string;
  email: string | null;
  note: string | null;
  summary: string[];
  price: PriceBreakdown;
  total: number;
  deposit: number | null;
  configVersion: number;
  createdAt: string;
};

export type EmailImages = { photo: boolean; preview: boolean };
export type RenderedEmail = { subject: string; html: string; text: string };

const usd = (value: number) => `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export const AI_DISCLOSURE = 'AI studio photo of your design. The finished piece is handmade and may vary.';

/** A link the jeweler can tap to reach the customer, and what to call it. */
export function contactLink(contact: string): { href: string; label: string; action: string; channel: 'text' | 'instagram' } {
  if (contact.startsWith('+')) return { href: `sms:${contact}`, label: displayContact(contact), action: 'Text', channel: 'text' };
  const handle = contact.replace(/^@/, '');
  return { href: `https://instagram.com/${encodeURIComponent(handle)}`, label: `@${handle}`, action: 'Message', channel: 'instagram' };
}

/** The button: "Text Marcus", "Message Marcus on Instagram". */
export const reachCta = (reach: ReturnType<typeof contactLink>, name: string) =>
  reach.channel === 'instagram' ? `${reach.action} ${name} on Instagram` : `${reach.action} ${name}`;

const firstName = (name: string) => name.split(/\s+/)[0] ?? name;
const host = (origin: string) => origin.replace(/^https?:\/\//, '').replace(/\/$/, '');
const dashboardUrl = (origin: string) => `${origin.replace(/\/$/, '')}/dashboard`;
const html = (element: ReactElement) => render(element);
/** A 6-digit code, big and spaced, for when the button opens in the wrong browser. */
const codeBlock = (brand: Brand, code: string) =>
  h(Paragraph, { brand, margin: '0 0 16px' }, 'Or enter this code: ', h('strong', { style: { fontSize: '22px', letterSpacing: '0.18em', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' } }, code));

/** VVS Lab's own shop: it takes its own orders, so its customer mail is VVS Lab's, in the first person. */
const isVvs = (config: TenantConfig) => config.brand.name === 'VVS Lab';
/** "Fit: Mold kit by mail" → "Mold kit by mail" (the summary carries the fitting as its own line). */
const fitOf = (summary: string[]) => summary.find((line) => /^fit:/i.test(line))?.replace(/^fit:\s*/i, '') ?? null;
const designRows = (summary: string[]): [string, string][] => summary.filter((line) => !/^fit:/i.test(line)).map((line, index) => [index === 0 ? 'Designed' : '', line]);
/** The reference rows under the one action: how to reach them, what they designed, the fitting. */
function leadRows(brand: Brand, lead: LeadForEmail, reach: ReturnType<typeof contactLink>, extra: [string, string][] = []): [ReturnType<typeof h> | string, ReturnType<typeof h> | string][] {
  const fit = fitOf(lead.summary);
  return [
    [reach.channel === 'instagram' ? 'Instagram' : 'Phone', h(InlineLink, { brand, href: reach.href }, reach.label)],
    ...(lead.email ? [['Email', h(InlineLink, { brand, href: `mailto:${lead.email}` }, lead.email)] as [string, ReturnType<typeof h>]] : []),
    ...designRows(lead.summary),
    ...(fit ? [['Fitting', fit] as [string, string]] : []),
    ...extra,
  ];
}

function designPhoto(brand: Brand, images: EmailImages, caption: string) {
  const cid = images.photo ? 'photo' : images.preview ? 'preview' : null;
  return cid ? h(Photo, { brand, src: `cid:${cid}`, alt: caption, caption }) : null;
}

export type ShopEmailInput = {
  lead: LeadForEmail;
  config: TenantConfig;
  origin: string;
  images: EmailImages;
  photoPending: boolean;
  test: boolean;
  /** The shop's first request, with deposits off and Stripe not connected: a link to set deposits up (MAG-91). */
  depositOffer?: string | null;
};

/** The first email's subject. Follow-ups repeat it word for word so they stay in its thread. */
export const shopSubject = (lead: Pick<LeadForEmail, 'name' | 'total'>, test: boolean) => `${test ? '[Test shop] ' : ''}New design from ${lead.name} · ${usd(lead.total)}`;

/**
 * The jeweler's notification. Planned from the smallest form out (see
 * docs/email/vvs-lab.md): the inbox row says who and how much; the first
 * screen shows the design, the customer's words and the one action (reach
 * them, fast); everything below is reference. Each fact appears once.
 */
export async function shopEmail({ lead, config, origin, images, photoPending, test, depositOffer = null }: ShopEmailInput): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const reach = contactLink(lead.contact);
  const first = firstName(lead.name);
  const total = usd(lead.total);
  const subject = shopSubject(lead, test);
  // Market-linked metal: the day's price it used, so the shop can check the quote.
  const market = lead.price.market
    ? ` Metal at the market price of ${new Date(lead.price.market.asOf).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })} (gold ${usd(Math.round(lead.price.market.gold))}/oz, silver ${usd(Math.round(lead.price.market.silver * 100) / 100)}/oz, platinum ${usd(Math.round(lead.price.market.platinum))}/oz).`
    : '';
  // Charms the shop hasn't priced: theirs to quote, not in the total.
  const quoted = lead.price.quoted?.length ? ` To quote yourself, not in the total: ${lead.price.quoted.join(', ')}.` : '';
  const shown = config.pricing.display === 'exact' ? '' : config.pricing.display === 'from' ? ' The customer saw it as a "from" price.' : ' The customer saw "price on request".';
  // "Service fee $60 + Metal $900 − Set discount $45": a discount is subtracted, not added as a negative.
  const breakdown = lead.price.lines.map((line, i) => `${i ? (line.amount < 0 ? ' − ' : ' + ') : ''}${line.label} ${usd(Math.abs(line.amount))}`).join('');
  const element = h(
    EmailFrame,
    {
      brand,
      title: subject,
      // The preheader adds what the subject can't: their own words, or what they designed.
      preheader: lead.note ? `“${lead.note}”` : lead.summary.join(' · '),
      footer: { reason: `You're getting this because design requests for ${config.brand.name} go to this address. Change it in your dashboard. Lead ${lead.id.slice(0, 8)}.` },
    },
    test && h(Paragraph, { brand, muted: true, size: 14, margin: '0 0 12px' }, 'Test request from your own builder.'),
    h(Headline, { brand, text: `New ${total} design from *${first}*` }),
    designPhoto(brand, images, images.photo ? 'AI studio photo of the customer’s design' : '3D design the customer built'),
    photoPending && h(Paragraph, { brand, muted: true, size: 13, margin: '6px 0 0' }, 'The studio photo is still rendering. It will follow in this thread.'),
    lead.note && h(Quote, { brand }, lead.note),
    h(CTA, { brand, href: reach.href, margin: '26px 0 28px' }, reachCta(reach, first)),
    h(Details, { brand, rows: leadRows(brand, lead, reach) }),
    depositOffer && h(Paragraph, { brand, size: 15, margin: '20px 0 0' }, 'Take a deposit on orders like this? ', h(InlineLink, { brand, href: depositOffer }, 'Set it up in 2 minutes')),
    h(Paragraph, { brand, muted: true, size: 13, margin: '24px 0 0' }, `${total} from your price list v${lead.configVersion}: ${breakdown}.${quoted}${market}${shown}${lead.email ? ' Reply to this email to answer the customer directly.' : ''}`),
  );
  const text = [
    `New ${total} design from ${lead.name}`,
    lead.note ? `"${lead.note}"` : '',
    '',
    `${reachCta(reach, first)}: ${reach.label} (${reach.href})`,
    lead.email ? `Email: ${lead.email}` : '',
    depositOffer ? `\nTake a deposit on orders like this? Set it up in 2 minutes: ${depositOffer}` : '',
    '',
    'What they designed:',
    ...lead.summary.map((line) => `- ${line}`),
    '',
    `${total} from your price list v${lead.configVersion}: ${breakdown}.${quoted}${market}${shown}`,
    photoPending ? '\nThe studio photo is still rendering and will follow in this thread.' : '',
    `\nLead ${lead.id}`,
  ]
    .filter((line) => line !== '')
    .join('\n');
  return { subject, html: await html(element), text };
}

/** Follow-up in the same thread once the photo is ready. */
export async function shopPhotoEmail({ lead, config, origin, subject }: { lead: LeadForEmail; config: TenantConfig; origin: string; subject: string }): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const reach = contactLink(lead.contact);
  const first = firstName(lead.name);
  const element = h(
    EmailFrame,
    {
      brand,
      title: `Studio photo for ${lead.name}`,
      preheader: `Studio photo for ${lead.name}`,
      footer: { reason: `You're getting this because design requests for ${config.brand.name} go to this address. Lead ${lead.id.slice(0, 8)}.` },
    },
    h(Headline, { brand, text: `${first}’s *studio photo*` }),
    designPhoto(brand, { photo: true, preview: false }, 'AI studio photo of the customer’s design'),
    h(CTA, { brand, href: reach.href }, reachCta(reach, first)),
  );
  return {
    subject: subject.startsWith('Re: ') ? subject : `Re: ${subject}`,
    html: await html(element),
    text: `Studio photo for ${lead.name}'s design is attached.\n\nContact: ${reach.label} (${reach.href})\nLead ${lead.id}`,
  };
}

/** Follow-up in the same thread when the customer picks their fitting or adds their Instagram after sending. */
export async function leadChangeEmail({ lead, config, origin, subject }: { lead: LeadForEmail; config: TenantConfig; origin: string; subject: string }): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const reach = contactLink(lead.contact);
  const first = firstName(lead.name);
  const fit = fitOf(lead.summary);
  const facts = [fit ? `Fitting: ${fit}` : '', `Estimate: ${usd(lead.total)}`].filter(Boolean);
  const element = h(
    EmailFrame,
    {
      brand,
      title: `${lead.name} updated their design`,
      preheader: facts.join(' · '),
      footer: { reason: `You're getting this because design requests for ${config.brand.name} go to this address. Lead ${lead.id.slice(0, 8)}.` },
    },
    h(Headline, { brand, text: `*${first}* added some details` }),
    lead.note && h(Quote, { brand }, lead.note),
    h(CTA, { brand, href: reach.href, margin: '22px 0 28px' }, reachCta(reach, first)),
    h(Details, { brand, rows: leadRows(brand, lead, reach, [['Estimate', usd(lead.total)]]) }),
  );
  return {
    subject: subject.startsWith('Re: ') ? subject : `Re: ${subject}`,
    html: await html(element),
    text: [`${lead.name} added some details.`, ...facts, lead.note ? `"${lead.note}"` : '', `Contact: ${reach.label} (${reach.href})`, `Lead ${lead.id}`].filter(Boolean).join('\n'),
  };
}

/**
 * Tells the jeweler a customer paid their deposit: the moment a lead turns into
 * a job. Inbox row: who paid how much. First screen: that, where the money is,
 * and the one action (reach them to book the next step). Then what they
 * designed and what's left to pay.
 */
export async function depositPaidEmail({ lead, config, origin, amount }: { lead: LeadForEmail; config: TenantConfig; origin: string; amount: number }): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const reach = contactLink(lead.contact);
  const first = firstName(lead.name);
  const left = Math.max(0, lead.total - amount);
  const balance = left > 0 ? `${usd(left)} left on the ${usd(lead.total)} estimate.` : `That covers the ${usd(lead.total)} estimate.`;
  const subject = `${lead.name} paid a ${usd(amount)} deposit`;
  const element = h(
    EmailFrame,
    {
      brand,
      title: subject,
      preheader: balance,
      footer: { reason: `You're getting this because design requests for ${config.brand.name} go to this address. Lead ${lead.id.slice(0, 8)}.` },
    },
    h(Headline, { brand, text: `*${first}* paid a ${usd(amount)} deposit` }),
    h(Paragraph, { brand, margin: '18px 0 0' }, `It's in your Stripe account. Their order has started.`),
    h(CTA, { brand, href: reach.href, margin: '22px 0 28px' }, reachCta(reach, first)),
    h(Details, { brand, rows: leadRows(brand, lead, reach, [['Left to pay', left > 0 ? `${usd(left)} on the ${usd(lead.total)} estimate` : 'Nothing: it covers the estimate']]) }),
    h(Paragraph, { brand, muted: true, size: 13, margin: '24px 0 0' }, 'Paid by card through Stripe Checkout on your account. Refunds and payouts are in your Stripe dashboard.'),
  );
  const text = [
    `${lead.name} paid a ${usd(amount)} deposit.`,
    "It's in your Stripe account. Their order has started.",
    '',
    `${reachCta(reach, first)}: ${reach.label} (${reach.href})`,
    lead.email ? `Email: ${lead.email}` : '',
    '',
    'What they designed:',
    ...lead.summary.map((line) => `- ${line}`),
    '',
    balance,
    `\nLead ${lead.id}`,
  ]
    .filter((line) => line !== '')
    .join('\n');
  return { subject, html: await html(element), text };
}

/**
 * The customer's confirmation, in the shop's brand. They just hit send: the
 * inbox row confirms it arrived, the first screen keeps their design, and the
 * steps answer "what now, and what will it cost?".
 */
export async function customerEmail({ lead, config, origin, images, depositHref = null }: { lead: LeadForEmail; config: TenantConfig; origin: string; images: EmailImages; depositHref?: string | null }): Promise<RenderedEmail> {
  const shop = config.brand;
  const own = isVvs(config);
  const brand = own ? vvsBrand(origin) : shopBrand(shop, origin);
  const price = displayTotal(config.pricing, lead.total, usd).text;
  const hidden = config.pricing.display === 'hidden';
  const reach = contactLink(lead.contact);
  const ig = shop.instagram ? `https://instagram.com/${encodeURIComponent(shop.instagram.replace(/^@/, ''))}` : null;
  const deposit = lead.deposit !== null && lead.deposit > 0 ? usd(lead.deposit) : null;
  const pay = deposit && depositHref ? { href: depositHref, label: `Start your order · ${deposit} deposit` } : null;
  const who = own ? 'We' : shop.name;
  const verb = reach.channel === 'instagram' ? 'message' : 'text';
  const fit = fitOf(lead.summary);
  const steps = [
    `${who} ${verb} you at ${reach.label}`,
    fit ? `Fitting: ${fit.charAt(0).toLowerCase()}${fit.slice(1)}` : 'Your fitting',
    `${own ? 'We make' : 'They make'} it`,
    'It’s yours',
    ...(deposit && !pay ? [`A ${deposit} deposit starts your order. ${own ? 'We’ll' : `${shop.name} will`} tell you how to pay.`] : []),
  ];
  const questions = [
    'Questions? Reply to this email',
    ...(shop.phone ? [`, call ${displayContact(shop.phone)}`] : []),
    ...(ig ? [', or ', h(InlineLink, { key: 'ig', brand, href: ig }, `message ${own ? 'us' : 'them'} on Instagram`)] : []),
    '.',
  ];
  const subject = `Your grillz design is with ${shop.name}`;
  const element = h(
    EmailFrame,
    {
      brand,
      title: subject,
      preheader: `${own ? 'We’ll' : `${shop.name} will`} ${verb} you at ${reach.label}.`,
      footer: { reason: `You're getting this because you sent a design to ${shop.name}${own ? '' : ' with the VVS Lab builder'}. This is a one-time confirmation.` },
    },
    h(Headline, { brand, text: own ? `Sent. We’ll *${verb} you*.` : `Sent. ${shop.name.replace(/\*/g, '')} will *${verb} you*.` }),
    h(Paragraph, { brand, margin: '18px 0 0' }, `Thanks, ${firstName(lead.name)}. `, hidden ? `${own ? 'We’ll' : 'They’ll'} price it for you.` : h(Fragment, null, 'Your estimate is about ', h('strong', null, price), `; ${own ? 'we confirm' : `${shop.name} confirms`} the exact price after your fitting.`)),
    designPhoto(brand, images, images.photo ? AI_DISCLOSURE : 'Your 3D design'),
    pay && h(CTA, { brand, href: pay.href, margin: '24px 0 10px' }, pay.label),
    pay && h(Paragraph, { brand, muted: true, size: 15, margin: '0 0 6px' }, 'Optional. It counts toward your grill. The link works for 30 days.'),
    h(SectionLabel, { brand }, 'What happens next'),
    h(Steps, { brand, steps }),
    !pay && ig && h(CTA, { brand, href: ig, margin: '22px 0 0' }, `Message ${own ? 'us' : shop.name}`),
    h(Details, { brand, rows: designRows(lead.summary).map(([label, value], index): [string, string] => [index === 0 ? 'Your design' : label, value]) }),
    h(Paragraph, { brand, muted: true, size: 14, margin: '24px 0 0' }, ...questions),
    h(SignOff, { brand }),
  );
  const text = [
    `Sent. ${own ? 'We’ll' : `${shop.name} will`} ${verb} you at ${reach.label}. Thanks, ${firstName(lead.name)}.`,
    hidden ? 'They’ll price it for you.' : `Your estimate is about ${price}; the exact price is confirmed after your fitting.`,
    pay ? `\n${pay.label}: ${pay.href}\nOptional. It counts toward your grill. The link works for 30 days.` : '',
    '',
    'What happens next:',
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    '',
    'Your design:',
    ...lead.summary.map((line) => `- ${line}`),
    images.photo ? `\n${AI_DISCLOSURE}` : '',
    '\nQuestions? Reply to this email.',
  ]
    .filter((line) => line !== '')
    .join('\n');
  return { subject, html: await html(element), text };
}

/** Self-serve signup: the one-time link that signs the new owner in. */
/**
 * The welcome after signup, or after claiming a shop VVS Lab built for them
 * (`claimed`). `oneTime`: the button is a one-time sign-in link (24 hours); when
 * they're already signed in on the phone they claimed from, it's the dashboard.
 */
export async function welcomeEmail({ shop, slug, link, origin, trialDays, claimed = false, oneTime = true, code }: { shop: string; slug: string; link: string; origin: string; trialDays: number; claimed?: boolean; oneTime?: boolean; code?: string }): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const next = claimed ? 'It’s live now. Check your prices: it takes about 2 minutes.' : 'It goes live as soon as your card is in. Then set your prices with three quick questions.';
  // Self-signups add a card first; shops we built don't need one.
  const trial = claimed ? `Your free trial runs ${trialDays} days.` : `You pay nothing today. It’s free for ${trialDays} days, then $149 a month, and you can cancel before then.`;
  const state = claimed ? 'live' : 'ready';
  const element = h(
    EmailFrame,
    { brand, title: `Your builder is ${state}`, preheader: `${shop}'s grillz builder is ${state}`, footer: { reason: claimed ? "You're getting this because you claimed your shop on VVS Lab." : "You're getting this because you signed up for VVS Lab." } },
    h(Headline, { brand, align: 'center', size: 54, text: `Your builder is *${state}*` }),
    h(Illustration, { src: `${origin.replace(/\/$/, '')}/assets/mascot/karat-wink.png`, width: 216, alt: 'Karat, the VVS Lab mascot, winking' }),
    h(Paragraph, { brand, margin: '18px 0 16px' }, 'Hey there,'),
    h(Paragraph, { brand }, `${shop} now has its own 3D grillz builder at `, h('strong', null, `${host(origin)}/b/${slug}`), '. Customers design their set, see your prices, send it straight to you and try it on with their camera.'),
    h(Paragraph, { brand }, `${next} ${trial}`),
    h(CTA, { brand, href: link }, claimed ? 'Open my dashboard' : 'Open my shop'),
    code ? codeBlock(brand, code) : null,
    oneTime
      ? h(
          Paragraph,
          { brand, muted: true, size: 13, margin: '0' },
          `The ${code ? 'button and code work' : 'button works'} once, for an hour. After that, sign in any time at `,
          h(InlineLink, { brand, href: dashboardUrl(origin) }, `${host(origin)}/dashboard`),
          claimed ? '.' : ". Didn't sign up? Ignore this email.",
        )
      : h(Paragraph, { brand, muted: true, size: 13, margin: '0' }, 'On another phone or computer, sign in at ', h(InlineLink, { brand, href: dashboardUrl(origin) }, `${host(origin)}/dashboard`), ' with this email.'),
    h(SignOff, { brand }),
  );
  return {
    subject: claimed ? `${shop} is yours on VVS Lab` : 'Set up your VVS Lab builder',
    html: await html(element),
    text: oneTime
      ? `Welcome to VVS Lab.\n\nYour builder link is ${origin}/b/${slug}. ${claimed ? 'Open your dashboard here' : `${next} Your dashboard`}: ${link}${code ? `\nOr enter this code: ${code}` : ''}\n\nThe link works once, for an hour. After that, sign in any time at ${dashboardUrl(origin)}. ${trial}`
      : `Welcome to VVS Lab.\n\nYour builder link is ${origin}/b/${slug}. ${next} Your dashboard: ${link}\n\nOn another phone or computer, sign in at ${dashboardUrl(origin)} with this email. ${trial}`,
  };
}

/** Confirm your email (MAG-91): the dashboard's Resend button. The link or the code confirms it. */
export async function confirmEmail({ link, code, origin }: { link: string; code: string; origin: string }): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const element = h(
    EmailFrame,
    { brand, title: 'Confirm your email', preheader: `Your code is ${code}. Customer requests come to this address.`, footer: { reason: "You're getting this because you asked to confirm your email on VVS Lab." } },
    h(Headline, { brand, align: 'center', size: 50, text: 'Confirm your *email*' }),
    h(Paragraph, { brand, margin: '18px 0 16px' }, 'Customer design requests come to this address. Tap the button, or enter the code on your dashboard.'),
    h(CTA, { brand, href: link }, 'Confirm my email'),
    codeBlock(brand, code),
    h(Paragraph, { brand, muted: true, size: 13, margin: '0' }, "The button and code work once, for an hour. Didn't ask for this? Ignore this email."),
    h(SignOff, { brand }),
  );
  return {
    subject: `${code} is your VVS Lab code`,
    html: await html(element),
    text: `Confirm your email for VVS Lab. Customer design requests come to this address.\n\nConfirm: ${link}\nOr enter this code: ${code}\n\nThe link and code work once, for an hour.`,
  };
}

/** A team invite: join a shop on VVS Lab. */
export async function inviteEmail({ shop, inviter, role, link, origin }: { shop: string; inviter: string; role: 'owner' | 'staff'; link: string; origin: string }): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const element = h(
    EmailFrame,
    { brand, title: `Join ${shop}`, preheader: `${inviter} invited you to ${shop} on VVS Lab`, footer: { reason: `You're getting this because ${inviter} invited this address to ${shop}.` } },
    h(Headline, { brand, text: `Join *${shop.replace(/\*/g, '')}*` }),
    h(
      Paragraph,
      { brand, margin: '18px 0 0' },
      `${inviter} invited you to join this shop on VVS Lab as ${role === 'owner' ? 'an owner' : 'staff'}. You'll see its design requests${role === 'owner' ? ' and can change its prices and options' : ''}.`,
    ),
    h(CTA, { brand, href: link }, 'Accept and sign in'),
    h(
      Paragraph,
      { brand, muted: true, size: 13, margin: '0' },
      'The button works once and expires in 24 hours. The invite stays open for 7 days: sign in any time at ',
      h(InlineLink, { brand, href: dashboardUrl(origin) }, `${host(origin)}/dashboard`),
      '. Not expecting this? Ignore it and nothing happens.',
    ),
    h(SignOff, { brand }),
  );
  return {
    subject: 'You’re invited to join a shop on VVS Lab',
    html: await html(element),
    text: `${inviter} invited you to join "${shop}" on VVS Lab.\n\nAccept and sign in: ${link}\n\nThe link works once and expires in 24 hours. The invite stays open for 7 days: sign in any time at ${dashboardUrl(origin)}. If you weren't expecting this, ignore it.`,
  };
}
