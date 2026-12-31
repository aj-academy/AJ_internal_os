import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
]);

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  const ranges: Array<[number, number]> = [
    [ipv4ToInt("0.0.0.0"), ipv4ToInt("0.255.255.255")],
    [ipv4ToInt("10.0.0.0"), ipv4ToInt("10.255.255.255")],
    [ipv4ToInt("127.0.0.0"), ipv4ToInt("127.255.255.255")],
    [ipv4ToInt("169.254.0.0"), ipv4ToInt("169.254.255.255")],
    [ipv4ToInt("172.16.0.0"), ipv4ToInt("172.31.255.255")],
    [ipv4ToInt("192.168.0.0"), ipv4ToInt("192.168.255.255")],
    [ipv4ToInt("224.0.0.0"), ipv4ToInt("255.255.255.255")],
  ];
  return ranges.some(([start, end]) => value >= start && value <= end);
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80")
  ) {
    return true;
  }
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? isPrivateIpv4(mapped[1]) : false;
}

export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIpv4(address);
  if (version === 6) return isPrivateIpv6(address);
  return true;
}

export type UrlValidationResult = { ok: true; url: URL } | { ok: false; error: string };

export function parsePublicHttpsUrl(value: string, label = "URL"): UrlValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return { ok: false, error: `${label} is invalid.` };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: `${label} must use HTTPS.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: `${label} must not include credentials.` };
  }
  const host = parsed.hostname.replace(/\.$/, "").toLowerCase();
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    return { ok: false, error: `${label} host is not allowed.` };
  }
  if (isIP(host) && isPrivateAddress(host)) {
    return { ok: false, error: `${label} must not target a private address.` };
  }
  return { ok: true, url: parsed };
}

export async function assertPublicHttpsUrl(value: string, label = "URL"): Promise<UrlValidationResult> {
  const parsed = parsePublicHttpsUrl(value, label);
  if (!parsed.ok) return parsed;
  const host = parsed.url.hostname;
  if (isIP(host)) {
    return isPrivateAddress(host) ? { ok: false, error: `${label} must not target a private address.` } : parsed;
  }
  try {
    const records = await lookup(host, { all: true });
    if (!records.length) return { ok: false, error: `${label} host could not be resolved.` };
    if (records.some((record) => isPrivateAddress(record.address))) {
      return { ok: false, error: `${label} resolved to a private address.` };
    }
  } catch {
    return { ok: false, error: `${label} host could not be resolved.` };
  }
  return parsed;
}

export function parsePublicHostname(value: string, label = "Host"): UrlValidationResult {
  const host = value.trim().replace(/\.$/, "").toLowerCase();
  if (!host) return { ok: false, error: `${label} is required.` };
  if (host.includes("/") || host.includes(":") || host.includes("@")) {
    return { ok: false, error: `${label} must be a hostname without a path or credentials.` };
  }
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    return { ok: false, error: `${label} host is not allowed.` };
  }
  if (isIP(host) && isPrivateAddress(host)) {
    return { ok: false, error: `${label} must not target a private address.` };
  }
  return { ok: true, url: new URL(`https://${host}`) };
}

export async function assertPublicHostname(value: string, label = "Host"): Promise<UrlValidationResult> {
  const parsed = parsePublicHostname(value, label);
  if (!parsed.ok) return parsed;
  return assertPublicHttpsUrl(parsed.url.toString(), label);
}

export async function fetchPublicHttps(url: string, init: RequestInit = {}, label = "URL"): Promise<Response> {
  const first = await assertPublicHttpsUrl(url, label);
  if (!first.ok) throw new Error(first.error);
  const second = await assertPublicHttpsUrl(url, label);
  if (!second.ok) throw new Error(second.error);
  return fetch(second.url.toString(), {
    ...init,
    redirect: "error",
    signal: init.signal ?? AbortSignal.timeout(8000),
  });
}

export const PINNED_PROVIDER_HOSTS = {
  openai: "api.openai.com",
  grok: "api.x.ai",
  gemini: "generativelanguage.googleapis.com",
  meta: "graph.facebook.com",
  resend: "api.resend.com",
} as const;
