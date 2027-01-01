const assert = require('node:assert/strict');
const { setup, call } = require('./live-setup.cjs');

async function feedWorkflow({ context, browser, page, db, accounts, login, open }) {
  const base = 'http://127.0.0.1:5001';
  const f = await setup(base, accounts);
  const path = 'exercises/' + f.exercise.id;
  const trainee = await browser.newContext();
  const first = await trainee.newPage();
  const second = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const failures = [];
  const onError = error => failures.push(error.name);
  const onLog = message => { if (message.type() === 'error') failures.push(message.text().slice(0, 100)); };
  const button = (tab, name) => tab.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const card = (tab, title) => tab.locator('[data-report]').filter({ hasText: title });
  const visible = (tab, title) => card(tab, title).waitFor();
  const absent = async (tab, title) => assert.equal(await tab.getByText(title, { exact: false }).count(), 0);
  const fits = async tab => assert.ok(await tab.evaluate(() =>
    globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
  const screenshot = async (tab, name) => {
    if (process.env.CX_VISUAL_CHECK) await tab.screenshot({ path: '.local/' + name + '.png' });
  };
  const configure = async (mode, label, value) => {
    await button(page, 'Configure').click();
    await dialog.getByLabel('Simulation type').selectOption(mode);
    if (label) await dialog.getByLabel(label).fill(value);
    await dialog.getByLabel('Enabled', { exact: true }).check();
    await button(dialog, 'Save simulation').click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const send = async (title, recipient = 'Development trainee', conflict, release) => {
    await button(page, 'New report').click();
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Description').fill('Fictional exhibit opens at noon. Private ending.');
    await dialog.getByLabel('Reliability').selectOption('HIGH');
    if (conflict) await dialog.getByLabel('Conflicting account').fill(conflict);
    if (release) await dialog.getByLabel('Deliver no earlier').fill(release);
    await dialog.getByLabel(recipient, { exact: true }).check();
    await button(dialog, 'Send report').click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('summary').filter({ hasText: title }).first().waitFor();
  };
  let other;
  try {
    for (const tab of [first, second, page]) {
      tab.setDefaultTimeout(15000);
      tab.on('pageerror', onError);
    }
    const signIn = async (tab, account) => {
      await open(tab, '/login');
      await login(tab, account);
      await tab.waitForURL('**/dashboard');
      await open(tab, '/training');
      await tab.getByText('No reports available.').waitFor();
    };
    await f.send(path + '/start', {});
    await Promise.all([signIn(first, accounts.TRAINEE), signIn(second, accounts.PUBLIC), open(page, '/instructor')]);
    for (const tab of [first, second, page]) tab.on('console', onLog);
    await page.getByText(/RUNNING \/ 2 of 2 online/).waitFor();
    assert.equal(await button(first, 'Configure').count(), 0);
    await call(base, f.first, 'simulations/' + f.exercise.id + '/enable', {}, 'POST', 403);
    other = await f.send('exercises', { ...f.body, participantIds: [f.second.id] });
    await call(base, f.first, 'simulations/' + other.id + '/reports', undefined, 'GET', 404);
    await second.getByLabel('Training exercise').selectOption(other.id);
    await second.getByText('SCHEDULED', { exact: true }).waitFor();

    await button(page, '+ Communication Delay').click();
    await dialog.getByLabel('Delay in seconds').fill('60');
    await button(dialog, 'Save simulation').click();
    await page.getByText(/Communication Delay.*Enabled/).waitFor();
    await first.locator('.communication-status strong').filter({ hasText: 'SIMULATED' }).waitFor();
    await send('Delayed notice');
    await page.getByText(/1 created.*1 pending/).waitFor();
    await absent(first, 'Delayed notice');
    await absent(second, 'Delayed notice');
    await button(page, 'Restore normal delivery').click();
    await visible(first, 'Delayed notice');
    await page.getByText(/1 created.*1 delivered.*0 pending/).waitFor();
    await absent(second, 'Delayed notice');
    await second.getByLabel('Training exercise').selectOption(f.exercise.id);
    await second.getByText('RUNNING', { exact: true }).waitFor();
    await absent(second, 'Delayed notice');
    const tab = await first.context().newPage();
    await open(tab, '/training');
    await visible(tab, 'Delayed notice');
    await card(first, 'Delayed notice').getByText('Unread').waitFor();
    await card(first, 'Delayed notice').locator('summary').click();
    await card(tab, 'Delayed notice').getByText('Unread').waitFor({ state: 'detached' });
    await tab.close();
    await first.reload();
    await visible(first, 'Delayed notice');
    assert.equal(await card(first, 'Delayed notice').count(), 1);
    await absent(first, 'Unread');

    await configure('MISSING', 'Missing reports', '100');
    await page.getByText(/Signal Dropout.*Enabled/).waitFor();
    await send('Withheld bulletin', 'All participants');
    await page.getByText(/3 created/).waitFor();
    await page.locator('summary').filter({ hasText: 'MISSING' }).first().waitFor();
    await configure('CONTRADICTORY');
    await page.getByText(/Conflicting Report.*Enabled/).waitFor();
    await send('Two accounts', 'All participants', 'Gallery closed until Friday.');
    for (const trainee of [first, second]) {
      await visible(trainee, 'Two accounts');
      await card(trainee, 'Two accounts').locator('summary').click();
      await trainee.getByText(/Conflicting account: Gallery closed until Friday/).waitFor();
      await absent(trainee, 'Withheld bulletin');
      await absent(trainee, 'Signal Dropout');
      assert.equal(await card(trainee, 'Two accounts').count(), 1);
      await fits(trainee);
    }
    await screenshot(page, 'controls');
    await screenshot(first, 'training');
    await screenshot(second, 'training-mobile');
    await configure('INCOMPLETE');
    await page.getByText(/Incomplete Information.*Enabled/).waitFor();
    await send('Partial account', 'Demo Learner');
    await card(second, 'Partial account').locator('summary').click();
    await card(second, 'Partial account').getByText('Incomplete').waitFor();
    assert.doesNotMatch(await card(second, 'Partial account').innerText(), /Private ending/);
    await absent(first, 'Partial account');
    await button(page, 'Disable').click();
    await button(page, 'Enable').waitFor();
    await button(page, 'Enable').click();
    await button(page, 'Disable').waitFor();
    await button(page, 'Restore normal delivery').click();
    await button(page, 'Enable').waitFor();
    const future = new Date(Date.now() + 3600000);
    const localFuture = new Date(future.getTime() - future.getTimezoneOffset() * 60000).toISOString();
    await configure('UNAVAILABLE', 'Ends (local time', localFuture.slice(0, 16));
    await second.locator('.communication-status strong').filter({ hasText: 'UNAVAILABLE' }).waitFor();
    await send('Held bulletin', 'Demo Learner');
    await absent(second, 'Held bulletin');
    await button(page, 'Restore normal delivery').click();
    await visible(second, 'Held bulletin');
    await absent(first, 'Held bulletin');
    await send('Future bulletin', 'Demo Learner', null,
      localFuture.slice(0, 19));
    await page.getByText(/1 pending/).waitFor();
    await absent(second, 'Future bulletin');
    await first.context().setOffline(true);
    await first.locator('[data-connection="Offline"]').waitFor({ state: 'attached' });
    await send('During disconnect');
    await first.context().setOffline(false);
    await visible(first, 'During disconnect');
    assert.equal(await card(first, 'During disconnect').count(), 1);
    await absent(first, 'Withheld bulletin');
    await absent(second, 'During disconnect');
    await f.send(path + '/complete', {});
    await first.getByText('Read-only exercise history').waitFor();
    await visible(first, 'During disconnect');
    await second.getByText('Read-only exercise history').waitFor();
    await absent(second, 'Future bulletin');
    await page.locator('[data-exercise-status="COMPLETED"]').waitFor();
    await page.locator('summary').filter({ hasText: /CANCELLED.*Future bulletin/ }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await screenshot(page, 'controls-mobile');
    let completed;
    await context.test('three live timers, private decisions, monitoring, refresh, reconnect and expiry', async () => {
      completed = await require('./decision-workflow.cjs').decisions({ f, page, first, second, button, screenshot, fits });
    });
    if (completed) await context.test('instructor and trainee AAR dashboards, private history and PDF downloads', () =>
      require('./review-workflow.cjs').reviews({ db, completed, page, first, second, button, screenshot, fits, open }));
    assert.deepEqual(failures, []);
  } catch (error) {
    await screenshot(page, 'instructor-failure');
    await screenshot(first, 'training-failure');
    throw error;
  } finally {
    page.off('pageerror', onError);
    page.off('console', onLog);
    await trainee.close();
    await second.close();
    if (other) await f.send('exercises/' + other.id + '/cancel', {});
    await f.archive();
    // The instructor is already on the dashboard. Leave the live session intact for the logout check.
    await page.getByRole('heading', { name: 'Instructor Dashboard' }).waitFor();
  }
}
module.exports = { feedWorkflow };
