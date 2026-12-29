import { generateIdempotencyKey } from './format';

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`).join(',')}}`;
}

export interface IdempotencyAttemptTracker {
  getKey: (prefix: string, payload: unknown) => string;
  reset: () => void;
}

/** Tracks one stable Idempotency-Key per logical submission attempt:
 * - Same payload retry => exact same key
 * - Changed payload => fresh key
 * - reset() after success => next submission gets a fresh key
 */
export function createIdempotencyTracker(): IdempotencyAttemptTracker {
  let currentKey: string | null = null;
  let currentSignature: string | null = null;

  return {
    getKey(prefix: string, payload: unknown): string {
      const signature = `${prefix}:${stableSerialize(payload)}`;
      if (currentKey && currentSignature === signature) {
        return currentKey;
      }
      currentKey = generateIdempotencyKey(prefix);
      currentSignature = signature;
      return currentKey;
    },
    reset(): void {
      currentKey = null;
      currentSignature = null;
    },
  };
}
