/**
 * The creator's frame while its code downloads: the start page's background and the empty clear holder
 * the piece will stand in, so the page doesn't flash white or the old builder's layout and the model
 * appears on something already there. Kept free of imports (the still's path is written out; a test in
 * framing.test.ts keeps it equal to HOLDER_POSTER): it loads with the page.
 *
 * A page that preloaded a set still (a shop on the old builder, server/shopPage.ts) gets no holder: its
 * builder opens on that set's still instead.
 */
const oldBuilderPage = () => {
  if (typeof document === 'undefined') return false;
  // The server says which builder the shop is on (server/shopPage.ts). A page without the tag (the
  // VVS Lab configurator) is the new builder; the set still's preload is the fallback for an older page.
  const marker = document.querySelector('meta[name="vvs-builder"]')?.getAttribute('content');
  if (marker) return marker === 'v1';
  return Boolean(document.querySelector('link[rel="preload"][as="image"][href^="/assets/posters/set-"]'));
};

// The holder lies where the creator's band will put it on a phone, as near as CSS allows (HOLDER_PLACEHOLDER
// in lib/poster.ts, which the creator's fallback also uses): the exact band is only known once its layout is
// measured, so this is an approximation with at most one small move after it.
const HOLDER_STYLE = {
  position: 'absolute',
  left: '50%',
  transform: 'translateX(-50%)',
  top: 60,
  width: 'min(102.4vw, 1100px)',
  height: 'min(52svh, 560px)',
  objectFit: 'contain',
  userSelect: 'none',
  pointerEvents: 'none',
} as const;

export function CreatorShell() {
  const holder = !oldBuilderPage();
  return (
    <main
      aria-busy="true"
      aria-label="Loading the builder"
      style={{
        position: 'relative',
        overflow: 'hidden',
        minHeight: '100svh',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: '#f8f7f4',
        backgroundImage: 'radial-gradient(rgba(0,0,0,.03) 1px, transparent 1px)',
        backgroundSize: '4px 4px',
        color: '#66645e',
        font: "500 11px/1 'Geist', ui-sans-serif, system-ui, sans-serif",
        letterSpacing: '.1em',
        textTransform: 'uppercase',
      }}
    >
      {holder ? (
        <img
          src="/assets/posters/holder.webp"
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding="async"
          style={HOLDER_STYLE}
        />
      ) : (
        'Setting the stage…'
      )}
    </main>
  );
}
