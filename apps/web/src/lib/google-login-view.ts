import "server-only";
import { googleLoginStatus } from "@panel/core/google-login";
import { arrivedOverHttps } from "@panel/core/security";
import { headers } from "next/headers";

export interface GoogleLoginView {
  enabled: boolean;
  /** Set when the page was opened on a plain-http address: where the same page lives on https. */
  httpsUrl: string | null;
}

/**
 * What a sign-in or invite page needs to know about Google. Google only returns to the https
 * address, so on http the button is replaced by a link to the https version of this page.
 */
export async function googleLoginView(pathAndQuery: string): Promise<GoogleLoginView> {
  const status = googleLoginStatus();
  if (!status.enabled) return { enabled: false, httpsUrl: null };
  if (arrivedOverHttps(await headers())) return { enabled: true, httpsUrl: null };
  return { enabled: true, httpsUrl: status.origin + pathAndQuery };
}
