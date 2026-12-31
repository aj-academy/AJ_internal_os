import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";

export type EncryptedSecretBlob = {
  ciphertext: string;
  iv: string;
  auth_tag: string;
};

function readKeyMaterial(): Buffer | null {
  const raw = (process.env.AJ_INTEGRATION_SECRETS_KEY || "").trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  try {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === 32) return decoded;
  } catch {
    return null;
  }
  return null;
}

export function integrationSecretsKeyConfigured(): boolean {
  return Boolean(readKeyMaterial());
}

export function requireIntegrationSecretsKey(): Buffer {
  const key = readKeyMaterial();
  if (!key) {
    throw new Error("AJ_INTEGRATION_SECRETS_KEY is missing or invalid. Store a 32-byte key outside the database.");
  }
  return key;
}

export function encryptSecretPayload(payload: Record<string, string>): EncryptedSecretBlob {
  const key = requireIntegrationSecretsKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    auth_tag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptSecretPayload(blob: EncryptedSecretBlob): Record<string, string> {
  const key = requireIntegrationSecretsKey();
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(blob.iv, "base64"));
  decipher.setAuthTag(Buffer.from(blob.auth_tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  const parsed = JSON.parse(plain) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof value === "string" && value) result[name] = value;
  }
  return result;
}

export function maskSecret(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}
