import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Money } from '../ShopEditor';

// The labour input in the admin (MAG-225 follow-up): it is greyed out and
// uneditable while the iced opt-in checkbox is unchecked. No DOM test
// setup exists in this repo, so the input is rendered to a string — the
// disabled attribute and the greyed-out class are both in the markup.
describe('Money — the admin price input', () => {
  const noop = () => undefined;

  it('renders a disabled, greyed-out input when disabled', () => {
    const html = renderToString(<Money label="Open-face labour" min={-100_000} disabled value={0} onChange={noop} />);
    expect(html).toContain('disabled=""');
    expect(html).toContain('admin-field--disabled');
  });

  it('renders an enabled input by default', () => {
    const html = renderToString(<Money label="Open-face labour" min={-100_000} value={40} onChange={noop} />);
    expect(html).not.toContain('disabled');
    expect(html).not.toContain('admin-field--disabled');
  });
});
