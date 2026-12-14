const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 20;
const MAX_TRACKED_IPS = 10_000;

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const globalForRateLimit = globalThis as typeof globalThis & {
  __spongebinRateLimitStore?: Map<string, RateLimitEntry>;
};

const getStore = () => {
  if (!globalForRateLimit.__spongebinRateLimitStore) {
    globalForRateLimit.__spongebinRateLimitStore = new Map();
  }
  return globalForRateLimit.__spongebinRateLimitStore;
};

export class RateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(
      `Rate limit exceeded. Try again in ${retryAfterSeconds} second${retryAfterSeconds === 1 ? "" : "s"}.`,
    );
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const getClientIpFromHeaders = (headerList: Pick<Headers, "get">) =>
  [
    headerList.get("x-vercel-forwarded-for"),
    headerList.get("x-real-ip"),
    headerList.get("x-forwarded-for"),
  ]
    .map((raw) => raw?.split(",")[0]?.trim())
    .find((ip): ip is string => Boolean(ip))
    ?.slice(0, 64) ?? "unknown";

const checkMemoryRateLimit = (
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now(),
) => {
  const store = getStore();

  for (const [entryKey, entry] of store) {
    if (entry.resetAt <= now) {
      store.delete(entryKey);
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    if (store.size >= MAX_TRACKED_IPS) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) store.delete(oldestKey);
    }
    store.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  if (existing.count >= maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000),
    );
    throw new RateLimitError(retryAfterSeconds);
  }

  store.set(key, { count: existing.count + 1, resetAt: existing.resetAt });
};

const setUpstashExpiry = async (
  url: string,
  token: string,
  key: string,
  windowMs: number,
) => {
  await fetch(`${url}/pexpire/${encodeURIComponent(key)}/${windowMs}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(1500),
  });
  return windowMs;
};

const checkUpstashRateLimit = async (
  key: string,
  maxRequests: number,
  windowMs: number,
): Promise<boolean> => {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return false;

  try {
    const res = await fetch(`${url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["PTTL", key],
      ]),
      signal: AbortSignal.timeout(1500),
    });

    if (!res.ok) return false;
    const results = (await res.json()) as Array<{ result?: number }>;
    const count = results[0]?.result;
    const rawPttl = results[1]?.result ?? -1;

    if (typeof count !== "number") return false;

    const pttl =
      rawPttl < 0 ? await setUpstashExpiry(url, token, key, windowMs) : rawPttl;

    if (count > maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil(pttl / 1000));
      throw new RateLimitError(retryAfterSeconds);
    }

    return true;
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    return false;
  }
};

export const enforcePasteRateLimit = async (
  ip: string,
  options?: { maxRequests?: number; windowMs?: number },
) => {
  const maxRequests = options?.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const windowMs = options?.windowMs ?? DEFAULT_WINDOW_MS;
  const key = `paste:create:${ip || "unknown"}`;

  const handledByUpstash = await checkUpstashRateLimit(
    key,
    maxRequests,
    windowMs,
  );
  if (handledByUpstash) return;

  checkMemoryRateLimit(key, maxRequests, windowMs);
};

export const resetInMemoryRateLimitStore = () => {
  getStore().clear();
};
