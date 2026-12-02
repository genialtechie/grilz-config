import { describe, expect, it } from 'vitest';
import { describeChanges } from '../tenant/diff';
import { BUILDER_VERSION_LABEL, builderVersionOf, canSwitchBack, switchBackDeadline } from '../tenant/builderVersion';
import { parseTenantConfig } from '../tenant/schema';
import { VVSLAB_CONFIG } from '../tenant/vvslab';
import { TEMPLATES } from '../../admin/templates';

describe('builderVersion (MAG-212)', () => {
  it('stored configs without the flag read as v1, and v2 parses', () => {
    const { builderVersion: _dropped, ...without } = VVSLAB_CONFIG;
    const parsed = parseTenantConfig(without);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.config.builderVersion).toBe('v1');
    expect(parseTenantConfig({ ...VVSLAB_CONFIG, builderVersion: 'v2' }).ok).toBe(true);
    const bad = parseTenantConfig({ ...VVSLAB_CONFIG, builderVersion: 'v3' });
    expect(bad.ok).toBe(false);
  });

  it('builderVersionOf defaults to v1, and the demo runs v2', () => {
    expect(builderVersionOf(null)).toBe('v1');
    expect(builderVersionOf(undefined)).toBe('v1');
    expect(builderVersionOf({} as never)).toBe('v1');
    expect(builderVersionOf(VVSLAB_CONFIG)).toBe('v2');
    expect(BUILDER_VERSION_LABEL.v1).toBe('Old builder (v1)');
    expect(BUILDER_VERSION_LABEL.v2).toBe('New builder (v2)');
  });

  it('new signups inherit v2 from the template (which clones the demo config)', () => {
    expect(TEMPLATES[0].build('Gold Lab').builderVersion).toBe('v2');
  });

  it('the switch-back window is 30 days from the flip', () => {
    const flipped = new Date('2026-11-01T12:00:00.000Z');
    expect(switchBackDeadline(flipped).toISOString()).toBe('2026-12-01T12:00:00.000Z');
    // Day 30, to the minute: still inside; day 31: closed.
    expect(canSwitchBack(flipped, Date.parse('2026-12-01T11:59:59.000Z'))).toBe(true);
    expect(canSwitchBack(flipped, Date.parse('2026-12-01T12:00:00.000Z'))).toBe(true);
    expect(canSwitchBack(flipped, Date.parse('2026-12-01T12:00:01.000Z'))).toBe(false);
    // No flip on record (e.g. a shop created on v2): no window has started.
    expect(canSwitchBack(null)).toBe(true);
  });

  it('the publish-confirm dialog names the builder flip', () => {
    const { builderVersion: _dropped, ...v1 } = VVSLAB_CONFIG;
    const changes = describeChanges(v1 as never, VVSLAB_CONFIG);
    expect(changes).toContainEqual({ area: 'Builder', text: 'Builder version: Old builder (v1) → New builder (v2)' });
    const back = describeChanges(VVSLAB_CONFIG, { ...VVSLAB_CONFIG, builderVersion: 'v1' });
    expect(back).toContainEqual({ area: 'Builder', text: 'Builder version: New builder (v2) → Old builder (v1)' });
    expect(describeChanges(VVSLAB_CONFIG, VVSLAB_CONFIG)).not.toContainEqual(expect.objectContaining({ area: 'Builder' }));
  });
});
