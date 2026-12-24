// Temporary: before/after screenshots for PR 57. Not for merge.
import { chromium } from '@playwright/test';
import fs from 'fs';

const [, , outDir, base] = process.argv;
fs.mkdirSync(outDir, { recursive: true });

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const now = Math.floor(Date.now() / 1000);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp: now + 86400, role: 'authenticated', aud: 'authenticated', email: user.email })}.sig`;
const session = { access_token: jwt, refresh_token: 'fake', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, user };
const sub = { id: 1, user_id: user.id, status: 'active', stripe_customer_id: 'cus_x', stripe_subscription_id: 'sub_x', price_id: 'price_x', cancel_at_period_end: false, current_period_end: '2030-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };

async function stub(page, signedIn) {
  await page.route('http://127.0.0.1:54321/**', (r) => {
    const req = r.request();
    const url = req.url();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (url.includes('/auth/v1/user')) return signedIn ? r.fulfill({ status: 200, headers: cors, json: user }) : r.fulfill({ status: 401, headers: cors, json: {} });
    if (url.includes('/auth/v1/')) return r.fulfill({ status: 400, headers: cors, json: { error: 'invalid_grant' } });
    const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    let body = [];
    if (signedIn && url.includes('/rest/v1/subscriptions')) body = [sub];
    if (signedIn && url.includes('/rest/v1/user_preferences')) body = [{ has_completed_onboarding: true }];
    if (single) return body.length ? r.fulfill({ status: 200, headers: cors, json: body[0] }) : r.fulfill({ status: 406, headers: cors, json: { code: 'PGRST116', message: 'no rows' } });
    return r.fulfill({ status: 200, headers: cors, json: body });
  });
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, json: {} }));
}

const shots = [
  { name: 'home', path: '/', signedIn: false },
  { name: 'login', path: '/login', signedIn: false },
  { name: 'dashboard', path: '/dashboard', signedIn: true },
];

const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  for (const s of shots) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, reducedMotion: 'reduce' });
    if (s.signedIn) await ctx.addInitScript((v) => localStorage.setItem('sb-127-auth-token', v), JSON.stringify(session));
    const page = await ctx.newPage();
    await stub(page, s.signedIn);
    await page.goto(base + s.path, { waitUntil: 'networkidle', timeout: 120000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${outDir}/${s.name}-${scheme}.png`, fullPage: true, animations: 'disabled' });
    console.log(scheme, s.name, '->', page.url());
    await ctx.close();
  }
}
await browser.close();
// rerun 1650
