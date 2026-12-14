import { NextRequest, NextResponse } from "next/server";
import { getPasteById } from "~/actions/paste";
import { SITE_URL } from "~/constants/site";
import { createPasteRecord } from "~/lib/paste-service";
import {
  MAX_API_REQUEST_BYTES,
  PasteValidationError,
  parseApiPastePayload,
  pasteIdSchema,
} from "~/lib/paste-validation";
import {
  RateLimitError,
  enforcePasteRateLimit,
  getClientIpFromHeaders,
} from "~/lib/rate-limit";

const textEncoder = new TextEncoder();

const parseJsonBody = (rawBody: string): unknown => {
  try {
    return JSON.parse(rawBody);
  } catch {
    throw new PasteValidationError("Invalid JSON body");
  }
};

export async function GET(request: NextRequest) {
  try {
    const parsedId = pasteIdSchema.safeParse(
      request.nextUrl.searchParams.get("id"),
    );

    if (!parsedId.success) {
      return NextResponse.json(
        { error: "Missing or invalid id" },
        { status: 400 },
      );
    }

    const paste = await getPasteById(parsedId.data);

    if (!paste) {
      return NextResponse.json({ error: "Paste not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, paste }, { status: 200 });
  } catch (error) {
    console.error("API Error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIpFromHeaders(request.headers);
    await enforcePasteRateLimit(ip);

    const contentLengthHeader = request.headers.get("content-length");
    const contentLength = contentLengthHeader
      ? Number(contentLengthHeader)
      : Number.NaN;
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_API_REQUEST_BYTES
    ) {
      return NextResponse.json(
        { error: "Request body too large" },
        { status: 413 },
      );
    }

    const rawBody = await request.text();
    if (textEncoder.encode(rawBody).byteLength > MAX_API_REQUEST_BYTES) {
      return NextResponse.json(
        { error: "Request body too large" },
        { status: 413 },
      );
    }

    const validatedInput = parseApiPastePayload(parseJsonBody(rawBody));
    const created = await createPasteRecord(validatedInput, {
      ip,
      skipRateLimit: true,
    });

    return NextResponse.json(
      {
        success: true,
        id: created.id,
        url: `${SITE_URL}/${created.id}`,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }

    if (error instanceof PasteValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    console.error("API Error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
