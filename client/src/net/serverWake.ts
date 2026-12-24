import type { HealthResponse } from '@campus-life/shared';

export const WAKE_BACKOFF_SCHEDULE_MS = [2000, 4000, 8000, 15000, 20000] as const;
export const WAKE_MAX_AUTO_ATTEMPTS = 10;

export function getWakeBackoffMs(attempt: number): number {
  const idx = Math.max(0, Math.min(attempt, WAKE_BACKOFF_SCHEDULE_MS.length - 1));
  return WAKE_BACKOFF_SCHEDULE_MS[idx];
}

export function isRetryableWakeStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

export function isLikelyWakeError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /failed to fetch|networkerror|load failed|abort|timeout|timed out|502|503|504|bad gateway|service unavailable/i.test(
    msg
  );
}

export type HealthProbeResult =
  | { ok: true; data: HealthResponse }
  | { ok: false; retryable: boolean; reason: string };

export async function probeServerHealth(
  httpBaseUrl: string,
  timeoutMs = 4500
): Promise<HealthProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${httpBaseUrl}/health`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        retryable: isRetryableWakeStatus(res.status),
        reason: `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as HealthResponse;
    if (!data?.ok) {
      return { ok: false, retryable: true, reason: 'Server initializing' };
    }
    return { ok: true, data };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      retryable: true,
      reason: isAbort ? 'Request timed out (cold start)' : (err as Error)?.message || 'Network unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}
