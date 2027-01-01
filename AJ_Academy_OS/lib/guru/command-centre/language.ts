export type GuruLanguage = "ta" | "en" | "hi" | "tanglish" | "mixed";

const TAMIL = /[\u0B80-\u0BFF]/;
const HINDI = /[\u0900-\u097F]/;
const TANGLISH_MARKERS =
  /\b(pannu|pannunga|pannalam|kekkuranga|irukku|illa|vendam|mattum|naalai|inniku|nethu|nalaikku|ku|kitta|avanga|rendu|oru|thedu|podu|kaatu|solu|sollu|paarunga)\b/i;
const HINDI_LATIN = /\b(karo|kijiye|kal|aaj|haan|nahi|kitne|kitna|banao|dikhao|bhejo)\b/i;

export function detectLanguages(text: string): GuruLanguage[] {
  const value = text.trim();
  if (!value) return ["en"];
  const found = new Set<GuruLanguage>();
  const hasTamil = TAMIL.test(value);
  const hasHindi = HINDI.test(value);
  const hasLatin = /[A-Za-z]/.test(value);
  if (hasTamil) found.add("ta");
  if (hasHindi) found.add("hi");
  if (hasLatin && TANGLISH_MARKERS.test(value)) found.add("tanglish");
  if (hasLatin && HINDI_LATIN.test(value) && !TANGLISH_MARKERS.test(value)) found.add("hi");
  if (hasLatin && !TANGLISH_MARKERS.test(value) && !hasTamil && !hasHindi) found.add("en");
  if (found.size > 1 || (hasTamil && hasLatin) || (hasHindi && hasLatin)) found.add("mixed");
  if (!found.size) found.add(hasLatin ? "en" : "ta");
  return [...found];
}

export function preferredReplyLanguage(text: string, previous?: GuruLanguage | null): GuruLanguage {
  const detected = detectLanguages(text);
  if (detected.includes("ta")) return "ta";
  if (detected.includes("tanglish")) return "tanglish";
  if (detected.includes("hi")) return "hi";
  if (detected.includes("en")) return "en";
  return previous ?? "en";
}

export function replyLanguageInstruction(language: GuruLanguage): string {
  if (language === "ta") return "Reply in Tamil. Keep names, phones, dates, amounts, and college names unchanged.";
  if (language === "tanglish") return "Reply in Tanglish, matching the user's conversational style. Keep names, phones, dates, amounts, and college names unchanged.";
  if (language === "hi") return "Reply in Hindi. Keep names, phones, dates, amounts, and college names unchanged.";
  if (language === "mixed") return "Reply in the user's mixed conversational language. Keep names, phones, dates, amounts, and college names unchanged.";
  return "Reply in English unless the user is speaking another language. Keep names, phones, dates, amounts, and college names unchanged.";
}
