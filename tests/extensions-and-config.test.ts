import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, test } from "bun:test";
import { validateHttpBaseUrl, validateRedirectUrl } from "../shared/src/paste";
import {
  assertSafeUninstallDir,
  rawBase,
  validateRef,
  validateRepo,
} from "../extension/zed/src/cli";
import nextConfig from "../next.config";

describe("VS Code extension security hardening", () => {
  test("spongebin.baseUrl has application scope in package.json", () => {
    const pkgPath = path.resolve(
      import.meta.dir,
      "../extension/vscode/package.json",
    );
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      contributes: {
        configuration: {
          properties: Record<string, { scope?: string }>;
        };
      };
    };

    expect(
      pkg.contributes.configuration.properties["spongebin.baseUrl"]?.scope,
    ).toBe("application");
  });

  test("validateHttpBaseUrl allows http/https and rejects unsafe schemes", () => {
    expect(validateHttpBaseUrl("https://spongebin.dev/")).toBe(
      "https://spongebin.dev",
    );
    expect(validateHttpBaseUrl("http://localhost:3000/")).toBe(
      "http://localhost:3000",
    );
    expect(() => validateHttpBaseUrl("file:///etc/passwd")).toThrow();
    expect(() => validateHttpBaseUrl("javascript:alert(1)")).toThrow();
    expect(() => validateHttpBaseUrl("vscode://evil")).toThrow();
  });

  test("validateRedirectUrl enforces http/https and matching origin", () => {
    expect(
      validateRedirectUrl(
        "https://spongebin.dev/abc123",
        "https://spongebin.dev",
      ),
    ).toBe("https://spongebin.dev/abc123");

    expect(() =>
      validateRedirectUrl("file:///etc/passwd", "https://spongebin.dev"),
    ).toThrow("Invalid redirect URL returned by server");

    expect(() =>
      validateRedirectUrl("vscode://file/tmp/evil", "https://spongebin.dev"),
    ).toThrow("Invalid redirect URL returned by server");

    expect(() =>
      validateRedirectUrl("smb://attacker/share", "https://spongebin.dev"),
    ).toThrow("Invalid redirect URL returned by server");

    expect(() =>
      validateRedirectUrl("https://evil.example/abc", "https://spongebin.dev"),
    ).toThrow("Invalid redirect URL returned by server");
  });
});

describe("Zed CLI installer hardening", () => {
  test("validateRepo enforces owner/repo format without traversal", () => {
    expect(validateRepo("DuroCodes/spongebin")).toBe("DuroCodes/spongebin");
    expect(validateRepo("my-org/my_repo.1")).toBe("my-org/my_repo.1");
    expect(() => validateRepo("../evil")).toThrow();
    expect(() => validateRepo("foo/..")).toThrow();
    expect(() => validateRepo("invalid")).toThrow();
    expect(() => validateRepo("a/b/c")).toThrow();
    expect(() => validateRepo("https://evil.com/repo")).toThrow();
  });

  test("validateRef rejects traversal and defaults to main", () => {
    expect(validateRef("main")).toBe("main");
    expect(() => validateRef("../main")).toThrow();
    expect(() => validateRef("/main")).toThrow();
    expect(() => validateRef("main/")).toThrow();
    expect(() => validateRef("main?foo=bar")).toThrow();

    const prevRef = process.env.SPONGEBIN_REF;
    const prevRepo = process.env.SPONGEBIN_REPO;
    delete process.env.SPONGEBIN_REF;
    delete process.env.SPONGEBIN_REPO;
    try {
      expect(rawBase()).toBe(
        "https://raw.githubusercontent.com/DuroCodes/spongebin/main",
      );
    } finally {
      if (prevRef !== undefined) process.env.SPONGEBIN_REF = prevRef;
      if (prevRepo !== undefined) process.env.SPONGEBIN_REPO = prevRepo;
    }
  });

  test("assertSafeUninstallDir refuses $HOME, /, and non-spongebin directories", () => {
    const fakeHome = "/Users/alice";
    expect(() => assertSafeUninstallDir(fakeHome, fakeHome)).toThrow();
    expect(() => assertSafeUninstallDir(`${fakeHome}/`, fakeHome)).toThrow();
    expect(() => assertSafeUninstallDir("/", fakeHome)).toThrow();
    expect(() =>
      assertSafeUninstallDir("/Users/alice/projects", fakeHome),
    ).toThrow();
    expect(() =>
      assertSafeUninstallDir("/Users/spongebin", "/Users/spongebin"),
    ).toThrow();

    expect(
      assertSafeUninstallDir("/Users/alice/.local/share/spongebin", fakeHome),
    ).toBe("/Users/alice/.local/share/spongebin");
  });
});

describe("Next.js security headers and Monaco config", () => {
  test("next.config.ts sets required HTTP security headers", async () => {
    const headerRules = await nextConfig.headers?.();
    expect(headerRules).toBeDefined();
    const headers = headerRules?.[0]?.headers ?? [];
    const headerMap = new Map(headers.map((h) => [h.key, h.value]));

    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("Referrer-Policy")).toBe("no-referrer");
    expect(headerMap.get("Content-Security-Policy")).toBe(
      "frame-ancestors 'none'",
    );
  });

  test("MonacoEditor disables JSON remote schema fetching and guards theme lookup", () => {
    const monacoPath = path.resolve(
      import.meta.dir,
      "../src/components/monaco-editor.tsx",
    );
    const source = fs.readFileSync(monacoPath, "utf8");

    expect(source).toContain("enableSchemaRequest: false");
    expect(source).not.toContain("enableSchemaRequest: true");
    expect(source).toContain("Object.hasOwn(THEME_MAP, theme)");
  });
});
