const BB_MARKERS = [
  "birthmark brahma",
  "birthmarkbrahma",
  "bb crm",
  "bb gateway",
  "bb-crm",
  "brand=bb",
  "brand: bb",
];

export function isBirthmarkBrahmaRequest(input: { command?: string; brand?: unknown }): boolean {
  const brand = typeof input.brand === "string" ? input.brand.trim().toLowerCase() : "";
  if (brand && brand !== "aj") return true;
  const command = (input.command ?? "").trim().toLowerCase();
  if (!command) return false;
  if (BB_MARKERS.some((marker) => command.includes(marker))) return true;
  return /(^|[^a-z])bb([^a-z]|$)/.test(command) && command.includes("birthmark");
}

export function bbUnavailableMessage(): string {
  return "Birthmark Brahma execution is unavailable until its separate gateway is implemented.";
}
