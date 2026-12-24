import { describe, expect, it } from 'vitest';
import { render } from '@react-email/components';
import {
  WelcomeEmail,
  BillingConfirmationEmail,
  CancellationConfirmationEmail,
} from '@/emails/templates';
import { BRAND } from '@/config/brand';

// React escapes these characters in rendered HTML.
const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

const LEFTOVERS = /ShenSeanChen|SeanAIStories|seanchen\.io|discord\.gg\/TKKPzZheua|LaunchMVP|my-full-stack-app-iota/;

describe('email branding', () => {
  const cases = [
    ['welcome', () => WelcomeEmail({ firstName: 'Alex' })],
    ['billing', () => BillingConfirmationEmail({ firstName: 'Alex' })],
    ['cancellation', () => CancellationConfirmationEmail({ firstName: 'Alex' })],
    ['account deletion', () => CancellationConfirmationEmail({ firstName: 'Alex', isAccountDeletion: true })],
  ] as const;

  it.each(cases)('%s email uses the brand config and no template leftovers', async (_name, make) => {
    const html = await render(make());
    expect(html).toContain(escapeHtml(BRAND.name));
    expect(html).not.toMatch(LEFTOVERS);
  });

  it('builds default links from the site URL', async () => {
    const html = await render(WelcomeEmail({ firstName: 'Alex' }));
    expect(html).toContain(`${BRAND.siteUrl}/dashboard`);
  });
});
