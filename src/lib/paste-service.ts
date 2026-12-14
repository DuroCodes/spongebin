import { db } from "~/db/drizzle";
import { paste } from "~/db/schema";
import {
  validatePasteInput,
  type ValidatedPasteInput,
} from "./paste-validation";
import { enforcePasteRateLimit } from "./rate-limit";

export const createPasteRecord = async (
  input: unknown,
  options: { ip?: string; skipRateLimit?: boolean } = {},
) => {
  if (!options.skipRateLimit) {
    await enforcePasteRateLimit(options.ip ?? "unknown");
  }

  const validated: ValidatedPasteInput = validatePasteInput(input);
  const primaryTab = validated.tabs[0]!;

  const pasteData = await db
    .insert(paste)
    .values({
      content: primaryTab.content,
      language: primaryTab.language,
      theme: validated.theme,
      tabs: validated.tabs,
    })
    .returning({ id: paste.id });

  const created = pasteData[0];
  if (!created?.id) {
    throw new Error("Failed to create paste");
  }

  return created;
};
