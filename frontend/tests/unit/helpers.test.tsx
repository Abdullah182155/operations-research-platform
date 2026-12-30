import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BidiText, NumericCell } from '../../src/components/BidiText';
import {
  detectDstReviewLocal,
  formatDistanceM,
  formatDurationSeconds,
  isValidLatLon,
  resolveLocalToUtcIso,
} from '../../src/utils/format';
import { parseApiError, ApiError } from '../../src/api/errors';

describe('BidiText and NumericCell', () => {
  it('wraps identifiers and numbers inside <bdi dir="ltr">', () => {
    render(
      <div>
        <BidiText mono>ORD-1001</BidiText>
        <NumericCell>42.5 kg</NumericCell>
      </div>
    );
    const idEl = screen.getByText('ORD-1001');
    const numEl = screen.getByText('42.5 kg');
    expect(idEl.tagName.toLowerCase()).toBe('bdi');
    expect(idEl).toHaveAttribute('dir', 'ltr');
    expect(numEl.tagName.toLowerCase()).toBe('bdi');
    expect(numEl).toHaveAttribute('dir', 'ltr');
  });
});

describe('formatters and DST helpers', () => {
  it('validates finite WGS84 coordinates', () => {
    expect(isValidLatLon(30.0444, 31.2357)).toBe(true);
    expect(isValidLatLon(91, 31)).toBe(false);
    expect(isValidLatLon(30, Number.NaN)).toBe(false);
  });

  it('detects clear, non-existent, and ambiguous DST local times via real IANA tzdata', () => {
    // Africa/Cairo (2026: spring forward 2026-04-24 00:00->01:00, fall back 2026-10-29 23:00 repeated)
    expect(detectDstReviewLocal('2026-12-29T10:00', 'Africa/Cairo')).toBe('CLEAR');
    expect(detectDstReviewLocal('2026-04-24T00:30', 'Africa/Cairo')).toBe('NON_EXISTENT');
    expect(detectDstReviewLocal('2026-10-29T23:30', 'Africa/Cairo')).toBe('AMBIGUOUS');

    // America/New_York (2026: spring forward 2026-03-08 02:00->03:00, fall back 2026-11-01 01:00 repeated)
    expect(detectDstReviewLocal('2026-07-15T14:00', 'America/New_York')).toBe('CLEAR');
    expect(detectDstReviewLocal('2026-03-08T02:30', 'America/New_York')).toBe('NON_EXISTENT');
    expect(detectDstReviewLocal('2026-11-01T01:30', 'America/New_York')).toBe('AMBIGUOUS');

    // Ensure non-Cairo date on 2026-10-29T23:30 is NOT falsely flagged globally
    expect(detectDstReviewLocal('2026-10-29T23:30', 'America/New_York')).toBe('CLEAR');
    expect(detectDstReviewLocal('2026-10-29T23:30', 'UTC')).toBe('CLEAR');

    // Europe/London (2026: spring forward 2026-03-29 01:00->02:00, fall back 2026-10-25 01:00 repeated)
    expect(detectDstReviewLocal('2026-03-29T01:30', 'Europe/London')).toBe('NON_EXISTENT');
    expect(detectDstReviewLocal('2026-10-25T01:30', 'Europe/London')).toBe('AMBIGUOUS');
  });

  it('resolves local wall times to real IANA UTC instants and offsets across seasons', () => {
    expect(resolveLocalToUtcIso('2026-12-29T10:00', 'Africa/Cairo')).toEqual({
      utcIso: '2026-12-29T08:00:00.000Z',
      offset: '+02:00',
      dstStatus: 'CLEAR',
    });
    expect(resolveLocalToUtcIso('2026-07-15T10:00', 'Africa/Cairo')).toEqual({
      utcIso: '2026-07-15T07:00:00.000Z',
      offset: '+03:00',
      dstStatus: 'CLEAR',
    });
    expect(resolveLocalToUtcIso('2026-07-15T10:00', 'America/New_York')).toEqual({
      utcIso: '2026-07-15T14:00:00.000Z',
      offset: '-04:00',
      dstStatus: 'CLEAR',
    });
    expect(resolveLocalToUtcIso('2026-12-29T10:00', 'America/New_York')).toEqual({
      utcIso: '2026-12-29T15:00:00.000Z',
      offset: '-05:00',
      dstStatus: 'CLEAR',
    });
    expect(resolveLocalToUtcIso('2026-10-29T23:30', 'Africa/Cairo', '+03:00')).toEqual({
      utcIso: '2026-10-29T20:30:00.000Z',
      offset: '+03:00',
      dstStatus: 'AMBIGUOUS',
    });
    expect(resolveLocalToUtcIso('2026-10-29T23:30', 'Africa/Cairo', '+02:00')).toEqual({
      utcIso: '2026-10-29T21:30:00.000Z',
      offset: '+02:00',
      dstStatus: 'AMBIGUOUS',
    });
  });

  it('formats canonical distance and durations cleanly', () => {
    expect(formatDistanceM(850)).toBe('850 m');
    expect(formatDistanceM(14250)).toContain('14.25 km');
    expect(formatDurationSeconds(3660)).toBe('1h 01m');
  });
});

describe('structured error envelope parser', () => {
  it('parses Task A standard error envelope verbatim', () => {
    const err = parseApiError(422, {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid unit',
        request_id: 'req-abc',
        details: [
          {
            path: 'orders[3].weight',
            source: 'sheet:Orders,row:4,column:F',
            code: 'UNKNOWN_UNIT',
            message: 'Unit must be confirmed.',
          },
        ],
      },
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.requestId).toBe('req-abc');
    expect(err.details[0]?.source).toBe('sheet:Orders,row:4,column:F');
  });
});
