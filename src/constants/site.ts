export const SITE_URL =
  process.env.SITE_URL?.trim().replace(/\/+$/, "") ||
  process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") ||
  "https://spongebin.dev";
