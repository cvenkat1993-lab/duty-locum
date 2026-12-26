// src/app/api/admin/login/route.ts
// Two-factor admin login, verified on the SERVER:
//   1) Google ID token whose verified email is in ADMIN_EMAILS (max 3), and
//   2) username + password from Firestore admin/credentials.
// Returns a signed admin token only if BOTH pass.
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { adminAuth } from "@/lib/firebase-admin";
import { adminEmailAllowlist, safeEqual, signAdminToken } from "@/lib/adminAuth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 }); }
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const idToken = typeof body.idToken === "string" ? body.idToken : "";

  await new Promise((r) => setTimeout(r, 400)); // slows brute-force attempts

  // ── Factor 1: Google account on the allowlist ──
  const allowed = adminEmailAllowlist();
  if (!allowed.length) return NextResponse.json({ ok: false, error: "Server is missing ADMIN_EMAILS" }, { status: 500 });
  if (!idToken) return NextResponse.json({ ok: false, error: "Please sign in with Google first." }, { status: 401 });
  let email = "";
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const freshSecs = Date.now() / 1000 - decoded.auth_time;
    email = (decoded.email || "").toLowerCase();
    if (!decoded.email_verified || !allowed.includes(email) || freshSecs > 12 * 3600) {
      return NextResponse.json({ ok: false, error: "This Google account is not allowed to access admin." }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Google sign-in could not be verified. Please try again." }, { status: 401 });
  }

  // ── Factor 2: username + password ──

  const snap = await adminDb.collection("admin").doc("credentials").get();
  if (!snap.exists) return NextResponse.json({ ok: false, error: "Admin credentials not configured." }, { status: 500 });
  const c = snap.data() as any;

  if (!safeEqual(username, String(c.username ?? "")) || !safeEqual(password, String(c.password ?? ""))) {
    return NextResponse.json({ ok: false, error: "Invalid username or password" }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, token: signAdminToken(username, email) });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: "Server is missing ADMIN_SESSION_SECRET" }, { status: 500 });
  }
}