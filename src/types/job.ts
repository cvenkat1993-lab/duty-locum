import { Timestamp } from "firebase/firestore";

export interface Job {
  /** Firestore document ID */
  id: string;

  /** Job basics */
  title: string;
  department?: string;
  workType: "Full-time" | "Part-time" | "Contract" | "Locum";

  /** Hospital details */
  hospitalName: string;
  hospitalType: "Hospital" | "Clinic" | "Nursing Home" | "Diagnostic Center" | "Medical Center" | "Other";
  pincode: string;

  /** Geo location (from Google Places) */
  hospGeo?: {
    lat: number;
    lng: number;
  };

  /** Hiring & contact */
  payscale?: string;
  contact?: string;      // email
  /** Optional: external (sourced) listings have no contact number */
  contactNo?: string;

  /** Additional info */
  remarks?: string;

  /** When doctor is required */
  requiredDate?: string | Timestamp;

  /** Audit */
  recruiterId?: string;
  recruiterEmail?: string;
  createdAt?: Timestamp;

  // ── External / sourced listings (all optional; missing listingType = "direct") ──
  listingType?: "direct" | "external";
  postedByLabel?: string;
  sourceName?: string;
  sourceUrl?: string;
  applyUrl?: string;
  applyEmail?: string;
  applyPhone?: string;
  /** false until the hospital confirms the listing */
  verifiedByHospital?: boolean;
  claimStatus?: "unclaimed" | "pending" | "claimed";
  /** Epoch ms. Listings with a past value are treated as expired. */
  expiresAtMs?: number;
  importBatchId?: string;
  importedAtMs?: number;
  isAdminListed?: boolean;
  externalClickCount?: number;
  geoApprox?: boolean;
}
