import { extractText, getDocumentProxy } from "unpdf";
import * as XLSX from "xlsx";
import {
  attachmentKind,
  GURU_ATTACHMENT_MAX_BYTES,
  GURU_ATTACHMENT_MAX_FILES,
  validateGuruAttachment,
} from "@/lib/guru/command-centre/attachmentRules";

export { GURU_ATTACHMENT_MAX_BYTES, GURU_ATTACHMENT_MAX_FILES, validateGuruAttachment };

export type GuruAttachmentSummary = {
  name: string;
  type: string;
  size: number;
  kind: "pdf" | "word" | "sheet" | "csv" | "image";
  text: string;
  preview: string;
};

function clip(text: string, max = 3500): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const extracted = await extractText(pdf, { mergePages: true });
  return clip(extracted.text);
}

function extractSheet(buffer: Buffer): string {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheets = workbook.SheetNames.slice(0, 3).map((name) => {
    const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[name] ?? {});
    return `${name}: ${csv}`;
  });
  return clip(sheets.join("\n"));
}

function extractDocx(buffer: Buffer): string {
  const asText = buffer.toString("utf8");
  const xml = asText.includes("word/document.xml") ? asText : buffer.toString("latin1");
  const matches = xml.match(/<w:t[^>]*>[^<]*<\/w:t>/g) ?? [];
  if (matches.length) {
    return clip(matches.map((item) => item.replace(/<[^>]+>/g, "")).join(" "));
  }
  return "Word document attached. Text extraction is limited; review the file name and ask a specific question.";
}

export async function summariseGuruAttachment(file: { name: string; type: string; size: number; buffer: Buffer }): Promise<GuruAttachmentSummary> {
  const valid = validateGuruAttachment(file);
  if (!valid.ok) throw new Error(valid.error);
  const kind = attachmentKind(file.name);
  let text = "";
  if (kind === "pdf") text = await extractPdf(file.buffer);
  else if (kind === "sheet" || kind === "csv") text = extractSheet(file.buffer);
  else if (kind === "word") text = extractDocx(file.buffer);
  else text = "Image attached. GURU can discuss the file name and your question. Image understanding stays unverified until a vision-capable model is assigned and live calls are approved.";
  return {
    name: file.name.slice(0, 180),
    type: file.type || "application/octet-stream",
    size: file.size,
    kind,
    text,
    preview: text.slice(0, 240) || file.name,
  };
}

export function attachmentContext(summaries: GuruAttachmentSummary[]): string {
  return summaries
    .map((item) => `${item.name} (${item.kind}, ${item.size} bytes): ${item.text || item.preview}`)
    .join("\n");
}
