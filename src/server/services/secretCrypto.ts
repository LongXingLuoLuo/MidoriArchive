import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SecretFieldView } from "../../shared/types";
import type { AppBindings } from "../env";

const DEV_FALLBACK_SECRET = "midori-archive-dev-local-encryption-key";

function deriveAesKey(env: Partial<AppBindings>): Buffer {
  const raw = env.SESSION_SECRET?.trim() || process.env.SESSION_SECRET?.trim() || DEV_FALLBACK_SECRET;
  return createHash("sha256").update(`midori:archive-sync:${raw}`).digest();
}

export function encryptSecretValue(plaintext: string, env: Partial<AppBindings>): string {
  const key = deriveAesKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecretValue(ciphertext: string | null | undefined, env: Partial<AppBindings>): string | null {
  if (!ciphertext || !ciphertext.startsWith("enc:v1:")) return null;
  const parts = ciphertext.split(":");
  if (parts.length !== 5) return null;
  try {
    const key = deriveAesKey(env);
    const iv = Buffer.from(parts[2]!, "hex");
    const tag = Buffer.from(parts[3]!, "hex");
    const data = Buffer.from(parts[4]!, "hex");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function maskSecretValue(plaintext: string): string;
export function maskSecretValue(plaintext: string | null | undefined): string | null;
export function maskSecretValue(plaintext: string | null | undefined): string | null {
  if (plaintext == null) return null;
  const value = plaintext.trim();
  if (value.length <= 6) return "****";
  if (value.length <= 10) return `${value.slice(0, 2)}****${value.slice(-2)}`;
  return `${value.slice(0, 3)}****${value.slice(-4)}`;
}

export function buildSecretView(dbPlain: string | null, envPlain: string): SecretFieldView {
  if (dbPlain?.trim()) return { configured: true, source: "db", masked: maskSecretValue(dbPlain) };
  if (envPlain.trim()) return { configured: true, source: "env", masked: maskSecretValue(envPlain) };
  return { configured: false, source: "none", masked: null };
}
