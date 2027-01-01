const assert = require('node:assert/strict');

async function decisions({ f, page, first, second, button, screenshot, fits }) {
  const exercise = await f.send('exercises', { ...f.body, durationSeconds: 24 });
  const path = 'exercises/' + exercise.id;
  const clients = [page, first, second];
  const seconds = async tab => Number(await tab.locator('[data-remaining]').getAttribute('data-remaining'));
  async function synchronized() {
    const times = await Promise.all(clients.map(seconds));
    assert.ok(Math.min(...times) > 0 && Math.max(...times) - Math.min(...times) <= 1, times.join(', '));
    return times;
  }
  const submit = async (tab, action, text, key) => {
    tab.on('dialog', d => d.accept());
    await button(tab, action).click();
    assert.ok(await button(tab, 'Submit Decision').isDisabled());
    await tab.getByLabel('Decision rationale').fill(text);
    await tab.getByRole('slider').press(key);
    await button(tab, 'Submit Decision').click();
    await tab.getByText(/Decision recorded/).waitFor();
    await tab.locator('[data-decision]').getByText(text).waitFor();
  };
  let completed = false;
  try {
    await Promise.all(clients.map(tab => tab.getByLabel(tab === page ? 'Selected exercise' : 'Training exercise')
      .selectOption(exercise.id)));
    await page.getByText(/Waiting lobby \/ 2 of 2 online/).waitFor();
    await f.send(path + '/start', {});
    await page.getByText(/RUNNING \/ 2 of 2 online/).waitFor();
    await page.getByText('0 submitted · 2 pending').waitFor();
    await Promise.all(clients.map(tab => tab.locator('[data-remaining]').waitFor()));
    await synchronized();
    await Promise.all([
      submit(first, 'Request Information', 'Private exhibit A', 'End'),
      submit(second, 'Change Plan', 'Private exhibit B', 'Home'),
    ]);
    await page.getByText('2 submitted · 0 pending').waitFor();
    const history = page.locator('[data-decision]');
    await history.filter({ hasText: 'Private exhibit A' }).getByText('100% confidence').waitFor();
    await history.filter({ hasText: 'Private exhibit B' }).getByText('0% confidence').waitFor();
    await page.locator('#filter-team').selectOption(f.team.id);
    await page.locator('#filter-person').selectOption(f.first.id);
    assert.equal(await history.count(), 1);
    assert.match(await history.innerText(), /Private exhibit A/);
    await page.locator('#filter-person').selectOption('');
    for (const [tab, forbidden] of [[first, 'Private exhibit B'], [second, 'Private exhibit A']]) {
      assert.equal(await tab.getByText(forbidden).count(), 0);
      assert.equal(await tab.locator('[data-decision]').count(), 1);
    }
    await f.send(path + '/pause', {});
    await first.getByText('PAUSED', { exact: true }).waitFor();
    await second.getByText('PAUSED', { exact: true }).waitFor();
    assert.ok(await button(first, 'Hold Position').isDisabled());
    const frozen = await synchronized();
    await first.reload();
    await first.getByText('Private exhibit A').waitFor();
    await first.waitForTimeout(1100);
    assert.deepEqual(await synchronized(), frozen);
    await second.context().setOffline(true);
    await second.locator('[data-connection="Offline"]').waitFor({ state: 'attached' });
    await f.send(path + '/resume', {});
    await first.getByText('RUNNING', { exact: true }).waitFor();
    await first.waitForTimeout(2200);
    await second.context().setOffline(false);
    await second.getByText('RUNNING', { exact: true }).waitFor();
    await first.reload();
    await first.getByText('Private exhibit A').waitFor();
    const running = await synchronized();
    assert.ok(running[1] < frozen[1]);
    for (const tab of clients) await fits(tab);
    await page.setViewportSize({ width: 1366, height: 850 });
    await history.first().scrollIntoViewIfNeeded();
    await screenshot(page, 'decisions');
    await second.locator('[data-decision]').scrollIntoViewIfNeeded();
    await screenshot(second, 'decision-mobile');
    await page.locator('[data-exercise-status="COMPLETED"]').waitFor({ timeout: 40000 });
    completed = true;
    for (const trainee of [first, second]) {
      await trainee.getByText('Read-only exercise history').waitFor();
      assert.equal(await button(trainee, 'Submit Decision').count(), 0);
      assert.equal(await trainee.locator('[data-decision]').count(), 1);
    }
    for (const tab of clients) await tab.locator('[data-remaining="0"]').filter({ hasText: '00:00' }).waitFor();
    return exercise.id;
  } finally {
    if (!completed) await f.send(path + '/cancel', {}).catch(() => {});
  }
}
module.exports = { decisions };
