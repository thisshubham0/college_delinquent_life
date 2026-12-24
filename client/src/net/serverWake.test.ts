import { describe, expect, it } from 'vitest';
import { getWakeBackoffMs, isLikelyWakeError, isRetryableWakeStatus } from './serverWake.js';

describe('serverWake helpers', () => {
  it('computes exponential backoff capped at 20s', () => {
    expect(getWakeBackoffMs(0)).toBe(2000);
    expect(getWakeBackoffMs(1)).toBe(4000);
    expect(getWakeBackoffMs(2)).toBe(8000);
    expect(getWakeBackoffMs(3)).toBe(15000);
    expect(getWakeBackoffMs(4)).toBe(20000);
    expect(getWakeBackoffMs(9)).toBe(20000);
    expect(getWakeBackoffMs(-1)).toBe(2000);
  });

  it('flags Render cold-start HTTP statuses as retryable', () => {
    expect(isRetryableWakeStatus(502)).toBe(true);
    expect(isRetryableWakeStatus(503)).toBe(true);
    expect(isRetryableWakeStatus(504)).toBe(true);
    expect(isRetryableWakeStatus(429)).toBe(true);
    expect(isRetryableWakeStatus(401)).toBe(false);
    expect(isRetryableWakeStatus(404)).toBe(false);
  });

  it('detects wake/cold-start network errors cleanly', () => {
    expect(isLikelyWakeError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isLikelyWakeError(new Error('503 Service Unavailable'))).toBe(true);
    expect(isLikelyWakeError(new Error('Request timed out'))).toBe(true);
    expect(isLikelyWakeError(new Error('Room AB3K9Z is full'))).toBe(false);
  });
});
