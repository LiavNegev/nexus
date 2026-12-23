"use client";

import { useEffect } from "react";
import { clearSavedData } from "./live-data";

/**
 * On every signed-out page (sign-in, register, setup...): forgets the saved app pages, so data
 * from a session that ended (sign-out, expiry, another user on this browser) never shows again.
 */
export function ClearSavedData() {
  useEffect(() => void clearSavedData(), []);
  return null;
}
