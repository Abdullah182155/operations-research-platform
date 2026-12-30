// Canonical unit, coordinate, hash, and IANA timezone formatting helpers.

export function formatWeightKg(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} kg`;
}

export function formatVolumeM3(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} m³`;
}

export function formatDistanceM(metres: number | null | undefined): string {
  if (metres === null || metres === undefined || Number.isNaN(metres)) return '—';
  if (Math.abs(metres) >= 1000) {
    return `${(metres / 1000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km (${Math.round(metres).toLocaleString('en-US')} m)`;
  }
  return `${Math.round(metres).toLocaleString('en-US')} m`;
}

export function formatDistanceCompact(metres: number | null | undefined): string {
  if (metres === null || metres === undefined || Number.isNaN(metres)) return '—';
  return `${(metres / 1000).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—';
  const sign = seconds < 0 ? '-' : '';
  const abs = Math.abs(Math.round(seconds));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  if (h > 0) return `${sign}${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${sign}${m}m ${String(s).padStart(2, '0')}s`;
  return `${sign}${s}s`;
}

export function formatSecondsRaw(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—';
  return `${Math.round(seconds).toLocaleString('en-US')} s`;
}

export function formatCostMinor(
  minor: number | null | undefined,
  currency: string | null | undefined
): string {
  if (minor === null || minor === undefined || Number.isNaN(minor)) return '—';
  if (!currency) {
    return `${minor.toLocaleString('en-US')} pts`;
  }
  return `${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export function formatCoords(lat: number, lon: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

export function truncateHash(hash: string | null | undefined, chars = 14): string {
  if (!hash) return '—';
  if (hash.length <= chars + 8) return hash;
  return `${hash.slice(0, chars)}…${hash.slice(-6)}`;
}

export function formatInTimezone(
  isoUtc: string | null | undefined,
  timeZone: string,
  includeDate = false
): string {
  if (!isoUtc) return '—';
  try {
    const date = new Date(isoUtc);
    if (Number.isNaN(date.getTime())) return isoUtc;
    const options: Intl.DateTimeFormatOptions = {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(includeDate ? { year: 'numeric', month: '2-digit', day: '2-digit' } : {}),
    };
    return new Intl.DateTimeFormat('en-GB', options).format(date);
  } catch {
    return isoUtc;
  }
}

export function generateIdempotencyKey(prefix = 'orp'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isValidLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function readWallClockParts(
  utcMs: number,
  formatter: Intl.DateTimeFormat
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = formatter.formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const rawHour = Number(map.hour ?? 0);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute),
    second: Number(map.second ?? 0),
  };
}

export type DstReviewStatus = 'CLEAR' | 'AMBIGUOUS' | 'NON_EXISTENT';

function formatOffsetMinutes(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

function probeLocalWallTime(
  localDateTime: string,
  timeZone: string
): {
  dstStatus: DstReviewStatus;
  matches: Array<{ utcMs: number; offsetMinutes: number }>;
  fallbackUtcMs: number | null;
  fallbackOffsetMinutes: number;
} {
  if (!localDateTime || !localDateTime.includes('T') || !timeZone) {
    return { dstStatus: 'CLEAR', matches: [], fallbackUtcMs: null, fallbackOffsetMinutes: 0 };
  }
  const match = localDateTime.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) {
    return { dstStatus: 'CLEAR', matches: [], fallbackUtcMs: null, fallbackOffsetMinutes: 0 };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return { dstStatus: 'CLEAR', matches: [], fallbackUtcMs: null, fallbackOffsetMinutes: 0 };
  }

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    return { dstStatus: 'CLEAR', matches: [], fallbackUtcMs: null, fallbackOffsetMinutes: 0 };
  }

  const naiveUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const sampleOffsetsMinutes = new Set<number>();
  let centerOffsetMinutes = 0;
  for (const deltaHours of [-36, -24, -12, 0, 12, 24, 36]) {
    const sampleUtcMs = naiveUtcMs + deltaHours * 3_600_000;
    const p = readWallClockParts(sampleUtcMs, formatter);
    const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const offMin = Math.round((asUtcMs - sampleUtcMs) / 60_000);
    if (deltaHours === 0) centerOffsetMinutes = offMin;
    sampleOffsetsMinutes.add(offMin);
  }

  const seenUtc = new Set<number>();
  const matches: Array<{ utcMs: number; offsetMinutes: number }> = [];
  for (const offsetMinutes of sampleOffsetsMinutes) {
    const candidateUtcMs = naiveUtcMs - offsetMinutes * 60_000;
    const p = readWallClockParts(candidateUtcMs, formatter);
    if (
      p.year === year &&
      p.month === month &&
      p.day === day &&
      p.hour === hour &&
      p.minute === minute &&
      p.second === second &&
      !seenUtc.has(candidateUtcMs)
    ) {
      seenUtc.add(candidateUtcMs);
      matches.push({ utcMs: candidateUtcMs, offsetMinutes });
    }
  }
  matches.sort((a, b) => a.utcMs - b.utcMs);

  const dstStatus: DstReviewStatus =
    matches.length === 0 ? 'NON_EXISTENT' : matches.length >= 2 ? 'AMBIGUOUS' : 'CLEAR';

  return {
    dstStatus,
    matches,
    fallbackUtcMs: naiveUtcMs - centerOffsetMinutes * 60_000,
    fallbackOffsetMinutes: centerOffsetMinutes,
  };
}

/** Real IANA timezone DST gap/overlap check using built-in Intl.DateTimeFormat (no extra deps).
 * Probes candidate UTC instants across surrounding offsets to classify local wall times as:
 * - 'NON_EXISTENT': 0 UTC instants map to the requested local wall time (spring-forward gap)
 * - 'AMBIGUOUS': 2+ distinct UTC instants map to the requested local wall time (fall-back overlap)
 * - 'CLEAR': exactly 1 UTC instant maps to the requested local wall time
 */
export function detectDstReviewLocal(localDateTime: string, timeZone: string): DstReviewStatus {
  return probeLocalWallTime(localDateTime, timeZone).dstStatus;
}

export function getAmbiguousOffsets(localDateTime: string, timeZone: string): string[] {
  const probe = probeLocalWallTime(localDateTime, timeZone);
  return probe.dstStatus === 'AMBIGUOUS'
    ? [...new Set(probe.matches.map((candidate) => formatOffsetMinutes(candidate.offsetMinutes)))]
    : [];
}

export function isValidHHmm(value: string): boolean {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isValidLocalDateTime(value: string): boolean {
  const match = value.match(/^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2}))?$/);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const hour = Number(match[4]), minute = Number(match[5]), second = Number(match[6] ?? 0);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day && date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute && date.getUTCSeconds() === second;
}

/** An overlap requires an offset that actually occurs at this wall time. */
export function isValidAmbiguousOffset(
  localDateTime: string,
  timeZone: string,
  offset: string | null | undefined
): boolean {
  const value = offset?.trim() ?? '';
  if (!/^[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) return false;
  const probe = probeLocalWallTime(localDateTime, timeZone);
  return probe.dstStatus === 'AMBIGUOUS' &&
    probe.matches.some((candidate) => formatOffsetMinutes(candidate.offsetMinutes) === value);
}

/** Resolves a local wall-clock timestamp in an IANA timezone to UTC ISO + real UTC offset + DST status.
 * Uses explicitOffset for AMBIGUOUS/NON_EXISTENT times when supplied; uses the real IANA offset for CLEAR times.
 */
export function resolveLocalToUtcIso(
  localDateTime: string,
  timeZone: string,
  explicitOffset?: string | null
): { utcIso: string; offset: string; dstStatus: DstReviewStatus } {
  if (typeof localDateTime !== 'string' || !isValidLocalDateTime(localDateTime)) {
    throw new RangeError('Invalid local date and time.');
  }
  const probe = probeLocalWallTime(localDateTime, timeZone);
  if (probe.fallbackUtcMs === null) throw new RangeError('Invalid timezone or local date and time.');
  const trimmedOffset = explicitOffset?.trim() || '';
  const hasSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(localDateTime);
  const normalizedLocal = hasSeconds ? localDateTime : `${localDateTime}:00`;

  if (probe.dstStatus === 'CLEAR' && probe.matches[0]) {
    const exact = probe.matches[0];
    return {
      utcIso: new Date(exact.utcMs).toISOString(),
      offset: formatOffsetMinutes(exact.offsetMinutes),
      dstStatus: 'CLEAR',
    };
  }

  if (trimmedOffset) {
    const parsed = new Date(`${normalizedLocal}${trimmedOffset}`);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        utcIso: parsed.toISOString(),
        offset: trimmedOffset,
        dstStatus: probe.dstStatus,
      };
    }
  }

  if (probe.matches[0]) {
    return {
      utcIso: new Date(probe.matches[0].utcMs).toISOString(),
      offset: formatOffsetMinutes(probe.matches[0].offsetMinutes),
      dstStatus: probe.dstStatus,
    };
  }

  const fallbackOffset = formatOffsetMinutes(probe.fallbackOffsetMinutes);
  const fallbackMs = probe.fallbackUtcMs;
  return {
    utcIso: new Date(fallbackMs).toISOString(),
    offset: fallbackOffset,
    dstStatus: probe.dstStatus,
  };
}

export const ROUTE_COLORS = [
  '#0F6B6E',
  '#C2590A',
  '#1D4ED8',
  '#7A3E65',
  '#4D7C0F',
  '#8F2D2D',
];

export function getRouteColor(index: number): string {
  return ROUTE_COLORS[index % ROUTE_COLORS.length] ?? '#0F6B6E';
}
