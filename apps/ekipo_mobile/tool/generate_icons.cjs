// Render every platform size directly from the canonical SVG; never scale path coordinates.
// Run from the repository root with: node apps/ekipo_mobile/tool/generate_icons.cjs
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../../../frontend/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'assets/brand/mark.svg'), 'utf8');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const render = async (file, size) => {
      const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: size, height: size } });
      await page.setContent(`<style>html,body{margin:0;width:100%;height:100%;background:#211b36}svg{display:block;width:100%;height:100%}</style>${svg}`);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.screenshot({path: path.join(root, file), omitBackground: false});
      await page.close();
    };
    const folder = 'ios/Runner/Assets.xcassets/AppIcon.appiconset';
    const icons = JSON.parse(fs.readFileSync(path.join(root, folder, 'Contents.json'))).images;
    for (const icon of icons) {
      await render(`${folder}/${icon.filename}`, Math.round(parseFloat(icon.size) * parseFloat(icon.scale)));
    }
    for (const [density,size] of Object.entries({mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192})) {
      await render(`android/app/src/main/res/mipmap-${density}/ic_launcher.png`, size);
    }
    for (const size of [192,512]) {
      await render(`web/icons/Icon-${size}.png`,size);
      await render(`web/icons/Icon-maskable-${size}.png`,size);
    }
    await render('web/favicon.png',32);
    for (const scale of [1,2,3]) {
      await render(`ios/Runner/Assets.xcassets/LaunchImage.imageset/LaunchImage${scale === 1 ? '' : '@'+scale+'x'}.png`,128*scale);
    }
  } finally { await browser.close(); }
})();
