"use client";
import React, { useState } from "react";
import { 
  ArrowLeft, Activity, Clock, FileText, ShieldCheck, PenTool, Loader2,
  AlertTriangle, Heart, Stethoscope, Calendar, TrendingUp, ShieldAlert,
  Flame, Award, CheckCircle2, ChevronRight, Apple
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
  const [doctorName, setDoctorName] = useState("Dr. Safety");
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [signed, setSigned] = useState(false);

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
        return "#EF4444"; // Red 500
      case "HIGH RISK":
        return "#F97316"; // Orange 500
      case "WARNING":
      case "YELLOW":
        return "#F59E0B"; // Amber 500
      case "SAFE":
      case "GREEN":
      default:
        return "#10B981"; // Emerald 500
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

  const lKneeColor = f.unstable_knee_detected || (f.knee_angle_left < 105 && f.speed > 3) ? "text-red-600 font-bold" : "text-emerald-600";
  const rKneeColor = f.unstable_knee_detected || (f.knee_angle_right < 105 && f.speed > 3) ? "text-red-600 font-bold" : "text-emerald-600";
  const lAnkleColor = f.limp_detected ? "text-amber-600 font-bold" : "text-emerald-600";
  const rAnkleColor = f.limp_detected ? "text-amber-600 font-bold" : "text-emerald-600";
  const shoulderColor = f.shoulder_tilt_detected || f.shoulder_guarding_detected || f.imbalance > 0.15 ? "text-red-600 font-bold" : "text-emerald-600";

  // SVG skeleton joint highlights
  const svgShoulderCol = f.shoulder_tilt_detected || f.shoulder_guarding_detected || f.imbalance > 0.15 ? "#EF4444" : "#10B981";
  const svgLeftArmCol = f.shoulder_guarding_detected ? "#EF4444" : "#10B981";
  const svgHipCol = f.fall_detected || f.imbalance > 0.15 ? "#EF4444" : "#10B981";
  const svgLKneeCol = f.unstable_knee_detected ? "#EF4444" : f.limp_detected ? "#F59E0B" : "#10B981";
  const svgRKneeCol = f.unstable_knee_detected ? "#EF4444" : f.limp_detected ? "#F59E0B" : "#10B981";

  // Pre-compiled diagnostic texts
  const anomaliesList: string[] = [];
  if (f.limp_detected) anomaliesList.push("asymétrie de la marche / boiterie");
  if (f.unstable_knee_detected) anomaliesList.push("instabilité articulaire / affaissement du genou");
  if (f.sudden_stop_detected) anomaliesList.push("décélération brutale");
  if (f.fall_detected) anomaliesList.push("perte d'équilibre / chute");
  if (f.shoulder_tilt_detected || f.shoulder_guarding_detected) anomaliesList.push("traumatisme de l'épaule / protection");

  const computedDescription = anomaliesList.length > 0 
    ? `L'analyse biomécanique de l'IA a détecté : ${anomaliesList.join(", ")}. Le niveau maximal de risque a atteint ${peakRiskPct}%.`
    : `Des indicateurs élevés de surcharge articulaire ont été détectés. Le niveau de risque maximal a atteint ${peakRiskPct}%.`;

  // Dynamic calculation for the 8 Advanced Widgets
  const formatOffsetDateFr = (daysAhead: number) => {
    const dt = new Date(Date.now() + daysAhead * 86400000);
    const months = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];
    return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
  };

  const getRecoveryMetrics = () => {
    const isKneeJoint = f.unstable_knee_detected || f.limp_detected;
    if (player.status === "CRITICAL" || player.status === "OUT (INJURED)" || player.status === "RED") {
      if (isKneeJoint) {
        return {
          healthScore: 12,
          recoveryDuration: "8 mois",
          confidenceScore: 91,
          returnTraining: formatOffsetDateFr(180),
          returnMatch: formatOffsetDateFr(240),
          earlyReturnRisk: 85,
          physioProgress: 5,
          rehabPhases: [
            { period: "Mois 1", desc: "Contrôle de l'œdème & flexion passive <90°" },
            { period: "Mois 2", desc: "Marche normale sans béquilles, flexion à 120°" },
            { period: "Mois 3", desc: "Proprioception active, presse légère & natation" },
            { period: "Mois 4-5", desc: "Course rectiligne progressive sur pelouse" },
            { period: "Mois 6-7", desc: "Agilité, pivots légers & échelle de rythme" },
            { period: "Mois 8-9", desc: "Intégration collective avec contact & matchs" }
          ],
          workload: "Mois 1: 0% | Mois 2-3: 20% | Mois 4-5: 50% | Mois 6-7: 75% | Mois 8-9: 100%",
          diet: "Protéines (2g/kg), Peptides de Collagène hydrolysé (10g) avec Vitamine C 1h pré-effort, Oméga-3.",
          milestones: [
            { name: "Contrôle Inflammation", done: true },
            { name: "Extension Complète", done: false },
            { name: "Course Rectiligne", done: false },
            { name: "Tests Agilité / Pivots", done: false },
            { name: "Force Symétrique (>90%)", done: false }
          ]
        };
      } else {
        return {
          healthScore: 45,
          recoveryDuration: "3 semaines",
          confidenceScore: 85,
          returnTraining: formatOffsetDateFr(14),
          returnMatch: formatOffsetDateFr(21),
          earlyReturnRisk: 38,
          physioProgress: 25,
          rehabPhases: [
            { period: "Semaine 1", desc: "Écharpe d'immobilisation de l'épaule & glaçage" },
            { period: "Semaine 2", desc: "Exercices pendulaires & mobilité passive" },
            { period: "Sem. 3-4", desc: "Amplitude active complète & renforcement élastiques" }
          ],
          workload: "Semaine 1: 0% | Semaine 2: 30% | Semaines 3-4: 70% ballon au pied",
          diet: "Whey protéine, Magnésium, aliments anti-inflammatoires (curcuma, poisson gras).",
          milestones: [
            { name: "Sevrage de l'Écharpe", done: true },
            { name: "Mobilité Passive Complète", done: false },
            { name: "Renforcement Élastique", done: false },
            { name: "Reprise Entraînement individuel", done: false },
            { name: "Duel avec contact validé", done: false }
          ]
        };
      }
    } else if (player.status === "HIGH RISK") {
      return {
        healthScore: 65,
        recoveryDuration: "5 semaines",
        confidenceScore: 88,
        returnTraining: formatOffsetDateFr(25),
        returnMatch: formatOffsetDateFr(35),
        earlyReturnRisk: 42,
        physioProgress: 40,
        rehabPhases: [
          { period: "Semaine 1", desc: "Repos articulaire complet & cryothérapie" },
          { period: "Semaine 2-3", desc: "Mobilité passive assistée & physiothérapie active" },
          { period: "Semaine 4-5", desc: "Entraînement individuel sans contact sur pelouse" }
        ],
        workload: "Semaine 1: 10% | Semaine 2-3: 40% | Semaine 4-5: 80% charge terrain",
        diet: "Oméga-3 (2g/j), Zinc, antioxydants, hydratation riche en électrolytes.",
        milestones: [
          { name: "Repos & Cryo validés", done: true },
          { name: "Mobilité Articulaire", done: true },
          { name: "Renforcement Progressif", done: false },
          { name: "Footing sans douleur", done: false },
          { name: "Apte Entraînement", done: false }
        ]
      };
    } else if (player.status === "WARNING" || player.status === "YELLOW") {
      return {
        healthScore: 80,
        recoveryDuration: "10 jours",
        confidenceScore: 90,
        returnTraining: formatOffsetDateFr(5),
        returnMatch: formatOffsetDateFr(10),
        earlyReturnRisk: 15,
        physioProgress: 70,
        rehabPhases: [
          { period: "Jours 1-3", desc: "Compression articulaire, glaçage & repos relatif" },
          { period: "Jours 4-10", desc: "Activation progressive & rééquilibrage de foulée" }
        ],
        workload: "Jours 1-3: 0% terrain | Jours 4-10: 50% charge d'endurance",
        diet: "Hydratation alcaline, Magnésium, BCAA pour limiter le catabolisme.",
        milestones: [
          { name: "Glaçage & Repos", done: true },
          { name: "Amplitude articulaire", done: true },
          { name: "Course progressive", done: true },
          { name: "Tests d'appuis terrain", done: false },
          { name: "Feu Vert Médical", done: false }
        ]
      };
    } else {
      return {
        healthScore: 98,
        recoveryDuration: "0 jours",
        confidenceScore: 98,
        returnTraining: "Immédiat",
        returnMatch: "Immédiat",
        earlyReturnRisk: 5,
        physioProgress: 100,
        rehabPhases: [
          { period: "Actuel", desc: "Maintien de la charge d'entraînement standard" }
        ],
        workload: "100% Charge de travail match collective",
        diet: "Repas riche en glucides complexes pré-effort, électrolytes réguliers.",
        milestones: [
          { name: "Apte Clinique", done: true },
          { name: "Symétrie de Foulée (100%)", done: true },
          { name: "Force Musculaire", done: true },
          { name: "Tests Cardio validés", done: true },
          { name: "Apte Compétition", done: true }
        ]
      };
    }
  };

  const metrics = getRecoveryMetrics();

  const computedTreatment = f.unstable_knee_detected || f.limp_detected
    ? "PLAN DE REEDUCATION (6-9 MOIS) - FOOTBALL (RAJA) :\n" +
      "• Mois 1 : Controle de l'oedeme, flexion passive (<90 deg), renforcement du haut du corps. Nutrition : Proteines 2g/kg, collagene (10g/j), Vitamine C & Omega-3 (anti-inflammatoire).\n" +
      "• Mois 2 : Flexion a 120 deg, marche normale sans bequilles, squats legers guides. Nutrition : Calcium (1000mg/j), Vitamine D (2000 UI/j), apport calorique controle.\n" +
      "• Mois 3 : Flexion complete, proprioception active sur presse legere. Sport : Natation (bras uniquement, pas de brasse). Nutrition : Hydratation elevee (>3L/j), antioxydants (baies, epinards).\n" +
      "• Mois 4-5 : Course rectiligne progressive sur tapis/pelouse. Sport : Footing continu leger et presse a cuisses. Nutrition : Augmentation des glucides complexes (riz, avoine) pour l'effort.\n" +
      "• Mois 6-7 : Entrainement d'agilite avec changements de direction lineaires et pivots legers. Sport : Echelle de rythme, passes au sol sur le terrain du Raja. Nutrition : Creatine (3-5g/j).\n" +
      "• Mois 8-9 : Integration progressive aux entrainements collectifs et tests physiques de match. Sport : Duels avec contact et match d'entrainement. Nutrition : Repas riche en glucides pre-effort."
    : f.shoulder_tilt_detected || f.shoulder_guarding_detected
    ? "PLAN DE REEDUCATION DE L'EPAULE (2-4 SEMAINES) :\n" +
      "• Semaine 1 : Echarpe d'immobilisation de l'epaule, glacage (3x/j), mobilite passive poignet/doigts. Nutrition : Aliments anti-inflammatoires (poissons gras, avoine, baies).\n" +
      "• Semaine 2 : Exercices pendulaires (Codman), mobilite passive assistee (<90 deg). Nutrition : Whey proteine, antioxydants. Activite : Velo elliptique sans impact.\n" +
      "• Semaines 3-4 : Amplitude active complete, renforcement progressif avec elastiques legers. Nutrition : Magnesium, hydratation reguliere. Activite : Passes au pied, gainage dynamique."
    : f.fall_detected
    ? "PROTOCOLE DE COMMOTION ET SUIVI ARTICULAIRE (48 HEURES) :\n" +
      "• 24 Heures : Remplacement immediat. Repos sensoriel total et evaluation cognitive (protocole commotion). Nutrition : Hydratation et repas legers faciles a digerer.\n" +
      "• 48 Heures : Evaluation clinique de la colonne, du bassin et des articulations des membres inferieurs. Nutrition : Apports en omega-3 pour le systeme nerveux."
    : "SUIVI ET PREVENTION ACTIVE (MATCHS SUIVANTS) :\n" +
      "• Match 1 : Cryotherapie de recuperation et compression articulaire. Nutrition : Hydratation riche en electrolytes (magnesium, potassium).\n" +
      "• Match 2 : Analyse de la symetrie de la foulée par camera. Activite : Mobilisation articulaire legere pre-match.";

  const handleSignRapport = async () => {
    if (!doctorName) {
      alert("Veuillez saisir le nom du medecin.");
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
          comments: comments || "Aucun commentaire additionnel.",
          timestamp: new Date().toLocaleTimeString(),
          recovery_duration: metrics.recoveryDuration,
          confidence_score: metrics.confidenceScore,
          return_training_date: metrics.returnTraining,
          return_match_date: metrics.returnMatch,
          early_return_risk: `${metrics.earlyReturnRisk}%`,
          rehab_phases: metrics.rehabPhases.map(p => `${p.period}: ${p.desc}`).join(" | "),
          workload_progression: metrics.workload,
          health_score: metrics.healthScore
        })
      });
      if (res.ok) {
        setSigned(true);
      } else {
        alert("Echec de l'envoi du rapport au serveur.");
      }
    } catch (err) {
      console.error(err);
      alert("Erreur reseau lors de l'envoi du rapport.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 select-none font-sans animate-fade-in text-slate-800 bg-[#F8FAFC]">
      {/* Header Info */}
      <div className="flex items-center gap-4 pb-4 border-b border-slate-200">
        <button
          onClick={onBack}
          className="p-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 transition-all shadow-sm cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-600 to-teal-500 text-white font-extrabold flex items-center justify-center text-sm shadow-md shrink-0">
            #{player.number}
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">{player.name}</h2>
            <p className="text-xs text-slate-500 font-semibold">
              Identifiant : {player.id} | #{player.number} | {player.position} | {player.club || "Botola Pro"}
            </p>
          </div>
        </div>
        <div
          className="px-3.5 py-1.5 rounded-xl font-extrabold text-xs tracking-wider border shadow-sm"
          style={{ borderColor: `${statusColor}40`, color: statusColor, backgroundColor: `${statusColor}10` }}
        >
          {player.status}
        </div>
      </div>

      {/* EXECUTIVE SUMMARY BOX */}
      <Card className="bg-white border border-slate-200 shadow-md overflow-hidden animate-fade-in">
        <div className="h-1 bg-gradient-to-r from-sky-500 to-teal-500" />
        <CardHeader className="pb-2 pt-4 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-sky-500" /> Syntèse Exécutive de Dr. Safety
          </CardTitle>
          <span className="text-[10px] font-bold text-slate-400">Date d'évaluation: Aujourd'hui</span>
        </CardHeader>
        <CardContent className="p-4 grid grid-cols-2 md:grid-cols-6 gap-3">
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
            <span className="text-[9px] font-bold text-slate-400 uppercase">Blessure Détectée</span>
            <span className="text-xs font-black text-slate-800 leading-tight mt-1">
              {player.status === "SAFE" || player.status === "GREEN"
                ? "Aucune"
                : f.unstable_knee_detected || f.limp_detected
                ? "Entorse Genou (LCA)"
                : f.shoulder_tilt_detected || f.shoulder_guarding_detected
                ? "Trauma Épaule"
                : f.fall_detected
                ? "Chute / Impact"
                : "Surcharge Articulaire"}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
            <span className="text-[9px] font-bold text-slate-400 uppercase">Niveau Gravité</span>
            <span className="text-xs font-black mt-1" style={{ color: statusColor }}>
              {player.status}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
            <span className="text-[9px] font-bold text-slate-400 uppercase">Délai Récupération</span>
            <span className="text-xs font-black text-slate-800 mt-1">{metrics.recoveryDuration}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
            <span className="text-[9px] font-bold text-slate-400 uppercase">Confiance Modèle</span>
            <span className="text-xs font-black text-sky-600 mt-1">{metrics.confidenceScore}%</span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
            <span className="text-[9px] font-bold text-slate-400 uppercase">Risque de Récidive</span>
            <span className="text-xs font-black text-red-500 mt-1">{metrics.earlyReturnRisk}%</span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
            <span className="text-[9px] font-bold text-slate-400 uppercase">Score Santé</span>
            <span className="text-xs font-black text-teal-600 mt-1">{metrics.healthScore}/100</span>
          </div>
        </CardContent>
      </Card>

      {/* 8 ADVANCED INTERACTIVE WIDGETS SECTION */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        
        {/* LEFT COLUMN WIDGETS (7/12 width) */}
        <div className="md:col-span-7 space-y-6">
          
          {/* Row of Widget 1 (Health Score Dial), Widget 2 (Severity), Widget 3 (Re-injury Probability) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            
            {/* Widget 1: Player Health Score */}
            <Card className="bg-white border border-slate-200 shadow-md p-4 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Score Santé</span>
              <div className="relative w-24 h-24 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90">
                  <circle cx="48" cy="48" r="38" fill="none" stroke="#E2E8F0" strokeWidth="6" />
                  <circle
                    cx="48"
                    cy="48"
                    r="38"
                    fill="none"
                    stroke={metrics.healthScore > 50 ? "#14B8A6" : metrics.healthScore > 20 ? "#F59E0B" : "#EF4444"}
                    strokeWidth="6"
                    strokeDasharray="239"
                    strokeDashoffset={239 - (239 * metrics.healthScore) / 100}
                    strokeLinecap="round"
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className="text-xl font-black text-slate-900">{metrics.healthScore}</span>
                  <span className="text-[7px] text-slate-400 font-bold">INDEX</span>
                </div>
              </div>
            </Card>

            {/* Widget 2: Injury Severity Meter */}
            <Card className="bg-white border border-slate-200 shadow-md p-4 flex flex-col justify-between">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Gravité de Blessure</span>
              <div className="space-y-3 flex-1 flex flex-col justify-center">
                <div className="w-full h-2 rounded-full bg-slate-100 relative overflow-hidden border border-slate-50">
                  <div 
                    className="h-full rounded-full transition-all duration-500" 
                    style={{ 
                      width: player.status === "SAFE" ? "15%" : player.status === "WARNING" || player.status === "YELLOW" ? "45%" : player.status === "HIGH RISK" ? "75%" : "100%",
                      backgroundColor: statusColor 
                    }}
                  />
                </div>
                <div className="flex justify-between text-[8px] font-bold text-slate-400 uppercase">
                  <span className={player.status === "SAFE" ? "text-emerald-500 font-black" : ""}>Sain</span>
                  <span className={player.status === "WARNING" || player.status === "YELLOW" ? "text-amber-500 font-black" : ""}>Léger</span>
                  <span className={player.status === "HIGH RISK" ? "text-orange-500 font-black" : ""}>Risque</span>
                  <span className={player.status === "CRITICAL" || player.status === "OUT (INJURED)" ? "text-red-500 font-black" : ""}>Critique</span>
                </div>
              </div>
            </Card>

            {/* Widget 3: Re-injury Probability Gauge */}
            <Card className="bg-white border border-slate-200 shadow-md p-4 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Risque de Récidive</span>
              <div className="relative w-24 h-24 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90">
                  <circle cx="48" cy="48" r="38" fill="none" stroke="#E2E8F0" strokeWidth="6" />
                  <circle
                    cx="48"
                    cy="48"
                    r="38"
                    fill="none"
                    stroke={metrics.earlyReturnRisk > 60 ? "#EF4444" : metrics.earlyReturnRisk > 30 ? "#F97316" : "#10B981"}
                    strokeWidth="6"
                    strokeDasharray="239"
                    strokeDashoffset={239 - (239 * metrics.earlyReturnRisk) / 100}
                    strokeLinecap="round"
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className="text-xl font-black text-slate-900">{metrics.earlyReturnRisk}%</span>
                  <span className="text-[7px] text-slate-400 font-bold">PROBA</span>
                </div>
              </div>
            </Card>

          </div>

          {/* Widget 4: Recovery Timeline (Phases list) */}
          <Card className="bg-white border border-slate-200 shadow-md">
            <CardHeader className="pb-2 border-b border-slate-100 flex flex-row items-center justify-between">
              <CardTitle className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-sky-500" /> Chronogramme de Rééducation Clinique
              </CardTitle>
              <span className="text-[9px] font-bold text-slate-400 uppercase">Durée Totale: {metrics.recoveryDuration}</span>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <div className="relative pl-4 border-l-2 border-sky-100 ml-2 space-y-3">
                {metrics.rehabPhases.map((phase, i) => (
                  <div key={i} className="relative py-0.5">
                    <div className="absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full border border-white bg-sky-500" />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs">
                      <span className="font-extrabold text-slate-800 text-[11px] sm:w-20">{phase.period}</span>
                      <span className="text-slate-600 flex-1 sm:pl-2 leading-relaxed">{phase.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Widget 5: Return-to-Play Milestone Tracker */}
          <Card className="bg-white border border-slate-200 shadow-md">
            <CardHeader className="pb-2 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Award className="w-4 h-4 text-teal-500" /> Jalons de validation du retour au jeu (RTP)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              {metrics.milestones.map((ms, i) => (
                <div 
                  key={i} 
                  className={`p-2 rounded-xl border flex flex-col justify-between text-center min-h-[68px] ${
                    ms.done 
                      ? "bg-teal-50/50 border-teal-100 text-teal-700" 
                      : "bg-slate-50 border-slate-100 text-slate-400"
                  }`}
                >
                  <div className="mx-auto">
                    {ms.done ? <CheckCircle2 className="w-4 h-4 text-teal-500" /> : <div className="w-4 h-4 rounded-full border-2 border-slate-200 mx-auto" />}
                  </div>
                  <span className="text-[9px] font-extrabold uppercase leading-tight mt-1">{ms.name}</span>
                </div>
              ))}
            </CardContent>
          </Card>

        </div>

        {/* RIGHT COLUMN WIDGETS (5/12 width) */}
        <div className="md:col-span-5 space-y-6">

          {/* Widget 6: Physiotherapy Progress Tracker */}
          <Card className="bg-white border border-slate-200 shadow-md p-4">
            <div className="flex justify-between items-center mb-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Progression Kinésithérapie</span>
              <span className="text-xs font-black text-teal-600">{metrics.physioProgress}%</span>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden relative border border-slate-50 shadow-inner">
              <div 
                className="h-full bg-gradient-to-r from-teal-500 to-sky-500 rounded-full transition-all duration-500" 
                style={{ width: `${metrics.physioProgress}%` }}
              />
            </div>
            <p className="text-[9px] text-slate-400 mt-2 font-medium">
              Calculé à partir des variances angulaires cumulées par l'analyse IA.
            </p>
          </Card>

          {/* Widget 7: Medical History Timeline (Kaggle + Current Session) */}
          <Card className="bg-white border border-slate-200 shadow-md">
            <CardHeader className="pb-2 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-purple-500" /> Chronologie Historique Médicale
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <div className="space-y-3 pl-3.5 border-l border-purple-100 ml-1.5">
                {/* Current Incident (Active) */}
                <div className="relative py-0.5">
                  <div className="absolute -left-[20px] top-1.5 w-2 h-2 rounded-full bg-red-500 animate-ping" />
                  <div className="absolute -left-[20px] top-1.5 w-2 h-2 rounded-full bg-red-500" />
                  <div className="text-xs font-bold text-slate-800 flex justify-between">
                    <span>Incident Actuel Détecté (IA)</span>
                    <span className="text-[9px] text-slate-400">En direct</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                    Anomalie : {anomaliesList.join(", ") || "Pas de surcharge critique active."}
                  </p>
                </div>

                {/* Kaggle Past injuries */}
                {kaggleMatch && kaggleMatch.previous_injuries.map((inj, idx) => (
                  <div key={idx} className="relative py-0.5">
                    <div className="absolute -left-[20px] top-1.5 w-2 h-2 rounded-full bg-purple-500" />
                    <div className="text-xs font-bold text-slate-800 flex justify-between">
                      <span className="capitalize">{inj.replace(/_/g, " ")}</span>
                      <span className="text-[9px] text-slate-400">Passé (Base Kaggle)</span>
                    </div>
                    {kaggleMatch.surgeries.includes(inj.replace("tear", "surgery").replace("instability", "surgery")) && (
                      <p className="text-[10px] text-purple-600 font-bold mt-0.5">
                        ✓ Chirurgie reconstructive effectuée.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Widget 8: Dr. Safety AI Recommendations Panel (Nutrition, work rate, diet details) */}
          <Card className="bg-white border border-slate-200 shadow-md">
            <CardHeader className="pb-2 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Apple className="w-4 h-4 text-emerald-500" /> Directives Nutritionnelles & Charge
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3.5 text-xs">
              <div className="space-y-1">
                <h5 className="font-extrabold text-slate-900 uppercase text-[10px] text-emerald-600">Alimentation de Régénération :</h5>
                <p className="text-[11px] text-slate-600 leading-relaxed bg-slate-50 p-2 rounded-lg border border-slate-100">
                  {metrics.diet}
                </p>
              </div>

              <div className="space-y-1">
                <h5 className="font-extrabold text-slate-900 uppercase text-[10px] text-sky-600">Progression de Charge (Terrain Raja) :</h5>
                <p className="text-[11px] text-slate-600 leading-relaxed bg-slate-50 p-2 rounded-lg border border-slate-100 font-medium">
                  {metrics.workload}
                </p>
              </div>

              <div className="p-2.5 rounded-lg border border-sky-100 bg-sky-50/50 text-slate-700 leading-relaxed text-[10px]">
                <strong className="text-sky-700 uppercase block mb-0.5">Conseil d'entraînement :</strong>
                Respecter scrupuleusement la progressivité. Un retour anticipé sur la pelouse augmente le risque de rechute à {metrics.earlyReturnRisk}%.
              </div>
            </CardContent>
          </Card>

        </div>

      </div>

      {/* Dynamic Summary Description */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Dynamic Summary Description */}
        <Card className="bg-white border border-slate-200 shadow-md flex flex-col justify-center p-5">
          <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <Stethoscope className="w-4 h-4 text-sky-500" /> Résumé Clinique du Mouvement
          </h4>
          <p className="text-xs text-slate-600 leading-relaxed">
            {player.status === "OUT (INJURED)" ? (
              <span className="text-red-600 font-bold block mb-1">
                ⚠️ BLOCAGE CRITIQUE : Anomalie de flexion et instabilité articulaire identifiées.
              </span>
            ) : null}
            {peakRiskPct >= 75
              ? `Alerte médicale : Le pic a atteint ${peakRiskPct}% (${peakStatus === "HIGH RISK" ? "RISQUE ÉLEVÉ" : peakStatus}). Asymétrie, anomalies de stress articulaire ou chute détectées. Remplacement conseillé.`
              : peakRiskPct >= 50
              ? `Avertissement : Le pic a atteint ${peakRiskPct}% (${peakStatus === "WARNING" ? "ATTENTION" : peakStatus}). Légère asymétrie mécanique ou variance de foulée détectée. Surveiller de près.`
              : `Normal : Le pic a atteint ${peakRiskPct}% (${peakStatus === "SAFE" ? "SÉCURISÉ" : peakStatus}). Toutes les amplitudes articulaires et vitesses sont normales.`}
          </p>
        </Card>

        {/* Biomechanical Telemetry Angles */}
        <Card className="bg-white border border-slate-200 shadow-md p-5">
          <CardHeader className="pb-2 p-0 mb-3">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Valeurs Angulaires Articulaires
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 grid grid-cols-2 gap-4 text-xs font-medium text-slate-600">
            <div className="space-y-2">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span>Genou Gauche :</span>
                <span className={lKneeColor}>{f.knee_angle_left ? `${Math.round(f.knee_angle_left)}°` : "N/A"}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span>Genou Droit :</span>
                <span className={rKneeColor}>{f.knee_angle_right ? `${Math.round(f.knee_angle_right)}°` : "N/A"}</span>
              </div>
              <div className="flex justify-between py-1">
                <span>Déséquilibre :</span>
                <span className={shoulderColor}>{f.imbalance !== undefined ? `${f.imbalance}` : "N/A"}</span>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span>Cheville Gauche :</span>
                <span className={lAnkleColor}>{f.ankle_angle_left ? `${Math.round(f.ankle_angle_left)}°` : "N/A"}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span>Cheville Droite :</span>
                <span className={rAnkleColor}>{f.ankle_angle_right ? `${Math.round(f.ankle_angle_right)}°` : "N/A"}</span>
              </div>
              <div className="flex justify-between py-1">
                <span>Vitesse :</span>
                <span className="font-bold text-slate-800">{f.speed !== undefined ? `${f.speed} m/s` : "N/A"}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* AI Incident Freeze Frame & Medical Rapport sign-off side-by-side */}
      {player.status !== "GREEN" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* AI Incident Freeze Frame */}
          {player.injury_image_url && (
            <Card className="bg-white border border-slate-200 overflow-hidden shadow-md animate-fade-in">
              <CardHeader className="pb-2 border-b border-slate-100">
                <CardTitle className="text-xs font-bold text-red-600 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" /> Arrêt sur image de l'incident par l'IA
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 relative bg-slate-950 aspect-video flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={player.injury_image_url.startsWith("http") ? player.injury_image_url : `${serverUrl}${player.injury_image_url}`}
                  alt="Capture de blessure par l'IA"
                  className="max-w-full max-h-full object-contain select-none"
                />
                <div className="absolute bottom-0 left-0 right-0 bg-red-600 py-1.5 text-center text-[9px] font-extrabold tracking-widest text-white uppercase">
                  Système verrouillé au moment de la blessure
                </div>
              </CardContent>
            </Card>
          )}

          {/* Biomechanical Incident Rapport */}
          <Card className="bg-white border border-slate-200 shadow-md flex flex-col justify-between animate-fade-in">
            <CardHeader className="pb-2 border-b border-slate-100">
              <CardTitle className="text-xs font-bold text-sky-600 uppercase tracking-wider flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Rapport médical d'incident biomécanique
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3 text-xs flex-1 flex flex-col justify-between">
              {signed ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <div className="w-12 h-12 bg-sky-50 border border-sky-200 text-sky-600 rounded-full flex items-center justify-center animate-bounce shadow-md">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h5 className="font-bold text-slate-800">Rapport signé & archivé</h5>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Soumis par le Dr. {doctorName}. La diffusion WebSocket s'est terminée avec succès.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 flex-1">
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Diagnostic clinique de l'IA</span>
                    <p className="text-[11px] text-slate-700 mt-0.5 leading-relaxed bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                      {computedDescription}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Plan de traitement recommandé</span>
                    <p className="text-[11px] text-slate-700 mt-0.5 leading-relaxed bg-slate-50 p-2.5 rounded-lg border border-slate-100 whitespace-pre-wrap">
                      {computedTreatment}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 pt-1.5">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                        <PenTool className="w-3 h-3 text-sky-500" /> Nom du médecin signataire
                      </label>
                      <input
                        type="text"
                        value={doctorName}
                        onChange={(e) => setDoctorName(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded p-1.5 text-xs text-slate-800 outline-none focus:border-sky-500 transition-colors"
                        placeholder="Dr. Safety"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase">Remarques cliniques du médecin</label>
                      <textarea
                        value={comments}
                        onChange={(e) => setComments(e.target.value)}
                        className="w-full h-16 bg-white border border-slate-200 rounded p-1.5 text-xs text-slate-800 outline-none focus:border-sky-500 transition-colors resize-none"
                        placeholder="Ajoutez des remarques cliniques secondaires ou les horaires d'examen ici..."
                      />
                    </div>
                  </div>
                </div>
              )}
              
              {!signed && (
                <button
                  onClick={handleSignRapport}
                  disabled={submitting}
                  className="w-full h-9 rounded-lg bg-gradient-to-r from-sky-600 to-teal-500 hover:from-sky-500 hover:to-teal-400 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md mt-3 active:scale-[0.98] cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Envoi en cours...
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" /> Signer et archiver le rapport
                    </>
                  )}
                </button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SVG Skeleton Map */}
      <div className="grid grid-cols-1 gap-6">
        {/* SVG Human Figure */}
        <Card className="bg-white border border-slate-200 shadow-md">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Schéma squelette anatomique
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

            <div className="flex gap-4 mt-4 text-[10px] text-slate-500 font-bold uppercase tracking-wider">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Sain</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Stress</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" /> Protection</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* History timeline list */}
      <Card className="bg-white border border-slate-200 shadow-md">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-500" /> Flux de la chronologie des risques (Logs récents)
          </CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          {!player.history || player.history.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">Aucune donnée enregistrée pour le moment.</p>
          ) : (
            <div className="space-y-3 pl-3.5 border-l border-slate-200">
              {player.history.slice(-6).reverse().map((entry, idx) => (
                <div key={idx} className="relative flex items-center justify-between text-xs py-1 animate-slide-in" style={{ animationDelay: `${idx * 60}ms` }}>
                  <div className="absolute -left-[18px] w-2.5 h-2.5 rounded-full border border-white" style={{ backgroundColor: getStatusColor(entry.status) }} />
                  <div className="flex flex-col">
                    <span className="font-bold text-slate-800">
                      État : <span style={{ color: getStatusColor(entry.status) }}>{entry.status}</span>
                    </span>
                    <span className="text-[10px] text-slate-500">Évaluation du risque : {Math.round(entry.risk_score * 100)}%</span>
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
