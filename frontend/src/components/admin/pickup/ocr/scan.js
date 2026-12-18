import { createWorker } from 'tesseract.js';
import { loadImage } from '../../../../admin/browser/media.js';
import { columnDishes, inlineDishes, serviceDate } from './parse.js';

// This module is lazy-loaded from the staff editor. Only the model and
// executable are fetched. The photo stays in memory until the user saves.
export async function scanLunch(source, onProgress = () => {}, signal) {
  signal?.throwIfAborted();
  const url = source instanceof Blob ? URL.createObjectURL(source) : '';
  if (!url && !/^data:image\/(?:jpeg|png|webp);base64,/i.test(source)) throw new Error('Expected local photo');

  const path = import.meta.env.LUNCH_OCR_PATH;
  let worker, timer, abort, disposed = false, pass = 0, progress = -1;
  const canvas = document.createElement('canvas');
  function report(value) {
    if (disposed || value <= progress) return;
    progress = value;
    onProgress(value);
  }
  async function recognize() {
    report(0);
    const image = await loadImage(url || source);
    if (disposed) return;
    const portrait = image.naturalHeight / image.naturalWidth > 1.3;
    worker = await createWorker('bul', 1, {
      workerPath: path + '/worker.min.js', workerBlobURL: false, corePath: path,
      langPath: path, cacheMethod: 'none',
      logger: message => {
        if (message.status === 'recognizing text') {
          report(Math.floor(pass ? 80 + 18 * message.progress : 10 + 70 * message.progress));
        } else if (message.status === 'loading language traineddata') report(5);
      },
      errorHandler: abort,
    });
    if (disposed) return worker.terminate();
    const read = async sparse => {
      // Cap the working set on tablets. Sparse mode needs larger glyphs for small table text.
      const scale = sparse ? Math.min(3, 2200 / image.naturalWidth, 4000 / image.naturalHeight)
        : Math.min(1, 2050 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      await worker.setParameters({ tessedit_pageseg_mode: sparse ? '11' : '6', preserve_interword_spaces: '1' });
      if (disposed) return;
      const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
      return data;
    };
    let data = await read(portrait);
    if (disposed) return;
    let date = serviceDate(data.text);
    let dishes = columnDishes(data, canvas.width, canvas.height);
    if (!dishes.length && (portrait || (data.text.match(/цена\s*:/giu) || []).length >= 2)) {
      pass = 1;
      data = await read(!portrait);
      if (disposed) return;
      date ||= serviceDate(data.text);
      dishes = columnDishes(data, canvas.width, canvas.height);
    }
    if (!dishes.length) dishes = inlineDishes(data, canvas.height);
    report(100);
    return { date, dishes };
  }

  try {
    const stopped = new Promise((_, reject) => {
      abort = () => reject(signal?.reason || new Error('Recognition failed'));
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(abort, 120000);
    });
    return await Promise.race([recognize(), stopped]);
  } finally {
    disposed = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    if (url) URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
    await worker?.terminate();
  }
}
