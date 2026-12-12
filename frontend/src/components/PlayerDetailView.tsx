"use client";
import React, { useState, useMemo } from "react";
import {
  ArrowLeft, Activity, Clock, FileText, ShieldCheck, PenTool, Loader2,
  AlertTriangle, ShieldAlert, CheckCircle2, Layers
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid
} from "recharts";
import { Player } from "../types";
import { KagglePlayer } from "../app/page";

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

  const history = player?.history || [];

  // Deduplicate consecutive identical status logs so we never spam 20x "SAFE 25%"
  const compactEvents = useMemo(() => {
    const out: { timestamp: string; status: string; risk_pct: number; count: number }[] = [];
    for (const entry of [...history].reverse()) {
      const pct = Math.round(entry.risk_score * 100);
      const last = out[out.length - 1];
      if (last && last.status === entry.status && Math.abs(last.risk_pct - pct) <= 5) {
        last.count += 1;
      } else {
        out.push({ timestamp: entry.timestamp, status: entry.status, risk_pct: pct, count: 1 });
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
        status: h.status,
      })),
    [history]
  );

  if (!player) return null;

  const peakHistoryRisk = history.length > 0 ? Math.max(...history.map((h) => h.risk_score)) : 0;
  const effectiveRisk = Math.max(player.risk_score, peakHistoryRisk);
  const totalRiskPct = Math.round(effectiveRisk * 100);
  const kinRiskPct = Math.round(Math.max(player.kinematic_risk_score ?? player.risk_score, peakHistoryRisk) * 100);

  const historyHadCritical = history.some((h) =>
    ["CRITICAL", "RED", "OUT (INJURED)"].includes(h.status) || h.risk_score >= 0.70
  );
  const historyHadHighRisk = history.some((h) =>
    h.status === "HIGH RISK" || h.risk_score >= 0.45
  );
  const effectiveStatus =
    ["CRITICAL", "RED", "OUT (INJURED)"].includes(player.status) || historyHadCritical
      ? "CRITICAL"
      : player.status === "HIGH RISK" || historyHadHighRisk
      ? "HIGH RISK"
      : player.status;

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

  const isCritical = effectiveStatus === "CRITICAL" || effectiveStatus === "HIGH RISK" || effectiveStatus === "RED" || effectiveStatus === "OUT (INJURED)";
  const badgeStyle = isCritical
    ? "bg-red-500/15 text-red-300 border-red-500/40"
    : effectiveStatus === "OBSERVE" || effectiveStatus === "WARNING"
    ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
    : "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";

  // SVG body-map highlights synchronized with latched incident status & features
  const shoulderAlert = f.shoulder_tilt_detected || f.shoulder_guarding_detected;
  const kneeAlert = f.unstable_knee_detected || (isCritical && !shoulderAlert && !f.fall_detected);
  const ankleAlert = f.limp_detected;
  const hipAlert = f.fall_detected || f.imbalance > 0.14 || isCritical;

  const colShoulder = shoulderAlert ? "#EF4444" : "#10B981";
  const colHip = hipAlert ? "#F59E0B" : "#10B981";
  const colKnee = kneeAlert ? "#EF4444" : ankleAlert ? "#F59E0B" : "#10B981";
  const colAnkle = ankleAlert ? "#F59E0B" : "#10B981";

  const anomaliesList: string[] = [];
  if (f.fall_detected) anomaliesList.push("chute / perte d'équilibre");
  if (f.unstable_knee_detected) anomaliesList.push("instabilité / flexion critique du genou");
  if (f.limp_detected) anomaliesList.push("asymétrie de la foulée / boiterie");
  if (f.sudden_stop_detected) anomaliesList.push("décélération brutale");
  if (shoulderAlert) anomaliesList.push("déséquilibre / protection de l'épaule");

  const computedDescription =
    anomaliesList.length > 0
      ? `Analyse biomécanique IA v3.0 : ${anomaliesList.join(", ")}. Risque cinématique ${kinRiskPct}%, risque contextuel ${totalRiskPct}%.`
      : `Surveillance biomécanique normale (risque cinématique ${kinRiskPct}%).`;

  const computedTreatment =
    kneeAlert || ankleAlert
      ? "Évaluation orthopédique du genou/membre inférieur, protocole RICE (repos, glace, compression, élévation) et imagerie si douleur persistante."
      : shoulderAlert
      ? "Immobilisation relative de l'épaule, cryothérapie et examen clinique articulaire."
      : "Suivi préventif standard et contrôle de la charge d'entraînement.";

  const handleSignRapport = async () => {
    if (!doctorName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${serverUrl}/sign-rapport`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player_id: player.id,
          player_name: player.name,
          doctor_name: doctorName,
          status: effectiveStatus,
          description: computedDescription,
          treatment_plan: computedTreatment,
          comments: comments || "Validation clinique suite à l'analyse vidéo.",
          timestamp: new Date().toLocaleTimeString(),
          recovery_duration: isCritical ? "À évaluer (examen clinique)" : "0 jours",
          confidence_score: Math.round((player.pose_confidence ?? 0.85) * 100),
          return_training_date: isCritical ? "Après avis médical" : "Immédiat",
          return_match_date: isCritical ? "Après avis médical" : "Immédiat",
          early_return_risk: isCritical ? "Élevé" : "Faible",
          rehab_phases: isCritical ? "Phase 1: Examen clinique & repos | Phase 2: Réathlétisation" : "Entraînement normal",
          workload_progression: isCritical ? "0% charge jusqu'au bilan" : "100% charge standard",
          health_score: Math.max(10, 100 - totalRiskPct),
        }),
      });
      if (res.ok) setSigned(true);
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 text-slate-100">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
        <div className="flex items-center gap-3.5">
          <button
            onClick={onBack}
            className="p-2.5 rounded-xl bg-[#0d1526] border border-slate-800 hover:border-sky-500/50 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-bold text-white">{player.name}</h2>
              <span className="px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-sky-300">
                #{player.number}
              </span>
              {player.track_id && (
                <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-300 text-xs font-mono">
                  Track #{player.track_id}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {player.club || "Botola Pro"} • {player.position}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Cinématique / Contextuel</div>
            <div className="text-sm font-mono font-bold text-white tabular-nums">
              {kinRiskPct}% <span className="text-slate-500">/</span>{" "}
              <span className={isCritical ? "text-red-400" : "text-emerald-400"}>{totalRiskPct}%</span>
            </div>
          </div>
          <span className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${badgeStyle}`}>
            {isCritical ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            {effectiveStatus}
          </span>
        </div>
      </div>

      {/* Row 1: Incident Capture + Compact Biomechanical Body Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Capture & Structured Evidence */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-400" />
              Capture de l&apos;Incident &amp; Preuves Visuelles
            </span>
            {ev?.timestamp_s != null && (
              <span className="text-xs font-mono text-amber-300">Pic à t={ev.timestamp_s}s</span>
            )}
          </div>

          <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
            {player.injury_image_url ? (
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 aspect-video flex items-center justify-center">
                <img
                  src={`${serverUrl}${player.injury_image_url}`}
                  alt="Capture biomécanique de l'incident"
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 aspect-video flex flex-col items-center justify-center text-slate-500 p-6 text-center">
                <ShieldCheck className="w-8 h-8 mb-2 text-emerald-500/70" />
                <p className="text-xs font-medium text-slate-400">Aucune capture d&apos;incident critique enregistrée sur cette session.</p>
              </div>
            )}

            {ev && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">Identité</div>
                  <div className={`font-semibold mt-0.5 ${ev.identity_status === "CONFIRMED" ? "text-emerald-400" : "text-amber-400"}`}>
                    {ev.identity_status}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">Zone</div>
                  <div className="font-mono text-sky-300 mt-0.5">{ev.body_region}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">Pose Conf.</div>
                  <div className="font-mono text-white mt-0.5 tabular-nums">{Math.round(ev.pose_confidence * 100)}%</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
                  <div className="text-[10px] text-slate-400 uppercase">Track Conf.</div>
                  <div className="font-mono text-white mt-0.5 tabular-nums">{Math.round(ev.tracking_confidence * 100)}%</div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Compact Dark Body Map + Joint Angles */}
        <div className="lg:col-span-5 rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-400" />
              Carte Biomécanique ({isCritical ? "Pic Incident" : "Actuel"})
            </h3>
            <div className="flex items-center gap-2.5 text-[10px] text-slate-400">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" /> Sain</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400" /> Stress</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" /> Alerte</span>
            </div>
          </div>

          <div className="flex items-center justify-center py-2 rounded-xl bg-slate-950/70 border border-slate-800/80">
            <svg viewBox="0 0 180 220" className="w-40 h-48">
              <circle cx="90" cy="28" r="14" fill="none" stroke="#94A3B8" strokeWidth="2.5" />
              <line x1="90" y1="42" x2="90" y2="115" stroke="#64748B" strokeWidth="3" />
              <line x1="56" y1="56" x2="124" y2="56" stroke={colShoulder} strokeWidth="3.5" />
              <line x1="56" y1="56" x2="42" y2="96" stroke={colShoulder} strokeWidth="3" />
              <line x1="42" y1="96" x2="50" y2="128" stroke={colShoulder} strokeWidth="3" />
              <line x1="124" y1="56" x2="138" y2="96" stroke={colShoulder} strokeWidth="3" />
              <line x1="138" y1="96" x2="130" y2="128" stroke={colShoulder} strokeWidth="3" />
              <line x1="68" y1="115" x2="112" y2="115" stroke={colHip} strokeWidth="3.5" />
              <line x1="68" y1="115" x2="64" y2="162" stroke={colKnee} strokeWidth="3.5" />
              <line x1="64" y1="162" x2="62" y2="205" stroke={colAnkle} strokeWidth="3.5" />
              <line x1="112" y1="115" x2="116" y2="162" stroke={colKnee} strokeWidth="3.5" />
              <line x1="116" y1="162" x2="118" y2="205" stroke={colAnkle} strokeWidth="3.5" />
              <circle cx="56" cy="56" r="5" fill={colShoulder} />
              <circle cx="124" cy="56" r="5" fill={colShoulder} />
              <circle cx="68" cy="115" r="5" fill={colHip} />
              <circle cx="112" cy="115" r="5" fill={colHip} />
              <circle cx="64" cy="162" r="6" fill={colKnee} />
              <circle cx="116" cy="162" r="6" fill={colKnee} />
              <circle cx="62" cy="205" r="5" fill={colAnkle} />
              <circle cx="118" cy="205" r="5" fill={colAnkle} />
            </svg>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="text-[10px] text-slate-400">Genou G</div>
              <div className={`text-sm font-mono font-bold tabular-nums ${kneeAlert ? "text-red-400" : "text-white"}`}>{f.knee_angle_left}°</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="text-[10px] text-slate-400">Genou D</div>
              <div className={`text-sm font-mono font-bold tabular-nums ${kneeAlert ? "text-red-400" : "text-white"}`}>{f.knee_angle_right}°</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="text-[10px] text-slate-400">Vitesse</div>
              <div className="text-sm font-mono font-bold text-sky-300 tabular-nums">{f.speed} m/s</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="text-[10px] text-slate-400">Cheville G</div>
              <div className="text-xs font-mono font-semibold text-slate-200 tabular-nums">{f.ankle_angle_left}°</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="text-[10px] text-slate-400">Cheville D</div>
              <div className="text-xs font-mono font-semibold text-slate-200 tabular-nums">{f.ankle_angle_right}°</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <div className="text-[10px] text-slate-400">Asymétrie</div>
              <div className="text-xs font-mono font-semibold text-amber-300 tabular-nums">
                {Math.round((f.asymmetry_index ?? 0) * 100)}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Risk Curve + Deduplicated Timeline | Breakdown + PDF Sign-Off */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Chart + Clean Deduplicated Events */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white mb-4">Courbe de Risque Biomécanique (%)</h3>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="riskGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#0EA5E9" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="idx" stroke="#64748B" fontSize={10} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={10} />
                  <Tooltip
                    contentStyle={{ backgroundColor: "#0b1222", borderColor: "#1e293b", borderRadius: "10px", fontSize: "12px" }}
                    labelStyle={{ color: "#94a3b8" }}
                  />
                  <Area type="monotone" dataKey="risk" stroke="#0EA5E9" strokeWidth={2} fill="url(#riskGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-400" />
                Transitions Clés (Logs Dédupliqués)
              </h3>
              <span className="text-[11px] font-mono text-slate-500">{compactEvents.length} événements</span>
            </div>
            {compactEvents.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun événement enregistré.</p>
            ) : (
              <div className="space-y-2">
                {compactEvents.map((evItem, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800/80 text-xs">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-2 h-2 rounded-full ${evItem.risk_pct >= 45 ? "bg-red-500" : evItem.risk_pct >= 20 ? "bg-amber-400" : "bg-emerald-400"}`} />
                      <span className="font-semibold text-white">{evItem.status}</span>
                      {evItem.count > 1 && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                          ×{evItem.count}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-slate-300 tabular-nums">{evItem.risk_pct}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Factors + Medical Context + Clinical PDF Sign-Off */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Facteurs Détectés &amp; Contexte Médical
            </h3>
            {player.risk_breakdown && player.risk_breakdown.length > 0 ? (
              <div className="space-y-1.5">
                {player.risk_breakdown.map((b, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800 text-xs">
                    <span className={b.category === "history" ? "text-slate-400" : "text-white font-medium"}>{b.factor}</span>
                    <span className={`font-mono font-semibold ${b.category === "history" ? "text-sky-400" : "text-amber-300"}`}>
                      +{Math.round(b.points * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Aucun facteur de risque déclenché.</p>
            )}

            {kaggleMatch && (
              <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-400">
                <span className="text-slate-300 font-semibold">Antécédents connus: </span>
                {kaggleMatch.previous_injuries.join(", ") || "Aucun"}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-400" />
              Validation &amp; Rapport Médical PDF
            </h3>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Médecin responsable</label>
              <input
                type="text"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Remarques cliniques</label>
              <textarea
                rows={3}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="Observations du staff médical..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>
            <button
              onClick={handleSignRapport}
              disabled={submitting || signed}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-400 hover:to-teal-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : signed ? (
                <><CheckCircle2 className="w-4 h-4" /> Rapport signé &amp; archivé</>
              ) : (
                <><PenTool className="w-4 h-4" /> Signer et générer le PDF</>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
