export type GuruVocabularyEntry = {
  id: string;
  category:
    | "courses_and_services"
    | "colleges"
    | "employees"
    | "names"
    | "crm_statuses"
    | "counselling"
    | "sales"
    | "follow_up"
    | "dates_and_amounts"
    | "financial_modelling"
    | "digital_marketing"
    | "proposals"
    | "college_visits"
    | "student_management";
  term: string;
  aliases: string[];
  notes?: string;
};

export const DEFAULT_GURU_VOCABULARY: GuruVocabularyEntry[] = [
  { id: "course-dm", category: "courses_and_services", term: "Digital Marketing", aliases: ["digital marketing", "டிஜிட்டல் மார்க்கெட்டிங்", "digital marketing course"] },
  { id: "course-mba", category: "courses_and_services", term: "MBA", aliases: ["mba", "எம்.பி.ஏ"] },
  { id: "course-bcom", category: "courses_and_services", term: "BCom", aliases: ["bcom", "b.com", "பி.காம்"] },
  { id: "course-counselling", category: "courses_and_services", term: "Career counselling", aliases: ["counselling", "counseling", "கவுன்சலிங்", "career guidance"] },
  { id: "course-proposal", category: "courses_and_services", term: "College proposal", aliases: ["proposal", "quotation", "quote"] },
  { id: "college-abc", category: "colleges", term: "ABC College", aliases: ["abc college", "ஏபிசி காலேஜ்"] },
  { id: "college-anna", category: "colleges", term: "Anna University", aliases: ["anna university", "அண்ணா பல்கலைக்கழகம்"] },
  { id: "college-loyola", category: "colleges", term: "Loyola College", aliases: ["loyola", "loyola college"] },
  { id: "college-psg", category: "colleges", term: "PSG College of Arts and Science", aliases: ["psg", "psg college"] },
  { id: "emp-priya", category: "employees", term: "Priya", aliases: ["priya", "பிரியா", "priya shah", "priya raman"], notes: "Synthetic counsellor examples only" },
  { id: "emp-meena", category: "employees", term: "Meena", aliases: ["meena", "மீனா", "mina"] },
  { id: "emp-arun", category: "employees", term: "Arun", aliases: ["arun", "அருண்", "aroon"] },
  { id: "name-kavya", category: "names", term: "Kavya", aliases: ["kavya", "காவ்யா", "kaavya"] },
  { id: "name-suresh", category: "names", term: "Suresh", aliases: ["suresh", "சுரேஷ்", "sures"] },
  { id: "name-lakshmi", category: "names", term: "Lakshmi", aliases: ["lakshmi", "லட்சுமி", "laxmi"] },
  { id: "status-new", category: "crm_statuses", term: "New", aliases: ["new", "புதிய", "naya"] },
  { id: "status-contacted", category: "crm_statuses", term: "Contacted", aliases: ["contacted", "தொடர்பு கொண்டது"] },
  { id: "status-follow", category: "crm_statuses", term: "Follow-up", aliases: ["follow-up", "follow up", "பின்தொடர்தல்"] },
  { id: "status-admitted", category: "crm_statuses", term: "Admitted", aliases: ["admitted", "converted", "சேர்க்கை"] },
  { id: "status-lost", category: "crm_statuses", term: "Lost", aliases: ["lost", "not interested", "இல்லை"] },
  { id: "counselling-session", category: "counselling", term: "Counselling session", aliases: ["counselling update", "session notes", "கவுன்சலிங்"] },
  { id: "sales-lead", category: "sales", term: "Lead", aliases: ["lead", "லீட்", "enquiry", "விசாரணை"] },
  { id: "sales-convert", category: "sales", term: "Converted leads", aliases: ["convert", "converted", "மாறிய"] },
  { id: "follow-tomorrow", category: "follow_up", term: "Tomorrow follow-up", aliases: ["naalai follow", "tomorrow reminder", "நாளைக்கு follow-up"] },
  { id: "date-today", category: "dates_and_amounts", term: "Today", aliases: ["today", "inniku", "இன்று", "aaj"] },
  { id: "date-tomorrow", category: "dates_and_amounts", term: "Tomorrow", aliases: ["tomorrow", "naalai", "நாளைக்கு", "kal"] },
  { id: "date-yesterday", category: "dates_and_amounts", term: "Yesterday", aliases: ["yesterday", "nethu", "நேற்று"] },
  { id: "amount-students", category: "dates_and_amounts", term: "Student count", aliases: ["students", "மாணவர்கள்", "60 students"] },
  { id: "finance-fees", category: "financial_modelling", term: "Course fees", aliases: ["fees", "கட்டணம்", "pricing"] },
  { id: "dm-interest", category: "digital_marketing", term: "Digital marketing interest", aliases: ["digital marketing interest", "டிஜிட்டல் மார்க்கெட்டிங் interest"] },
  { id: "proposal-ready", category: "proposals", term: "Prepare proposal", aliases: ["proposal ready", "proposal pannu", "draft proposal"] },
  { id: "visit-college", category: "college_visits", term: "College visit", aliases: ["college visit", "கல்லூரி visit", "campus visit"] },
  { id: "student-master", category: "student_management", term: "Student lead", aliases: ["student", "மாணவர்", "lead"] },
];

export function vocabularyDigest(entries: GuruVocabularyEntry[] = DEFAULT_GURU_VOCABULARY): string {
  return entries
    .slice(0, 40)
    .map((entry) => `${entry.category}: ${entry.term}${entry.aliases.length ? ` (${entry.aliases.slice(0, 3).join(", ")})` : ""}`)
    .join("\n");
}

export function readVocabularyOverride(raw: unknown): GuruVocabularyEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const parsed = raw.filter((item): item is GuruVocabularyEntry => {
    if (!item || typeof item !== "object") return false;
    const row = item as GuruVocabularyEntry;
    return typeof row.id === "string" && typeof row.term === "string" && Array.isArray(row.aliases);
  });
  return parsed.length ? parsed : null;
}
