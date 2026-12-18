// Regenerates app/favicon.ico (16/32/48) and app/apple-icon.png (180) from app/icon.svg with the
// Playwright Chromium of the dev container: `scripts\pnpm.cmd --filter web exec node scripts/make-icons.ts`.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync(new URL('../app/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();

async function png(size: number): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{width:${String(size)}px;height:${String(size)}px;display:block}</style>${svg.replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ')}`,
  );
  return page.screenshot({ type: 'png', omitBackground: true });
}

const sizes = [16, 32, 48];
const icons: { size: number; image: Buffer }[] = [];
for (const size of sizes) icons.push({ size, image: await png(size) });
const images = icons.map((icon) => icon.image);
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icons.length, 4);
let offset = 6 + 16 * icons.length;
const entries = icons.map(({ size, image }) => {
  const entry = Buffer.alloc(16);
  entry[0] = size;
  entry[1] = size;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(image.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.length;
  return entry;
});
writeFileSync(
  new URL('../app/favicon.ico', import.meta.url),
  Buffer.concat([header, ...entries, ...images]),
);

// Apple touch icon: opaque (iOS paints transparency black), mark centred on the brand square colour.
await page.setViewportSize({ width: 180, height: 180 });
await page.setContent(
  `<style>html,body{margin:0;background:#202648}svg{width:140px;height:140px;position:absolute;left:20px;top:20px}</style>${svg}`,
);
writeFileSync(
  new URL('../app/apple-icon.png', import.meta.url),
  await page.screenshot({ type: 'png' }),
);
await browser.close();
