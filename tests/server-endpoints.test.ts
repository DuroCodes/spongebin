import { beforeEach, describe, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import { resetInMemoryRateLimitStore } from "../src/lib/rate-limit";

const mockDbRows = new Map<
  string,
  {
    id: string;
    content: unknown;
    language: string;
    theme: string;
    tabs: unknown;
  }
>();
let nextIdCounter = 1;

mock.module("~/db/drizzle", () => ({
  db: {
    insert: () => ({
      values: (val: {
        content: string;
        language: string;
        theme: string;
        tabs: unknown;
      }) => ({
        returning: async () => {
          const id = `testPaste${nextIdCounter++}`;
          mockDbRows.set(id, { id, ...val });
          return [{ id }];
        },
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            const first = mockDbRows.get("__lookup__");
            return first ? [first] : [];
          },
        }),
      }),
    }),
  },
}));

const { addPaste } = await import("../src/actions/paste");
const { GET, POST } = await import("../src/app/api/paste/route");
const { generateMetadata } = await import("../src/app/[id]/page");
const { SITE_URL } = await import("../src/constants/site");

describe("Server Action addPaste", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    mockDbRows.clear();
  });

  test("validates runtime inputs and rejects invalid theme/content", async () => {
    await expect(
      addPaste({
        tabs: [
          {
            id: "1",
            filename: "a.ts",
            language: "typescript",
            content: "const x = 1;",
          },
        ],
        theme: "toString",
      }),
    ).rejects.toThrow("Invalid theme");

    await expect(
      addPaste({
        tabs: [
          {
            id: "1",
            filename: "a.ts",
            language: "typescript",
            content: 123,
          },
        ],
        theme: "catppuccin-mocha",
      } as unknown as Parameters<typeof addPaste>[0]),
    ).rejects.toThrow();

    const created = await addPaste({
      tabs: [
        {
          id: "1",
          filename: "a.ts",
          language: "typescript",
          content: "const x = 1;",
        },
      ],
      theme: "catppuccin-mocha",
    });

    expect(created.id).toStartWith("testPaste");
  });
});

describe("POST /api/paste", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    mockDbRows.clear();
  });

  test("returns SITE_URL origin instead of spoofed Host/X-Forwarded-Host", async () => {
    const req = new NextRequest("https://evil.attacker.example/api/paste", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.55",
        host: "evil.attacker.example",
        "x-forwarded-host": "evil.attacker.example",
      },
      body: JSON.stringify({
        content: "console.log('hi');",
        language: "javascript",
        theme: "catppuccin-mocha",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      success: boolean;
      id: string;
      url: string;
    };
    expect(json.success).toBe(true);
    expect(json.url).toBe(`${SITE_URL}/${json.id}`);
  });

  test("rejects prototype-chain theme, non-string content, and oversized payloads", async () => {
    const protoReq = new NextRequest("https://spongebin.dev/api/paste", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.56",
      },
      body: JSON.stringify({ content: "hi", theme: "constructor" }),
    });
    expect((await POST(protoReq)).status).toBe(400);

    const nonStringReq = new NextRequest("https://spongebin.dev/api/paste", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.56",
      },
      body: JSON.stringify({ content: { malicious: 1 } }),
    });
    expect((await POST(nonStringReq)).status).toBe(400);

    const hugeReq = new NextRequest("https://spongebin.dev/api/paste", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.56",
      },
      body: JSON.stringify({ content: "a".repeat(1.6 * 1024 * 1024) }),
    });
    expect((await POST(hugeReq)).status).toBe(413);
  });

  test("enforces rate limiting and returns 429 with Retry-After", async () => {
    for (let i = 0; i < 20; i++) {
      const req = new NextRequest("https://spongebin.dev/api/paste", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.99",
        },
        body: JSON.stringify({ content: `paste ${i}` }),
      });
      const res = await POST(req);
      expect(res.status).toBe(201);
    }

    const blockedReq = new NextRequest("https://spongebin.dev/api/paste", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.99",
      },
      body: JSON.stringify({ content: "blocked" }),
    });
    const blockedRes = await POST(blockedReq);
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get("Retry-After")).toBeTruthy();
  });
});

describe("GET /api/paste", () => {
  beforeEach(() => {
    mockDbRows.clear();
  });

  test("returns 400 for missing id and 404 when paste does not exist", async () => {
    const missingIdRes = await GET(
      new NextRequest("https://spongebin.dev/api/paste"),
    );
    expect(missingIdRes.status).toBe(400);

    const notFoundRes = await GET(
      new NextRequest("https://spongebin.dev/api/paste?id=doesnotexist"),
    );
    expect(notFoundRes.status).toBe(404);
  });
});

describe("PastePage generateMetadata", () => {
  test("sets robots noindex/nofollow and handles non-string legacy content safely", async () => {
    mockDbRows.set("__lookup__", {
      id: "legacy123",
      content: { unexpected: "object" },
      language: "text",
      theme: "toString",
      tabs: [{ id: 123, filename: 456, content: { bad: true } }],
    });

    const meta = await generateMetadata({
      params: Promise.resolve({ id: "legacy123" }),
    });

    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.title).toBe("spongebin • legacy123");
  });
});
