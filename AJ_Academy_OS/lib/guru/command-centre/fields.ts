import type { GuruIntentFields } from "@/types/guru-command-centre";

const PHONE = /(?:\+91[\s-]?)?[6-9]\d{9}/;
const STOP_NAME = /^(lead|college|proposal|reminder|whatsapp|email|students?|today|tomorrow|nethu|visit|phone|create|search|find|follow|add|update|named)$/i;

export function extractPhone(command: string): string | null {
  const compact = command.replace(/[^\d+]/g, "");
  const match = compact.match(PHONE) || command.replace(/\s+/g, "").match(PHONE);
  if (!match) return null;
  return match[0].replace(/^\+91/, "");
}

export function isValidPhone(value: string | undefined): boolean {
  if (!value) return false;
  return PHONE.test(value.replace(/\s+/g, ""));
}

export function extractAmount(command: string): string | null {
  const withoutPhone = command.replace(PHONE, " ");
  const students = withoutPhone.match(/\b(\d{1,4})\s*(students|மாணவர்கள்)\b/i);
  if (students) return students[1];
  const money = withoutPhone.match(/(?:rs\.?|inr|₹)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|crore|rupees)\b/i);
  return money?.[1] || money?.[2] || null;
}

export function extractTime(command: string): string | null {
  const match = command.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) || command.match(/(\d{1,2})\s*மணி/);
  return match ? match[0].trim() : null;
}

function cleanName(value: string): string {
  return value
    .replace(/\b(please|pannu|with|and|phone|interested|tomorrow|today|morning|ku|kitta|for|the|a|an)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractName(command: string): string | null {
  const patterns = [
    /\b(?:for|named|to)\s+([A-Za-z]{2,30})(?=\s|$|[.,!?])/i,
    /\b(?:add|search)\s+([A-Za-z]{3,20})\b/i,
    /\b([A-Za-z]{3,20})\s+(?:ku|க்கு|kitta|கிட்ட|ke liye|lead|லீட்)(?=\s|$|[.,!?])/i,
    /\b(?:lead|லீட்)\s+(?:for|named)?\s*([A-Za-z]{3,20})\b/i,
    /^([A-Za-z\u0B80-\u0BFF]{3,20})\s+(?:க்கு|ku|லீட்|lead)(?=\s|$)/,
    /\b(?:update|for|with)\s+([A-Za-z]{3,20})\b/i,
    /(?:பெயர்|peyar|peru)\s+([A-Za-z]{3,20})/i,
    /\bFind lead\s+([A-Za-z]{3,20})\b/i,
  ];
  for (const pattern of patterns) {
    const match = command.match(pattern);
    if (match?.[1]) {
      const name = cleanName(match[1]);
      if (name && !STOP_NAME.test(name) && !/^(banao|thedu|pannu|please)$/i.test(name)) return name;
    }
  }
  return null;
}

export function extractCollege(command: string): string | null {
  const named = command.match(/\b((?:(?!Nethu|Today|Tomorrow|Inniku|Record|இன்று)[A-Z][A-Za-z0-9.]{1,30}\s+){0,3}[A-Z][A-Za-z0-9.]{1,30})\s+(College|University)\b/);
  if (named) return `${named[1].trim()} ${named[2]}`;
  const tamil = command.match(/([A-Za-z][A-Za-z0-9.\s]{1,40})\s+கல்லூரி/);
  if (tamil) return tamil[1].trim();
  return null;
}

export function extractCourse(command: string): string | null {
  const match = command.match(/\b(digital marketing|mba|bcom|b\.com|career counselling|data analytics)\b/i);
  return match ? match[1] : null;
}

export function likelyBareName(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed || extractPhone(trimmed)) return null;
  if (/^(yes|no|ok|okay|haan|illa|சரி|இல்லை)$/i.test(trimmed)) return null;
  const withoutLabel = trimmed.replace(/^(பெயர்|peyar|peru|name)\s+/i, "").trim();
  if (/^[A-Za-z\u0B80-\u0BFF][A-Za-z\u0B80-\u0BFF\s]{1,40}$/.test(withoutLabel) && withoutLabel.split(/\s+/).length <= 3) return withoutLabel;
  return null;
}

export function extractFields(command: string, pending?: GuruIntentFields): GuruIntentFields {
  const fields: GuruIntentFields = { ...(pending ?? {}) };
  const name = extractName(command);
  const phone = extractPhone(command);
  const college = extractCollege(command);
  const course = extractCourse(command);
  const amount = extractAmount(command);
  const time = extractTime(command);
  if (name) fields.name = name;
  if (phone) fields.phone = phone;
  if (college) fields.college_name = college;
  if (course) fields.course = course;
  if (amount) fields.amount = amount;
  if (time) fields.time = time;
  if (name || phone) {
    fields.query = name || phone || fields.query;
    fields.lead = name || phone || fields.lead;
  }
  return fields;
}
