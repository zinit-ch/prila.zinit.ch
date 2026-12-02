import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DAwMDAxMDAwMAAAAwABf4a2PcAAAAASUVORK5CYII=', 'base64');
await page.setInputFiles('#fileInput', { name: 'test.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('.canvas-item');

await page.click('#cropBtn');
await page.waitForSelector('.crop-handle');
const before = await page.locator('.image-window img').getAttribute('style');
const handle = page.locator('.crop-br');
const box = await handle.boundingBox();
if (!box) throw new Error('Crop handle is not visible');
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x - 60, box.y - 60, { steps: 8 });
await page.mouse.up();
const after = await page.locator('.image-window img').getAttribute('style');

console.log(JSON.stringify({ before, after, changed: before !== after, handles: await page.locator('.crop-handle').count() }, null, 2));
await browser.close();
