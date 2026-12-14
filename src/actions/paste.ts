"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "~/db/drizzle";
import { paste } from "~/db/schema";
import { createPasteRecord } from "~/lib/paste-service";
import { pasteIdSchema } from "~/lib/paste-validation";
import { getClientIpFromHeaders } from "~/lib/rate-limit";
import type { PasteTab } from "~/utils/paste-tabs";

export const getPasteById = async (id: string) => {
  const parsed = pasteIdSchema.safeParse(id);
  if (!parsed.success) return undefined;

  const pasteData = await db
    .select()
    .from(paste)
    .where(eq(paste.id, parsed.data))
    .limit(1);

  return pasteData[0];
};

const getActionClientIp = async () => {
  try {
    const headerList = await headers();
    return getClientIpFromHeaders(headerList);
  } catch {
    return "unknown";
  }
};

export const addPaste = async (input: { tabs: PasteTab[]; theme: string }) => {
  const ip = await getActionClientIp();
  return createPasteRecord(input, { ip });
};
