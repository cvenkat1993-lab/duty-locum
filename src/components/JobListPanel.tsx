"use client";

import MapPinButton from "@/components/MapPinButton";
import PostedByBadge from "@/components/PostedByBadge";
import ExternalApplyButton from "@/components/ExternalApplyButton";

import { Job } from "@/types/job";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { jobPath } from "@/lib/jobSlug";
import { cardNavProps } from "@/lib/cardNav";
import { signInWithPopup } from "firebase/auth";
import { saveUserOnLogin } from "@/lib/saveUserOnLogin";
import { auth, provider } from "@/lib/firebase";
import { useState } from "react";

export default function JobListPanel({
  jobs,
  isLoggedIn,
  onApply,
  appliedJobIds = new Set(),
  highlightedJobId = null,
}: {
  jobs: Job[];
  isLoggedIn: boolean;
  onApply: (job: Job) => void;
  appliedJobIds?: Set<string>;
  highlightedJobId?: string | null;
}) {
  const router = useRouter();
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const formatDate = (timestamp: any) => {
    if (!timestamp) return "N/A";
    try {
      const date = timestamp.toDate();
      return date.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    } catch {
      return "N/A";
    }
  };

  const handleLoginAndApply = async () => {
    if (isLoggingIn) return;
    
    setIsLoggingIn(true);
    
    try {
      const result = await signInWithPopup(auth, provider);
      await saveUserOnLogin(result.user);
      // User is now logged in, the parent component will re-render
      // and show the "Express Interest" button instead
    } catch (error: any) {
      // Silent handling for user cancellations — not a real error
      if (
        error.code === 'auth/cancelled-popup-request' ||
        error.code === 'auth/popup-closed-by-user'
      ) {
        return;
      }

      if (error.code === 'auth/popup-blocked') {
        alert("Pop-up blocked! Please allow pop-ups for this site, or click the profile icon to login.");
        return;
      }

      // Only log genuinely unexpected errors
      console.error("Login error:", error.code, error.message);
      alert("Login failed. Please try again or use the profile menu to login.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  if (!jobs.length) {
    return (
      <div className="card text-center" style={{ padding: 40 }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🔍</div>
        <p className="text-muted">No jobs found</p>
        <p className="text-small text-muted">
          Try clicking on a location marker or searching for a hospital
        </p>
      </div>
    );
  }

  return (
    <div style={{ height: "100%", overflow: "auto" }}>
      <h3 style={{ marginBottom: 16 }}>
        {jobs.length} Opening{jobs.length !== 1 ? "s" : ""}
      </h3>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {jobs.map((job) => {
          const nav = cardNavProps(jobPath(job));
          return (
          <div
            key={job.id}
            id={`job-card-${job.id}`}
            className="card"
            onClick={nav.onClick}
            style={{
              ...nav.style,
              ...(highlightedJobId === job.id ? {
                border: "2px solid #1a73e8",
                boxShadow: "0 0 0 3px rgba(26,115,232,0.15)",
              } : {}),
            }}
          >
            <h4 style={{ margin: 0, marginBottom: 8 }}>
              <Link href={jobPath(job)} target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none" }}>{job.title}</Link>
            </h4>

            <div style={{ marginBottom: 12 }}>
              <p className="font-bold" style={{ margin: "4px 0", display: "flex", alignItems: "center", gap: 6 }}>
                {job.hospitalName}
                <MapPinButton job={job} />
              </p>
              <div style={{ marginTop: 4 }}>
                <PostedByBadge label={(job as any).postedByLabel || "Doctor"} />
              </div>
              <p className="text-small text-muted" style={{ margin: "4px 0" }}>
                {job.hospitalType} • {job.pincode}
              </p>
              {(job as any).listingType === "external" && (job as any).sourceName && (
                <p className="text-small text-muted" style={{ margin: "2px 0" }}>Via {(job as any).sourceName}</p>
              )}
            </div>

            {job.department && (
              <p className="text-small" style={{ margin: "4px 0" }}>
                <strong>Department:</strong> {job.department}
              </p>
            )}

            {job.workType && (
              <p className="text-small" style={{ margin: "4px 0" }}>
                <strong>Work Type:</strong> {job.workType}
              </p>
            )}

            {job.payscale && (
              <p className="text-small" style={{ margin: "4px 0" }}>
                <strong>Payscale:</strong> {job.payscale}
              </p>
            )}

            {/* Dates */}
            <div style={{ 
              padding: "8px 10px", 
              background: "#f5f5f5", 
              borderRadius: 4,
              marginTop: 8,
              fontSize: 12
            }}>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                <div>
                  <span className="text-muted">Posted:</span>{" "}
                  <strong>{formatDate(job.createdAt)}</strong>
                </div>
                {job.requiredDate && (
                  <div>
                    <span className="text-muted">Required by:</span>{" "}
                    <strong>
                      {typeof job.requiredDate === 'string' 
                        ? job.requiredDate 
                        : formatDate(job.requiredDate)}
                    </strong>
                  </div>
                )}
              </div>
            </div>

            {job.remarks && (
              <p className="text-small text-muted" style={{ margin: "8px 0 0 0" }}>
                {job.remarks}
              </p>
            )}

            <div className="divider" style={{ margin: "12px 0" }}></div>

            {(job as any).listingType === "external" ? (
              <ExternalApplyButton job={job as any} fullWidth showNotice />
            ) : isLoggedIn ? (
              appliedJobIds.has(job.id) ? (
                <div>
                  <button
                    disabled
                    className="btn btn-secondary btn-full"
                    style={{ cursor: "not-allowed", opacity: 0.7 }}
                  >
                    ✓ Already Applied
                  </button>
                  <button
                    onClick={() => router.push("/applied-jobs")}
                    className="btn btn-primary btn-full"
                    style={{ marginTop: 8 }}
                  >
                    View Status
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => onApply(job)}
                  className="btn btn-primary btn-full"
                >
                  Express Interest
                </button>
              )
            ) : (
              <button
                onClick={handleLoginAndApply}
                disabled={isLoggingIn}
                className="btn btn-primary btn-full"
              >
                {isLoggingIn ? (
                  <>
                    <div className="spinner"></div>
                    Signing in...
                  </>
                ) : (
                  "🔒 Login to Apply"
                )}
              </button>
            )}
          </div>
          );
        })}
      </div>
    </div>
  );
}
