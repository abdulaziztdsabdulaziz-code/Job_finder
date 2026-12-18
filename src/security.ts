import crypto from "node:crypto";

export class InitDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InitDataError";
  }
}

export interface VerifiedInitData {
  user: {
    id: number;
    first_name?: string;
    language_code?: string;
    [key: string]: unknown;
  };
  authDate: number;
}

export function verifyInitData(
  initData: string,
  botToken: string,
  maxAge = 3600,
  nowSec?: number,
): VerifiedInitData {
  if (!initData || initData.length > 4096) {
    throw new InitDataError("empty or too long");
  }
  if (!botToken) {
    throw new InitDataError("BOT_TOKEN not configured");
  }

  const params = new URLSearchParams(initData);
  const fields = new Map<string, string>();
  let pairCount = 0;
  for (const [k, v] of params.entries()) {
    pairCount += 1;
    fields.set(k, v);
  }
  if (fields.size !== pairCount) {
    throw new InitDataError("duplicate keys");
  }

  const receivedHash = fields.get("hash");
  if (!receivedHash) {
    throw new InitDataError("no hash");
  }
  fields.delete("hash");

  const checkString = Array.from(fields.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken, "utf-8").digest();
  const expected = crypto.createHmac("sha256", secret).update(checkString, "utf-8").digest("hex");

  const a = Buffer.from(expected, "ascii");
  const b = Buffer.from(receivedHash, "ascii");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new InitDataError("bad hash");
  }

  const authDateRaw = fields.get("auth_date");
  if (!authDateRaw || !/^\d+$/.test(authDateRaw)) {
    throw new InitDataError("bad auth_date");
  }
  const authDate = Number(authDateRaw);
  const t = nowSec ?? Math.floor(Date.now() / 1000);
  if (authDate > t + 60) {
    throw new InitDataError("auth_date in the future");
  }
  if (t - authDate > maxAge) {
    throw new InitDataError("expired");
  }

  let user: VerifiedInitData["user"];
  try {
    user = JSON.parse(fields.get("user") || "");
    if (!user || typeof user.id !== "number" || !Number.isFinite(user.id)) {
      throw new Error("invalid user id");
    }
  } catch {
    throw new InitDataError("bad user");
  }

  return { user, authDate };
}

export function checkWebhookSecret(headerValue: string | undefined, expected: string): boolean {
  if (!headerValue || !expected) return false;
  const a = Buffer.from(headerValue, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

function hotp(secretB32: string, counter: number): string {
  const key = base32Decode(secretB32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secretB32: string, code: string, validWindow = 1): boolean {
  const clean = code.trim().replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const step = Math.floor(Date.now() / 1000 / 30);
  try {
    for (let w = -validWindow; w <= validWindow; w++) {
      const candidate = hotp(secretB32, step + w);
      if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(clean))) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function totpProvisioningUri(secretB32: string, accountName: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretB32)}&issuer=${encodeURIComponent(issuer)}`;
}

export function signAdminSession(
  payload: Record<string, unknown>,
  secretKey: string,
  ttlSeconds = 1800,
  nowSec?: number,
): string {
  const ts = nowSec ?? Math.floor(Date.now() / 1000);
  const data = {
    ...payload,
    iat: ts,
    exp: ts + ttlSeconds,
    nonce: crypto.randomBytes(8).toString("hex"),
  };
  const sortedKeys = Object.keys(data).sort();
  const sortedObj: Record<string, unknown> = {};
  for (const k of sortedKeys) sortedObj[k] = (data as Record<string, unknown>)[k];
  const raw = JSON.stringify(sortedObj);
  const b64 = Buffer.from(raw, "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", secretKey).update(b64, "ascii").digest("hex");
  return `${b64}.${sig}`;
}

export function verifyAdminSession(
  token: string,
  secretKey: string,
  nowSec?: number,
): Record<string, unknown> | null {
  if (!token || !token.includes(".")) return null;
  const dotIdx = token.lastIndexOf(".");
  const b64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = crypto.createHmac("sha256", secretKey).update(b64, "ascii").digest("hex");
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(sig, "utf-8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(b64, "base64url").toString("utf-8")) as Record<string, unknown>;
    const ts = nowSec ?? Math.floor(Date.now() / 1000);
    if (Number(data.exp || 0) < ts) return null;
    return data;
  } catch {
    return null;
  }
}

export function hashInviteCode(rawCode: string, secretKey: string): string {
  return crypto.createHmac("sha256", secretKey).update(rawCode, "utf-8").digest("hex");
}
