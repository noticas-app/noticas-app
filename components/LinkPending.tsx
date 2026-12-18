"use client";

import { useLinkStatus } from "next/link";

/**
 * Feedback on the tapped link while its page is on the way (see paper.css).
 * Used instead of a `loading.tsx` on routes that call notFound(): a fallback
 * turns their 404 into a 200, and on /notica/[id] it also replaces the list
 * before the note exists, so the card could no longer morph into it.
 * Must be a direct child of a <Link>. Renders nothing while idle.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span data-link-pending aria-hidden="true" hidden /> : null;
}
