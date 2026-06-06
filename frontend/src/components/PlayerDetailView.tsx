"use client";
import React from "react";
import { 
  ArrowLeft, Activity, Clock, FileText, ShieldCheck, PenTool, Loader2,
  AlertTriangle, Heart, Stethoscope 
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Player } from "../types";
import { KagglePlayer } from "../app/page";

interface PlayerDetailViewProps {
  player: Player;
  onBack: () => void;
  serverUrl: string;
  kaggleData: KagglePlayer[];
}

export default function PlayerDetailView({ player, onBack, serverUrl, kaggleData }: PlayerDetailViewProps) {
  const [doctorName, setDoctorName] = React.useState("Dr. Jenkins");
  const [comments, setComments] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [signed, setSigned] = React.useState(false);

  if (!player) return null;

  const currentRiskPct = Math.round(player.risk_score * 100);
  const peakRiskScore = player.history && player.history.length > 0
    ? Math.max(...player.history.map((h) => h.risk_score))
    : player.risk_score;
  const peakRiskPct = Math.round(peakRiskScore * 100);

  const getStatusName = (score: number) => {
    if (score >= 0.9) return "CRITICAL";
    if (score >= 0.70) return "HIGH RISK";
    if (score >= 0.40) return "WARNING";
    return "SAFE";
  };
  const peakStatus = getStatusName(peakRiskScore);

  const getStatusColor = (status: string) => {
    switch (status) {
      case "OUT (INJURED)":
      case "CRITICAL":
      case "RED":
        return "#EF4444";
      case "HIGH RISK":
        return "#F97316";
      case "WARNING":
      case "YELLOW":
        return "#FBBF24";
      case "SAFE":
      case "GREEN":
      default:
        return "#10B981";
    }
  };

  const statusColor = getStatusColor(player.status);
  const peakStatusColor = getStatusColor(peakStatus);

  // Find matching Kaggle data
  const kaggleMatch = kaggleData.find(k => k.id === player.id);

  // Compute active telemetry highlights based on features
  const f = player.features || {
    knee_angle_left: 0,
    knee_angle_right: 0,
    ankle_angle_left: 0,
    ankle_angle_right: 0,
    speed: 0,
    imbalance: 0,
    limp_detected: false,
    sudden_stop_detected: false,
    fall_detected: false,
    unstable_knee_detected: false,
    shoulder_tilt_detected: false,
    shoulder_guarding_detected: false,
  };

  const lKneeColor = f.unstable_knee_detected || (f.knee_angle_left < 105 && f.speed > 3) ? "text-red-500" : "text-emerald-400";
  const rKneeColor = f.unstable_knee_detected || (f.knee_angle_right < 105 && f.speed > 3) ? "text-red-500" : "text-emerald-400";
  const lAnkleColor = f.limp_detected ? "text-amber-500" : "text-emerald-400";
  const rAnkleColor = f.limp_detected ? "text-amber-500" : "text-emerald-400";
  const shoulderColor = f.shoulder_tilt_detected || f.shoulder_guarding_detected || f.imbalance > 0.15 ? "text-red-500" : "text-emerald-400";

  // SVG skeleton joint highlights
  const svgShoulderCol = f.shoulder_tilt_detected || f.shoulder_guarding_detected || f.imbalance > 0.15 ? "#EF4444" : "#10B981";
  const svgLeftArmCol = f.shoulder_guarding_detected ? "#EF4444" : "#10B981";
  const svgHipCol = f.fall_detected || f.imbalance > 0.15 ? "#EF4444" : "#10B981";
  const svgLKneeCol = f.unstable_knee_detected ? "#EF4444" : f.limp_detected ? "#F59E0B" : "#10B981";
  const svgRKneeCol = f.unstable_knee_detected ? "#EF4444" : f.limp_detected ? "#F59E0B" : "#10B981";

  // Pre-compiled diagnostic texts
  const anomaliesList: string[] = [];
  if (f.limp_detected) anomaliesList.push("gait asymmetry / limping");
  if (f.unstable_knee_detected) anomaliesList.push("knee joint instability / collapse");
  if (f.sudden_stop_detected) anomaliesList.push("deceleration impact shock");
  if (f.fall_detected) anomaliesList.push("unstable balance fall");
  if (f.shoulder_tilt_detected || f.shoulder_guarding_detected) anomaliesList.push("shoulder trauma / pain guarding");

  const computedDescription = anomaliesList.length > 0 
    ? `AI Biomechanical analysis detected: ${anomaliesList.join(", ")}. Peak risk stress level reached ${peakRiskPct}%.`
    : `Elevated joint stress metrics detected. Peak risk stress level reached ${peakRiskPct}%.`;
    
  const computedTreatment = f.shoulder_tilt_detected || f.shoulder_guarding_detected
    ? "1. Immediate pitch-side substitution. 2. Ice compression and arm sling stabilization. 3. Refer for shoulder MRI/X-ray scan. 4. Restricted training for 2 weeks."
    : f.fall_detected
    ? "1. Substitute player. 2. Conduct concussion and head injury evaluation protocols. 3. Monitor joint range of motion (Spine/Hips/Knees) for 48 hours."
    : "1. Ice therapy and localized joint compression. 2. Perform stride symmetry gate assessments before next training session. 3. Retrack joint ranges next match.";

  const handleSignRapport = async () => {
    if (!doctorName) {
      alert("Please enter Doctor's name.");
      return;
    }
    setSubmitting(true);
    
    try {
      const res = await fetch(`${serverUrl}/sign-rapport`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player_id: player.id,
          player_name: player.name,
          doctor_name: doctorName,
          status: player.status,
          description: computedDescription,
          treatment_plan: computedTreatment,
          comments: comments || "No additional comments added.",
          timestamp: new Date().toLocaleTimeString()
        })
      });
      if (res.ok) {
        setSigned(true);
      } else {
        alert("Failed to submit rapport to the server.");
      }
    } catch (err) {
      console.error(err);
      alert("Network error submitting rapport.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 select-none font-sans animate-fade-in">
      {/* Header Info */}
      <div className="flex items-center gap-4 pb-4 border-b border-slate-800">
        <button
          onClick={onBack}
          className="p-2.5 rounded-xl glass border border-slate-800/50 hover:bg-slate-800 hover:border-slate-700 text-slate-300 transition-all shadow-md"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${serverUrl}/static/salah_injury.jpeg`}
            alt={player.name}
            className="w-12 h-12 rounded-xl object-cover border border-slate-700/50 shadow-lg hidden sm:block"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
          <div>
            <h2 className="text-xl font-extrabold text-slate-100">{player.name}</h2>
            <p className="text-xs text-slate-400">
              Player ID: {player.id} | #{player.number} | {player.position}
            </p>
          </div>
        </div>
        <div
          className="px-3.5 py-1.5 rounded-xl font-extrabold text-xs tracking-wider border shadow-md"
          style={{ borderColor: `${statusColor}40`, color: statusColor, backgroundColor: `${statusColor}10` }}
        >
          {player.status}
        </div>
      </div>

      {/* Circular gauges and Summary description */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Current Risk Dial */}
        <Card className="glass-card flex flex-col items-center justify-center p-4 shadow-lg shadow-black/20 animate-fade-in" style={{ animationDelay: "0ms" }}>
          <div className="relative w-28 h-28 flex items-center justify-center">
            <svg className="w-full h-full transform -rotate-90">
              <circle cx="56" cy="56" r="46" fill="transparent" stroke="#1e293b" strokeWidth="8" />
              <circle
                cx="56"
                cy="56"
                r="46"
                fill="transparent"
                stroke={statusColor}
                strokeWidth="8"
                strokeDasharray="289"
                strokeDashoffset={289 - (289 * currentRiskPct) / 100}
                strokeLinecap="round"
                className="transition-all duration-500 animate-risk-ring"
              />
            </svg>
            <div className="absolute flex flex-col items-center">
              <span className="text-2xl font-extrabold text-slate-100" style={{ color: statusColor }}>{currentRiskPct}%</span>
              <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Current</span>
            </div>
          </div>
        </Card>

        {/* Peak Risk Dial */}
        <Card className="glass-card flex flex-col items-center justify-center p-4 shadow-lg shadow-black/20 animate-fade-in" style={{ animationDelay: "100ms" }}>
          <div className="relative w-28 h-28 flex items-center justify-center">
            <svg className="w-full h-full transform -rotate-90">
              <circle cx="56" cy="56" r="46" fill="transparent" stroke="#1e293b" strokeWidth="8" />
              <circle
                cx="56"
                cy="56"
                r="46"
                fill="transparent"
                stroke={peakStatusColor}
                strokeWidth="8"
                strokeDasharray="289"
                strokeDashoffset={289 - (289 * peakRiskPct) / 100}
                strokeLinecap="round"
                className="animate-risk-ring"
              />
            </svg>
            <div className="absolute flex flex-col items-center">
              <span className="text-2xl font-extrabold text-slate-100" style={{ color: peakStatusColor }}>{peakRiskPct}%</span>
              <span className="text-[8px] font-bold text-slate-500 uppercase tracking-widest">Session Peak</span>
            </div>
          </div>
        </Card>

        {/* Dynamic Summary Description */}
        <Card className="glass-card flex flex-col justify-center p-5 md:col-span-1 shadow-lg shadow-black/20 animate-fade-in" style={{ animationDelay: "200ms" }}>
          <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5 text-emerald-400" /> Diagnostic Summary
          </h4>
          <p className="text-xs text-slate-300 leading-relaxed">
            {player.status === "OUT (INJURED)" ? (
              <span className="text-red-400 font-bold block mb-1">
                ⚠️ CRITICAL LOCK: Shoulder Trauma Identified.
              </span>
            ) : null}
            {peakRiskPct >= 75
              ? `Medical Alert: Session peaked at ${peakRiskPct}% (${peakStatus}). Asymmetry, joint stress anomalies, or sudden fall impact detected. Substitution advised.`
              : peakRiskPct >= 50
              ? `Warning: Session peaked at ${peakRiskPct}% (${peakStatus}). Mild mechanical asymmetry or stride length variance detected. Monitor closely.`
              : `Normal: Session peaked at ${peakRiskPct}% (${peakStatus}). All joint ranges and velocities within normal physiological thresholds.`}
          </p>
        </Card>
      </div>

      {/* Kaggle Injury History Card */}
      {kaggleMatch && (
        <Card className="glass-card shadow-xl shadow-black/20 animate-fade-in" style={{ animationDelay: "300ms" }}>
          <CardHeader className="pb-2 border-b border-slate-800/40">
            <CardTitle className="text-xs font-bold text-purple-400 uppercase tracking-wider flex items-center gap-1.5">
              <Heart className="w-3.5 h-3.5" /> Kaggle Football Injuries Database — Historical Profile
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Previous Injuries */}
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-red-400" /> Previous Injuries
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {kaggleMatch.previous_injuries.length > 0 ? kaggleMatch.previous_injuries.map((inj, i) => (
                    <span key={i} className="injury-pill bg-red-500/10 text-red-400 border border-red-500/15">
                      {inj.replace(/_/g, " ")}
                    </span>
                  )) : (
                    <span className="text-[10px] text-slate-600">None recorded</span>
                  )}
                </div>
              </div>

              {/* Surgeries */}
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                  <Stethoscope className="w-3 h-3 text-amber-400" /> Past Surgeries
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {kaggleMatch.surgeries.length > 0 ? kaggleMatch.surgeries.map((surg, i) => (
                    <span key={i} className="injury-pill bg-amber-500/10 text-amber-400 border border-amber-500/15">
                      {surg.replace(/_/g, " ")}
                    </span>
                  )) : (
                    <span className="text-[10px] text-slate-600">None</span>
                  )}
                </div>
              </div>

              {/* Repeat Risk */}
              <div className="space-y-2">
                <span className="text-[10px] font-bold text-slate-500 uppercase">Repeated Injury Risk</span>
                <div>
                  <span className={`px-3 py-1 rounded-full text-[10px] font-extrabold uppercase ${
                    kaggleMatch.repeated_injury_history 
                      ? "bg-red-500/10 text-red-400 border border-red-500/20" 
                      : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                  }`}>
                    {kaggleMatch.repeated_injury_history ? "⚠ HIGH — Repeated Injuries" : "✓ LOW — No Repeat Pattern"}
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Incident Freeze Frame & Medical Rapport sign-off side-by-side */}
      {player.status !== "GREEN" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* AI Incident Freeze Frame */}
          {player.injury_image_url && (
            <Card className="glass-card border-red-500/20 overflow-hidden shadow-2xl shadow-black/40 animate-fade-in">
              <CardHeader className="pb-2 border-b border-slate-800/40">
                <CardTitle className="text-xs font-bold text-red-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" /> AI Incident Freeze Frame
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 relative bg-slate-950/60 aspect-video flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={player.injury_image_url}
                  alt="AI Injury Capture"
                  className="max-w-full max-h-full object-contain select-none"
                />
                <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-red-600/90 to-red-600/60 py-1.5 text-center text-[9px] font-extrabold tracking-widest text-white uppercase">
                  System Locked at moment of injury
                </div>
              </CardContent>
            </Card>
          )}

          {/* Biomechanical Incident Rapport */}
          <Card className="glass-card border-emerald-500/10 shadow-2xl shadow-black/40 flex flex-col justify-between animate-fade-in">
            <CardHeader className="pb-2 border-b border-slate-800/40">
              <CardTitle className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Biomechanical Incident Rapport
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3 text-xs flex-1 flex flex-col justify-between">
              {signed ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <div className="w-12 h-12 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-full flex items-center justify-center animate-bounce shadow-lg shadow-emerald-500/10">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h5 className="font-bold text-slate-200">Rapport Signed & Archived</h5>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Submitted by Dr. {doctorName}. Web Socket broadcast completed successfully.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 flex-1">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">AI Clinical Diagnosis</span>
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed bg-slate-950/60 p-2 rounded border border-slate-800/50">
                      {computedDescription}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Recommended Treatment Road Map</span>
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed bg-slate-950/60 p-2 rounded border border-slate-800/50">
                      {computedTreatment}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 pt-1.5">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                        <PenTool className="w-3 h-3 text-emerald-400" /> Physician Signature Name
                      </label>
                      <input
                        type="text"
                        value={doctorName}
                        onChange={(e) => setDoctorName(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800/50 rounded p-1.5 text-xs text-slate-200 outline-none focus:border-emerald-500/50 transition-colors"
                        placeholder="Dr. Jenkins"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-400 uppercase">Doctor Clinical Remarks</label>
                      <textarea
                        value={comments}
                        onChange={(e) => setComments(e.target.value)}
                        className="w-full h-16 bg-slate-950 border border-slate-800/50 rounded p-1.5 text-xs text-slate-200 outline-none focus:border-emerald-500/50 transition-colors resize-none"
                        placeholder="Add secondary clinical remarks or examination timings here..."
                      />
                    </div>
                  </div>
                </div>
              )}
              
              {!signed && (
                <button
                  onClick={handleSignRapport}
                  disabled={submitting}
                  className="w-full h-9 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-lg shadow-emerald-500/15 mt-3 active:scale-[0.98]"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Submitting...
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" /> Sign & File Rapport
                    </>
                  )}
                </button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Visual Skeleton and Telemetry Tables */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* SVG Skeleton Map */}
        <Card className="glass-card shadow-xl shadow-black/20 animate-fade-in">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Joint Stress Heatmap
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center justify-center min-h-[300px] relative">
            <svg className="w-48 h-64" viewBox="0 0 160 220">
              {/* Head */}
              <circle cx="80" cy="30" r="14" fill="none" stroke="#475569" strokeWidth="2.5" />
              
              {/* Spine */}
              <line x1="80" y1="44" x2="80" y2="120" stroke="#475569" strokeWidth="2.5" />
              
              {/* Shoulders */}
              <line x1="45" y1="55" x2="115" y2="55" stroke={svgShoulderCol} strokeWidth="3" />
              <circle cx="45" cy="55" r="5" fill={svgShoulderCol} />
              <circle cx="115" cy="55" r="5" fill={svgShoulderCol} />
              
              {/* Left Arm (folded/guarding) */}
              <line x1="45" y1="55" x2="35" y2="90" stroke={svgLeftArmCol} strokeWidth="2.5" />
              <line x1="35" y1="90" x2="65" y2="95" stroke={svgLeftArmCol} strokeWidth="2.5" />
              <circle cx="35" cy="90" r="4.5" fill={svgLeftArmCol} />
              <circle cx="65" cy="95" r="4.5" fill={svgLeftArmCol} />

              {/* Right Arm */}
              <line x1="115" y1="55" x2="125" y2="95" stroke="#10B981" strokeWidth="2.5" />
              <line x1="125" y1="95" x2="135" y2="135" stroke="#10B981" strokeWidth="2.5" />
              <circle cx="125" cy="95" r="4.5" fill="#10B981" />
              <circle cx="135" cy="135" r="4.5" fill="#10B981" />

              {/* Hip line */}
              <line x1="50" y1="120" x2="110" y2="120" stroke={svgHipCol} strokeWidth="3" />
              <circle cx="50" cy="120" r="5" fill={svgHipCol} />
              <circle cx="110" cy="120" r="5" fill={svgHipCol} />

              {/* Left Leg */}
              <line x1="50" y1="120" x2="52" y2="160" stroke={svgLKneeCol} strokeWidth="2.5" />
              <line x1="52" y1="160" x2="50" y2="200" stroke={svgLKneeCol} strokeWidth="2.5" />
              <circle cx="52" cy="160" r="4.5" fill={svgLKneeCol} />
              <circle cx="50" cy="200" r="4.5" fill={svgLKneeCol} />

              {/* Right Leg */}
              <line x1="110" y1="120" x2="108" y2="160" stroke={svgRKneeCol} strokeWidth="2.5" />
              <line x1="108" y1="160" x2="112" y2="200" stroke={svgRKneeCol} strokeWidth="2.5" />
              <circle cx="108" cy="160" r="4.5" fill={svgRKneeCol} />
              <circle cx="112" cy="200" r="4.5" fill={svgRKneeCol} />
            </svg>

            <div className="flex gap-4 mt-4 text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Healthy</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Stress</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" /> Guarding</span>
            </div>
          </CardContent>
        </Card>

        {/* Telemetry Details */}
        <Card className="glass-card flex flex-col justify-between shadow-xl shadow-black/20 animate-fade-in">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Joint Angle Telemetry
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 text-xs">
                <span className="text-slate-400">L Knee Angle</span>
                <span className={`font-bold ${lKneeColor}`}>{f.knee_angle_left ? `${f.knee_angle_left}°` : "N/A"}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 text-xs">
                <span className="text-slate-400">R Knee Angle</span>
                <span className={`font-bold ${rKneeColor}`}>{f.knee_angle_right ? `${f.knee_angle_right}°` : "N/A"}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 text-xs">
                <span className="text-slate-400">L Ankle Angle</span>
                <span className={`font-bold ${lAnkleColor}`}>{f.ankle_angle_left ? `${f.ankle_angle_left}°` : "N/A"}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 text-xs">
                <span className="text-slate-400">R Ankle Angle</span>
                <span className={`font-bold ${rAnkleColor}`}>{f.ankle_angle_right ? `${f.ankle_angle_right}°` : "N/A"}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 text-xs">
                <span className="text-slate-400">Velocity Rate</span>
                <span className="font-bold text-slate-200">{f.speed !== undefined ? `${f.speed} m/s` : "N/A"}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800/50 text-xs">
                <span className="text-slate-400">Imbalance Delta</span>
                <span className={`font-bold ${shoulderColor}`}>{f.imbalance !== undefined ? `${f.imbalance}` : "N/A"}</span>
              </div>
            </div>

            {/* Checklist */}
            <div className="space-y-2 bg-slate-950/60 p-3 rounded-lg border border-slate-800/50">
              <div className="flex items-center gap-2 text-xs">
                <span className={`w-2 h-2 rounded-full ${f.fall_detected ? "bg-red-500 animate-ping" : "bg-emerald-400"}`} />
                <span className={f.fall_detected ? "text-red-400 font-bold" : "text-slate-400"}>
                  {f.fall_detected ? "Incident: Fall Detected!" : "Balance Stability: Normal"}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className={`w-2 h-2 rounded-full ${f.limp_detected ? "bg-amber-500" : "bg-emerald-400"}`} />
                <span className={f.limp_detected ? "text-amber-400 font-bold" : "text-slate-400"}>
                  {f.limp_detected ? "Incident: Limping gait detected!" : "Stride Length: Symmetrical"}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className={`w-2 h-2 rounded-full ${f.sudden_stop_detected ? "bg-amber-500" : "bg-emerald-400"}`} />
                <span className={f.sudden_stop_detected ? "text-amber-400 font-bold" : "text-slate-400"}>
                  {f.sudden_stop_detected ? "Incident: High Decelerate Stop!" : "Velocity deceleration: Normal"}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* History timeline list */}
      <Card className="glass-card shadow-xl shadow-black/20 animate-fade-in">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-400" /> Risk Timeline Feed (Recent Log Snapshots)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!player.history || player.history.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">No data logged yet.</p>
          ) : (
            <div className="space-y-3 pl-3 border-l border-slate-800/50">
              {player.history.slice(-6).reverse().map((entry, idx) => (
                <div key={idx} className="relative flex items-center justify-between text-xs py-1 animate-slide-in" style={{ animationDelay: `${idx * 60}ms` }}>
                  <div className="absolute -left-[17px] w-2 h-2 rounded-full border border-slate-950" style={{ backgroundColor: getStatusColor(entry.status) }} />
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-200">
                      State: <span style={{ color: getStatusColor(entry.status) }}>{entry.status}</span>
                    </span>
                    <span className="text-[10px] text-slate-500">Risk rating: {Math.round(entry.risk_score * 100)}%</span>
                  </div>
                  <span className="text-[10px] text-slate-500">{entry.timestamp}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
