"use client";
// src/components/ExternalApplyButton.tsx
// "Apply on hospital site" for externally sourced listings.
//  • logged in  → logs click, opens the hospital's apply link
//  • guest      → asks name / phone / specialty + consent once (remembered on this device), then opens link
import { useEffect, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, signInWithPopup } from "firebase/auth";
import { auth, provider } from "@/lib/firebase";
import { saveUserOnLogin } from "@/lib/saveUserOnLogin";

interface Props {
  job: {
    id: string; title?: string; hospitalName?: string; sourceName?: string;
    applyUrl?: string; applyEmail?: string; applyPhone?: string;
  };
  size?: "sm" | "md";
  fullWidth?: boolean;
  showNotice?: boolean;
}

const GUEST_KEY = "dl_ext_guest_v1";

export default function ExternalApplyButton({ job, size = "md", fullWidth = false, showNotice = false }: Props) {
  const [uid, setUid] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ name: "", phone: "", specialty: "", consent: false });

  useEffect(() => onAuthStateChanged(auth, (u) => { setUid(u?.uid ?? null); setReady(true); }), []);

  const target = job.applyUrl ? "url" : job.applyEmail ? "email" : job.applyPhone ? "phone" : null;
  if (!target) return null;

  const label = target === "url" ? "Apply on hospital site ↗" : target === "email" ? "Apply by email ✉" : "Call to apply 📞";

  const go = () => {
    if (target === "url") window.open(job.applyUrl, "_blank", "noopener,noreferrer");
    else if (target === "email") {
      const subj = encodeURIComponent(`Application: ${job.title || "Doctor"} (via Dutylocum)`);
      window.location.href = `mailto:${job.applyEmail}?subject=${subj}`;
    } else window.location.href = `tel:+91${job.applyPhone}`;
  };

  const log = (payload: Record<string, any>) => {
    try {
      fetch("/api/external-click", {
        method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
        body: JSON.stringify({ jobId: job.id, ...payload }),
      }).catch(() => {});
    } catch { /* never block the user */ }
  };

  const readGuest = () => {
    try { const raw = localStorage.getItem(GUEST_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
  };

  const onClick = () => {
    if (uid) { log({ userId: uid }); go(); return; }
    const g = readGuest();
    if (g?.name && g?.phone && g?.consent) { log(g); go(); return; }
    if (g) setForm((f) => ({ ...f, ...g, consent: false }));
    setErr(""); setOpen(true);
  };

  const submitGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    const phone = form.phone.replace(/\D/g, "").slice(-10);
    if (form.name.trim().length < 2) return setErr("Please enter your name.");
    if (!/^[6-9]\d{9}$/.test(phone)) return setErr("Enter a valid 10-digit mobile number.");
    if (!form.consent) return setErr("Please tick the consent box to continue.");
    const data = { name: form.name.trim(), phone, specialty: form.specialty.trim(), consent: true };
    try { localStorage.setItem(GUEST_KEY, JSON.stringify(data)); } catch { /* ignore */ }
    log(data);
    setOpen(false);
    go(); // still inside the user's click/submit gesture → not popup-blocked
  };

  const signIn = async () => {
    setBusy(true); setErr("");
    try { const r = await signInWithPopup(auth, provider); await saveUserOnLogin(r.user); setOpen(false); }
    catch (e: any) {
      if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") setErr("Sign-in failed. You can continue as a guest instead.");
    } finally { setBusy(false); }
  };

  if (!ready) return null;
  const pad = size === "sm" ? "8px 14px" : "10px 22px";

  return (
    <>
      <button
        onClick={onClick}
        className={`btn btn-primary${fullWidth ? " btn-full" : ""}`}
        style={{ fontSize: size === "sm" ? 13 : 15, padding: pad, whiteSpace: "nowrap" }}
      >
        {label}
      </button>
      {showNotice && (
        <p className="text-small text-muted" style={{ margin: "8px 0 0", maxWidth: 420 }}>
          You'll apply directly on {job.sourceName ? job.sourceName : "the hospital's site"}. Dutylocum is not part of the hiring process for this listing.
        </p>
      )}

      {open && (
        <div
          role="dialog" aria-modal="true" onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <form onSubmit={submitGuest} onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", borderRadius: 12, padding: 20, width: "100%", maxWidth: 400, boxShadow: "0 10px 40px rgba(0,0,0,.25)" }}>
            <h3 style={{ margin: "0 0 4px" }}>Continue to apply</h3>
            <p className="text-small text-muted" style={{ margin: "0 0 14px" }}>
              {job.hospitalName ? `${job.hospitalName} — ` : ""}tell us who you are, then we'll take you to the application.
            </p>

            <div className="form-group"><label className="form-label">Full name</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></div>
            <div className="form-group"><label className="form-label">Mobile number</label>
              <input value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" placeholder="10-digit mobile" /></div>
            <div className="form-group"><label className="form-label">Specialty (optional)</label>
              <input value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} placeholder="e.g. Cardiology" /></div>

            <label style={{ display: "flex", gap: 8, fontSize: 12.5, color: "#555", margin: "6px 0 12px", alignItems: "flex-start" }}>
              <input type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} style={{ marginTop: 3 }} />
              <span>I agree that Dutylocum may contact me about relevant doctor openings. See our <Link href="/privacy-policy" target="_blank">Privacy Policy</Link>.</span>
            </label>

            {err && <p style={{ color: "#c62828", fontSize: 13, margin: "0 0 10px" }}>{err}</p>}

            <button type="submit" className="btn btn-primary btn-full">{label}</button>
            <button type="button" onClick={signIn} disabled={busy} className="btn btn-secondary btn-full" style={{ marginTop: 8 }}>
              {busy ? "Signing in…" : "Or sign in with Google instead"}
            </button>
            <button type="button" onClick={() => setOpen(false)} style={{ background: "none", border: 0, color: "#777", width: "100%", marginTop: 8, cursor: "pointer", fontSize: 13 }}>Cancel</button>
          </form>
        </div>
      )}
    </>
  );
}
