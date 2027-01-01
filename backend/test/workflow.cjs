const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');

async function workflow({ browser, page, accounts, login, open }) {
  const name = 'Gallery ' + randomUUID().slice(0, 8);
  const title = name + ' survey';
  const button = (tab, label) => tab.getByRole('button', { name: label, exact: true });
  const dialog = page.getByRole('dialog');
  const close = () => button(dialog, 'Close').click();
  const click = label => button(dialog, label).click();
  const learner = await browser.newPage();
  learner.setDefaultTimeout(15000);
  page.on('dialog', prompt => prompt.accept());

  try {
    await open(page, '/team');
    await button(page, 'Manage teams').click();
    await dialog.getByLabel('Team name').fill(name);
    await click('Create team');
    await click('Create invitation');
    const code = await dialog.locator('code').innerText();
    await close();
    await open(learner, '/login');
    await login(learner, accounts.PUBLIC);
    await learner.waitForURL('**/dashboard');
    await open(learner, '/team');
    await button(learner, 'Teams and exercises').click();
    await learner.getByLabel('Team invitation code').fill(code);
    await button(learner, 'Join team').click();
    await learner.getByRole('dialog').getByText('Member directory').waitFor();
    await button(learner.getByRole('dialog'), 'Close').click();
    await page.getByRole('button', { name: new RegExp(name + '.*1 members / 1 online') }).waitFor();
    if (process.env.CX_VISUAL_CHECK) await page.screenshot({ path: '.local/team.png' });

    await open(page, '/instructor');
    await page.locator('[data-connection="Online"]').waitFor();
    if (process.env.CX_VISUAL_CHECK) await page.screenshot({ path: '.local/instructor.png' });
    await button(page, 'Scenarios').click();
    await dialog.getByLabel('Library scenario').selectOption('');
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Description').fill('Plan a fictional gallery tour.');
    await dialog.getByLabel('Learning objectives').fill('Compare message reliability.');
    await dialog.getByLabel('Domain').fill('Communication');
    await dialog.getByLabel('Fictional environment').fill('A community gallery');
    await dialog.getByLabel('Information sources').fill('Visitor feedback');
    await click('Create draft');
    await click('Publish');
    await dialog.getByRole('option', { name: title + ' - PUBLISHED' }).waitFor({ state: 'attached' });
    await close();

    await button(page, 'Exercises').click();
    await dialog.getByLabel('Published scenario').selectOption({ label: title });
    await dialog.getByLabel(name, { exact: true }).check();
    await dialog.getByLabel('Demo Learner').check();
    const date = new Date(Date.now() + 86400000);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await dialog.getByLabel('Duration (seconds)').fill('240');
    await dialog.getByLabel('Schedule (local time)').fill(local);
    await click('Create exercise');
    await dialog.getByText(/Demo Learner.*ASSIGNED/).waitFor();
    const exerciseCode = await dialog.locator('code').innerText();
    assert.equal(await dialog.getByLabel('Duration (seconds)').inputValue(), '240');
    await button(learner, 'Teams and exercises').click();
    await learner.getByLabel('Exercise code').fill(exerciseCode);
    await button(learner, 'Join exercise').click();
    const assignment = learner.locator('summary').filter({ hasText: title });
    await assignment.click();
    const lobby = learner.getByText('Waiting lobby / 1 of 1 online');
    const online = dialog.getByText(/Demo Learner.*JOINED.*Online/);
    await lobby.waitFor();
    await online.waitFor();
    // A network cut can swallow the close frame. Allow the server's heartbeat
    // interval and timeout to elapse before expecting the roster to change.
    await learner.context().setOffline(true);
    await learner.locator('[data-connection="Offline"]').waitFor({ state: 'attached' });
    const heartbeat = Number(process.env.WS_PING_MS ?? 15000) + Number(process.env.WS_TIMEOUT_MS ?? 10000);
    await dialog.getByText(/Demo Learner.*JOINED.*Offline/).waitFor({ timeout: heartbeat + 10000 });
    await learner.context().setOffline(false);
    await lobby.waitFor();
    await online.waitFor();
    for (const [action, state] of [
      ['Start', 'RUNNING'], ['Pause', 'PAUSED'], ['Resume', 'RUNNING'], ['Complete', 'COMPLETED'],
    ]) {
      // The trainee can receive the socket change before the instructor's editor
      // has finished replacing its roster and history for the previous version.
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' &&
          r.url().endsWith('/' + action.toLowerCase())),
        click(action),
      ]);
      assert.equal(response.status(), 201);
      await assignment.filter({ hasText: state }).waitFor();
      const eventType = action === 'Resume' ? 'RESUMED' : state;
      await dialog.getByText(new RegExp('· ' + eventType + '$')).waitFor();
    }
    await dialog.getByText(/Demo Learner.*FINISHED/).waitFor();
    assert.ok(await dialog.getByText('Exercise history').isVisible());
    await close();
    await button(page, 'Scenarios').click();
    await dialog.getByLabel('Library scenario').selectOption({ label: title + ' - PUBLISHED' });
    await click('Archive');
    await button(dialog, 'Create draft').waitFor();
    await close();
    await open(page, '/team');
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await click('Archive team');
    await button(dialog, 'Create team').waitFor();
    await close();
  } finally {
    await learner.close();
    if (await dialog.isVisible()) await page.keyboard.press('Escape');
  }
}

module.exports = { workflow };
