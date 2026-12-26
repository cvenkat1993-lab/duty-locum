// src/lib/adminAuth.ts  (server only)
// Stateless signed admin token. Needs env var ADMIN_SESSION_SECRET (random, 32+ chars).
import crypto from "crypto";

const TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

function secret(): string {
  const s = process.env.ADMIN_SESSION_SECRET || "";
  if (s.length < 24) throw new Error("ADMIN_SESSION_SECRET is missing or too short");
  return s;
}
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (payload: string) => crypto.createHmac("sha256", secret()).update(payload).digest("base64url");

export function signAdminToken(username: string, email?: string): string {
  const payload = b64(JSON.stringify({ u: username, e: email, exp: Date.now() + TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

/** Returns the admin username if the Authorization: Bearer token is valid, else null. */
export function verifyAdminRequest(req: Request): string | null {
  try {
    const h = req.headers.get("authorization") || "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expected = sign(payload);
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const { u, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof u === "string" && typeof exp === "number" && exp > Date.now() ? u : null;
  } catch { return null; }
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** ADMIN_EMAILS="a@gmail.com,b@gmail.com,c@gmail.com" → lower-cased list, max 3. */
export function adminEmailAllowlist(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",").map((e) => e.trim().toLowerCase()).filter(Boolean).slice(0, 3);
}
