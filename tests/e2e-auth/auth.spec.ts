// The private site: every address of the application needs a session; the sign-in page validates, refuses wrong
// credentials, limits failed attempts, keeps the session across reloads and sends ended or signed-out sessions back to
// the sign-in page. Runs against scripts/serve-auth.mjs (playwright.auth.config.ts) with a throw-away test account.
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newSession, passwordVersion, signSession } from '../../server/auth/token.js';

const USER = process.env.VL_TEST_USER!;
const PASS = process.env.VL_TEST_PASSWORD!;
const SECRET = process.env.VL_TEST_SECRET!;

async function signIn(page: Page, user = USER, pass = PASS) {
  await page.getByLabel('Корисничко име').fill(user);
  await page.locator('#password').fill(pass);
  await page.getByRole('button', { name: 'Најави се' }).click();
}

const assetOf = () => {
  const js = readdirSync('dist/assets').find((f) => f.endsWith('.js'))!;
  return `/assets/${js}`;
};

test('A1 — without a session every address leads to the sign-in page; files, data and functions are refused', async ({ page, request }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Virtual Lab' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Најави се' })).toBeVisible();

  await page.goto('/#/lab/ld-7');
  await expect(page).toHaveURL(/\/login#\/lab\/ld-7$/);
  await page.goto('/index.html');
  await expect(page).toHaveURL(/\/login\?next=%2Findex\.html$/);

  for (const p of [assetOf(), '/vendor/ocr/lang/mkd.traineddata.gz', '/vendor/pdfjs/cmaps/Adobe-Japan1-0.bcmap', '/index.html', '/api/auth/../something']) {
    const r = await request.get(p, { headers: { 'sec-fetch-dest': 'script' }, maxRedirects: 0 });
    expect(r.status(), p).toBe(401);
  }
  const s = await request.get('/api/auth/session');
  expect(s.status()).toBe(401);
  // the sign-in page and its own files are public
  for (const p of ['/login', '/auth/login.css', '/auth/login.js', '/favicon.svg']) expect((await request.get(p)).status(), p).toBe(200);
});

test('A2 — validation, wrong credentials and the password toggle', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Најави се' }).click();
  await expect(page.locator('#username-msg')).toHaveText('Внесете корисничко име.');
  await expect(page.getByLabel('Корисничко име')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Корисничко име').fill(USER);
  await page.getByRole('button', { name: 'Најави се' }).click();
  await expect(page.locator('#password-msg')).toHaveText('Внесете лозинка.');

  const pw = page.locator('#password');
  await pw.fill('not-the-password');
  await expect(pw).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Прикажи ја лозинката' }).click();
  await expect(pw).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Скриј ја лозинката' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Скриј ја лозинката' }).click();
  await expect(pw).toHaveAttribute('type', 'password');

  await page.getByRole('button', { name: 'Најави се' }).click();
  await expect(page.getByRole('alert')).toHaveText('Корисничкото име или лозинката не се точни.');
  await expect(pw).toHaveValue('');
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.context().cookies()).length).toBe(0);

  // English, chosen in the settings dialog; the choice is kept, and the focus returns to the button that opened it
  await page.getByRole('button', { name: 'Поставки' }).click();
  await page.getByRole('radio', { name: 'English' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('The username or password is incorrect.');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'Македонски' }).check();
  await page.getByRole('button', { name: 'Затвори' }).click();
  await expect(page.getByRole('button', { name: 'Најави се' })).toBeVisible();
});

test('A3 — signing in opens the address asked for; the session survives reloads; sign-out ends it', async ({ page, request }) => {
  await page.goto('/#/library');
  await expect(page).toHaveURL(/\/login#\/library$/);
  await signIn(page);
  await expect(page).toHaveURL(/\/#\/library$/);
  await expect(page.getByTestId('appbar')).toBeVisible();
  await expect(page.getByTestId('account')).toContainText(USER);

  const [cookie] = (await page.context().cookies()).filter((c) => c.name === '__Host-vl_session');
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  // the page sees only the marker that a session exists, never the session itself (HttpOnly)
  expect(await page.evaluate(() => document.cookie)).toBe('vl_signed_in=1');

  await page.reload();
  await expect(page.getByTestId('account')).toContainText(USER);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  // the application's files load with the session
  expect((await page.request.get(assetOf())).status()).toBe(200);

  await page.getByTestId('btn-logout').click();
  await expect(page).toHaveURL(/\/login\?out=1$/);
  await expect(page.getByRole('status')).toHaveText('Се одјавивте.');
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get(assetOf(), { headers: { 'sec-fetch-dest': 'script' } })).status()).toBe(401);
  // an old cookie copied before the sign-out still works until it expires? No: it was removed from the browser,
  // and the gateway accepts only cookies it signed; a request without it is refused.
  expect((await request.get('/api/auth/session')).status()).toBe(401);
});

test('A4 — an ended session (expired or from an older password) goes back to the sign-in page', async ({ page, context, request }) => {
  const asDocument = (token: string) => request.get('/', { headers: { cookie: `__Host-vl_session=${token}`, 'sec-fetch-dest': 'document' }, maxRedirects: 0 });
  // an expired session (13 h without use) is refused
  const t0 = Math.floor(Date.now() / 1000) - 13 * 3600;
  const old = await signSession(SECRET, { sub: USER, iat: t0, exp: t0 + 12 * 3600, lt: t0, pv: 'whatever' });
  let r = await asDocument(old);
  expect(r.status()).toBe(302);
  expect(r.headers()['location']).toBe('/login');
  // nor one older than 7 days, even if its idle time was refreshed
  const t1 = Math.floor(Date.now() / 1000) - 8 * 24 * 3600;
  r = await asDocument(await signSession(SECRET, { sub: USER, iat: Math.floor(Date.now() / 1000) - 60, exp: Math.floor(Date.now() / 1000) + 3600, lt: t1, pv: 'whatever' }));
  expect(r.status()).toBe(302);
  // nor one made for a password that is no longer the account's
  r = await asDocument(await newSession(SECRET, USER, await passwordVersion('scrypt$32768$8$1$old$old')));
  expect(r.status()).toBe(302);

  // a session that ends while the application is open: the next check opens the sign-in page, which says why
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page);
  await expect(page.getByTestId('home')).toBeVisible();
  await context.clearCookies();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page).toHaveURL(/\/login\?expired=1/);
  await expect(page.getByRole('status')).toHaveText('Сесијата истече. Најавете се повторно.');
});

test('A5 — failed attempts are limited', async ({ page }) => {
  await page.goto('/login');
  for (let i = 0; i < 5; i++) {
    await signIn(page, 'someone-else', `wrong-${i}`);
    await expect(page.getByRole('alert')).toHaveText('Корисничкото име или лозинката не се точни.');
  }
  await signIn(page, 'someone-else', 'wrong-again');
  await expect(page.getByRole('alert')).toContainText('Премногу неуспешни обиди');
});

test('A6 — phone size: the sign-in page fits and the test account is in no built file', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Најави се' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const box = (await page.getByRole('button', { name: 'Најави се' }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  const files = readdirSync('dist', { recursive: true }) as string[];
  for (const f of files) {
    if (!/\.(js|html|css|json|txt|map)$/.test(f)) continue;
    const text = readFileSync(join('dist', f), 'utf8');
    expect(text.includes(PASS), f).toBe(false);
    expect(text.includes(SECRET), f).toBe(false);
  }
});

test('A7 — “next” cannot lead to another site, and a malformed address is an ordinary refusal', async ({ page, request }) => {
  for (const next of ['/%09/evil.example', '//evil.example', '/%5Cevil.example', 'https://evil.example/']) {
    await page.context().clearCookies();
    await page.goto(`/login?next=${next}`);
    await signIn(page);
    await expect(page.getByTestId('home')).toBeVisible();
    expect(new URL(page.url()).hostname, next).toBe('localhost');
  }
  const r = await request.get('/%', { headers: { 'sec-fetch-dest': 'script' }, maxRedirects: 0 });
  expect(r.status()).toBeGreaterThanOrEqual(400);
  expect(r.status()).toBeLessThan(500);
  expect((await request.get('/login')).status()).toBe(200); // still running
});

test('A8 — a sign-out the server did not confirm is reported, not presented as done', async ({ page }) => {
  await page.goto('/login');
  await signIn(page);
  await expect(page.getByTestId('home')).toBeVisible();
  await page.route('**/api/auth/logout', (r) => r.abort());
  await page.getByTestId('btn-logout').click();
  await expect(page.getByTestId('account').getByRole('alert')).toHaveText('Одјавувањето не успеа. Проверете ја врската.');
  await expect(page).not.toHaveURL(/login/);
  await page.unroute('**/api/auth/logout');
  await page.getByTestId('btn-logout').click();
  await expect(page).toHaveURL(/\/login\?out=1$/);
});
