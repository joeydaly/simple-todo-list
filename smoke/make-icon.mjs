// Renders ../icon.svg to ../apple-touch-icon.png at 180x180. iOS ignores SVG here.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const svg = await readFile(new URL('../icon.svg', import.meta.url));
const out = fileURLToPath(new URL('../apple-touch-icon.png', import.meta.url));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 1 });
  // The background fills the SVG's rounded corners: iOS paints transparency black
  // and applies its own corner mask.
  await page.setContent(
    `<body style="margin:0;background:#E5A50A">
       <img width="180" height="180" style="display:block" src="data:image/svg+xml;base64,${svg.toString('base64')}">
     </body>`,
  );
  const drawn = await page.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0);
  if (!drawn) throw new Error('icon.svg did not render');
  await page.screenshot({ path: out });
  console.log(`wrote ${out}`);
} finally {
  await browser.close();
}
