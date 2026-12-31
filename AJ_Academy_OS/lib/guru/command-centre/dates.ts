const IST = "Asia/Kolkata";

export function nowInKolkata(now = new Date()): Date {
  return new Date(now.toLocaleString("en-US", { timeZone: IST }));
}

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function resolveRelativeDate(text: string, now = new Date()): { date: string; timezone: "Asia/Kolkata" } | null {
  const value = text.trim().toLowerCase();
  const local = nowInKolkata(now);
  if (/\b(today|இன்று|aaj|inniku)\b/i.test(value)) {
    return { date: isoDate(local), timezone: IST };
  }
  if (/\b(tomorrow|நாளை|kal|naalai)\b/i.test(value)) {
    const next = new Date(local);
    next.setDate(next.getDate() + 1);
    return { date: isoDate(next), timezone: IST };
  }
  if (/\b(yesterday|நேற்று|kal raat|netru)\b/i.test(value)) {
    const prev = new Date(local);
    prev.setDate(prev.getDate() - 1);
    return { date: isoDate(prev), timezone: IST };
  }
  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return { date: iso[1], timezone: IST };
  return null;
}
