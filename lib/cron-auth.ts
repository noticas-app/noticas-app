import { timingSafeEqual } from "node:crypto";

/** Sin CRON_SECRET configurado nadie pasa. */
export function authorizedCron(req: Request) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}
