import { isRecord } from '../../../lib/shared/objects';

export const pdfType = 'application/pdf';

export const pdfExtensions: readonly string[] = ['pdf'];

export function isPdf(path: string): boolean {
  const lower = path.toLowerCase();
  return pdfExtensions.some((extension) => lower.endsWith(`.${extension}`));
}

export interface PdfPlace {
  readonly page: number;
  readonly left: number;
  readonly top: number;
}

const maxPage = 1_000_000;
const maxOffset = 1_000_000;

function offsetOf(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= maxOffset
    ? Math.round(value)
    : undefined;
}

export function pdfPlaceOf(value: unknown): PdfPlace | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const fields = new Map(Object.entries(value));
  const page = fields.get('page') ?? fields.get('pageNumber');
  const left = offsetOf(fields.get('left'));
  const top = offsetOf(fields.get('top'));
  return typeof page === 'number' &&
    Number.isInteger(page) &&
    page >= 1 &&
    page <= maxPage &&
    left !== undefined &&
    top !== undefined
    ? { page, left, top }
    : undefined;
}

export function isPdfFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{1,128}$/i.test(value);
}
