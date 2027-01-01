export const GURU_ATTACHMENT_MAX_BYTES = 8 * 1024 * 1024;
export const GURU_ATTACHMENT_MAX_FILES = 3;

const ALLOWED_EXTENSIONS = new Set([".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".png", ".jpg", ".jpeg", ".webp"]);
const ALLOWED_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index).toLowerCase() : "";
}

export function validateGuruAttachment(file: { name: string; type: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!file.name.trim()) return { ok: false, error: "The attachment is missing a file name." };
  if (file.size <= 0) return { ok: false, error: "The attachment is empty." };
  if (file.size > GURU_ATTACHMENT_MAX_BYTES) return { ok: false, error: "Attachments must be 8 MB or smaller." };
  const extension = extensionOf(file.name);
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return { ok: false, error: "Attach a PDF, Word, Excel, CSV, or common image file." };
  }
  if (file.type && !ALLOWED_TYPES.has(file.type) && file.type !== "application/octet-stream") {
    return { ok: false, error: "That file type is not allowed." };
  }
  return { ok: true };
}

export function attachmentKind(name: string): "pdf" | "word" | "sheet" | "csv" | "image" {
  const extension = extensionOf(name);
  if (extension === ".pdf") return "pdf";
  if (extension === ".doc" || extension === ".docx") return "word";
  if (extension === ".csv") return "csv";
  if (extension === ".xls" || extension === ".xlsx") return "sheet";
  return "image";
}
