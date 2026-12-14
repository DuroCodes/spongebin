import {
  DEFAULT_THEME,
  LANGUAGES_SET,
  LANGUAGE_EXTENSIONS,
  inferLanguage,
  type LanguageName,
} from "@spongebin/shared";
import { z } from "zod";
import {
  createEmptyTab,
  normalizeTabs,
  type PasteTab,
} from "~/utils/paste-tabs";
import { THEME_MAP } from "~/utils/themes";

export const MAX_TABS = 50;
export const MAX_FILENAME_LENGTH = 255;
export const MAX_TAB_ID_LENGTH = 128;
export const MAX_TOTAL_CONTENT_BYTES = 1024 * 1024; // 1 MiB
export const MAX_API_REQUEST_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MiB
export const PASTE_ID_MAX_LENGTH = 64;

export class PasteValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PasteValidationError";
  }
}

const textEncoder = new TextEncoder();

export const isValidTheme = (value: string) => Object.hasOwn(THEME_MAP, value);

export const isValidLanguage = (value: string): value is LanguageName =>
  LANGUAGES_SET.has(value);

export const pasteIdSchema = z.string().min(1).max(PASTE_ID_MAX_LENGTH);

const themeSchema = z
  .string({ error: "Theme must be a string" })
  .refine((value) => isValidTheme(value), {
    message: "Invalid theme",
  });

const languageSchema = z
  .string({ error: "Language must be a string" })
  .refine((value) => isValidLanguage(value), {
    message: "Invalid language",
  });

const filenameSchema = z
  .string({ error: "Filename must be a string" })
  .max(
    MAX_FILENAME_LENGTH,
    `Filename must be at most ${MAX_FILENAME_LENGTH} characters`,
  );

const pasteTabSchema = z.object({
  id: z
    .string({ error: "Tab id must be a string" })
    .trim()
    .min(1, "Tab id is required")
    .max(
      MAX_TAB_ID_LENGTH,
      `Tab id must be at most ${MAX_TAB_ID_LENGTH} characters`,
    ),
  filename: filenameSchema,
  language: languageSchema,
  content: z.string({ error: "Content must be a string" }),
});

export const pasteInputSchema = z
  .object({
    tabs: z
      .array(pasteTabSchema, { error: "Tabs must be an array" })
      .min(1, "At least one file is required")
      .max(MAX_TABS, `Maximum of ${MAX_TABS} tabs allowed`),
    theme: themeSchema,
  })
  .superRefine((data, ctx) => {
    if (!data.tabs.some((tab) => tab.content.length > 0)) {
      ctx.addIssue({
        code: "custom",
        message: "At least one file must have content",
        path: ["tabs"],
      });
      return;
    }

    const totalBytes = data.tabs.reduce(
      (sum, tab) => sum + textEncoder.encode(tab.content).byteLength,
      0,
    );

    if (totalBytes > MAX_TOTAL_CONTENT_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: "Total paste content exceeds the 1 MB limit",
        path: ["tabs"],
      });
    }
  });

const apiThemeSchema = z
  .string({ error: "Theme must be a string" })
  .optional()
  .transform((value) => (!value ? DEFAULT_THEME : value))
  .pipe(themeSchema);

const resolveApiLanguage = (
  rawLanguage: string | undefined,
  filename: string,
  ctx: z.RefinementCtx,
): LanguageName | typeof z.NEVER => {
  const candidate = rawLanguage
    ? rawLanguage
    : filename
      ? (inferLanguage(filename) ?? "text")
      : "text";

  if (!isValidLanguage(candidate)) {
    ctx.addIssue({
      code: "custom",
      message: `Invalid language: ${candidate}`,
      path: ["language"],
    });
    return z.NEVER;
  }

  return candidate;
};

const apiTabSchema = z
  .object({
    id: z
      .string({ error: "Tab id must be a string" })
      .optional()
      .transform((value) => value?.trim() || crypto.randomUUID()),
    filename: filenameSchema
      .optional()
      .transform((value) => value?.trim() ?? ""),
    language: z.string({ error: "Language must be a string" }).optional(),
    content: z.string({ error: "Tab content must be a string" }),
  })
  .transform((tab, ctx) => {
    const language = resolveApiLanguage(tab.language, tab.filename, ctx);
    if (language === z.NEVER) return z.NEVER;

    return {
      id: tab.id,
      filename: tab.filename,
      language,
      content: tab.content,
    };
  });

const apiPayloadSchema = z
  .object({
    theme: apiThemeSchema,
    tabs: z
      .array(apiTabSchema, { error: "tabs must be an array" })
      .max(MAX_TABS, `Maximum of ${MAX_TABS} tabs allowed`)
      .optional(),
    content: z.string({ error: "content must be a string" }).optional(),
    filename: filenameSchema.optional(),
    language: z.string({ error: "language must be a string" }).optional(),
  })
  .transform((body, ctx) => {
    if (body.tabs && body.tabs.length > 0) {
      return { tabs: body.tabs, theme: body.theme };
    }

    if (!body.content) {
      ctx.addIssue({
        code: "custom",
        message: "At least one file is required",
        path: ["content"],
      });
      return z.NEVER;
    }

    const filename = body.filename?.trim() || "paste.txt";
    const language = resolveApiLanguage(
      body.language,
      filename === "paste.txt" ? "" : filename,
      ctx,
    );
    if (language === z.NEVER) return z.NEVER;

    return {
      tabs: [
        {
          id: crypto.randomUUID(),
          filename,
          language,
          content: body.content,
        },
      ],
      theme: body.theme,
    };
  });

export interface ValidatedPasteInput {
  tabs: PasteTab[];
  theme: string;
}

const parseWithSchema = <T>(schema: z.ZodType<T>, input: unknown): T => {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new PasteValidationError(
      result.error.issues[0]?.message ?? "Invalid paste input",
    );
  }
  return result.data;
};

export const validatePasteInput = (input: unknown): ValidatedPasteInput => {
  const data = parseWithSchema(pasteInputSchema, input);

  return {
    theme: data.theme,
    tabs: data.tabs.map((tab, index) => {
      const language = tab.language as LanguageName;
      const trimmedFilename = tab.filename.trim();

      return {
        id: tab.id,
        filename:
          trimmedFilename ||
          `file${index + 1}.${LANGUAGE_EXTENSIONS[language]}`,
        language,
        content: tab.content,
      };
    }),
  };
};

export const parseApiPastePayload = (body: unknown): ValidatedPasteInput =>
  validatePasteInput(parseWithSchema(apiPayloadSchema, body));

const storedPasteSchema = z.object({
  id: z.string().catch(""),
  content: z.string().catch(""),
  language: languageSchema.catch("text"),
  theme: themeSchema.catch(DEFAULT_THEME),
  tabs: z.unknown().transform(normalizeTabs),
});

export const parseStoredPaste = (record: unknown) => {
  const parsed = storedPasteSchema.parse(record);
  const language = parsed.language as LanguageName;
  const tabs =
    parsed.tabs.length > 0
      ? parsed.tabs
      : [
          {
            ...createEmptyTab(1, language),
            content: parsed.content,
          },
        ];

  return {
    id: parsed.id,
    theme: parsed.theme,
    tabs,
    totalTabs: parsed.tabs.length || 1,
    totalLines: parsed.tabs.length
      ? parsed.tabs.reduce(
          (sum, tab) => sum + tab.content.split("\n").length,
          0,
        )
      : parsed.content.split("\n").length,
  };
};
