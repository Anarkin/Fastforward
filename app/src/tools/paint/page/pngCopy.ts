export function needsPngTranscode(
  file: string | undefined,
  unsaved: boolean,
): boolean {
  if (unsaved || file === undefined) {
    return false;
  }
  return /\.(?:webp|bmp)$/i.test(file);
}

export async function encodeShownImageToPng(): Promise<Uint8Array | undefined> {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const img = document.querySelector<HTMLImageElement>(
    '.paint-columns .viewer-image img',
  );
  if (img === null || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const context = canvas.getContext('2d');
  if (context === null) {
    return undefined;
  }
  context.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((out) => resolve(out), 'image/png');
  });
  if (blob === null) {
    return undefined;
  }
  return new Uint8Array(await blob.arrayBuffer());
}
