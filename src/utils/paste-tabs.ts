import {
  LANGUAGE_EXTENSIONS,
  LANGUAGES_SET,
  inferLanguage,
  type LanguageName,
} from "@spongebin/shared";
import { z } from "zod";

export {
  LANGUAGE_EXTENSIONS,
  inferLanguage,
  replaceFilenameExtension,
} from "@spongebin/shared";

export interface PasteTab {
  id: string;
  filename: string;
  language: LanguageName;
  content: string;
}

const createTabId = () => crypto.randomUUID();

const storedTabSchema = z.object({
  id: z.string().catch(""),
  filename: z.string().catch(""),
  language: z.string().catch(""),
  content: z.string().catch(""),
});

export const createEmptyTab = (
  index: number,
  language: LanguageName = "typescript",
) => ({
  id: createTabId(),
  filename: `file${index}.${LANGUAGE_EXTENSIONS[language]}`,
  language,
  content: "",
});

export const normalizeTabs = (tabs: unknown): PasteTab[] =>
  !Array.isArray(tabs)
    ? []
    : tabs.flatMap((tab, index) => {
        const parsed = storedTabSchema.safeParse(tab);
        if (!parsed.success) return [];

        const fallbackTab = createEmptyTab(index + 1);
        const filename = parsed.data.filename.trim() || fallbackTab.filename;
        const language: LanguageName =
          parsed.data.language !== "" && LANGUAGES_SET.has(parsed.data.language)
            ? (parsed.data.language as LanguageName)
            : (inferLanguage(filename) ?? "text");

        return [
          {
            id: parsed.data.id.trim() ? parsed.data.id : createTabId(),
            filename,
            language,
            content: parsed.data.content,
          },
        ];
      });
