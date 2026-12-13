const signs: Readonly<Record<string, readonly string[]>> = {
  'image/jpeg': ['Exif\0\0', 'http://ns.adobe.com/', 'Photoshop 3.0\0'],
  'image/png': ['eXIf', 'iTXt', 'tEXt', 'zTXt'],
  'image/webp': ['EXIF', 'XMP '],
};

export function hasMetadata(bytes: Uint8Array, mime: string): boolean {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (signs[mime] ?? []).some((sign) => buffer.includes(sign, 0, 'latin1'));
}
