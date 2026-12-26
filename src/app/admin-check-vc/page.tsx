"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithPopup, signOut } from "firebase/auth";
import { auth, provider } from "@/lib/firebase";

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [idToken, setIdToken] = useState("");
  const [googleEmail, setGoogleEmail] = useState("");

  // Step 1: Google sign-in. We only need a short-lived ID token for the server to verify,
  // so we sign out of Firebase straight away (admin stays separate from the normal user session).
  const handleGoogle = async () => {
    setError("");
    try {
      const res = await signInWithPopup(auth, provider);
      setIdToken(await res.user.getIdToken());
      setGoogleEmail(res.user.email || "");
      await signOut(auth);
    } catch (e: any) {
      const code = e?.code || "unknown";
      console.error("Admin Google sign-in failed:", e);
      const hint: Record<string, string> = {
        "auth/popup-closed-by-user": "The Google window closed before finishing. Allow pop-ups for this site, disable ad-blockers/privacy extensions for it, or use the 'already signed in' option below.",
        "auth/cancelled-popup-request": "Another sign-in window was already open. Close it and try again.",
        "auth/popup-blocked": "Your browser blocked the pop-up. Allow pop-ups for this site and try again.",
        "auth/unauthorized-domain": "This website address is not in Firebase → Authentication → Settings → Authorized domains. Add it there.",
        "auth/network-request-failed": "Network problem while contacting Google. Check your connection and try again.",
      };
      setError(`${hint[code] || "Google sign-in failed."} (${code})`);
    }
  };

  // Alternative to the pop-up: reuse a Google session that is already signed in on this site.
  const useExistingSession = async () => {
    setError("");
    const u = auth.currentUser;
    if (!u) { setError("No Google account is signed in on this browser. Sign in on the main site first, then come back here."); return; }
    try {
      setIdToken(await u.getIdToken(true));
      setGoogleEmail(u.email || "");
    } catch (e: any) { setError(`Could not use the signed-in account (${e?.code || "unknown"}).`); }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!idToken) { setError("Step 1: sign in with Google first."); return; }
    setLoading(true);

    try {
      // Credentials are verified on the server; the browser never sees them.
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, idToken }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.ok && data.token) {
        sessionStorage.setItem("adminAuth", "true");
        sessionStorage.setItem("adminUsername", username);
        sessionStorage.setItem("adminToken", data.token);
        router.push("/admin-check-vc/dashboard");
      } else {
        setError(data.error || "Invalid username or password");
      }
    } catch (error) {
      console.error("Login error:", error);
      setError("Login failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
        padding: "20px",
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: 420,
          width: "100%",
          textAlign: "center",
        }}
      >
        {/* Logo */}
        <div
          style={{
            width: 80,
            height: 80,
            background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
            borderRadius: "50%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 24px",
            fontSize: 40,
          }}
        >
          🔐
        </div>

        <h1 style={{ marginBottom: 8 }}>Admin Portal</h1>
        <p className="text-muted" style={{ marginBottom: 32 }}>
          Enter credentials to access dashboard
        </p>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: 20 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label className="form-label">Step 1 — Google account</label>
            {googleEmail ? (
              <div style={{ padding: "10px 12px", background: "#e8f5e9", borderRadius: 8, color: "#2e7d32", fontSize: 14, textAlign: "left" }}>
                ✓ {googleEmail}{" "}
                <button type="button" onClick={handleGoogle} style={{ border: 0, background: "none", color: "#555", textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>change</button>
              </div>
            ) : (
              <button type="button" className="btn btn-secondary btn-full" onClick={handleGoogle}>Sign in with Google</button>
            )}
            {!googleEmail && (
              <button type="button" onClick={useExistingSession} style={{ border: 0, background: "none", color: "#555", textDecoration: "underline", cursor: "pointer", fontSize: 12, marginTop: 6 }}>
                Already signed in with Google on this site? Use that account
              </button>
            )}
          </div>

          <div className="form-group">
            <label className="form-label">Step 2 — Username</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username"
              required
              autoFocus
            />
          </div>

          <div className="form-group">
            <label className="form-label">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn btn-primary btn-full"
            style={{ marginTop: 16, fontSize: 16, padding: "14px 20px" }}
          >
            {loading ? (
              <>
                <div className="spinner"></div>
                Signing in...
              </>
            ) : (
              "🔓 Sign In"
            )}
          </button>
        </form>

        <p className="text-small text-muted" style={{ marginTop: 24 }}>
          Authorized access only
        </p>
      </div>
    </div>
  );
}