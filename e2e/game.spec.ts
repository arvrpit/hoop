// Learning game G1: each starter pattern opens with its design on the fabric and its thread kit;
// its perfect stitching scores "Amazing job"; a wrong stitch gets a nudge. Screenshots to review/game/.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const OUT = 'review/game';
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

async function open(page: Page, query: string) {
  await page.addInitScript(() => {
    window.__hoopPlatform = 'mac';
  });
  await page.goto(`/?hoop=1&panel=0&${query}`);
  await page.waitForFunction(() => !!window.__hoop && !!window.__hoopInteraction);
  await page.evaluate(() => window.__hoop!.flush(6));
  await page.waitForTimeout(400);
}
const coach = (page: Page) => page.evaluate(() => window.__hoop!.coach()!);

for (const id of ['leaf', 'lavender', 'strawberry']) {
  test(`${id}: the design, the perfect stitching and the finished picture`, async ({ page }) => {
    await open(page, `pattern=${id}`);
    let r = await coach(page);
    expect(r.progress).toBe(0);
    await expect(page.getByLabel('Coach (dev)')).toContainText('0% done');
    await page.screenshot({ path: `${OUT}/${id}-1-guide.png` });

    await open(page, `pattern=${id}&perfect=1`);
    r = await coach(page);
    expect(r).toMatchObject({ verdict: 'Amazing job', perfectTechnique: true, issues: [] });
    expect(r.progress).toBeGreaterThan(0.99);
    await page.screenshot({ path: `${OUT}/${id}-2-perfect.png` });

    // The finished-piece picture: no guide, no interface.
    await page.evaluate(() => {
      window.__hoop!.design({ visible: false });
      window.__hoop!.set({ hideUi: true });
    });
    await page.evaluate(() => window.__hoop!.flush(6));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${id}-3-finished.png` });
  });
}

test('leaf: a running-stitch outline gets a nudge toward back stitch, and never blocks', async ({ page }) => {
  await open(page, 'pattern=leaf');
  const outline = await page.evaluate(
    () =>
      (window.__hoop!.design() as { strokes: { points: { x: number; y: number }[] }[] }).strokes[0]!.points,
  );
  await page.keyboard.press('r'); // running stitch
  for (const q of outline.slice(0, 14)) {
    const p = await page.evaluate((h) => window.__hoopInteraction!.toScreen(h), q);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(60);
  }
  const r = await coach(page);
  const outlineReport = r.regions.find((x) => x.id === 'outline')!;
  expect(outlineReport.used).toBe('running');
  expect(outlineReport.coverage).toBeGreaterThan(0.2);
  expect(r.issues.find((i) => i.regionId === 'outline')).toMatchObject({ code: 'wrong-stitch' });
  await expect(page.getByLabel('Coach (dev)')).toContainText('Use back stitch for a solid line');
  expect((await page.evaluate(() => window.__hoop!.state())).front).toBeGreaterThan(5); // all stitched, nothing refused
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/leaf-4-nudge.png` });
});
