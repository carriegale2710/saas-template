// config/brand.ts
// One place for the app's name, links and contact details.
// Change these values when you start a new app from this template.

export interface BrandLink {
  label: string;
  href: string;
}

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:8000').replace(/\/$/, '');

export const BRAND = {
  /** Shown in the top bar, login form, page title and emails. */
  name: 'My App',
  /** Emoji shown next to the name in the top bar and login form. */
  logoEmoji: '🚀',
  /** Default page description (used in <meta name="description">). */
  description: 'Your app description',
  /** Public URL of the app, without a trailing slash. */
  siteUrl,
  /** Where users can reach you. Used in email help links. */
  supportEmail: 'support@example.com',
  /**
   * Sender for transactional email. Must be on a domain verified in Resend.
   * Resend's onboarding@resend.dev works for testing only.
   */
  emailFrom: process.env.EMAIL_FROM || 'My App <onboarding@resend.dev>',
  /** YouTube video id for the landing page "Watch Demo" button. Empty hides the button. */
  demoVideoId: '',
  /** Links shown in the email footer. Empty shows none. */
  footerLinks: [] as BrandLink[],
} as const;

/** Builds a full URL to a page in the app, e.g. appUrl('/dashboard'). */
export const appUrl = (path: string) => `${BRAND.siteUrl}${path}`;

/** mailto link for the support address. */
export const supportMailto = `mailto:${BRAND.supportEmail}`;
