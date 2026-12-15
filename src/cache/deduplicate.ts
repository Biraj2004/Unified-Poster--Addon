const inflightRenders = new Map<string, Promise<unknown>>();

export async function coalesceInflight<T>(
  key: string,
  task: () => Promise<T>,
): Promise<{ readonly value: T; readonly coalesced: boolean }> {
  const existing = inflightRenders.get(key) as Promise<T> | undefined;
  if (existing) {
    const value = await existing;
    return { value, coalesced: true };
  }

  const promise = task();
  inflightRenders.set(key, promise);
  try {
    const value = await promise;
    return { value, coalesced: false };
  } finally {
    inflightRenders.delete(key);
  }
}

export interface RenderLeaseHandle {
  readonly acquired: boolean;
  readonly release: () => Promise<void>;
}

const LEASE_TTL_MS = 15_000;

/**
 * Best-effort bounded cross-PoP render lease using R2 conditional put.
 * Never blocks indefinitely: expired leases (>15s) are safely broken, and
 * storage unavailability fails open cleanly.
 */
export async function tryAcquireRenderLease(
  bucket: R2Bucket | undefined,
  cacheKey: string,
): Promise<RenderLeaseHandle> {
  if (!bucket) {
    return { acquired: true, release: async () => undefined };
  }
  const leaseKey = `leases/${cacheKey}.lock`;
  const now = Date.now();
  const payload = JSON.stringify({ expiresAt: now + LEASE_TTL_MS });

  try {
    const putRes = await bucket.put(leaseKey, payload, {
      onlyIf: { etagDoesNotMatch: "*" },
    });
    if (putRes !== null) {
      return {
        acquired: true,
        release: async () => {
          await bucket.delete(leaseKey).catch(() => undefined);
        },
      };
    }

    // Check if existing lease expired (crashed worker recovery).
    const existing = await bucket.get(leaseKey);
    if (existing) {
      const text = await existing.text().catch(() => "");
      const parsed = text ? (JSON.parse(text) as { expiresAt?: number }) : undefined;
      if (!parsed?.expiresAt || parsed.expiresAt < now) {
        await bucket.put(leaseKey, payload);
        return {
          acquired: true,
          release: async () => {
            await bucket.delete(leaseKey).catch(() => undefined);
          },
        };
      }
      return { acquired: false, release: async () => undefined };
    }
  } catch {
    // Fail open if R2 conditional lock errors so foreground requests do not stall.
  }

  return { acquired: true, release: async () => undefined };
}
