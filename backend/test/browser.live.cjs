const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { fixtures } = require('./fixtures.cjs');
const { createApp } = require('../dist/main.cjs');

const origin = 'http://localhost:3000';
const root = path.resolve('..');
const open = (page, url) => page.goto(origin + url, { waitUntil: 'domcontentloaded' });

async function login(page, account, register = false) {
  if (register) await page.getByLabel('Display name').fill('Demo Learner');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: register ? 'Create account' : 'Sign in' }).click();
}

async function logout(page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.waitForURL(origin + '/login');
}

test('real Chrome registration, restoration, protected navigation, logout and instructor login',
  { timeout: 300000 }, async t => {
    const fx = fixtures();
    const api = await createApp();
    let web, browser;
    try {
      fx.provision();
      await api.listen(5001, '127.0.0.1');
      web = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3000'],
        { cwd: root, windowsHide: true, env: { ...process.env, NODE_ENV: 'production',
          NEXT_TELEMETRY_DISABLED: '1', DATABASE_URL: '', JWT_SECRET: '' },
          stdio: ['ignore', 'pipe', 'pipe'] });
      web.stderr.on('data', data => console.error('Next.js:', String(data).slice(0, 160)));
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Next.js did not start')), 20000);
        web.stdout.on('data', data => {
          if (String(data).includes('Ready')) { clearTimeout(timer); resolve(); }
        });
        web.once('exit', () => { clearTimeout(timer); reject(new Error('Next.js stopped')); });
      });
      browser = await chromium.launch({ channel: 'chrome', headless: true });
      const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('response', res => {
        const url = new URL(res.url());
        if (url.pathname.startsWith('/api/') || res.status() >= 400) {
          console.log(res.status(), url.pathname);
        }
      });
      await open(page, '/dashboard');
      await page.waitForURL(/\/login\?next=/);
      if (process.env.CX_VISUAL_CHECK) await page.screenshot({ path: '.local/login.png' });
      await page.getByRole('link', { name: 'Create account' }).click();
      await login(page, fx.accounts.PUBLIC, true);
      await page.waitForURL(origin + '/dashboard');
      await page.getByRole('main').getByText('Demo Learner', { exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'Instructor' }).count(), 0);
      const cookies = (await context.cookies(origin + '/api/v1/auth/refresh'))
        .filter(c => c.name.startsWith('cx_'));
      assert.equal(cookies.length, 2);
      assert.ok(cookies.every(c => c.httpOnly));
      if (process.env.CX_VISUAL_CHECK) await page.screenshot({ path: '.local/dashboard.png' });
      await open(page, '/instructor');
      await page.waitForURL(origin + '/dashboard');
      // Finish the redirected page's handshake before expiring its access cookie.
      await page.locator('[data-connection="Online"]').waitFor();
      await context.clearCookies({ name: 'cx_access' });
      await open(page, '/training');
      await page.waitForURL(origin + '/training');
      await logout(page);
      await open(page, '/dashboard');
      await page.waitForURL(/\/login\?next=/);
      await login(page, { ...fx.accounts.INSTRUCTOR, password: fx.accounts.PUBLIC.password });
      await page.getByRole('alert').waitFor();
      await login(page, fx.accounts.INSTRUCTOR);
      await page.waitForURL(origin + '/dashboard');
      await page.getByRole('link', { name: 'Instructor' }).click();
      await page.getByRole('heading', { name: 'Instructor Dashboard' }).waitFor();
      await t.test('team invitations, scenario publication and exercise lifecycle', () =>
        require('./workflow.cjs').workflow({ browser, page, accounts: fx.accounts, login, open }));
      await t.test('instructor controls and independent live training feeds', context =>
        require('./feed-workflow.cjs').feedWorkflow({ context, browser, page, db: fx.db, accounts: fx.accounts, login, open }));
      await logout(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByLabel('Email').waitFor();
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
    } finally {
      await browser?.close();
      if (web && web.exitCode === null) {
        const closed = once(web, 'exit');
        web.kill();
        await closed;
      }
      await api.close();
      await fx.close();
    }
  });
