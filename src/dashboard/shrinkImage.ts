// Every shopper downloads the logo before anything else, for a mark about 28px
// high, and it's the picture in the shop's emails too. A small file is used as
// it is. A bigger one, or a type the logo bucket doesn't take (HEIC from an
// iPhone camera, where the browser can decode it), is redrawn at a few hundred
// pixels: as a PNG when it has see-through parts, else as a JPEG. Not as WebP:
// Outlook doesn't show it.

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const UNREADABLE = 'Couldn’t read that image. Try a PNG or JPEG.';

/** Any pixel that isn't fully solid (RGBA bytes). */
const seeThrough = (pixels: Uint8ClampedArray) => {
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at] < 255) return true;
  return false;
};

export async function logoFile(file: File, maxSide = 800, smallBytes = 150 * 1024, maxBytes = 2 * 1024 * 1024): Promise<File> {
  const usable = LOGO_TYPES.includes(file.type) && file.size <= maxBytes;
  if (usable && file.size <= smallBytes) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap && usable) return file;
  if (!bitmap) throw new Error(UNREADABLE);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error(UNREADABLE);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88));
  const png = seeThrough(context.getImageData(0, 0, canvas.width, canvas.height).data) ? await encode('image/png') : null;
  if (usable && png && png.size >= file.size) return file;
  if (png && png.size <= maxBytes) return new File([png], 'logo.png', { type: 'image/png' });
  // A JPEG has no see-through parts: white goes behind the picture.
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const jpeg = await encode('image/jpeg');
  if (!jpeg) throw new Error(UNREADABLE);
  return usable && jpeg.size >= file.size ? file : new File([jpeg], 'logo.jpg', { type: 'image/jpeg' });
}
