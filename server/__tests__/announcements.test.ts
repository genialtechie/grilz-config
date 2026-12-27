import { describe, expect, it } from 'vitest';
import { ANNOUNCEMENTS, announcementEmail, announcementSender, dueAnnouncements, type Announcement } from '../announcements';

const origin = 'https://vvslab.magpollo.com';
const holiday = ANNOUNCEMENTS.find((item) => item.id === '2026-12-holiday-prepaid-3mo') as Announcement;

describe('announcements', () => {
  it('holiday promo is a founder note, test audience only', () => {
    expect(holiday).toBeDefined();
    expect(holiday.audience).toBe('test');
    expect(announcementSender(holiday)).toBe('Haleem from VVS Lab');
    expect(announcementSender(ANNOUNCEMENTS[0])).toBe('Karat from VVS Lab');
  });

  it('renders the founder note with the deployed logo, bold code and no mascot', async () => {
    const email = await announcementEmail(holiday, origin, 'https://example.com/u');
    expect(email.subject).toBe('early access, for you + one friend');
    // The 3D mark is the VVS logo on every email (redesign brand, Dec 2 sync from main).
    expect(email.html).toContain(`${origin}/assets/email/vvs-mark-3d.png`);
    expect(email.html).not.toContain('vvs-mark.png');
    expect(email.html).not.toContain('assets/mascot/'); // no headline art: the footer carries the logo only
    expect(email.html).toMatch(/<strong[^>]*>HOLIDAY299<\/strong>/);
    expect(email.html).toContain('Haleem, founder of VVS Lab');
    expect(email.html).toContain('utm_campaign=2026-12-holiday-prepaid-3mo');
    expect(email.text).not.toContain('**');
    expect(email.text).toContain('Unsubscribe: https://example.com/u');
  });

  it('karat announcements keep the headline and mascot', async () => {
    const email = await announcementEmail(ANNOUNCEMENTS[0], origin, 'https://example.com/u');
    expect(email.html).toContain('/assets/mascot/karat-hype.png');
    expect(email.html).toContain('— The VVS Lab team');
  });

  it('the holiday window is open for a week from Dec 1', () => {
    expect(dueAnnouncements(Date.parse('2026-12-01T14:07:00Z')).map((item) => item.id)).toContain(holiday.id);
    expect(dueAnnouncements(Date.parse('2026-12-09T00:00:00Z')).map((item) => item.id)).not.toContain(holiday.id);
  });
});

describe('the try-on and flash sale note', () => {
  const note = ANNOUNCEMENTS.find((item) => item.id === '2026-12-try-on-flash-49') as Announcement;
  it('says the price after the offer, how it ends and what is going away', async () => {
    const email = await announcementEmail(note, 'https://vvslab.io', 'https://example.com/u');
    for (const words of ['FLASH49', 'first 3 months, then $149', '5 shops', 'january 10 at 9pm eastern', 'cancel any time', 'AI photos aren’t part of the plan anymore', 'https://example.com/u']) expect(email.text).toContain(words);
    expect(email.html).toContain('https://vvslab.io/dashboard?utm_source=email');
  });
  it('goes out on one of the daily runs before the sale ends, never after', () => {
    expect(dueAnnouncements(Date.parse('2026-12-28T14:07:00Z')).map((item) => item.id)).toContain(note.id);
    expect(dueAnnouncements(Date.parse('2027-01-11T14:07:00Z')).map((item) => item.id)).not.toContain(note.id);
  });
});
