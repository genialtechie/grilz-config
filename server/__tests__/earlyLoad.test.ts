import { describe, expect, it, vi } from 'vitest';
import { earlyLoadScript } from '../../vite.config';
import { shopHead } from '../shopPage';
import { TENANT_ZERO } from '../tenants';

// The script at the top of the page (vite.config.ts), run against a page: what does it start loading?

const script = earlyLoadScript({ js: ['/both.js', '/old.js'], css: ['/old.css'] }, { js: ['/both.js', '/new.js'], css: ['/new.css'] });

type Link = { rel: string; href: string; as?: string; crossOrigin?: string };
const open = (url: string, meta: Record<string, string> = {}) => {
  const links: Link[] = [];
  const { pathname, search } = new URL(url, 'https://vvslab.io');
  const document = {
    querySelector: (selector: string) => {
      const content = meta[/name="([^"]+)"/.exec(selector)![1]];
      return content ? { content } : null;
    },
    createElement: () => ({}),
    head: { appendChild: (link: Link) => links.push(link) },
  };
  const window: { __vvsTenant?: { slug: string } } = {};
  const fetch = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve());
  new Function('document', 'location', 'window', 'fetch', script)(document, { pathname, search }, window, fetch);
  return { files: links.map((link) => link.href).sort(), links, config: fetch.mock.calls.map(([to]) => to), slug: window.__vvsTenant?.slug };
};

describe('what a page starts loading early', () => {
  it('only the builder the shop is on', () => {
    expect(open('/b/gold', { 'vvs-builder': 'v2' })).toMatchObject({ files: ['/both.js', '/new.css', '/new.js'], config: ['/api/tenant/gold'], slug: 'gold' });
    expect(open('/b/gold', { 'vvs-builder': 'v1' }).files).toEqual(['/both.js', '/old.css', '/old.js']);
    expect(open('/', { 'vvs-builder': 'v1', 'vvs-shop': 'gold' })).toMatchObject({ files: ['/both.js', '/old.css', '/old.js'], slug: 'gold' });
    // No tag: the new builder.
    expect(open('/b/gold').files).toEqual(['/both.js', '/new.css', '/new.js']);
  });

  it('both for a draft, which may be on the other one, and never the published config', () => {
    const draft = open('/b/gold?preview=4', { 'vvs-builder': 'v1' });
    expect(draft.files).toEqual(['/both.js', '/new.css', '/new.js', '/old.css', '/old.js']);
    expect(draft.config).toEqual([]);
  });

  it('the new builder and our own config on /configurator', () => {
    expect(open('/configurator')).toMatchObject({ files: ['/both.js', '/new.css', '/new.js'], config: ['/api/tenant/vvslab'], slug: 'vvslab' });
  });

  it('styles the way Vite asks for them, so they are not fetched twice', () => {
    expect(open('/configurator').links.find((link) => link.href === '/new.css')).toMatchObject({ rel: 'preload', as: 'style', crossOrigin: '' });
  });

  it('nothing on the front door, and only the serif on the pages set in it', () => {
    for (const path of ['/', '/jewelers', '/pricing', '/privacy', '/signup', '/signup/gold']) expect(open(path), path).toMatchObject({ files: [], config: [] });
    for (const path of ['/claim/abc', '/dashboard', '/dashboard/orders']) {
      expect(open(path), path).toMatchObject({ files: ['/fonts/instrument-serif.woff2'], config: [] });
      expect(open(path).links[0], path).toMatchObject({ as: 'font', crossOrigin: '' });
    }
  });
});

describe('the serif font in a shop’s page', () => {
  it('is there for an old-builder shop with classic serif headings, and nobody else', () => {
    const page = (builderVersion: 'v1' | 'v2', fontPair: 'serif-classic' | 'modern-sans') =>
      shopHead('<html><head></head><body></body></html>', { ...TENANT_ZERO, config: { ...TENANT_ZERO.config, builderVersion, brand: { ...TENANT_ZERO.config.brand, fontPair } } }, 'https://vvslab.io');
    expect(page('v1', 'serif-classic')).toContain('instrument-serif.woff2');
    expect(page('v1', 'modern-sans')).not.toContain('instrument-serif.woff2');
    expect(page('v2', 'serif-classic')).not.toContain('instrument-serif.woff2');
  });
});
