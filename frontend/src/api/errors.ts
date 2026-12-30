import type { ApiErrorBody, ApiErrorDetail, ApiErrorEnvelope } from './types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId: string;
  public readonly details: ApiErrorDetail[];

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code;
    this.requestId = body.request_id;
    this.details = body.details ?? [];
  }
}

export function isApiErrorEnvelope(payload: unknown): payload is ApiErrorEnvelope {
  if (!payload || typeof payload !== 'object') return false;
  const err = (payload as Record<string, unknown>).error;
  if (!err || typeof err !== 'object') return false;
  const body = err as Record<string, unknown>;
  return typeof body.code === 'string' && typeof body.message === 'string';
}

export function parseApiError(status: number, payload: unknown, fallbackMessage?: string): ApiError {
  if (isApiErrorEnvelope(payload)) {
    return new ApiError(status, payload.error);
  }
  const code =
    status === 401
      ? 'UNAUTHORIZED'
      : status === 403
        ? 'FORBIDDEN'
        : status === 404
          ? 'NOT_FOUND'
          : status === 409
            ? 'CONFLICT'
            : status === 422
              ? 'VALIDATION_ERROR'
              : 'INTERNAL_ERROR';
  return new ApiError(status, {
    code,
    message: fallbackMessage || `Request failed with HTTP ${status}.`,
    request_id: `req-${Date.now().toString(36)}`,
    details: [],
  });
}

export function createMockError(
  status: number,
  code: string,
  message: string,
  details: ApiErrorDetail[] = []
): ApiError {
  return new ApiError(status, {
    code,
    message,
    request_id: `mock-${Math.random().toString(36).slice(2, 10)}`,
    details,
  });
}
