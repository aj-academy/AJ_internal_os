/** Independent CRM navigation — no shared auth, cookies, or tokens. */

export type CrmId = "aj" | "bb";

/** This application is AJ OS CRM. BB CRM should set its own current id. */
export const CURRENT_CRM_ID: CrmId = "aj";

export const CRM_OPTIONS: ReadonlyArray<{
  id: CrmId;
  shortLabel: string;
  label: string;
}> = [
  { id: "aj", shortLabel: "AJ CRM", label: "AJ CRM — AchieversJournal" },
  { id: "bb", shortLabel: "BB CRM", label: "BB CRM — Birthmark Brahma" },
];

function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

function parseHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    if (url.protocol === "http:" && !isLocalHostname(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Normalize a configured CRM destination URL.
 * Keep an explicit path, including `/`, so a CRM root that redirects
 * unauthenticated users to login can be used directly.
 * Origin-only values with an empty path become `/`.
 */
export function toCrmLoginUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const url = parseHttpUrl(raw);
  if (!url) return null;
  if (!url.pathname) {
    url.pathname = "/";
  }
  url.search = "";
  url.hash = "";
  return url.toString();
}

function ajCrmUrlFromEnv(): string | null {
  const explicit = toCrmLoginUrl(process.env.NEXT_PUBLIC_AJ_CRM_URL);
  if (explicit) return explicit;
  return toCrmLoginUrl(process.env.NEXT_PUBLIC_SITE_URL);
}

export function getConfiguredCrmLoginUrl(id: CrmId): string | null {
  if (id === "bb") {
    return toCrmLoginUrl(process.env.NEXT_PUBLIC_BB_CRM_URL);
  }
  return ajCrmUrlFromEnv();
}

/** Destination must match the allowlisted configured login URL for that CRM. */
export function isAllowlistedCrmLoginUrl(candidate: string, id: CrmId): boolean {
  const allowed = getConfiguredCrmLoginUrl(id);
  if (!allowed) return false;
  const dest = parseHttpUrl(candidate);
  const allow = parseHttpUrl(allowed);
  if (!dest || !allow) return false;
  if (dest.search || dest.hash || dest.username || dest.password) return false;
  const destPath = dest.pathname.replace(/\/$/, "") || "/";
  const allowPath = allow.pathname.replace(/\/$/, "") || "/";
  return dest.origin === allow.origin && destPath === allowPath;
}

export type CrmSwitchResult =
  | { type: "stay" }
  | { type: "redirect"; url: string }
  | { type: "unavailable"; message: string };

export function resolveCrmSwitch(
  targetId: CrmId,
  currentId: CrmId = CURRENT_CRM_ID,
): CrmSwitchResult {
  if (targetId === currentId) return { type: "stay" };

  const url = getConfiguredCrmLoginUrl(targetId);
  if (!url || !isAllowlistedCrmLoginUrl(url, targetId)) {
    return {
      type: "unavailable",
      message:
        targetId === "bb"
          ? "BB CRM login URL is not configured."
          : "AJ CRM login URL is not configured.",
    };
  }

  return { type: "redirect", url };
}
