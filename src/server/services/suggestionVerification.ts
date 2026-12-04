import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { SuggestionChallengeDto } from "../../shared/types";
import type { AppBindings } from "../env";
import { getSessionSecret } from "../middleware/auth";

export const SUGGESTION_SHORT_WINDOW_MS = 10 * 60_000;

export class SuggestionConfigError extends Error {}

export function getSuggestionIpSalt(env: AppBindings): string {
  const salt = env.IP_HASH_SALT?.trim() || getSessionSecret(env);
  if (!salt) throw new SuggestionConfigError("IP_HASH_SALT 或有效的 SESSION_SECRET 未配置");
  return salt;
}

export function getSuggestionReceiptSecret(env: AppBindings): string {
  const secret = env.SUGGESTION_RECEIPT_SECRET?.trim() || getSessionSecret(env);
  if (!secret) throw new SuggestionConfigError("SUGGESTION_RECEIPT_SECRET 或有效的 SESSION_SECRET 未配置");
  return secret;
}

export function hashClientIp(ip: string, env: AppBindings): string {
  return createHmac("sha256", getSuggestionIpSalt(env)).update(ip).digest("hex");
}

function sign(secret: string, purpose: string, value: string): string {
  return createHmac("sha256", secret).update(`${purpose}:${value}`).digest("base64url");
}

function signIpSalt(env: AppBindings, purpose: string, value: string): string {
  return sign(getSuggestionIpSalt(env), purpose, value);
}

function matchesSignature(expected: string, supplied: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(supplied) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}

export function issueReceiptToken(env: AppBindings, id: string): string {
  return sign(getSuggestionReceiptSecret(env), "suggestion-receipt", id);
}

export function verifyReceiptToken(env: AppBindings, id: string, token: string): boolean {
  return matchesSignature(issueReceiptToken(env, id), token);
}

function getTurnstileSiteKey(env: AppBindings): string | null {
  return (env.TURNSTILE_SECRET_KEY?.trim() && env.TURNSTILE_SITE_KEY?.trim()) || null;
}

function allowsMathChallenge(env: AppBindings): boolean {
  return !getTurnstileSiteKey(env) || env.SUGGESTION_ALLOW_MATH_FALLBACK === "true";
}

export function issueSuggestionChallenge(env: AppBindings, ipHash: string): SuggestionChallengeDto {
  const turnstileSiteKey = getTurnstileSiteKey(env);
  if (!allowsMathChallenge(env)) return { turnstileSiteKey, mathChallenge: null };
  const left = randomInt(2, 10);
  const addition = randomInt(2) === 0;
  const right = randomInt(1, addition ? 10 : left);
  const expression = `${left} ${addition ? "+" : "-"} ${right}`;
  const answer = addition ? left + right : left - right;
  const data = Buffer.from(JSON.stringify({
    expiresAt: Date.now() + SUGGESTION_SHORT_WINDOW_MS,
    nonce: randomUUID(),
  })).toString("base64url");
  return {
    turnstileSiteKey,
    mathChallenge: { token: `${data}.${signIpSalt(env, "suggestion-math", `${data}:${ipHash}:${answer}`)}`, prompt: `${expression} = ?` },
  };
}

const redeemedNonces = new Map<string, number>();
const MAX_REDEEMED_NONCES = 10_000;
let nextNonceSweep = 0;

export function verifyMathChallenge(env: AppBindings, ipHash: string, token: string, answer: string | number): boolean {
  if (!allowsMathChallenge(env)) return false;
  const [data, signature, extra] = token.split(".");
  if (!data || !signature || extra !== undefined || !/^[A-Za-z0-9_-]+$/.test(data)) return false;
  const value = String(answer).trim();
  if (!/^\d{1,2}$/.test(value)) return false;
  if (!matchesSignature(signIpSalt(env, "suggestion-math", `${data}:${ipHash}:${Number(value)}`), signature)) return false;
  const { expiresAt, nonce } = JSON.parse(Buffer.from(data, "base64url").toString()) as { expiresAt: number; nonce: string };
  const now = Date.now();
  if (expiresAt <= now) return false;
  if (now >= nextNonceSweep) {
    for (const [usedNonce, expiry] of redeemedNonces) {
      if (expiry <= now) redeemedNonces.delete(usedNonce);
    }
    nextNonceSweep = now + 1_000;
  }
  // Keep live entries until they expire; evicting them at capacity would allow replays.
  if (redeemedNonces.has(nonce) || redeemedNonces.size >= MAX_REDEEMED_NONCES) return false;
  redeemedNonces.set(nonce, expiresAt);
  return true;
}

async function siteverify(token: string, secret: string, ip: string): Promise<boolean> {
  const body = new URLSearchParams({ secret, response: token });
  if (isIP(ip)) body.set("remoteip", ip);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST", body, signal: AbortSignal.timeout(5000),
  });
  return response.ok && (await response.json() as { success?: boolean }).success === true;
}

let testVerifier: typeof siteverify | undefined;
export function setSuggestionTurnstileVerifierForTest(verifier?: typeof siteverify): void {
  testVerifier = verifier;
}

export async function verifyTurnstileToken(env: AppBindings, token: string, ip: string): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret || !getTurnstileSiteKey(env)) return false;
  try {
    return await (testVerifier ?? siteverify)(token, secret, ip);
  } catch { return false; }
}
