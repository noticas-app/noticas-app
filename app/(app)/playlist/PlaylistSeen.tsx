"use client";

import { useEffect, useTransition } from "react";
import { markPlaylistSeenAction } from "@/app/actions";

/**
 * Visiting the playlist clears what is pending. It is marked from the browser (not
 * while rendering on the server, which Next may do ahead of time) and only while the
 * page is visible. If it fails, it stays pending and is retried on a later visit.
 */
export function PlaylistSeen({ spaceId, checkedAt }: { spaceId: string; checkedAt: string }) {
  const [, start] = useTransition();
  useEffect(() => {
    if (document.visibilityState !== "visible") return;
    start(async () => { await markPlaylistSeenAction(spaceId, checkedAt).catch(() => {}); });
  }, [spaceId, checkedAt]);
  return null;
}
