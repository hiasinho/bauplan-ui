import assert from 'node:assert/strict';

export default {
  async revision_board({page, capture}) {
    const trigger = page.getByRole('button', {name: 'Read notes'});
    await trigger.press('Enter');
    const notes = page.getByRole('dialog', {name: 'Review notes'});
    await notes.waitFor();
    assert(await notes.evaluate(el => el.contains(document.activeElement)));
    await capture('notes');
    await page.keyboard.press('Escape');
    await notes.waitFor({state: 'hidden'});
    assert(await trigger.evaluate(el => document.activeElement === el));
  }
};
