import type { ReactNode } from 'react';
import { Frame } from '../signup/Frame';
import './auth.css';

// The pages around the dashboard (sign in, check your email, claim a shop, a trial
// that ended) share the sign-up's look: its bar, one narrow column, one black button.

export function AuthPage({ title, lead, children, foot }: { title: ReactNode; lead?: ReactNode; children?: ReactNode; foot?: ReactNode }) {
  return (
    <Frame>
      <main className="su-main auth">
        <div className="su-head">
          <h1>{title}</h1>
          {lead && <p>{lead}</p>}
        </div>
        {children}
        {foot && <div className="auth__foot">{foot}</div>}
        <p className="auth__legal"><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · Magpollo Corp</p>
      </main>
    </Frame>
  );
}
