import { Player } from "../types";

export type ClinicalTone = "critical" | "observe" | "safe" | "uncertain";

export interface LatchedVerdict {
  status: string;
  label: string;
  riskPct: number;
  kinematicPct: number;
  tone: ClinicalTone;
  isCritical: boolean;
}

export function getEffectiveVerdict(player: Player): LatchedVerdict {
  const history = player.history || [];
  const peakHistRisk = history.length > 0 ? Math.max(...history.map((h) => h.risk_score)) : 0;
  const effRisk = Math.max(player.risk_score || 0, peakHistRisk);
  const effKin = Math.max(player.kinematic_risk_score ?? player.risk_score ?? 0, peakHistRisk);

  const hadCritical = history.some(
    (h) => ["CRITICAL", "RED", "OUT (INJURED)"].includes(h.status) || h.risk_score >= 0.7
  );
  const hadHighRisk = history.some((h) => h.status === "HIGH RISK" || h.risk_score >= 0.45);

  let status = player.status || "SAFE";
  if (["CRITICAL", "RED", "OUT (INJURED)"].includes(status) || hadCritical) {
    status = "CRITICAL";
  } else if (status === "HIGH RISK" || hadHighRisk) {
    status = "HIGH RISK";
  }

  const tone = getStatusTone(status);
  const label = getStatusLabel(status);

  return {
    status,
    label,
    riskPct: Math.round(effRisk * 100),
    kinematicPct: Math.round(effKin * 100),
    tone,
    isCritical: tone === "critical",
  };
}

export function getStatusTone(status: string): ClinicalTone {
  switch (status) {
    case "CRITICAL":
    case "HIGH RISK":
    case "RED":
    case "OUT (INJURED)":
      return "critical";
    case "OBSERVE":
    case "WARNING":
    case "YELLOW":
      return "observe";
    case "ATHLETE_IDENTITY_UNCERTAIN":
    case "INSUFFICIENT_EVIDENCE":
      return "uncertain";
    default:
      return "safe";
  }
}

export function getStatusLabel(status: string): string {
  switch (status) {
    case "CRITICAL":
    case "RED":
    case "OUT (INJURED)":
      return "Critique";
    case "HIGH RISK":
      return "Risque élevé";
    case "OBSERVE":
    case "WARNING":
    case "YELLOW":
      return "À surveiller";
    case "ATHLETE_IDENTITY_UNCERTAIN":
      return "Identité incertaine";
    case "INSUFFICIENT_EVIDENCE":
      return "Preuve insuffisante";
    default:
      return "Normal";
  }
}

export function getBadgeClasses(tone: ClinicalTone): string {
  switch (tone) {
    case "critical":
      return "bg-[var(--status-critical-bg)] text-[var(--status-critical)] border-[var(--status-critical-border)]";
    case "observe":
      return "bg-[var(--status-observe-bg)] text-[var(--status-observe)] border-[var(--status-observe-border)]";
    case "uncertain":
      return "bg-[var(--status-uncertain-bg)] text-[var(--status-uncertain)] border-[var(--status-uncertain-border)]";
    default:
      return "bg-[var(--status-safe-bg)] text-[var(--status-safe)] border-[var(--status-safe-border)]";
  }
}

export function formatBodyRegionFr(region?: string): string {
  switch (region) {
    case "knee":
      return "Genou";
    case "full_body/fall":
      return "Chute / Corps entier";
    case "lower_limb/gait":
      return "Foulée / Membre inférieur";
    case "shoulder/upper_body":
      return "Épaule / Haut du corps";
    case "locomotion/deceleration":
      return "Décélération brutale";
    case "none":
    case "":
    case undefined:
      return "Aucune anomalie";
    default:
      return region;
  }
}

const INJURY_LABELS_FR: Record<string, string> = {
  acl_tear: "Rupture LCA",
  acl_surgery: "Chirurgie LCA",
  knee_instability: "Instabilité du genou",
  knee_surgery: "Chirurgie du genou",
  meniscus_tear: "Lésion méniscale",
  meniscus_surgery: "Chirurgie méniscale",
  thigh_muscle_strain: "Lésion musculaire cuisse",
  hamstring_strain: "Élongation ischio-jambiers",
  hamstring_tear: "Déchirure ischio-jambiers",
  calf_strain: "Lésion mollet",
  ankle_sprain: "Entorse cheville",
  ankle_surgery: "Chirurgie cheville",
  shoulder_dislocation: "Luxation épaule",
  shoulder_instability: "Instabilité épaule",
  shoulder_surgery: "Chirurgie épaule",
  metatarsal_fracture: "Fracture métatarse",
  muscle_fatigue: "Fatigue musculaire",
};

export function formatInjuryTagFr(tag: string): string {
  return INJURY_LABELS_FR[tag] || tag.replace(/_/g, " ");
}

export function formatTimestampShort(ts: string): string {
  if (!ts) return "—";
  if (ts.includes("T")) {
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }
  }
  return ts;
}
