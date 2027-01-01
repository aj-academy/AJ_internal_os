const IST = "Asia/Kolkata";

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  ravivaram: 0,
  thingal: 1,
  sevvai: 2,
  budhan: 3,
  viyazhan: 4,
  velli: 5,
  sani: 6,
  somvar: 1,
  mangalvar: 2,
  budhvar: 3,
  guruvar: 4,
  shukravar: 5,
  shanivar: 6,
  ravivar: 0,
};

export function nowInKolkata(now = new Date()): Date {
  return new Date(now.toLocaleString("en-US", { timeZone: IST }));
}

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function nextWeekday(local: Date, weekday: number, forceNextWeek: boolean): Date {
  const current = local.getDay();
  let delta = (weekday - current + 7) % 7;
  if (delta === 0 || forceNextWeek) delta = delta === 0 ? 7 : delta;
  return addDays(local, delta);
}

export function resolveRelativeDate(text: string, now = new Date()): { date: string; timezone: "Asia/Kolkata" } | null {
  const value = text.trim().toLowerCase();
  const local = nowInKolkata(now);
  if (/(^|[^\p{L}])(today|இன்று|இன்னைக்கு|aaj|inniku|innaiku|innaikku)([^\p{L}]|$)/iu.test(value)) {
    return { date: isoDate(local), timezone: IST };
  }
  if (/(tomorrow|நாளைக்கு|நாளை|kal|naalai|nalaikku|naalaiku)/iu.test(value)) {
    return { date: isoDate(addDays(local, 1)), timezone: IST };
  }
  if (/(yesterday|நேற்று|நேத்தைக்கு|nethu|netru|nettaiku|kal raat)/iu.test(value)) {
    return { date: isoDate(addDays(local, -1)), timezone: IST };
  }
  const weekdayMatch = value.match(
    /\b(?:next\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|thingal|sevvai|budhan|viyazhan|velli|sani|ravivaram|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar|ravivar)\b/i,
  );
  if (weekdayMatch) {
    const weekday = WEEKDAYS[weekdayMatch[1].toLowerCase()];
    if (weekday !== undefined) {
      const forceNext = /\bnext\b/i.test(value) || weekdayMatch[0].toLowerCase().startsWith("next");
      return { date: isoDate(nextWeekday(local, weekday, forceNext)), timezone: IST };
    }
  }
  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return { date: iso[1], timezone: IST };
  return null;
}
