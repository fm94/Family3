import { MAX_PHOTO_CHARS } from '../shared/types';
import { t } from '../shared/i18n';

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const PHOTO_SIZE = 256;

async function loadSource(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return bitmap;
    } catch {
      // Fall through to the <img> decoder (e.g. formats createImageBitmap rejects).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode-failed'));
      image.src = url;
    });
    return image;
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(t('client.imageReadError'));
  }
}

/** Resize + centre-crop a portrait in the browser, returning a compact JPEG data URL. */
export async function resizePhotoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error(t('client.imageChoose'));
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error(t('client.imageTooBig'));
  }
  let source: CanvasImageSource & { width: number; height: number };
  let revoke: string | null = null;
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      source = bitmap;
    } catch {
      // Retry via <img> below.
      const url = URL.createObjectURL(file);
      revoke = url;
      try {
        const image = new Image();
        image.decoding = 'async';
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('decode-failed'));
          image.src = url;
        });
        source = image;
      } catch {
        URL.revokeObjectURL(url);
        throw new Error(t('client.imageReadError'));
      }
    }
  } else {
    try {
      source = await loadSource(file);
    } catch {
      throw new Error(t('client.imageReadError'));
    }
  }

  try {
    const width = source.width || (source as HTMLImageElement).naturalWidth || PHOTO_SIZE;
    const height = source.height || (source as HTMLImageElement).naturalHeight || PHOTO_SIZE;
    const side = Math.min(width, height);
    const sx = (width - side) / 2;
    const sy = (height - side) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_SIZE;
    canvas.height = PHOTO_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('client.imageProcessFailed'));
    ctx.fillStyle = '#F4EFE6';
    ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, sx, sy, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    canvas.width = 1;
    canvas.height = 1;
    if (!dataUrl.startsWith('data:image/jpeg') || dataUrl.length > MAX_PHOTO_CHARS) {
      throw new Error(t('client.imagePrepareFailed'));
    }
    return dataUrl;
  } finally {
    if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) source.close();
    if (revoke) URL.revokeObjectURL(revoke);
  }
}
