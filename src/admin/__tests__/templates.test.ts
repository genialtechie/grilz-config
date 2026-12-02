import { describe, expect, it } from 'vitest';
import { parseTenantConfig } from '../../lib/tenant/schema';
import { TEMPLATES } from '../templates';

// A new shop starts with no delivery/returns/warranty answers of its own:
// the vvslab own-site answers (a partner jeweler picked by hand) must not
// ride along in the cloned config — until the shop writes its own, the site
// shows the generic answers.
describe('new-shop templates', () => {
  it('carry no policies from the vvslab demo config', () => {
    for (const template of TEMPLATES) {
      const config = template.build('Test Shop');
      expect(config.policies).toBeUndefined();
      expect(parseTenantConfig(config).ok).toBe(true);
    }
  });
});
