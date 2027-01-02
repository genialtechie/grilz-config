// A price list as it's sent to be read: pictures drawn smaller (phones take 12 MB
// photos, and iPhones HEIC), PDFs as they are, text files as text.

const MAX_FILES = 4;
/** All of them together: a request holds 4.5 MB, and base64 adds a third. */
const MAX_BYTES = 3 * 1024 * 1024;
const SIDE = 2000;

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('That file didn’t open. Try a screenshot of it.'));
    reader.readAsDataURL(blob);
  });

async function picture(file: File, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('That picture didn’t open. Try a screenshot of it.');
  try {
    // Small print has to stay readable, so size goes down in steps and only as far as it must.
    for (const [side, quality] of [[SIDE, 0.85], [SIDE, 0.7], [1600, 0.7], [1200, 0.65]]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext('2d');
      if (!context) break;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (jpeg && jpeg.size <= maxBytes) return jpeg;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('That picture didn’t open. Try a screenshot of it.');
}

export async function listFiles(picked: File[]): Promise<{ text: string; files: string[] }> {
  if (picked.length > MAX_FILES) throw new Error(`Add up to ${MAX_FILES} at a time.`);
  const text: string[] = [];
  const files: string[] = [];
  const images = picked.filter((file) => file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name));
  const pdfs = picked.filter((file) => file.type === 'application/pdf');
  const pdfBytes = pdfs.reduce((sum, file) => sum + file.size, 0);
  if (pdfBytes > MAX_BYTES - images.length * 300 * 1024) throw new Error('That PDF is too big. Try screenshots of the pages with prices.');
  for (const file of picked) {
    if (images.includes(file)) files.push(await dataUrl(await picture(file, (MAX_BYTES - pdfBytes) / images.length)));
    else if (pdfs.includes(file)) files.push(await dataUrl(new Blob([file], { type: 'application/pdf' })));
    else if (file.type.startsWith('text/') || /\.(csv|txt)$/i.test(file.name)) text.push((await file.text()).slice(0, 12_000));
    else throw new Error('We can’t open that kind of file. Try a photo, a screenshot or a PDF.');
  }
  return { text: text.join('\n\n'), files };
}
