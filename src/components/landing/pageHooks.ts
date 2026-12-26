import { useEffect } from 'react';

// What the front door, /jewelers and /pricing do alike: the page's background and title, and how text rises in.

export const INSTAGRAM_DM = 'https://ig.me/m/vvslab.io';
const PAGE_BG = '#f8f7f4';

/** One background from the top bar to the footer, overscroll included. */
export function usePageBackground() {
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.backgroundColor;
    html.style.backgroundColor = PAGE_BG;
    return () => {
      html.style.backgroundColor = before;
    };
  }, []);
}

/** The tab's title and nothing else: the front door and the configurator keep the visitor's place on the page. */
export function useTabTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** The tab's title, for a visitor who arrives by a link inside the app (the server sets it on a full load). */
export function usePageTitle(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    window.scrollTo(0, 0);
    return () => {
      document.title = before;
    };
  }, [title]);
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Text rises in as it scrolls into view. Without motion (or an observer) it is simply there. */
export function useReveal(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el || reducedMotion() || !('IntersectionObserver' in window)) return;
    const items = el.querySelectorAll<HTMLElement>('.vl-band h2, .vl-lede, .vl-gets li, .vl-phone, .vl-pcard, .vl-qcol, .vl-rise, .vl-final > .vl-in > *');
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          // The question lists rise together: on a phone one is behind a tab and never scrolls into view.
          const group = entry.target.classList.contains('vl-qcol') ? el.querySelectorAll('.vl-qcol') : [entry.target];
          group.forEach((item) => {
            item.classList.add('vl-risen');
            io.unobserve(item);
          });
        }),
      { rootMargin: '0px 0px -8% 0px' },
    );
    let last: Element | null = null;
    let k = 0;
    items.forEach((item) => {
      // Siblings follow each other in, a beat apart.
      k = item.parentElement === last ? k + 1 : 0;
      last = item.parentElement;
      item.style.setProperty('--d', `${Math.min(k, 5) * 0.07}s`);
      item.classList.add('vl-rv');
      io.observe(item);
    });
    return () => {
      io.disconnect();
      items.forEach((item) => item.classList.remove('vl-rv', 'vl-risen'));
    };
  }, [root]);
}
