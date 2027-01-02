import type { ReactNode } from 'react';
import '@fontsource/geist/400.css';
import '@fontsource/geist/500.css';
import '@fontsource/geist/600.css';
import './signup.css';

// The jeweler's sign-up, in the front door's look (Charles, Jan 1 2027): stone,
// ink and Geist from here to "You're live". The dashboard has its own look.

export function Frame({ step, back, side, wide = false, children }: { step?: number; back?: () => void; side?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`su${wide ? ' su--wide' : ''}`}>
      <header className="su-bar">
        <a href="/" className="su-mark" aria-label="VVS Lab home">
          <img src="/assets/email/vvs-mark-3d.png" alt="" width={50} height={22} />
          <span>Lab</span>
        </a>
        {step && <div className="su-steps" role="img" aria-label={`Step ${step} of 4`}>{[1, 2, 3, 4].map((n) => <i key={n} data-on={n <= step || undefined} />)}</div>}
        <div className="su-bar__end">{back ? <button type="button" onClick={back}>Back</button> : side}</div>
      </header>
      {children}
    </div>
  );
}
