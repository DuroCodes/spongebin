import { beforeEach, describe, expect, test } from "bun:test";
import {
  RateLimitError,
  enforcePasteRateLimit,
  getClientIpFromHeaders,
  resetInMemoryRateLimitStore,
} from "../src/lib/rate-limit";

describe("getClientIpFromHeaders", () => {
  test("prefers x-vercel-forwarded-for, then x-real-ip, then x-forwarded-for", () => {
    const h1 = new Headers({
      "x-vercel-forwarded-for": "198.51.100.1, 10.0.0.1",
      "x-real-ip": "203.0.113.2",
      "x-forwarded-for": "203.0.113.3",
    });
    expect(getClientIpFromHeaders(h1)).toBe("198.51.100.1");

    const h2 = new Headers({
      "x-real-ip": "203.0.113.2",
      "x-forwarded-for": "203.0.113.3",
    });
    expect(getClientIpFromHeaders(h2)).toBe("203.0.113.2");

    const h3 = new Headers({
      "x-forwarded-for": "203.0.113.3, 10.0.0.1",
    });
    expect(getClientIpFromHeaders(h3)).toBe("203.0.113.3");

    expect(getClientIpFromHeaders(new Headers())).toBe("unknown");
  });
});

describe("enforcePasteRateLimit", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
  });

  test("allows requests up to the limit and blocks subsequent ones", async () => {
    for (let i = 0; i < 3; i++) {
      await enforcePasteRateLimit("192.0.2.10", {
        maxRequests: 3,
        windowMs: 60_000,
      });
    }

    expect(
      enforcePasteRateLimit("192.0.2.10", {
        maxRequests: 3,
        windowMs: 60000,
      }),
    ).rejects.toThrow(RateLimitError);

    // independent ips are allowed
    await enforcePasteRateLimit("192.0.2.11", {
      maxRequests: 3,
      windowMs: 60_000,
    });
  });
});
