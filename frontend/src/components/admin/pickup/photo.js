import { loadImage } from '../../../admin/browser/media.js';

// A menu contains small type. Prefer a larger source than a dish thumbnail,
// and check the decoded JPEG size before putting a photo in the draft.
export async function lunchPhoto(file) {
  if (!file || !/^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type)) throw new Error('Image required');
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    for (const [side, quality] of [[2048,.88], [1920,.8], [1600,.77], [1280,.72], [1024,.66]]) {
      const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', quality);
      if (photo.startsWith('data:image/jpeg;base64,') && photo.length - 23 <= Math.floor(1024 * 1024 / 3) * 4) return photo;
    }
    throw new Error('Image too large');
  } finally { URL.revokeObjectURL(url); }
}
