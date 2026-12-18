import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Tesseract selects a binary by SIMD support and a model by language code.
// Keep those filenames stable inside one versioned directory served by the admin only.
export function lunchOcrAssets() {
  const sources = new Map();
  const read = path => readFileSync(require.resolve(path));
  for (const name of ['tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js']) {
    sources.set(name, read('tesseract.js-core/' + name));
  }
  sources.set('worker.min.js', read('tesseract.js/dist/worker.min.js'));
  sources.set('bul.traineddata.gz', read('@tesseract.js-data/bul/4.0.0_best_int/bul.traineddata.gz'));
  sources.set('licenses.txt', [
    'Tesseract.js, Tesseract.js-core and Bulgarian Tesseract traineddata',
    read('tesseract.js-core/LICENSE'), read('tesseract.js/dist/worker.min.js.LICENSE.txt'),
    read('tesseract.js/dist/tesseract.min.js.LICENSE.txt'),
    '@tesseract.js-data/bul — Copyright Balearica and contributors, MIT',
    `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
  ].join('\n'));
  const hash = createHash('sha256');
  for (const source of sources.values()) hash.update(source);
  const path = '/assets/lunch-ocr-' + hash.digest('hex').slice(0, 12);
  return {
    name: 'lunch-ocr-assets',
    config: () => ({ define: { 'import.meta.env.LUNCH_OCR_PATH': JSON.stringify(path) } }),
    configureServer(server) {
      server.middlewares.use(path, (req, res, next) => {
        const name = req.url.slice(1).split('?')[0];
        if (!sources.has(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' :
          name.endsWith('.gz') ? 'application/gzip' : 'text/plain');
        res.end(sources.get(name));
      });
    },
    generateBundle() {
      for (const [name, source] of sources) {
        this.emitFile({ type: 'asset', fileName: path.slice(1) + '/' + name, source });
      }
    },
  };
}
