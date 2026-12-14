import { describe, expect, test } from "bun:test";
import {
  MAX_FILENAME_LENGTH,
  MAX_TABS,
  MAX_TOTAL_CONTENT_BYTES,
  PasteValidationError,
  parseApiPastePayload,
  parseStoredPaste,
  validatePasteInput,
} from "../src/lib/paste-validation";
import { normalizeTabs } from "../src/utils/paste-tabs";

describe("validatePasteInput", () => {
  test("accepts valid single-tab and multi-tab inputs", () => {
    const result = validatePasteInput({
      tabs: [
        {
          id: "tab-1",
          filename: "index.ts",
          language: "typescript",
          content: "console.log('hello');",
        },
        {
          id: "tab-2",
          filename: "notes.md",
          language: "markdown",
          content: "",
        },
      ],
      theme: "catppuccin-mocha",
    });

    expect(result.theme).toBe("catppuccin-mocha");
    expect(result.tabs).toHaveLength(2);
    expect(result.tabs[0]?.filename).toBe("index.ts");
  });

  test("falls back empty filename string to default filename", () => {
    const result = validatePasteInput({
      tabs: [
        {
          id: "tab-1",
          filename: "   ",
          language: "python",
          content: "print(1)",
        },
      ],
      theme: "catppuccin-mocha",
    });

    expect(result.tabs[0]?.filename).toBe("file1.py");
  });

  test("rejects prototype-chain and invalid themes", () => {
    for (const theme of [
      "toString",
      "constructor",
      "__proto__",
      "valueOf",
      "nonexistent-theme",
    ]) {
      expect(() =>
        validatePasteInput({
          tabs: [
            {
              id: "tab-1",
              filename: "a.txt",
              language: "text",
              content: "hello",
            },
          ],
          theme,
        }),
      ).toThrow(PasteValidationError);
    }
  });

  test("rejects invalid languages", () => {
    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: "a.txt",
            language: "toString",
            content: "hello",
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);
  });

  test("rejects non-string tab fields", () => {
    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: "a.txt",
            language: "text",
            content: { nested: "object" },
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: 123,
            filename: "a.txt",
            language: "text",
            content: "hello",
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: 42,
            language: "text",
            content: "hello",
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);
  });

  test("enforces max tabs, max filename length, and max total content bytes", () => {
    const tooManyTabs = Array.from({ length: MAX_TABS + 1 }, (_, i) => ({
      id: `tab-${i}`,
      filename: `file${i}.txt`,
      language: "text",
      content: "x",
    }));

    expect(() =>
      validatePasteInput({
        tabs: tooManyTabs,
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: "a".repeat(MAX_FILENAME_LENGTH + 1),
            language: "text",
            content: "x",
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: "big.txt",
            language: "text",
            content: "a".repeat(MAX_TOTAL_CONTENT_BYTES + 1),
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: "utf8.txt",
            language: "text",
            content: "あ".repeat(400_000),
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);
  });

  test("rejects empty tabs array or all-empty tab content", () => {
    expect(() =>
      validatePasteInput({
        tabs: [],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      validatePasteInput({
        tabs: [
          {
            id: "tab-1",
            filename: "empty.txt",
            language: "text",
            content: "",
          },
        ],
        theme: "catppuccin-mocha",
      }),
    ).toThrow(PasteValidationError);
  });
});

describe("parseApiPastePayload", () => {
  test("parses single-content API payload with defaults", () => {
    const parsed = parseApiPastePayload({
      content: "const x = 1;",
      language: "typescript",
    });

    expect(parsed.theme).toBe("catppuccin-mocha");
    expect(parsed.tabs).toHaveLength(1);
    expect(parsed.tabs[0]?.language).toBe("typescript");
    expect(parsed.tabs[0]?.content).toBe("const x = 1;");
  });

  test("rejects non-string content in single-file or tabs mode", () => {
    expect(() => parseApiPastePayload({ content: 12345 })).toThrow(
      PasteValidationError,
    );
    expect(() => parseApiPastePayload({ content: { bad: true } })).toThrow(
      PasteValidationError,
    );
    expect(() =>
      parseApiPastePayload({
        tabs: [{ filename: "a.ts", content: 999 }],
      }),
    ).toThrow(PasteValidationError);
    expect(() =>
      parseApiPastePayload({
        tabs: [{ filename: { bad: true }, content: "ok" }],
      }),
    ).toThrow(PasteValidationError);
    expect(() =>
      parseApiPastePayload({
        tabs: [{ id: 42, filename: "a.ts", content: "ok" }],
      }),
    ).toThrow(PasteValidationError);
  });

  test("rejects prototype-chain theme in API payload", () => {
    expect(() =>
      parseApiPastePayload({
        content: "hello",
        theme: "toString",
      }),
    ).toThrow(PasteValidationError);

    expect(() =>
      parseApiPastePayload({
        content: "hello",
        theme: "constructor",
      }),
    ).toThrow(PasteValidationError);
  });

  test("rejects non-object bodies", () => {
    expect(() => parseApiPastePayload(null)).toThrow(PasteValidationError);
    expect(() => parseApiPastePayload(["bad"])).toThrow(PasteValidationError);
    expect(() => parseApiPastePayload("bad")).toThrow(PasteValidationError);
  });
});

describe("normalizeTabs", () => {
  test("safely handles non-string fields without throwing", () => {
    const normalized = normalizeTabs([
      {
        id: 123,
        filename: { bad: true },
        language: 456,
        content: { bad: "object" },
      },
      null,
      "not-an-object",
      {
        id: "valid-id",
        filename: " app.ts ",
        language: "typescript",
        content: "const a = 1;",
      },
    ]);

    expect(normalized).toHaveLength(2);
    expect(typeof normalized[0]?.id).toBe("string");
    expect(normalized[0]?.filename).toBe("file1.ts");
    expect(normalized[0]?.content).toBe("");
    expect(normalized[1]).toEqual({
      id: "valid-id",
      filename: "app.ts",
      language: "typescript",
      content: "const a = 1;",
    });
  });
});

describe("parseStoredPaste", () => {
  test("safely normalizes legacy or malformed DB rows with Zod fallbacks", () => {
    const result = parseStoredPaste({
      id: "abc123",
      content: { unexpected: true },
      language: "not-a-lang",
      theme: "toString",
      tabs: [],
    });

    expect(result.id).toBe("abc123");
    expect(result.theme).toBe("catppuccin-mocha");
    expect(result.tabs).toHaveLength(1);
    expect(result.tabs[0]?.language).toBe("text");
    expect(result.tabs[0]?.content).toBe("");
    expect(result.totalTabs).toBe(1);
    expect(result.totalLines).toBe(1);
  });
});
