const assert = require('node:assert/strict');
const { readPdf } = require('./read-pdf.cjs');

async function reviews({ db, completed, page, first, second, button, screenshot, fits, open }) {
  const rows = await db.decision.findMany({ where: { exerciseId: completed } });
  const expected = rows.length;
  assert.equal(expected, 2);
  const download = async (tab, label) => {
    const pending = tab.waitForEvent('download');
    await button(tab, 'Export PDF').click();
    const file = await pending;
    assert.match(file.suggestedFilename(), /^Command-X-AAR-.*\.pdf$/);
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    const text = readPdf(Buffer.concat(chunks), label).join(' ');
    await file.delete();
    assert.match(text, /Chronological timeline/);
    return text;
  };
  const show = async (tab, count) => {
    await open(tab, '/aar');
    await tab.getByLabel('Completed exercise').selectOption(completed);
    await tab.locator('.stat-card').filter({ hasText: 'Decisions' }).locator('strong')
      .filter({ hasText: new RegExp('^' + count + '$') }).waitFor();
    assert.ok(await button(tab, 'Export PDF').isDisabled());
    await button(tab, 'Generate AAR').click();
    await tab.getByRole('heading', { name: 'Reflection summary' }).waitFor();
    await tab.locator('[data-review]').waitFor();
    await fits(tab);
    return tab.locator('[data-review]').getAttribute('data-review');
  };

  try {
    const full = await show(page, expected);
    const mean = Math.round(rows.reduce((s, r) => s + r.elapsedMs, 0) / expected);
    assert.equal(await page.locator('.stat-card').filter({ hasText: 'Avg Response' }).locator('strong').innerText(),
      (mean / 1000).toFixed(2) + ' s');
    const text = await download(page, 'aar-chrome');
    for (const row of rows) assert.ok(text.includes(row.rationale));
    await screenshot(page, 'review');
    const personal = await show(first, 1);
    const mine = await download(first, 'aar-chrome-private');
    assert.match(mine, /Private exhibit A/);
    assert.doesNotMatch(mine, /Private exhibit B/);
    assert.equal(await first.getByText(/Private exhibit B/).count(), 0);
    const endpoint = 'http://localhost:3000/api/v1/reviews/' + completed + '/reports/';
    for (const url of [endpoint + full, endpoint + full + '/pdf', endpoint + personal]) {
      const denied = await second.context().request.get(url);
      assert.equal(denied.status(), 404);
    }
    await show(second, 1);
    assert.equal(await second.getByText(/Private exhibit A/).count(), 0);
    await screenshot(second, 'review-mobile');
    await first.reload();
    await first.getByLabel('Completed exercise').selectOption(completed);
    await button(first, 'Open').click();
    await first.locator('[data-review="' + personal + '"]').waitFor();
    await button(first, 'Generate AAR').click();
    await first.getByText(/Version 1 · Generated/).waitFor();
    assert.equal(await button(first, 'Open').count(), 1);
  } finally {
    await open(page, '/instructor');
  }
}
module.exports = { reviews };
