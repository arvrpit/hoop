// The learning game (SPEC §14, 2026-12-05): gallery → intro → stitch with the progress panel →
// feedback on request → undo to last mistake → finished-piece window → verdict.
// Screenshots go to review/game/. With PATTERN_SHOTS=1 it also writes the finished-piece pictures
// the app shows (public/patterns/<id>.jpg), rendered from each pattern's perfect stitching.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = 'review/game';
const SHOTS = process.env.PATTERN_SHOTS === '1' ? 'public/patterns' : null;
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});

async function ready(page: Page) {
  await page.waitForFunction(() => !!window.__hoop && !!window.__hoopInteraction);
  await page.evaluate(() => window.__hoop!.flush(6));
  await page.waitForTimeout(300);
}
const front = async (page: Page) => (await page.evaluate(() => window.__hoop!.state())).front;
const score = (page: Page, label: string) =>
  page.getByRole('region', { name: 'Your progress' }).locator('dt', { hasText: label }).locator('+ dd');

test('the finished pictures, from each pattern’s perfect stitching', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  for (const id of ['leaf', 'lavender', 'strawberry']) {
    await page.goto(`/?hoop=1&panel=0&ui=0&pattern=${id}&perfect=1`);
    await ready(page);
    await page.evaluate(() => window.__hoop!.design({ visible: false }));
    await page.evaluate(() => window.__hoop!.flush(6));
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => window.__hoop!.coach()!);
    expect(r).toMatchObject({ verdict: 'Amazing job', perfectTechnique: true, mistakes: [] });
    await page.screenshot({ path: `${OUT}/${id}-finished.jpg`, type: 'jpeg', quality: 82 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${id}.jpg`, type: 'jpeg', quality: 82 });
  }
  await ctx.close();
});

test('pick a piece, stitch, ask for feedback, undo to the last mistake, use the finished-piece window', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__hoopPlatform = 'mac';
  });
  await page.goto('/?panel=0');
  await expect(page.getByRole('heading', { name: 'Choose a piece to stitch' })).toBeVisible();
  await expect(page.locator('.hoop-gallery .card')).toHaveCount(3);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/1-gallery.png` });

  // The intro: what you'll make, its steps and threads.
  await page.getByRole('button', { name: /Strawberry/ }).click();
  const intro = page.getByRole('dialog', { name: 'Strawberry' });
  await expect(intro).toContainText('Outline the berry');
  await expect(intro).toContainText('Strawberry red, 3 strands');
  await page.screenshot({ path: `${OUT}/2-intro.png` });
  await intro.getByRole('button', { name: 'Start stitching' }).click();
  await ready(page);

  // In the hoop: step 1, no scores yet, the finished piece docked at the right.
  const hud = page.getByRole('region', { name: 'Your progress' });
  await expect(hud).toContainText('Step 1 of 3 · Outline the berry');
  await expect(score(page, 'Accuracy')).toHaveText('—');
  await expect(page.getByRole('region', { name: 'Finished piece' })).toHaveAttribute('data-mode', 'docked');
  await expect(page.getByRole('dialog', { name: 'Feedback' })).toHaveCount(0); // never on its own
  await page.screenshot({ path: `${OUT}/3-start.png` });

  // Outline in running stitch (the wrong stitch): the scores say so, quietly.
  const outline = await page.evaluate(
    () =>
      (window.__hoop!.design() as { strokes: { points: { x: number; y: number }[] }[] }).strokes[0]!.points,
  );
  await page.keyboard.press('r');
  for (const q of outline.slice(0, 14)) {
    const p = await page.evaluate((h) => window.__hoopInteraction!.toScreen(h), q);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(40);
  }
  await expect(score(page, 'Technique')).toHaveText('0/10');
  await expect(score(page, 'Accuracy')).toHaveText('10/10');
  await expect(page.getByRole('dialog', { name: 'Feedback' })).toHaveCount(0);

  // Feedback only when asked: every point lost is a line under its score.
  await page.getByRole('button', { name: /Get feedback/ }).click();
  const fb = page.getByRole('dialog', { name: 'Feedback' });
  await expect(fb).toContainText("use a stitch that doesn't suit their part (−10)");
  await expect(fb).toContainText('Berry outline: running stitch. Running stitch leaves gaps');
  await expect(fb).toContainText('All 7 stitches follow the guide.');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/4-feedback.png` });
  await page.keyboard.press('Escape');
  await expect(fb).toHaveCount(0);

  // A low score offers to undo back to the last mistake (here, the last stitch).
  const undo = page.getByRole('button', { name: /Undo to last mistake/ });
  await expect(undo).toContainText('1 stitch back');
  const before = await front(page);
  await undo.click();
  expect(await front(page)).toBe(before - 1);

  // The finished-piece window: float it, drag it, expand it, tuck it away, dock it again.
  const ref = page.getByRole('region', { name: 'Finished piece' });
  await ref.getByRole('button', { name: 'Float' }).click();
  await expect(ref).toHaveAttribute('data-mode', 'floating');
  const head = ref.locator('header');
  const hb = (await head.boundingBox())!;
  await page.mouse.move(hb.x + 30, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 230, hb.y + 300, { steps: 6 });
  await page.mouse.up();
  const moved = (await ref.boundingBox())!;
  expect(moved.y).toBeGreaterThan(hb.y + 200);
  await page.screenshot({ path: `${OUT}/5-floating.png` });
  await ref.getByRole('button', { name: 'Expand', exact: true }).click();
  const big = page.getByRole('dialog', { name: 'Finished piece' });
  await expect(big).toBeVisible();
  await big.getByRole('button', { name: 'Zoom in' }).click();
  await big.getByRole('button', { name: 'Zoom in' }).click();
  await expect(big.getByLabel('Zoom', { exact: true })).toHaveText('156%');
  await page.screenshot({ path: `${OUT}/6-expanded.png` });
  await page.keyboard.press('Escape');
  await expect(ref).toHaveAttribute('data-mode', 'floating'); // back where it was
  await ref.getByRole('button', { name: 'Minimise' }).click();
  await page.getByRole('button', { name: 'Show the finished piece' }).click();
  await expect(ref).toHaveAttribute('data-mode', 'floating');
  await ref.getByRole('button', { name: 'Dock to the side' }).click();
  await expect(ref).toHaveAttribute('data-mode', 'docked');

  // Leaving asks first (progress isn't saved yet).
  await page.getByRole('button', { name: /Pieces/ }).click();
  await page
    .getByRole('dialog', { name: 'Leave this piece?' })
    .getByRole('button', { name: 'Leave' })
    .click();
  await expect(page.getByRole('heading', { name: 'Choose a piece to stitch' })).toBeVisible();
});

test('finishing gives the verdict: perfect stitching is an amazing job', async ({ page }) => {
  await page.goto('/?hoop=1&panel=0&pattern=leaf&perfect=1');
  await ready(page);
  const hud = page.getByRole('region', { name: 'Your progress' });
  await expect(score(page, 'Accuracy')).toHaveText('10/10');
  await expect(hud.getByRole('button', { name: 'Finish' })).toHaveAttribute('data-ready', 'true');
  await hud.getByRole('button', { name: 'Finish' }).click();
  const v = page.getByRole('dialog', { name: 'Amazing job' });
  await expect(v).toContainText('30 out of 30');
  await expect(v).toContainText('Perfect technique');
  await expect(v.locator('tbody tr')).toHaveCount(2);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/7-verdict.png` });
  await v.getByRole('button', { name: 'Try again' }).click();
  await expect(hud).toContainText('Step 1 of 2');
  await expect(score(page, 'Accuracy')).toHaveText('—');
  expect(await front(page)).toBe(0);
});
