import { createElement as h } from 'react';
import { render } from '@react-email/render';
import { createDb, hasDb } from './db.js';
import { vvsBrand } from './email/brand.js';
import { CTA, EmailFrame, Headline, Illustration, Paragraph, SignOff } from './email/components.js';
import type { RenderedEmail } from './emailTemplates.js';
import { handleSale } from './flashSale.js';
import { marketingReplyTo, ownerEmail, sendMarketingEmail, type MarketingEnv, type MarketingResult } from './marketing.js';
import type { StripeEnv } from './stripe.js';
import { FLASH_SALE, type SaleStatus } from '../src/lib/flashSale.js';
import { needsCard, TRIAL_DAYS } from '../src/lib/trial.js';

// One email, the day after sign-up, to a shop that stopped at the card step
// (needsCard in lib/trial). Run once a day by /api/cron/marketing. The button is
// the shop's /pay link: straight to Stripe without signing in, with the sale's
// code already on when there is one. Never sent twice (email_sends).

const HOUR = 3600_000;
/** Not the same evening they signed up; still sent if one daily run is missed. */
const FROM = 12 * HOUR;
const UNTIL = 60 * HOUR;

type Waiting = { id: string; slug: string; name: string; plan: string | null; billing_status: string | null; trial_ends_at: string | null; created_at: string };

export async function cardReminderEmail(shop: { slug: string; name: string }, sale: boolean, origin: string, unsubscribe: string): Promise<RenderedEmail> {
  const brand = vvsBrand(origin);
  const site = origin.replace(/\/$/, '');
  const link = `${site.replace(/^https?:\/\//, '')}/b/${shop.slug}`;
  const href = `${site}/pay/${shop.slug}?${sale ? `code=${FLASH_SALE.code}&` : ''}utm_source=email&utm_medium=card-reminder`;
  const subject = `${shop.name} is one step from live`;
  const status = 'is ready, but it’s still switched off. Add your card and it goes live right away at';
  const free = `You pay nothing today. You get ${TRIAL_DAYS} days free, and if you cancel before they end you won’t be charged.`;
  const price = sale
    ? `Your discount is already on the link: $${FLASH_SALE.price} a month for your first ${FLASH_SALE.months} months. Use it by ${FLASH_SALE.endsWords}.`
    : `After the free days it’s $${FLASH_SALE.regular} a month.`;
  const help = 'Want help setting up your prices? Reply with your shop’s Instagram and I’ll do it with you.';
  const element = h(
    EmailFrame,
    { brand, title: subject, preheader: `Add your card to switch it on. You pay nothing today.`, footer: { reason: `You're getting this because you signed ${shop.name} up for VVS Lab.`, unsubscribe } },
    h(Headline, { brand, align: 'center', size: 50, text: 'One step from *live*' }),
    h(Illustration, { src: `${site}/assets/mascot/karat-nudge.png`, width: 168, alt: '' }),
    h(Paragraph, { brand, margin: '18px 0 16px' }, 'Hey there,'),
    h(Paragraph, { brand }, `The 3D builder for ${shop.name} ${status} `, h('strong', null, link), '.'),
    h(Paragraph, { brand }, free),
    h(Paragraph, { brand }, price),
    h(CTA, { brand, href }, 'Add my card'),
    h(Paragraph, { brand }, help),
    h(SignOff, { brand }, 'Haleem, founder of VVS Lab'),
  );
  return {
    subject,
    html: await render(element),
    text: `Hey there,\n\nThe 3D builder for ${shop.name} ${status} https://${link}.\n\n${free}\n\n${price}\n\nAdd my card: ${href}\n\n${help}\n\nHaleem, founder of VVS Lab\n\nUnsubscribe: ${unsubscribe}`,
  };
}

export type CardReminderRun = { due: number; results: Partial<Record<MarketingResult | 'no_owner' | 'error', number>> };

/** Sends today's card reminders. `dryRun` reports how many are due without sending. */
export async function runCardReminders(env: MarketingEnv & StripeEnv & { MARKETING_REPLY_TO?: string; PLATFORM_LEADS_EMAIL?: string }, { dryRun = false, now = Date.now() } = {}): Promise<CardReminderRun> {
  const run: CardReminderRun = { due: 0, results: {} };
  if (!hasDb(env)) return run;
  const db = createDb(env);
  const found = await db.select<Waiting>('tenants', {
    kind: 'eq.shop',
    status: 'eq.draft',
    plan: 'eq.trial',
    created_via: 'eq.signup',
    trial_ends_at: 'is.null',
    created_at: `gt.${new Date(now - UNTIL).toISOString()}`,
    select: 'id,slug,name,plan,billing_status,trial_ends_at,created_at',
  });
  const waiting = found.filter((shop) => needsCard(shop) && now - Date.parse(shop.created_at) >= FROM);
  run.due = waiting.length;
  if (dryRun || !waiting.length) return run;
  // Stripe decides whether the code still works; if it can't say, the email gives the regular price.
  const sale = ((await handleSale(env)).body as SaleStatus).on;
  const count = (key: MarketingResult | 'no_owner' | 'error') => (run.results[key] = (run.results[key] ?? 0) + 1);
  for (const shop of waiting) {
    // One shop's failure never costs the others their email.
    try {
      const owner = await ownerEmail(db, shop.id);
      if (!owner) {
        count('no_owner');
        continue;
      }
      count(
        await sendMarketingEmail(
          {
            to: owner,
            topic: 'tips',
            kind: 'card-reminder',
            dedupeKey: `card-reminder:${shop.id}`,
            tenantId: shop.id,
            fromName: 'Haleem at VVS Lab',
            replyTo: marketingReplyTo(env),
            render: (unsubscribe) => cardReminderEmail(shop, sale, env.PUBLIC_ORIGIN || 'https://vvslab.io', unsubscribe),
          },
          env,
        ),
      );
    } catch (error) {
      console.error('card reminder failed', shop.id, error instanceof Error ? error.message : error);
      count('error');
    }
  }
  return run;
}
