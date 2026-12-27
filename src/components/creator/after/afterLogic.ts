// The after-Done flow's rules, kept free of React so they can be tested on their own.
// Screens: 1. Your grill (name, phone, the price) → 2. the code → their camera, with the design on their own
// teeth to photograph or film (src/tryon, over the page) → 3. Sent (the fitting, the deposit). Owner, Dec 26: the
// try-on replaces the AI studio photo; the phone and code come first; nothing they shoot is stored.
import { VISION_MAX, type MoldId } from '../../../lib/renderSpec';

export type Screen = 'grill' | 'code' | 'sent';

/** The shop's name as the shopper sees it: on VVS Lab's own site that is VVS Lab. */
export const shopNameFor = (slug: string, brandName: string) => (slug === 'vvslab' ? 'VVS Lab' : brandName.trim() || 'the shop');

/** VVS Lab's own site has no store yet, so no in-store fitting there. */
export const fittingsFor = (molds: readonly MoldId[], ownSite: boolean): MoldId[] => molds.filter((mold) => !(ownSite && mold === 'store'));

/** The picked fitting if the shop offers it, else the shop's first. */
export const pickFitting = (offered: readonly MoldId[], current: MoldId | undefined): MoldId | undefined =>
  current && offered.includes(current) ? current : offered[0];

export const FIT_WORDS: Record<MoldId, { title: string; hint: (shop: string) => string }> = {
  kit: { title: 'Mold kit by mail', hint: () => 'They post you a kit. You bite, then mail it back.' },
  own: { title: 'Own mold or scan', hint: () => 'You already have one.' },
  store: { title: 'In-store fitting', hint: (shop) => `Visit ${shop}.` },
};

const FIT_PHRASE: Record<MoldId, string> = {
  kit: 'a mailed mold kit',
  own: 'their own mold or scan',
  store: 'in store',
};

/**
 * The fit as one sentence ("A mailed mold kit, their own mold or scan, or in
 * store."): the landing's "what happens when you hit send" row, from the
 * fittings the shop actually offers — so VVS Lab's own site never promises
 * an in-store fitting it doesn't have. '' when the shop offers no fitting.
 */
export const fitLine = (fittings: readonly MoldId[]): string => {
  const parts = fittings.map((mold) => FIT_PHRASE[mold]);
  if (!parts.length) return '';
  const joined =
    parts.length === 1 ? parts[0] : parts.length === 2 ? `${parts[0]} or ${parts[1]}` : `${parts.slice(0, -1).join(', ')}, or ${parts[parts.length - 1]}`;
  return `${joined[0].toUpperCase()}${joined.slice(1)}.`; // "A mailed mold kit …."
};

// ---------- phone numbers (US, 10 digits) ----------

/** The 10 digits of a US number, dropping a leading country code 1. */
export const phoneDigits = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return digits.length === 11 && digits[0] === '1' ? digits.slice(1) : digits;
};

/** "(555) 012-3456", as they type. */
export const formatPhone = (value: string) => {
  const d = phoneDigits(value).slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};

/** The number in the form the code service takes: +15550123456. */
export const e164 = (value: string) => `+1${phoneDigits(value)}`;

/**
 * Screen 1's words. The try-on leads: it's what the shopper gets for sending. The phone is asked for as the
 * human check it is, and the same line says plainly that the shop gets the design and may text. A design the
 * try-on can't show (no top front teeth) never promises it.
 */
export const grillWords = (shop: string, tryOn: boolean, verified: boolean) => ({
  title: tryOn ? 'See it on your own teeth' : 'Here are your grillz',
  intro: tryOn ? 'Your camera opens, you smile, and the set you just built goes on. Take a photo or a video and share it. Your camera stays on your device: we never save your face.' : `Send it to ${shop} to get started.`,
  contact: verified ? 'Your number' : 'Quick check that you’re human',
  consent: `${verified ? '' : 'We’ll text you a code. '}${shop} gets your design and may text you about it.${verified ? '' : ' Msg & data rates may apply.'}`,
  send: tryOn ? 'See it on my teeth' : `Send to ${shop}`,
  codeFoot: tryOn ? 'Your camera opens as soon as the code is in.' : 'It sends as soon as the code is in.',
});

/** The top of Sent. */
export const sentWords = (shop: string, phone: string) => ({
  title: `Sent to ${shop}`,
  sub: `${shop} has your design and may text you at ${formatPhone(phone).replace(' ', '\u00a0')}.`,
});

export type ContactError = { field: 'name' | 'phone'; message: string };

/** The failures that are the shopper's to fix: the number itself. */
const NUMBER_CODES = ['auth/invalid-phone-number', 'auth/missing-phone-number', 'number/invalid'];
/**
 * When a code can't be texted, may the shopper send the lead anyway, unverified? Yes for anything that is
 * not their number (network, billing, unauthorized domain, captcha, quota, set-up); no for a bad number.
 */
export const canSendAnyway = (code?: string): boolean => !NUMBER_CODES.includes(code ?? '');
/** What the shopper reads when the text fails but the lead can still go in. */
export const SEND_ANYWAY_MESSAGE = "We couldn't text a code right now. Send anyway and we'll confirm your number.";

/** What stops the send, about the first field that needs it. A verified phone needs no number. */
export const contactError = (contact: { name: string; phone: string }, phoneVerified = false): ContactError | null => {
  if (contact.name.trim().length < 2) return { field: 'name', message: 'Add your first name.' };
  if (!phoneVerified && phoneDigits(contact.phone).length !== 10) return { field: 'phone', message: 'Add your 10-digit phone number.' };
  return null;
};

// ---------- the code ----------

export const CODE_LENGTH = 6;
export const RESEND_SECONDS = 30;

/** Digits only, at most six (a pasted "123 456" or "Your code is 123456" still works). */
export const cleanCode = (value: string) => value.replace(/\D/g, '').slice(0, CODE_LENGTH);

export const mmss = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Under the code boxes: a countdown, then the way to ask again. */
export const resendState = (secondsLeft: number): { canResend: boolean; text: string } =>
  secondsLeft > 0 ? { canResend: false, text: `Send a new code in ${mmss(secondsLeft)}` } : { canResend: true, text: 'Send a new code' };

// ---------- which screen comes next ----------

export type FlowEvent =
  /** The send button on Your grill. A phone verified on this device skips the code. */
  | { type: 'send'; verified: boolean }
  /** The 6th digit checked out and the design went. */
  | { type: 'confirmed' }
  /** "Back" or "Wrong number? Change it" on the code screen. */
  | { type: 'back' }
  /** The server turned the phone down (its token expired): ask for a code again. */
  | { type: 'phoneRejected' };

/** Where the flow goes; `sending` means the design goes now, with no screen between. */
export const nextScreen = (screen: Screen, event: FlowEvent): Screen | 'sending' => {
  switch (event.type) {
    case 'send':
      return screen === 'grill' ? (event.verified ? 'sending' : 'code') : screen;
    case 'confirmed':
      return screen === 'code' ? 'sent' : screen;
    case 'back':
      return screen === 'code' ? 'grill' : screen;
    case 'phoneRejected':
      return screen === 'sent' ? screen : 'code';
  }
};

// ---------- the deposit (offered on Sent, optional) ----------

export type DepositState = 'offer' | 'skipped' | 'opening' | 'opened' | 'paid';

export const money = (amount: number) => `${amount < 0 ? '−' : ''}$${Math.abs(Math.round(amount)).toLocaleString('en-US')}`;

/** The deposit row's words (owner's, Nov 17). */
export const depositWords = (shop: string, amount: number, state: DepositState) =>
  state === 'paid'
    ? { title: 'Order started', hint: `${money(amount)} deposit paid to ${shop}, counted toward your grill.` }
    : { title: 'Start your order', hint: `${money(amount)} now, counted toward your grill. ${shop} confirms the rest.` };

export type FootButton = { action: 'skip' | 'pay' | 'tryon' | 'save'; label: string; ghost: boolean; busy?: boolean };

/** Sent's footer: Not now + Pay, then Pay (quiet) + the camera again, then the camera again. Without a try-on, the 3D picture to save. */
export const sentFooter = (state: DepositState | null, amount: number, tryOn: boolean): FootButton[] => {
  const last: FootButton = tryOn ? { action: 'tryon', label: 'Back to the camera', ghost: false } : { action: 'save', label: 'Save a picture', ghost: false };
  if (state === null || state === 'paid') return [last];
  if (state === 'offer') return [{ action: 'skip', label: 'Not now', ghost: true }, { action: 'pay', label: `Pay ${money(amount)} deposit`, ghost: false }];
  if (state === 'opening') return [{ action: 'pay', label: 'Opening secure checkout…', ghost: false, busy: true }];
  return [{ action: 'pay', label: 'Pay deposit', ghost: true }, last];
};

/** Whether this shop can take the deposit here: the demo (simulated), its own pay link, or its Stripe. */
export const canTakeDeposit = (amount: number | null, mode: 'stripe' | 'link' | 'none', link: string | undefined, demo: boolean) =>
  amount !== null && amount > 0 && (demo || (mode === 'link' && Boolean(link)) || mode === 'stripe');

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

/** The longest note the server keeps (server/leads.ts). */
const NOTE_MAX = 300;

/**
 * Where the shopper's own words go. A shop that takes ideas gets them on the design; one that doesn't has every
 * design with ideas on it refused, so there the words join the note instead.
 */
export const wordsForShop = (typed: string, words: string, note: string, takesIdeas: boolean) =>
  takesIdeas
    ? { vision: typed || words.slice(0, VISION_MAX), note: note.trim() }
    : { vision: '', note: [note.trim(), words.trim() || typed.trim()].filter(Boolean).join(' / ').slice(0, NOTE_MAX) };

/** A handle as they typed it ("[Shop] sees it as you typed it"), only trimmed and capped. */
export const cleanHandle = (value: string) => value.trim().slice(0, 40);

/** The shop's Instagram for the Follow row: VVS Lab's on its own site. */
export const followHandle = (ownSite: boolean, brandInstagram: string | undefined) => (ownSite ? 'vvslab.io' : brandInstagram || null);
