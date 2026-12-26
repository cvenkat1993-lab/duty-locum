// src/app/api/admin/external/route.ts
// All admin actions for external listings. Uses the Admin SDK (bypasses Firestore rules),
// so the public Firestore rules for `jobs` can stay strict.
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAdminRequest } from "@/lib/adminAuth";
import {
  DAY_MS, DEFAULT_EXTERNAL_SETTINGS, EXTERNAL_LABEL, dupKeyForJob, dupKeyForSource, isExpiredJob, parseCsv, toMillis, validateRows,
  type ExternalSettings,
} from "@/lib/externalListings";

export const runtime = "nodejs";
export const maxDuration = 60;

const settingsRef = () => adminDb.collection("settings").doc("externalListings");

async function getSettings(): Promise<ExternalSettings> {
  const s = await settingsRef().get();
  return { ...DEFAULT_EXTERNAL_SETTINGS, ...(s.exists ? (s.data() as Partial<ExternalSettings>) : {}) };
}

async function deleteJobs(ids: string[]) {
  for (let i = 0; i < ids.length; i += 400) {
    const b = adminDb.batch();
    ids.slice(i, i + 400).forEach((id) => b.delete(adminDb.collection("jobs").doc(id)));
    await b.commit();
  }
}

/** Only ever touch listings that are external — never a doctor-posted job. */
async function onlyExternalIds(ids: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids.slice(0, 2000)) {
    if (!/^[A-Za-z0-9]{10,40}$/.test(id)) continue;
    const s = await adminDb.collection("jobs").doc(id).get();
    if (s.exists && (s.data() as any).listingType === "external") out.push(id);
  }
  return out;
}

const pick = (id: string, d: any) => ({
  id, title: d.title, hospitalName: d.hospitalName, pincode: d.pincode, workType: d.workType,
  sourceName: d.sourceName, sourceUrl: d.sourceUrl, verifiedByHospital: !!d.verifiedByHospital,
  expiresAtMs: d.expiresAtMs ?? null, importBatchId: d.importBatchId ?? null, importedAtMs: d.importedAtMs ?? 0,
  externalClickCount: d.externalClickCount ?? 0,
});

async function listExternal(settings: ExternalSettings) {
  const snap = await adminDb.collection("jobs").where("listingType", "==", "external").get();
  let docs = snap.docs;
  let cleaned = 0;
  if (settings.autoDeleteAfterDays > 0) {
    const cutoff = Date.now() - settings.autoDeleteAfterDays * DAY_MS;
    const stale = docs.filter((d) => (toMillis((d.data() as any).expiresAtMs) ?? Infinity) < cutoff);
    if (stale.length) { await deleteJobs(stale.map((d) => d.id)); cleaned = stale.length; docs = docs.filter((d) => !stale.includes(d)); }
  }
  const jobs = docs.map((d) => pick(d.id, d.data())).sort((a, b) => b.importedAtMs - a.importedAtMs);
  return { jobs, cleaned };
}

export async function POST(req: Request) {
  if (!verifyAdminRequest(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 }); }

  try {
    switch (body.action) {
      case "list": {
        const settings = await getSettings();
        const { jobs, cleaned } = await listExternal(settings);
        return NextResponse.json({ ok: true, settings, jobs, cleaned });
      }

      case "saveSettings": {
        const clean: ExternalSettings = {
          defaultExpiryDays: Math.min(365, Math.max(1, Math.round(Number(body.settings?.defaultExpiryDays) || 30))),
          autoDeleteAfterDays: Math.min(365, Math.max(0, Math.round(Number(body.settings?.autoDeleteAfterDays) || 0))),
        };
        await settingsRef().set(clean, { merge: true });
        return NextResponse.json({ ok: true, settings: clean });
      }

      case "import": {
        const csv = typeof body.csv === "string" ? body.csv : "";
        if (!csv || csv.length > 3_000_000) return NextResponse.json({ ok: false, error: "CSV missing or too large" }, { status: 400 });
        const settings = await getSettings();
        const { jobs: existing } = await listExternal({ ...settings, autoDeleteAfterDays: 0 });
        const keys = new Set<string>();
        existing.forEach((j) => {
          if (j.sourceUrl) keys.add(dupKeyForSource(j.sourceUrl));
          if (j.hospitalName && j.title) keys.add(dupKeyForJob(j.hospitalName, j.title, j.pincode || ""));
        });
        // Server re-validates the raw CSV: the client's preview is never trusted.
        const { rows, headerErrors } = validateRows(parseCsv(csv), { defaultExpiryDays: settings.defaultExpiryDays, existingKeys: keys });
        if (headerErrors.length) return NextResponse.json({ ok: false, error: headerErrors.join("; ") }, { status: 400 });
        const valid = rows.filter((r) => r.job);
        const geo: Record<string, { lat: number; lng: number }> = {};
        for (const [pin, g] of Object.entries(body.geo || {}) as any) {
          if (/^[1-9]\d{5}$/.test(pin) && Math.abs(g?.lat) <= 90 && Math.abs(g?.lng) <= 180) geo[pin] = { lat: Number(g.lat), lng: Number(g.lng) };
        }
        const batchId = `batch_${new Date().toISOString().slice(0, 10)}_${Date.now().toString(36)}`;
        const now = Date.now();
        let noGeo = 0;
        for (let i = 0; i < valid.length; i += 400) {
          const wb = adminDb.batch();
          valid.slice(i, i + 400).forEach(({ job: j }) => {
            const g = j!.lat !== undefined ? { lat: j!.lat!, lng: j!.lng! } : geo[j!.pincode];
            if (!g) noGeo++;
            wb.set(adminDb.collection("jobs").doc(), {
              title: j!.title, hospitalName: j!.hospitalName, hospitalType: j!.hospitalType, pincode: j!.pincode, workType: j!.workType,
              ...(j!.department && { department: j!.department }),
              ...(j!.payscale && { payscale: j!.payscale }),
              ...(j!.remarks && { remarks: j!.remarks }),
              ...(j!.requiredDate && { requiredDate: j!.requiredDate }),
              ...(g && { hospGeo: g, ...(j!.lat === undefined && { geoApprox: true }) }),
              listingType: "external", postedByLabel: EXTERNAL_LABEL,
              sourceName: j!.sourceName, sourceUrl: j!.sourceUrl,
              ...(j!.applyUrl && { applyUrl: j!.applyUrl }),
              ...(j!.applyEmail && { applyEmail: j!.applyEmail }),
              ...(j!.applyPhone && { applyPhone: j!.applyPhone }),
              verifiedByHospital: false, claimStatus: "unclaimed",
              expiresAtMs: j!.expiresAtMs, importBatchId: batchId, importedAtMs: now,
              isAdminListed: true, externalClickCount: 0,
              createdAt: FieldValue.serverTimestamp(),
            });
          });
          await wb.commit();
        }
        return NextResponse.json({ ok: true, imported: valid.length, skipped: rows.length - valid.length, batchId, noGeo });
      }

      case "extend": {
        const [id] = await onlyExternalIds([String(body.id)]);
        const days = Math.min(365, Math.round(Number(body.days)));
        if (!id || !(days > 0)) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
        const ref = adminDb.collection("jobs").doc(id);
        const cur = toMillis(((await ref.get()).data() as any).expiresAtMs) ?? Date.now();
        await ref.update({ expiresAtMs: Math.max(Date.now(), cur) + days * DAY_MS });
        return NextResponse.json({ ok: true });
      }

      case "setVerified": {
        const [id] = await onlyExternalIds([String(body.id)]);
        if (!id) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
        const v = body.value === true;
        await adminDb.collection("jobs").doc(id).update({ verifiedByHospital: v, claimStatus: v ? "claimed" : "unclaimed" });
        return NextResponse.json({ ok: true });
      }

      case "delete": {
        const ids = await onlyExternalIds(Array.isArray(body.ids) ? body.ids.map(String) : []);
        await deleteJobs(ids);
        return NextResponse.json({ ok: true, deleted: ids.length });
      }

      case "deleteExpired": {
        const snap = await adminDb.collection("jobs").where("listingType", "==", "external").get();
        const ids = snap.docs.filter((d) => isExpiredJob(d.data())).map((d) => d.id);
        await deleteJobs(ids);
        return NextResponse.json({ ok: true, deleted: ids.length });
      }

      case "deleteBatch": {
        const snap = await adminDb.collection("jobs").where("importBatchId", "==", String(body.batchId)).get();
        const ids = snap.docs.filter((d) => (d.data() as any).listingType === "external").map((d) => d.id);
        await deleteJobs(ids);
        return NextResponse.json({ ok: true, deleted: ids.length });
      }

      case "exportLeads": {
        const snap = await adminDb.collection("externalClicks").orderBy("createdAt", "desc").limit(5000).get();
        const rows = snap.docs.map((d) => { const x: any = d.data(); return {
          When: x.createdAt?.toDate?.()?.toISOString() || "", Job: x.jobTitle || "", Hospital: x.hospitalName || "", City: x.city || "",
          Source: x.sourceName || "", Type: x.guest ? "Guest" : "Logged-in user", "User ID": x.userId || "",
          Name: x.name || "", Phone: x.phone || "", Specialty: x.specialty || "", "Marketing consent": x.marketingConsent ? "Yes" : "",
        }; });
        return NextResponse.json({ ok: true, rows });
      }

      default:
        return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
    }
  } catch (e: any) {
    console.error("admin/external error", e);
    return NextResponse.json({ ok: false, error: e?.message || "server error" }, { status: 500 });
  }
}