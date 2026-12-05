// The learning game (SPEC §14, 2026-12-05): gallery → intro → stitch with the progress panel →
// feedback on request → undo to last mistake → finished-piece window → verdict.
// Screenshots go to review/game/. With PATTERN_SHOTS=1 it also writes the finished-piece pictures
// the app shows (public/patterns/<id>.jpg), rendered from each pattern's perfect stitching.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js';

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

  // Leaving doesn't ask: the piece is saved, and the gallery offers to carry on.
  await page.getByRole('button', { name: /Pieces/ }).click();
  await expect(page.getByRole('heading', { name: 'Choose a piece to stitch' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Strawberry/ })).toContainText(
    /Continue · (\d+% done|just started)/,
  );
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

/** Open a piece from the gallery (its intro, then Start stitching or Continue). */
async function openPiece(page: Page, title: string, button: RegExp) {
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByRole('dialog', { name: title }).getByRole('button', { name: button }).click();
  await ready(page);
}
/** Back-stitch the first few points of the design's first line (the leaf outline). */
async function stitchOutline(page: Page, n: number) {
  const outline = await page.evaluate(
    () =>
      (window.__hoop!.design() as { strokes: { points: { x: number; y: number }[] }[] }).strokes[0]!.points,
  );
  await page.keyboard.press('b');
  for (const q of outline.slice(0, n)) {
    const p = await page.evaluate((h) => window.__hoopInteraction!.toScreen(h), q);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(40);
  }
}
const backToGallery = async (page: Page) => {
  await page.getByRole('button', { name: /Pieces/ }).click();
  await expect(page.getByRole('heading', { name: 'Choose a piece to stitch' })).toBeVisible();
};

test('saved progress: leave and continue, even after a reload, with undo and redo intact', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__hoopPlatform = 'mac';
  });
  await page.goto('/?panel=0');
  await openPiece(page, 'First leaf', /Start stitching/);
  await stitchOutline(page, 8); // 7 back stitches
  expect(await front(page)).toBe(7);
  await page.waitForTimeout(1200); // saved a moment after the last change

  await backToGallery(page);
  const card = page.getByRole('button', { name: /First leaf/ });
  await expect(card).toContainText(/Continue · (\d+% done|just started)/);
  await page.screenshot({ path: `${OUT}/8-gallery-continue.png` });
  await card.click();
  const intro = page.getByRole('dialog', { name: 'First leaf' });
  await expect(intro.getByRole('button', { name: 'Start over' })).toBeVisible();
  await intro.getByRole('button', { name: /^Continue/ }).click();
  await ready(page);
  expect(await front(page)).toBe(7);
  await page.keyboard.press('Meta+z'); // the undo log came back with the piece
  expect(await front(page)).toBe(6);
  await page.waitForTimeout(1200);

  // A reload too: the piece, its undo log and its redo stack.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Choose a piece to stitch' })).toBeVisible();
  await openPiece(page, 'First leaf', /^Continue/);
  expect(await front(page)).toBe(6);
  await page.keyboard.press('Meta+z');
  expect(await front(page)).toBe(5);
  await page.keyboard.press('Meta+Shift+z');
  await page.keyboard.press('Meta+Shift+z');
  expect(await front(page)).toBe(7); // including the stitch undone before the reload

  // Start over asks, then clears the saved stitching.
  await backToGallery(page);
  await page.getByRole('button', { name: /First leaf/ }).click();
  await page.getByRole('dialog', { name: 'First leaf' }).getByRole('button', { name: 'Start over' }).click();
  await page.getByRole('dialog', { name: 'Start over?' }).getByRole('button', { name: 'Start over' }).click();
  await ready(page);
  expect(await front(page)).toBe(0);
  await backToGallery(page);
  await expect(page.getByRole('button', { name: /First leaf/ })).not.toContainText('Continue');
});

test('finishing keeps your best on the card, and the 3D download has the model and pictures', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__hoopPlatform = 'mac';
  });
  await page.goto('/?panel=0');
  await openPiece(page, 'First leaf', /Start stitching/);
  await stitchOutline(page, 12);
  await page.getByRole('region', { name: 'Your progress' }).getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog', { name: 'Finish now?' }).getByRole('button', { name: 'Finish' }).click();
  const verdict = page.locator('.hoop-verdict');
  await expect(verdict).toBeVisible();
  const total = (await verdict.locator('.total strong').innerText()).trim();
  const label = (await verdict.locator('h2').innerText()).trim();

  // The reward: a zip with the piece as 3D models and pictures.
  const button = verdict.getByRole('button', { name: /Download 3D piece/ });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/9-verdict-download.png` });
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(dl.suggestedFilename()).toBe('hoop-leaf.zip');
  const files = unzipSync(new Uint8Array(readFileSync((await dl.path())!)));
  for (const f of ['piece.png', 'piece-on-fabric.png', 'normal.png'])
    writeFileSync(`${OUT}/zip-${f}`, files[f]!);
  expect(Object.keys(files).sort()).toEqual([
    'README.txt',
    'normal.png',
    'piece-on-fabric.png',
    'piece.glb',
    'piece.png',
    'piece.usdz',
  ]);
  const ascii = (b: Uint8Array, from: number, n: number) =>
    String.fromCharCode(...b.subarray(from, from + n));
  const size = (b: Uint8Array) => {
    const v = new DataView(b.buffer, b.byteOffset);
    expect(ascii(b, 1, 3)).toBe('PNG');
    return [v.getUint32(16), v.getUint32(20)];
  };
  expect(size(files['piece.png']!)).toEqual([2048, 2048]);
  expect(size(files['normal.png']!)).toEqual([2048, 2048]);
  const [fw, fh] = size(files['piece-on-fabric.png']!);
  expect(fw).toBe(fh);
  expect(fw).toBeGreaterThan(500);
  expect(ascii(files['piece.usdz']!, 0, 2)).toBe('PK');
  // GLB: binary glTF with one textured, normal-mapped material on a 100 mm (0.1 m) square.
  const glb = files['piece.glb']!;
  expect(ascii(glb, 0, 4)).toBe('glTF');
  const jsonLen = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
  expect(gltf.materials[0]).toMatchObject({ name: 'Embroidery', alphaMode: 'BLEND' });
  expect(gltf.materials[0].pbrMetallicRoughness.baseColorTexture).toBeDefined();
  expect(gltf.materials[0].normalTexture).toBeDefined();
  const pos = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  expect(pos.max[0] - pos.min[0]).toBeCloseTo(0.1, 5);
  expect(strFromU8(files['README.txt']!)).toContain('First leaf, stitched in Hoop');
  expect(strFromU8(files['README.txt']!)).toContain('100 x 100 mm');
  // The stitches really are in the picture: decode it and count what isn't transparent.
  const opaque = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 128) n++;
    return n;
  }, Buffer.from(files['piece.png']!).toString('base64'));
  expect(opaque).toBeGreaterThan(2000);

  // The best result shows on the gallery card; the finished piece no longer offers Continue.
  await verdict.getByRole('button', { name: 'Choose another piece' }).click();
  const card = page.getByRole('button', { name: /First leaf/ });
  await expect(card).toContainText(`Best: ${label} · ${total}/30`);
  await expect(card).not.toContainText('Continue');
});
