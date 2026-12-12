"use client";
import React, { useState, useMemo } from "react";
import {
  ArrowLeft, CheckCircle2, Loader2, PenTool, ShieldAlert, ShieldCheck
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine
} from "recharts";
import { Player } from "../types";
import { KagglePlayer } from "../app/page";
import { formatBodyRegionFr, formatInjuryTagFr, getBadgeClasses, getEffectiveVerdict, getStatusLabel, getStatusTone } from "../lib/status";

interface PlayerDetailViewProps {
  player: Player;
  onBack: () => void;
  serverUrl: string;
  kaggleData: KagglePlayer[];
}

export default function PlayerDetailView({ player, onBack, serverUrl, kaggleData }: PlayerDetailViewProps) {
  const [doctorName, setDoctorName] = useState("Dr. Safety");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [signed, setSigned] = useState(false);
  const [signError, setSignError] = useState("");

  const history = useMemo(() => player?.history ?? [], [player?.history]);

  const compactEvents = useMemo(() => {
    const out: { timestamp: string; status: string; riskPct: number; count: number }[] = [];
    for (const entry of [...history].reverse()) {
      const pct = Math.round(entry.risk_score * 100);
      const last = out[out.length - 1];
      if (last && last.status === entry.status && Math.abs(last.riskPct - pct) <= 5) {
        last.count += 1;
      } else {
        out.push({ timestamp: entry.timestamp, status: entry.status, riskPct: pct, count: 1 });
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [history]);

  const chartData = useMemo(
    () =>
      history.slice(-30).map((h, i) => ({
        idx: i + 1,
        risk: Math.round(h.risk_score * 100),
      })),
    [history]
  );

  if (!player) return null;

  const verdict = getEffectiveVerdict(player);
  const kaggleMatch = kaggleData.find((k) => k.id === player.id);
  const ev = player.evidence;

  const f = player.features || {
    knee_angle_left: 180,
    knee_angle_right: 180,
    ankle_angle_left: 90,
    ankle_angle_right: 90,
    speed: 0,
    imbalance: 0,
    asymmetry_index: 0,
    limp_detected: false,
    sudden_stop_detected: false,
    fall_detected: false,
    unstable_knee_detected: false,
    shoulder_tilt_detected: false,
    shoulder_guarding_detected: false,
  };

  // Anatomical diagram highlights aligned with latched session verdict
  const shoulderAlert = f.shoulder_tilt_detected || f.shoulder_guarding_detected;
  const kneeAlert = f.unstable_knee_detected || (verdict.isCritical && !shoulderAlert && !f.fall_detected);
  const ankleAlert = f.limp_detected;
  const hipAlert = f.fall_detected || f.imbalance > 0.14 || verdict.isCritical;

  const colShoulder = shoulderAlert ? "#B91C1C" : "#15803D";
  const colHip = hipAlert ? "#B45309" : "#15803D";
  const colKnee = kneeAlert ? "#B91C1C" : ankleAlert ? "#B45309" : "#15803D";
  const colAnkle = ankleAlert ? "#B45309" : "#15803D";

  const anomaliesList: string[] = [];
  if (f.fall_detected) anomaliesList.push("chute / perte d'équilibre");
  if (kneeAlert) anomaliesList.push("instabilité / flexion critique du genou");
  if (f.limp_detected) anomaliesList.push("asymétrie de la foulée / boiterie");
  if (f.sudden_stop_detected) anomaliesList.push("décélération brutale");
  if (shoulderAlert) anomaliesList.push("déséquilibre / protection de l'épaule");

  const computedDescription =
    anomaliesList.length > 0
      ? `Analyse biomécanique : ${anomaliesList.join(", ")}. Risque cinématique ${verdict.kinematicPct}%, risque contextuel ${verdict.riskPct}%.`
      : `Surveillance biomécanique sans anomalie majeure (risque ${verdict.riskPct}%).`;

  const computedTreatment =
    kneeAlert || ankleAlert
      ? "Évaluation orthopédique du genou/membre inférieur, protocole RICE (repos, glace, compression, élévation) et imagerie si douleur persistante."
      : shoulderAlert
      ? "Immobilisation relative de l'épaule, cryothérapie et examen clinique articulaire."
      : "Suivi préventif standard et contrôle de la charge d'entraînement.";

  const handleSignRapport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorName.trim()) {
      setSignError("Veuillez saisir le nom du médecin responsable.");
      return;
    }
    setSignError("");
    setSubmitting(true);
    try {
      const res = await fetch(`${serverUrl}/sign-rapport`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player_id: player.id,
          player_name: player.name,
          doctor_name: doctorName.trim(),
          status: verdict.status,
          description: computedDescription,
          treatment_plan: computedTreatment,
          comments: comments.trim() || "Validation clinique suite à l'analyse vidéo.",
          timestamp: new Date().toLocaleTimeString(),
          recovery_duration: verdict.isCritical ? "À évaluer (examen clinique)" : "0 jours",
          confidence_score: Math.round((player.pose_confidence ?? 0.85) * 100),
          return_training_date: verdict.isCritical ? "Après avis médical" : "Immédiat",
          return_match_date: verdict.isCritical ? "Après avis médical" : "Immédiat",
          early_return_risk: verdict.isCritical ? "Élevé" : "Faible",
          rehab_phases: verdict.isCritical ? "Phase 1 : Examen clinique & repos | Phase 2 : Réathlétisation" : "Entraînement normal",
          workload_progression: verdict.isCritical ? "0% charge jusqu'au bilan" : "100% charge standard",
          health_score: Math.max(10, 100 - verdict.riskPct),
        }),
      });
      if (res.ok) {
        setSigned(true);
      } else {
        setSignError("Le serveur n'a pas pu enregistrer le rapport. Réessayez.");
      }
    } catch {
      setSignError("Erreur réseau lors de la génération du rapport PDF.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <article className="space-y-6">
      {/* Clinical Dossier Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[var(--border-default)]">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Retour à l'analyse vidéo"
            className="mt-0.5 h-9 w-9 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-primary)] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                {player.name}
              </h1>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                #{player.number}
              </span>
              {player.track_id && (
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-[var(--accent-data-soft)] text-[var(--accent-data)]">
                  Track #{player.track_id}
                </span>
              )}
            </div>
            <p className="text-sm text-[var(--ink-secondary)] mt-0.5">
              {player.club || "Botola Pro"} — {player.position}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-xs text-[var(--ink-muted)]">Cinématique / Contextuel</div>
            <div className="text-sm font-mono tabular-nums font-semibold text-[var(--ink-primary)]">
              {verdict.kinematicPct}% / {verdict.riskPct}%
            </div>
          </div>
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${getBadgeClasses(verdict.tone)}`}>
            {verdict.isCritical ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            {verdict.label}
          </span>
        </div>
      </header>

      {/* Two-Zone Editorial Medical Dossier */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT (7 cols): Visual Capture + Risk Trajectory + Key Transitions */}
        <div className="lg:col-span-7 space-y-6">
          {/* Incident Capture Panel */}
          <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-default)] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                Capture de l&apos;incident et preuves visuelles
              </h2>
              {ev?.timestamp_s != null && (
                <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                  Pic à {ev.timestamp_s} s
                </span>
              )}
            </div>

            <div className="bg-[var(--bg-viewport)] aspect-video flex items-center justify-center">
              {player.injury_image_url ? (
                <img
                  src={`${serverUrl}${player.injury_image_url}`}
                  alt={`Capture biomécanique pour ${player.name}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <p className="text-xs text-slate-400 px-6 text-center">
                  Aucune image d&apos;incident critique capturée sur cette session.
                </p>
              )}
            </div>

            {ev && (
              <dl className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-default)] border-t border-[var(--border-default)] text-xs">
                <div className="p-3">
                  <dt className="text-[var(--ink-muted)]">Identité</dt>
                  <dd className={`mt-0.5 font-medium ${ev.identity_status === "CONFIRMED" ? "text-[var(--status-safe)]" : "text-[var(--status-observe)]"}`}>
                    {ev.identity_status === "CONFIRMED" ? "Confirmée" : "Incertaine"}
                  </dd>
                </div>
                <div className="p-3">
                  <dt className="text-[var(--ink-muted)]">Zone</dt>
                  <dd className="mt-0.5 font-medium text-[var(--ink-primary)]">{formatBodyRegionFr(ev.body_region)}</dd>
                </div>
                <div className="p-3">
                  <dt className="text-[var(--ink-muted)]">Confiance pose</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink-primary)]">
                    {Math.round(ev.pose_confidence * 100)}%
                  </dd>
                </div>
                <div className="p-3">
                  <dt className="text-[var(--ink-muted)]">Confiance suivi</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink-primary)]">
                    {Math.round(ev.tracking_confidence * 100)}%
                  </dd>
                </div>
              </dl>
            )}
          </section>

          {/* Risk Trajectory & Deduplicated Transitions */}
          <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)]">
            <div className="p-5">
              <div className="flex items-baseline justify-between mb-4">
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Courbe d&apos;évolution du risque
                </h2>
                <span className="text-xs text-[var(--ink-muted)]">Seuil critique à 70%</span>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="clinicalRiskFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#C81E1E" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#C81E1E" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="idx" stroke="#646B75" fontSize={11} tickLine={false} />
                    <YAxis domain={[0, 100]} stroke="#646B75" fontSize={11} tickLine={false} unit="%" />
                    <ReferenceLine y={70} stroke="#991B1B" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        borderColor: "#DCDED9",
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: "#14171A",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="risk"
                      name="Risque (%)"
                      stroke="#C81E1E"
                      strokeWidth={2}
                      fill="url(#clinicalRiskFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-5">
              <div className="flex items-baseline justify-between mb-3">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Transitions clés de la session
                </h3>
                <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                  {compactEvents.length} {compactEvents.length > 1 ? "transitions" : "transition"}
                </span>
              </div>
              {compactEvents.length === 0 ? (
                <p className="text-xs text-[var(--ink-muted)]">Aucune transition enregistrée.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-default)] text-xs">
                  {compactEvents.map((item, i) => {
                    const tone = getStatusTone(item.status);
                    return (
                      <li key={i} className="py-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium border ${getBadgeClasses(tone)}`}>
                            {getStatusLabel(item.status)}
                          </span>
                          {item.count > 1 && (
                            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                              ×{item.count}
                            </span>
                          )}
                        </div>
                        <span className="font-mono tabular-nums font-medium text-[var(--ink-primary)]">
                          {item.riskPct}%
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT (5 cols): Anatomical Assessment + Factors + PDF Sign-Off */}
        <div className="lg:col-span-5 space-y-6">
          {/* Anatomical Joint Summary */}
          <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                Bilan articulaire ({verdict.isCritical ? "pic incident" : "actuel"})
              </h2>
              <div className="flex items-center gap-3 text-[11px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#15803D]" /> Normal
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#B91C1C]" /> Alerte
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-5 flex items-center justify-center rounded-[6px] bg-[var(--bg-canvas)] border border-[var(--border-default)] py-3">
                <svg viewBox="0 0 180 220" className="w-32 h-40" role="img" aria-label="Schéma articulaire de l'athlète">
                  <circle cx="90" cy="28" r="13" fill="none" stroke="#454C56" strokeWidth="2.2" />
                  <line x1="90" y1="41" x2="90" y2="114" stroke="#646B75" strokeWidth="2.5" />
                  <line x1="58" y1="56" x2="122" y2="56" stroke={colShoulder} strokeWidth="3" />
                  <line x1="58" y1="56" x2="44" y2="96" stroke={colShoulder} strokeWidth="2.5" />
                  <line x1="44" y1="96" x2="52" y2="128" stroke={colShoulder} strokeWidth="2.5" />
                  <line x1="122" y1="56" x2="136" y2="96" stroke={colShoulder} strokeWidth="2.5" />
                  <line x1="136" y1="96" x2="128" y2="128" stroke={colShoulder} strokeWidth="2.5" />
                  <line x1="68" y1="114" x2="112" y2="114" stroke={colHip} strokeWidth="3" />
                  <line x1="68" y1="114" x2="64" y2="162" stroke={colKnee} strokeWidth="3" />
                  <line x1="64" y1="162" x2="62" y2="204" stroke={colAnkle} strokeWidth="3" />
                  <line x1="112" y1="114" x2="116" y2="162" stroke={colKnee} strokeWidth="3" />
                  <line x1="116" y1="162" x2="118" y2="204" stroke={colAnkle} strokeWidth="3" />
                  <circle cx="58" cy="56" r="4.5" fill={colShoulder} />
                  <circle cx="122" cy="56" r="4.5" fill={colShoulder} />
                  <circle cx="68" cy="114" r="4.5" fill={colHip} />
                  <circle cx="112" cy="114" r="4.5" fill={colHip} />
                  <circle cx="64" cy="162" r="5.5" fill={colKnee} />
                  <circle cx="116" cy="162" r="5.5" fill={colKnee} />
                  <circle cx="62" cy="204" r="4.5" fill={colAnkle} />
                  <circle cx="118" cy="204" r="4.5" fill={colAnkle} />
                </svg>
              </div>

              <dl className="sm:col-span-7 divide-y divide-[var(--border-default)] text-xs">
                <div className="py-2 flex justify-between">
                  <dt className="text-[var(--ink-muted)]">Genou gauche</dt>
                  <dd className={`font-mono tabular-nums font-semibold ${kneeAlert ? "text-[var(--status-critical)]" : "text-[var(--ink-primary)]"}`}>
                    {f.knee_angle_left}°
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-[var(--ink-muted)]">Genou droit</dt>
                  <dd className={`font-mono tabular-nums font-semibold ${kneeAlert ? "text-[var(--status-critical)]" : "text-[var(--ink-primary)]"}`}>
                    {f.knee_angle_right}°
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-[var(--ink-muted)]">Cheville gauche</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">{f.ankle_angle_left}°</dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-[var(--ink-muted)]">Cheville droite</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">{f.ankle_angle_right}°</dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-[var(--ink-muted)]">Vitesse estimée</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">{f.speed} m/s</dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-[var(--ink-muted)]">Asymétrie foulée</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {Math.round((f.asymmetry_index ?? 0) * 100)}%
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          {/* Mathematical Physics & Biomechanical Forces */}
          {player.physics && (
            <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Physique biomécanique (forces &amp; couples)
                </h2>
                <span className="text-xs font-mono tabular-nums font-semibold px-2 py-0.5 rounded bg-[var(--accent-data-soft)] text-[var(--accent-data)] border border-[var(--accent-data-border)]">
                  Contrainte {player.physics.mechanical_strain_index}/100
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-6 divide-y divide-[var(--border-default)] text-xs">
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[var(--ink-muted)]">Décélération (G)</dt>
                  <dd className="font-mono tabular-nums font-semibold text-[var(--ink-primary)]">
                    {player.physics.deceleration_g} G
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[var(--ink-muted)]">Couple genou</dt>
                  <dd className="font-mono tabular-nums font-semibold text-[var(--ink-primary)]">
                    {player.physics.estimated_knee_torque_nm} N·m
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[var(--ink-muted)]">Vitesse ang. genou</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {player.physics.knee_angular_velocity_dps} °/s
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[var(--ink-muted)]">Puissance impact</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {player.physics.impact_power_w} W
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[var(--ink-muted)]">Valgus FPPA (2D)</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {player.physics.fppa_valgus_deg}°
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-2">
                  <dt className="text-[var(--ink-muted)]">Inclinaison tronc</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {player.physics.trunk_lean_deg}°
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-2 col-span-2">
                  <dt className="text-[var(--ink-muted)]">Indice de symétrie bilatérale (Robinson SI)</dt>
                  <dd className="font-mono tabular-nums font-semibold text-[var(--ink-primary)]">
                    {player.physics.robinson_si_pct}%
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {/* Similar Historical Players Cohort */}
          {player.similar_players && player.similar_players.length > 0 && (
            <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Profils historiques similaires
                </h2>
                {player.cohort_recurrence_pct != null && (
                  <span className="text-xs font-mono tabular-nums text-[var(--accent-data)] font-medium">
                    Récidive {player.cohort_recurrence_pct}%
                  </span>
                )}
              </div>
              <ul className="divide-y divide-[var(--border-default)] text-xs">
                {player.similar_players.map((sp) => (
                  <li key={sp.id} className="py-2 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--ink-primary)]">
                        {sp.name}{" "}
                        <span className="font-normal text-[var(--ink-muted)]">({sp.club})</span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-secondary)] mt-0.5">
                        {sp.shared_factors.map(formatInjuryTagFr).join(", ") || sp.previous_injuries.map(formatInjuryTagFr).join(", ")}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono tabular-nums font-semibold px-2 py-0.5 rounded bg-[var(--accent-data-soft)] text-[var(--accent-data)] border border-[var(--accent-data-border)]">
                      {sp.similarity_pct}%
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Detected Factors + Medical History */}
          <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
              Facteurs détectés et antécédents
            </h2>
            {player.risk_breakdown && player.risk_breakdown.length > 0 ? (
              <ul className="divide-y divide-[var(--border-default)] text-xs">
                {player.risk_breakdown.map((b, i) => (
                  <li key={i} className="py-2 flex items-baseline justify-between gap-3">
                    <span className={b.category === "history" ? "text-[var(--ink-muted)]" : "text-[var(--ink-primary)] font-medium"}>
                      {b.factor}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--ink-secondary)] shrink-0">
                      +{Math.round(b.points * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--ink-muted)]">Aucun facteur biomécanique déclenché.</p>
            )}

            {kaggleMatch && kaggleMatch.previous_injuries.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-default)] text-xs text-[var(--ink-secondary)]">
                <span className="font-medium text-[var(--ink-primary)]">Antécédents documentés : </span>
                {kaggleMatch.previous_injuries.map(formatInjuryTagFr).join(", ")}
              </div>
            )}
          </section>

          {/* Clinical Sign-Off & PDF Generation */}
          <section className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--ink-primary)] mb-3">
              Validation médicale et rapport PDF
            </h2>
            <form onSubmit={handleSignRapport} className="space-y-3.5" noValidate>
              <div>
                <label htmlFor="doctor-name" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                  Médecin responsable
                </label>
                <input
                  id="doctor-name"
                  type="text"
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  className="w-full h-9 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-sm text-[var(--ink-primary)] focus:border-[var(--accent-data)]"
                />
              </div>

              <div>
                <label htmlFor="clinical-notes" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                  Remarques cliniques
                </label>
                <textarea
                  id="clinical-notes"
                  rows={3}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder="Observations terrain, examen palpatoire, décision de sortie..."
                  className="w-full p-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-data)]"
                />
              </div>

              {signError && (
                <p role="alert" className="text-xs text-[var(--status-critical)]">
                  {signError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || signed}
                className="w-full h-10 px-4 rounded-[6px] bg-[var(--accent-data)] hover:bg-[var(--accent-data-hover)] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : signed ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Rapport signé et archivé
                  </>
                ) : (
                  <>
                    <PenTool className="w-4 h-4" />
                    Signer et générer le rapport PDF
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      </div>
    </article>
  );
}
