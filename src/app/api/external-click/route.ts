// src/app/api/external-click/route.ts
// Records a click on "Apply on hospital site" (+ optional guest details) using the Admin SDK,
// so no Firestore rules change is needed for anonymous visitors.
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { getCityFromPincode } from "@/lib/jobSlug";
import { isExpiredJob, isExternalJob } from "@/lib/externalListings";

export const runtime = "nodejs";

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }

  const jobId = clip(body.jobId, 60);
  if (!/^[A-Za-z0-9]{10,40}$/.test(jobId)) return NextResponse.json({ ok: false }, { status: 400 });

  const snap = await adminDb.collection("jobs").doc(jobId).get();
  if (!snap.exists) return NextResponse.json({ ok: false }, { status: 404 });
  const job = snap.data() as any;
  if (!isExternalJob(job) || isExpiredJob(job)) return NextResponse.json({ ok: false }, { status: 410 });

  const userId = clip(body.userId, 128) || null;
  const name = clip(body.name, 80);
  const phone = clip(body.phone, 20).replace(/\D/g, "").slice(-10);
  const specialty = clip(body.specialty, 80);
  const consent = body.consent === true;

  // Guests must give consent + a valid phone for us to store contact details
  if (!userId && (!consent || !/^[6-9]\d{9}$/.test(phone) || name.length < 2)) {
    return NextResponse.json({ ok: false, error: "invalid-guest-details" }, { status: 400 });
  }

  await adminDb.collection("externalClicks").add({
    jobId,
    jobTitle: job.title || "",
    hospitalName: job.hospitalName || "",
    city: getCityFromPincode(job.pincode)?.name || null,
    pincode: job.pincode || "",
    sourceName: job.sourceName || "",
    userId,
    guest: !userId,
    name: userId ? null : name,
    phone: userId ? null : phone,
    specialty: userId ? null : specialty,
    marketingConsent: userId ? null : consent,
    userAgent: clip(req.headers.get("user-agent"), 200),
    createdAt: FieldValue.serverTimestamp(),
  });
  await snap.ref.update({ externalClickCount: FieldValue.increment(1) });

  return NextResponse.json({ ok: true });
}