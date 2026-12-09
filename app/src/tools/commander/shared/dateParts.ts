export interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly offsetMinutes?: number;
}

const pad2 = (value: number): string =>
  String(Math.trunc(value)).padStart(2, '0');

const pad4 = (value: number): string =>
  String(Math.trunc(value)).padStart(4, '0');

export function localOffsetMinutes(at: Date = new Date()): number {
  return -at.getTimezoneOffset() || 0;
}

export function localOffsetOfDateParts(parts: DateParts): number {
  return localOffsetMinutes(
    new Date(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    ),
  );
}

export function datePartsOfTimestamp(timestamp: number): DateParts | undefined {
  if (!Number.isFinite(timestamp)) {
    return undefined;
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
    offsetMinutes: localOffsetMinutes(date),
  };
}

export function timestampOfDateParts(parts: DateParts): number {
  if (parts.offsetMinutes !== undefined) {
    return (
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      ) -
      parts.offsetMinutes * 60_000
    );
  }
  return new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  ).getTime();
}

export function validDateParts(parts: DateParts): boolean {
  if (
    !Number.isInteger(parts.year) ||
    !Number.isInteger(parts.month) ||
    !Number.isInteger(parts.day) ||
    !Number.isInteger(parts.hour) ||
    !Number.isInteger(parts.minute) ||
    !Number.isInteger(parts.second)
  ) {
    return false;
  }
  if (
    parts.year < 1900 ||
    parts.year > 9999 ||
    parts.month < 1 ||
    parts.month > 12 ||
    parts.day < 1 ||
    parts.day > 31 ||
    parts.hour < 0 ||
    parts.hour > 23 ||
    parts.minute < 0 ||
    parts.minute > 59 ||
    parts.second < 0 ||
    parts.second > 59
  ) {
    return false;
  }
  const check = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return (
    check.getUTCFullYear() === parts.year &&
    check.getUTCMonth() + 1 === parts.month &&
    check.getUTCDate() === parts.day
  );
}

export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const absolute = Math.abs(Math.trunc(minutes));
  const hours = Math.floor(absolute / 60);
  const remainder = absolute % 60;
  return `${sign}${pad2(hours)}:${pad2(remainder)}`;
}

export function dateTextOf(parts: DateParts): string {
  return `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function timeTextOf(parts: DateParts, separator = '-'): string {
  return `${pad2(parts.hour)}${separator}${pad2(parts.minute)}${separator}${pad2(parts.second)}`;
}

export function displayDateTextOf(parts: DateParts): string {
  return `${dateTextOf(parts)} ${timeTextOf(parts, ':')}`;
}

export function exifDateTextOf(parts: DateParts): string {
  return `${pad4(parts.year)}:${pad2(parts.month)}:${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}

export function exifDateWithOffsetOf(
  parts: DateParts,
  fallbackOffsetMinutes: number,
): string {
  const offset = parts.offsetMinutes ?? fallbackOffsetMinutes;
  return `${exifDateTextOf(parts)}${formatOffset(offset)}`;
}

export function isoDateWithOffsetOf(
  parts: DateParts,
  fallbackOffsetMinutes: number,
): string {
  const offset = parts.offsetMinutes ?? fallbackOffsetMinutes;
  return `${dateTextOf(parts)}T${timeTextOf(parts, ':')}${formatOffset(offset)}`;
}

const mediaDatePattern =
  /^(\d{4})[:-](\d{2})[:-](\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

function parseOffsetText(text: string): number | undefined {
  if (text === 'Z' || text === 'z') {
    return 0;
  }
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(text.trim());
  if (match === null) {
    return undefined;
  }
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || minutes > 59) {
    return undefined;
  }
  const total = hours * 60 + minutes;
  return match[1] === '-' ? -total : total;
}

export function parseMediaDate(
  raw: unknown,
  explicitOffset?: unknown,
): DateParts | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const match = mediaDatePattern.exec(raw.trim());
  if (match === null) {
    return undefined;
  }
  const parsed: DateParts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6]),
  };
  if (!validDateParts(parsed)) {
    return undefined;
  }
  const offset =
    (match[7] !== undefined ? parseOffsetText(match[7]) : undefined) ??
    (typeof explicitOffset === 'string'
      ? parseOffsetText(explicitOffset)
      : undefined);
  return offset === undefined ? parsed : { ...parsed, offsetMinutes: offset };
}

export function addSecondsToDateParts(
  parts: DateParts,
  seconds: number,
): DateParts {
  const utc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second + Math.trunc(seconds),
  );
  const shifted = new Date(utc);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    ...(parts.offsetMinutes !== undefined && {
      offsetMinutes: parts.offsetMinutes,
    }),
  };
}

export function shiftDateParts(
  parts: DateParts,
  delta: {
    readonly days: number;
    readonly hours: number;
    readonly minutes: number;
    readonly seconds: number;
  },
): DateParts {
  const totalSeconds =
    Math.trunc(delta.days) * 86_400 +
    Math.trunc(delta.hours) * 3600 +
    Math.trunc(delta.minutes) * 60 +
    Math.trunc(delta.seconds);
  return addSecondsToDateParts(parts, totalSeconds);
}

export function parseDateInput(
  dateText: string,
  timeText: string,
  offsetMinutes?: number,
): DateParts | undefined {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText.trim());
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeText.trim());
  if (dateMatch === null || timeMatch === null) {
    return undefined;
  }
  const parts: DateParts = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
    second: timeMatch[3] === undefined ? 0 : Number(timeMatch[3]),
    ...(offsetMinutes !== undefined && { offsetMinutes }),
  };
  return validDateParts(parts) ? parts : undefined;
}

const filenamePatterns: readonly RegExp[] = [
  /(?<!\d)((?:19|20)\d{2})[-_.](\d{2})[-_.](\d{2})(?:--|[T _.-]+)(\d{2})[-_.:](\d{2})[-_.:](\d{2})(?!\d)/,
  /(?<!\d)((?:19|20)\d{2})(\d{2})(\d{2})[-_T ](\d{2})(\d{2})(\d{2})(?!\d)/,
  /(?<!\d)((?:19|20)\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?!\d)/,
  /(?<!\d)((?:19|20)\d{2})[-_.](\d{2})[-_.](\d{2})(?!\d)/,
  /(?<!\d)((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/,
];

export function extractFilenameDate(name: string): DateParts | undefined {
  for (const pattern of filenamePatterns) {
    const match = pattern.exec(name);
    if (match === null) {
      continue;
    }
    const candidate: DateParts = {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: match[4] === undefined ? 0 : Number(match[4]),
      minute: match[5] === undefined ? 0 : Number(match[5]),
      second: match[6] === undefined ? 0 : Number(match[6]),
    };
    if (validDateParts(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export function formatDatePattern(parts: DateParts, format: string): string {
  const tokens: Readonly<Record<string, string>> = {
    YYYY: pad4(parts.year),
    YY: pad2(parts.year % 100),
    MM: pad2(parts.month),
    DD: pad2(parts.day),
    HH: pad2(parts.hour),
    mm: pad2(parts.minute),
    ss: pad2(parts.second),
  };
  return format.replace(/YYYY|YY|MM|DD|HH|mm|ss/g, (hit) => tokens[hit] ?? hit);
}

export function sameDateParts(
  one: DateParts | undefined,
  other: DateParts | undefined,
): boolean {
  if (one === undefined || other === undefined) {
    return one === other;
  }
  return (
    one.year === other.year &&
    one.month === other.month &&
    one.day === other.day &&
    one.hour === other.hour &&
    one.minute === other.minute &&
    one.second === other.second &&
    one.offsetMinutes === other.offsetMinutes
  );
}

export function sameEpochSecond(
  timestamp: number | undefined,
  parts: DateParts,
): boolean {
  if (timestamp === undefined || !Number.isFinite(timestamp)) {
    return false;
  }
  return (
    Math.floor(Math.trunc(timestamp) / 1000) ===
    Math.floor(Math.trunc(timestampOfDateParts(parts)) / 1000)
  );
}
