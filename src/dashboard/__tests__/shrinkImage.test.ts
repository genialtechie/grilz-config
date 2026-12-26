import { afterEach, describe, expect, it, vi } from 'vitest';
import { logoFile } from '../shrinkImage';

const KB = 1024;
const image = (bytes: number, type: string) => new File([new Uint8Array(bytes)], 'sign', { type });

/** A browser that decodes a 4000 × 2000 picture and encodes to the given sizes. */
const browser = ({ alpha, png = 90 * KB, jpeg = 40 * KB }: { alpha: number; png?: number; jpeg?: number }) => {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => undefined, fillRect: () => undefined, getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255, 1, 2, 3, alpha]) }) }),
    toBlob: (done: (blob: Blob) => void, type: string) => done(new Blob([new Uint8Array(type === 'image/png' ? png : jpeg)], { type })),
  };
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4000, height: 2000, close: () => undefined }));
  vi.stubGlobal('document', { createElement: () => canvas });
  return canvas;
};
afterEach(() => vi.unstubAllGlobals());

describe('logoFile', () => {
  it('uses a small file as it is', async () => {
    const file = image(120 * KB, 'image/webp');
    expect(await logoFile(file)).toBe(file);
  });

  it('redraws a heavy photo as a JPEG of at most 800px', async () => {
    const canvas = browser({ alpha: 255 });
    const result = await logoFile(image(1900 * KB, 'image/jpeg'));
    expect([result.type, result.size, canvas.width, canvas.height]).toEqual(['image/jpeg', 40 * KB, 800, 400]);
  });

  it('keeps see-through parts by staying a PNG', async () => {
    browser({ alpha: 0 });
    expect((await logoFile(image(900 * KB, 'image/png'))).type).toBe('image/png');
  });

  it('keeps the original when redrawing makes it bigger, or it can’t be decoded', async () => {
    browser({ alpha: 0, png: 700 * KB });
    const file = image(300 * KB, 'image/png');
    expect(await logoFile(file)).toBe(file);
    vi.stubGlobal('createImageBitmap', async () => { throw new Error('no'); });
    expect(await logoFile(file)).toBe(file);
    await expect(logoFile(image(300 * KB, 'image/heic'))).rejects.toThrow('Couldn’t read that image');
  });
});
