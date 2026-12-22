import { describe, expect, it } from 'vitest';
import type { TenantConfig } from '../../../../lib/tenant/schema';
import { buildTenant, type Tenant } from '../../../../lib/tenant/tenant';
import { VVSLAB_CONFIG } from '../../../../lib/tenant/vvslab';
import {
  canTakeDeposit,
  cleanCode,
  contactError,
  depositWords,
  developed,
  e164,
  fitLine,
  fittingsFor,
  followHandle,
  formatPhone,
  grillWords,
  sentWords,
  isEmail,
  nextScreen,
  phoneDigits,
  photoCaption,
  pickFitting,
  resendState,
  sentFooter,
  canSendAnyway,
  shopNameFor,
  studioPhotoArgs,
} from '../afterLogic';

// The studio photo: the after flow must send the photo still and the tooth masks, as the
// old builder does. Without them /api/render refuses a mixed design ("Invalid tooth masks").
describe('studioPhotoArgs — what the after flow sends to the studio photo', () => {
  const still = { image: 'data:image/jpeg;base64,AAAA', labels: 'data:image/png;base64,BBBB' };
  const masks = [{ kind: 'fangs', indices: [1, 2], mask: 'data:image/png;base64,CCCC' }];

  it('sends the photo still and the masks the builder captured', () => {
    const args = studioPhotoArgs({ preview: 'data:image/png;base64,PREV', masks, photo: still });
    expect(args.photo).toEqual(still);
    expect(args.masks).toEqual(masks);
    expect(args.preview).toBe('data:image/png;base64,PREV');
  });

  it('keeps each mask’s kind, which the server checks against its own plan', () => {
    const args = studioPhotoArgs({ preview: '', masks: [{ kind: 'bare', indices: [3], mask: 'data:image/png;base64,DDDD' }] });
    expect(args.masks[0]).toHaveProperty('kind', 'bare');
    expect(args.masks[0]).toEqual({ kind: 'bare', indices: [3], mask: 'data:image/png;base64,DDDD' });
  });

  it('sends null and no masks when the builder captured neither (no 3D)', () => {
    const args = studioPhotoArgs({ preview: '' });
    expect(args).toEqual({ preview: '', masks: [], photo: null });
  });
});

describe('who the shopper is talking to', () => {
  it('is VVS Lab on its own site, the shop elsewhere', () => {
    expect(shopNameFor('vvslab', 'Anything')).toBe('VVS Lab');
    expect(shopNameFor('gold-lab', 'Gold Lab')).toBe('Gold Lab');
  });
  it('offers no in-store fitting on VVS Lab’s own site', () => {
    expect(fittingsFor(['kit', 'own', 'store'], true)).toEqual(['kit', 'own']);
    expect(fittingsFor(['kit', 'own', 'store'], false)).toEqual(['kit', 'own', 'store']);
  });
  it('the vvslab demo config itself offers no in-store fitting', () => {
    expect(VVSLAB_CONFIG.catalog.molds).not.toContain('store');
    expect(VVSLAB_CONFIG.catalog.molds).toEqual(['kit', 'own']);
  });
  it('keeps in-store fitting for jeweler shops, even with the same molds on offer', () => {
    // The rule is the slug, never the config: each jeweler offers all three
    // fits, vvslab offers the same three in its config and still loses store.
    const offered = (tenant: Tenant) => fittingsFor(tenant.config.catalog.molds, tenant.slug === 'vvslab');
    const withStore: TenantConfig = { ...VVSLAB_CONFIG, catalog: { ...VVSLAB_CONFIG.catalog, molds: ['kit', 'own', 'store'] } };
    expect(offered(buildTenant('mr-frost-jewelry-and-co', withStore))).toEqual(['kit', 'own', 'store']);
    expect(offered(buildTenant('luckey-the-jeweler', withStore))).toEqual(['kit', 'own', 'store']);
    expect(offered(buildTenant('slum-goddess-grillz', withStore))).toEqual(['kit', 'own', 'store']);
    expect(offered(buildTenant('vvslab', withStore))).toEqual(['kit', 'own']);
  });
  it('says the fit in one sentence, without the store on the own site', () => {
    expect(fitLine(['kit', 'own', 'store'])).toBe('A mailed mold kit, their own mold or scan, or in store.');
    expect(fitLine(['kit', 'own'])).toBe('A mailed mold kit or their own mold or scan.');
    expect(fitLine(['kit'])).toBe('A mailed mold kit.');
    expect(fitLine([])).toBe('');
  });
  it('keeps the picked fitting when offered, else the shop’s first', () => {
    expect(pickFitting(['kit', 'own'], 'own')).toBe('own');
    expect(pickFitting(['kit', 'own'], 'store')).toBe('kit');
    expect(pickFitting(['own'], undefined)).toBe('own');
  });
  it('follows VVS Lab on its site and the shop’s own handle elsewhere', () => {
    expect(followHandle(true, 'goldlab')).toBe('vvslab.io');
    expect(followHandle(false, 'goldlab')).toBe('goldlab');
    expect(followHandle(false, undefined)).toBeNull();
  });
});

describe('the contact fields', () => {
  it('formats a US number as it is typed', () => {
    expect(formatPhone('555')).toBe('555');
    expect(formatPhone('55501')).toBe('(555) 01');
    expect(formatPhone('5550123456')).toBe('(555) 012-3456');
    expect(formatPhone('+1 555 012 3456')).toBe('(555) 012-3456');
    expect(phoneDigits('1-555-012-3456')).toBe('5550123456');
    expect(e164('(555) 012-3456')).toBe('+15550123456');
  });
  it('asks for the first missing thing, under its own field', () => {
    expect(contactError({ name: '', phone: '' })).toEqual({ field: 'name', message: 'Add your first name.' });
    expect(contactError({ name: 'Marcus', phone: '555012' })).toEqual({ field: 'phone', message: 'Add your 10-digit phone number.' });
    expect(contactError({ name: 'Marcus', phone: '(555) 012-3456' })).toBeNull();
  });
  it('needs no number when the phone is verified on this device', () => {
    expect(contactError({ name: 'Marcus', phone: '' }, true)).toBeNull();
    expect(contactError({ name: ' ', phone: '' }, true)?.field).toBe('name');
  });
  it('checks an email loosely', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
  });
});

describe('the code', () => {
  it('takes digits only, six at most', () => {
    expect(cleanCode('Your code is 123 456')).toBe('123456');
    expect(cleanCode('12345678')).toBe('123456');
  });
  it('counts down before a new code can be sent', () => {
    expect(resendState(24)).toEqual({ canResend: false, text: 'Send a new code in 0:24' });
    expect(resendState(0)).toEqual({ canResend: true, text: 'Send a new code' });
  });
});

describe('which screen comes next', () => {
  it('goes to the code, or straight to sending for a verified phone', () => {
    expect(nextScreen('grill', { type: 'send', verified: false })).toBe('code');
    expect(nextScreen('grill', { type: 'send', verified: true })).toBe('sending');
  });
  it('opens Sent once the code checks out', () => {
    expect(nextScreen('code', { type: 'confirmed' })).toBe('sent');
  });
  it('goes back from the code to Your grill', () => {
    expect(nextScreen('code', { type: 'back' })).toBe('grill');
  });
  it('asks for a code again when the server turns the phone down', () => {
    expect(nextScreen('grill', { type: 'phoneRejected' })).toBe('code');
    expect(nextScreen('sent', { type: 'phoneRejected' })).toBe('sent');
  });
});

describe('the deposit', () => {
  it('says the owner’s words', () => {
    expect(depositWords('VVS Lab', 150, 'offer')).toEqual({ title: 'Start your order', hint: '$150 now, counted toward your grill. VVS Lab confirms the rest.' });
    expect(depositWords('Gold Lab', 1500, 'paid')).toEqual({ title: 'Order started', hint: '$1,500 deposit paid to Gold Lab, counted toward your grill.' });
  });
  it('steps the footer from the offer to Save my photo', () => {
    expect(sentFooter('offer', 150).map((b) => b.label)).toEqual(['Not now', 'Pay $150 deposit']);
    expect(sentFooter('skipped', 150).map((b) => b.label)).toEqual(['Pay deposit', 'Save my photo']);
    expect(sentFooter('paid', 150).map((b) => b.label)).toEqual(['Save my photo']);
    expect(sentFooter(null, 0).map((b) => b.label)).toEqual(['Save my photo']);
  });
  it('is offered only where it can be taken', () => {
    expect(canTakeDeposit(150, 'stripe', undefined, false)).toBe(true);
    expect(canTakeDeposit(150, 'link', undefined, false)).toBe(false);
    expect(canTakeDeposit(150, 'link', 'https://pay.example', false)).toBe(true);
    expect(canTakeDeposit(null, 'stripe', undefined, true)).toBe(false);
    expect(canTakeDeposit(150, 'none', undefined, true)).toBe(true);
  });
});

describe('the photo developing', () => {
  it('develops most of the way, then waits for the photo', () => {
    expect(developed(0, false)).toBe(0);
    expect(developed(60, false)).toBeCloseTo(0.85);
    expect(developed(3, true)).toBe(1);
  });
  it('counts down, then names the photo', () => {
    expect(photoCaption('developing', 6)).toBe('Developing your studio photo… 0:24');
    expect(photoCaption('developing', 40)).toBe('Developing your studio photo… almost there');
    expect(photoCaption('ready', 40)).toBe('Your studio photo');
    expect(photoCaption('none', 0)).toBe('Your design, as sent');
  });
});

describe('canSendAnyway — when a failed text can still send the lead unverified', () => {
  it('allows a send for anything that is not the shopper’s number', () => {
    for (const code of ['auth/network-request-failed', 'auth/billing-not-enabled', 'auth/unauthorized-domain', 'auth/captcha-check-failed', 'auth/quota-exceeded', 'auth/too-many-requests', 'config/missing', undefined]) {
      expect(canSendAnyway(code), String(code)).toBe(true);
    }
  });
  it('refuses a bad number, so the field error stays', () => {
    for (const code of ['auth/invalid-phone-number', 'auth/missing-phone-number', 'number/invalid']) {
      expect(canSendAnyway(code), code).toBe(false);
    }
  });
});

// Dec 22: the photo leads, the phone is a human check, and the shop's texting is still said plainly.
describe('the words around the phone', () => {
  it('leads with the photo when one comes with sending', () => {
    const words = grillWords('Gold Lab', true, false);
    expect(words.title).toBe('See your grillz in a studio photo');
    expect(words.send).toBe('Get my free photo');
    expect(words.contact).toBe('Quick check that you’re human');
  });
  it('never promises a photo the shop can’t make', () => {
    const words = grillWords('Gold Lab', false, false);
    expect(JSON.stringify(words)).not.toMatch(/photo/i);
    expect(words.send).toBe('Send to Gold Lab');
    expect(JSON.stringify(sentWords('Gold Lab', '4045550199', false).title)).not.toMatch(/photo/i);
  });
  it('always says the shop gets the design and may text', () => {
    for (const photo of [true, false]) for (const verified of [true, false]) expect(grillWords('Gold Lab', photo, verified).consent).toContain('Gold Lab gets your design and may text you about it.');
  });
  it('asks for no code on a device that already has one', () => {
    expect(grillWords('Gold Lab', true, true).consent).not.toMatch(/code/);
  });
});
