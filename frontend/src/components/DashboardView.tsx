"use client";
import React from "react";
import { 
  Users, TrendingUp, AlertTriangle, Play, ChevronRight, Activity, 
  ShieldAlert, Eye, StopCircle, RefreshCw, Loader2, Video, Zap, Heart,
  Volume2, VolumeX
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Player } from "../types";
import { KagglePlayer } from "../app/page";

interface DashboardViewProps {
  players: Record<string, Player>;
  connectionStatus: string;
  onSelectPlayer: (id: string) => void;
  onTriggerMockEvent: (
    playerId: string,
    riskScore: number,
    status: string,
    eventType: string,
    description: string
  ) => void;
  serverUrl: string;
  kaggleData: KagglePlayer[];
}

export default function DashboardView({
  players,
  connectionStatus,
  onSelectPlayer,
  onTriggerMockEvent,
  serverUrl,
  kaggleData,
}: DashboardViewProps) {
  const playerList = Object.values(players);
  const totalPlayers = playerList.length;
  const avgRisk = totalPlayers > 0
    ? Math.round((playerList.reduce((acc, p) => acc + p.risk_score, 0) / totalPlayers) * 100)
    : 0;
  const activeWarnings = playerList.filter(
    (p) => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)"
  ).length;

  const [isAnalyzing, setIsAnalyzing] = React.useState<boolean>(false);
  const [analyzerPid, setAnalyzerPid] = React.useState<number | null>(null);
  const [starting, setStarting] = React.useState<boolean>(false);
  const [stopping, setStopping] = React.useState<boolean>(false);
  
  // State for image cache-busting timestamp
  const [streamTimestamp, setStreamTimestamp] = React.useState<number>(Date.now());
  const [imgError, setImgError] = React.useState<boolean>(true);

  // Siren audio state and refs
  const [isMuted, setIsMuted] = React.useState<boolean>(false);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const oscRef = React.useRef<OscillatorNode | null>(null);
  const gainRef = React.useRef<GainNode | null>(null);
  const sirenIntervalRef = React.useRef<any>(null);

  const startSiren = React.useCallback(() => {
    if (typeof window === "undefined" || isMuted) return;
    if (audioCtxRef.current) return; // already running
    
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioCtxRef.current = ctx;
      
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime); // safety low volume
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      
      oscRef.current = osc;
      gainRef.current = gain;
      
      let high = false;
      sirenIntervalRef.current = setInterval(() => {
        if (oscRef.current && audioCtxRef.current) {
          const targetFreq = high ? 440 : 660; // Dual tone ambulance sound
          oscRef.current.frequency.exponentialRampToValueAtTime(targetFreq, audioCtxRef.current.currentTime + 0.25);
          high = !high;
        }
      }, 450);
    } catch (err) {
      console.error("Failed to start ambulance siren audio:", err);
    }
  }, [isMuted]);

  const stopSiren = React.useCallback(() => {
    if (sirenIntervalRef.current) {
      clearInterval(sirenIntervalRef.current);
      sirenIntervalRef.current = null;
    }
    if (oscRef.current) {
      try { oscRef.current.stop(); } catch(e){}
      oscRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch(e){}
      audioCtxRef.current = null;
    }
  }, []);

  // Control siren audio on warning status changes
  React.useEffect(() => {
    if (activeWarnings > 0 && !isMuted) {
      startSiren();
    } else {
      stopSiren();
    }
    return () => stopSiren();
  }, [activeWarnings, isMuted, startSiren, stopSiren]);

  const toggleMute = () => {
    if (isMuted) {
      setIsMuted(false);
    } else {
      setIsMuted(true);
      stopSiren();
    }
  };

  // Poll analysis status
  React.useEffect(() => {
    const checkStatus = async () => {
      try {
        const res = await fetch(`${serverUrl}/analysis-status`);
        if (!res.ok) throw new Error("Status check failed");
        const data = await res.json();
        setIsAnalyzing(data.running);
        setAnalyzerPid(data.pid);
      } catch (err) {
        console.error("Failed to fetch analysis status:", err);
      }
    };
    
    checkStatus();
    const interval = setInterval(checkStatus, 2000);
    return () => clearInterval(interval);
  }, [serverUrl]);

  // Update stream image cache buster periodically when running
  React.useEffect(() => {
    if (!isAnalyzing) {
      setImgError(true);
      return;
    }
    const interval = setInterval(() => {
      setStreamTimestamp(Date.now());
    }, 150);
    return () => clearInterval(interval);
  }, [isAnalyzing]);

  // Start analysis trigger
  const handleStartAnalysis = async (simulate: boolean = false) => {
    setStarting(true);
    const source = simulate ? "simulation" : "hafidi_injury.mp4";
    
    setImgError(true);
    try {
      const res = await fetch(`${serverUrl}/start-analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          player_id: "abdelilah_hafidi",
          player_name: "Abdelilah Hafidi",
          player_number: 18,
          player_position: "Midfielder",
          simulate: simulate
        })
      });
      const data = await res.json();
      if (data.status === "success") {
        setIsAnalyzing(true);
        setAnalyzerPid(data.pid);
      } else {
        alert(`Failed to start analysis: ${data.message}`);
      }
    } catch (err) {
      alert("Error contacting backend to start analysis.");
    } finally {
      setStarting(false);
    }
  };

  // Stop analysis trigger
  const handleStopAnalysis = async () => {
    setStopping(true);
    try {
      const res = await fetch(`${serverUrl}/stop-analysis`, { method: "POST" });
      const data = await res.json();
      if (data.status === "success") {
        setIsAnalyzing(false);
        setAnalyzerPid(null);
      }
    } catch (err) {
      console.error("Failed to stop analysis:", err);
    } finally {
      setStopping(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "OUT (INJURED)":
      case "CRITICAL":
      case "RED":
        return "text-red-500 border-red-500/30 bg-red-500/10";
      case "HIGH RISK":
        return "text-orange-500 border-orange-500/30 bg-orange-500/10";
      case "WARNING":
      case "YELLOW":
        return "text-amber-400 border-amber-400/30 bg-amber-400/10";
      case "SAFE":
      case "GREEN":
      default:
        return "text-emerald-500 border-emerald-500/30 bg-emerald-500/10";
    }
  };

  const getCardBorder = (status: string) => {
    switch (status) {
      case "OUT (INJURED)":
      case "CRITICAL":
      case "RED":
        return "border-red-500/40 shadow-lg shadow-red-500/5 bg-gradient-to-br from-red-950/20 to-slate-900/60";
      case "HIGH RISK":
        return "border-orange-500/30 shadow-lg shadow-orange-500/5 bg-gradient-to-br from-orange-950/20 to-slate-900/60";
      case "WARNING":
      case "YELLOW":
        return "border-amber-400/25 bg-gradient-to-br from-amber-950/10 to-slate-900/60";
      case "SAFE":
      case "GREEN":
      default:
        return "border-slate-800 hover:border-slate-700 bg-gradient-to-br from-slate-900/60 to-slate-900/40";
    }
  };

  return (
    <div className="space-y-6 select-none font-sans animate-fade-in">
      {/* Top Status Header */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-100 flex items-center gap-2">
            <Zap className="w-5 h-5 text-emerald-400" />
            SAFETY
          </h1>
          <p className="text-sm text-slate-400">Flux de surveillance médicale au bord du terrain</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-800 glass">
          <span className={`w-2.5 h-2.5 rounded-full ${
            connectionStatus === "connected"
              ? "bg-emerald-500 animate-pulse"
              : connectionStatus === "connecting"
              ? "bg-amber-500 animate-pulse"
              : "bg-red-500"
          }`} />
          <span className="text-xs font-bold text-slate-300 capitalize">
            {connectionStatus === "connected" ? "Flux en direct" : connectionStatus === "connecting" ? "Reconnexion" : "Hors ligne"}
          </span>
        </div>
      </div>

      {/* Ambulance Siren Alert Panel for Club Doctor */}
      {activeWarnings > 0 && (
        <div className="animate-siren-strobe border rounded-xl p-4 md:p-5 flex flex-col md:flex-row items-center justify-between gap-4 transition-all">
          <div className="flex items-center gap-3.5 w-full md:w-auto">
            <div className="w-12 h-12 rounded-full bg-red-600/20 border border-red-500/30 flex items-center justify-center animate-pulse text-red-500 shrink-0 shadow-lg shadow-red-500/20">
              <Activity className="w-6 h-6 animate-bounce" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-extrabold uppercase text-slate-100 tracking-wider flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500 animate-ping shrink-0" />
                🚨 ALERTE AMBULANCE - CRITIQUE (RAJA CASABLANCA) 🚨
              </h3>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Rupture de liaison biomecanique critique detectee ! Le medecin du Raja Club Athletic doit proceder a l'examen et signer le rapport immediatement.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {playerList.filter(p => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)").map((cp) => (
                  <span key={cp.id} className="px-2 py-0.5 rounded bg-red-950/60 border border-red-500/30 text-[10px] text-red-300 font-extrabold">
                    {cp.name} - Instabilite LCA detectee ({Math.round(cp.risk_score * 100)}% Risque)
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end shrink-0">
            <button
              onClick={toggleMute}
              className="p-2.5 rounded-lg border border-slate-700/60 bg-slate-900/60 hover:bg-slate-800 text-slate-300 hover:text-slate-100 transition-all cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold"
              title={isMuted ? "Activer le son de la sirene" : "Couper la sirene"}
            >
              {isMuted ? (
                <>
                  <VolumeX className="w-4 h-4 text-red-400" />
                  <span>Activer Son</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 text-emerald-400 animate-pulse" />
                  <span>Couper Son</span>
                </>
              )}
            </button>
            {playerList.filter(p => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)").length > 0 && (
              <button
                onClick={() => onSelectPlayer(playerList.filter(p => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)")[0].id)}
                className="px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-all cursor-pointer flex items-center gap-1.5 text-xs font-black uppercase tracking-wider shadow-lg shadow-red-600/30 border border-red-500"
              >
                <span>Consulter Rapport</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="glass-card shadow-xl shadow-black/20 animate-fade-in" style={{ animationDelay: "0ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Athlètes suivis
            </CardTitle>
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 flex items-center justify-center">
              <Users className="w-4 h-4 text-sky-400" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-100">{totalPlayers}</div>
            <p className="text-[10px] text-slate-500 mt-1">Flux actifs en direct connectés</p>
          </CardContent>
        </Card>

        <Card className="glass-card shadow-xl shadow-black/20 animate-fade-in" style={{ animationDelay: "80ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Risque moyen
            </CardTitle>
            <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-purple-400" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-100">{avgRisk}%</div>
            <div className="w-full h-1.5 rounded-full bg-slate-800 mt-2 overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-500 to-red-500 animate-bar-fill" style={{ width: `${avgRisk}%` }} />
            </div>
          </CardContent>
        </Card>

        <Card className={`glass-card shadow-xl shadow-black/20 animate-fade-in ${activeWarnings > 0 ? "border-red-500/20" : ""}`} style={{ animationDelay: "160ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Alertes critiques
            </CardTitle>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${activeWarnings > 0 ? "bg-red-500/10" : "bg-slate-800/50"}`}>
              <AlertTriangle className={`w-4 h-4 ${activeWarnings > 0 ? "text-red-500 animate-bounce" : "text-slate-500"}`} />
            </div>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-extrabold ${activeWarnings > 0 ? "text-red-500" : "text-slate-100"}`}>
              {activeWarnings}
            </div>
            <p className="text-[10px] text-slate-500 mt-1">Nécessite une évaluation immédiate</p>
          </CardContent>
        </Card>

        <Card className="glass-card shadow-xl shadow-black/20 animate-fade-in" style={{ animationDelay: "240ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Base de blessures
            </CardTitle>
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 flex items-center justify-center">
              <Heart className="w-4 h-4 text-rose-400" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-100">{kaggleData.length}</div>
            <p className="text-[10px] text-slate-500 mt-1">Profils d'athlètes Kaggle chargés</p>
          </CardContent>
        </Card>
      </div>

      {/* BIOMECHANICAL STREAM CONTROL HUB & LIVE SCREEN PREVIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Stream Source & Upload Widget (5/12 column width) */}
        <Card className="lg:col-span-5 glass-card shadow-2xl shadow-black/40 flex flex-col justify-between">
          <div>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-200 flex items-center gap-2">
                <Video className="w-4 h-4 text-emerald-400" /> Centre de contrôle biomécanique
              </CardTitle>
              <p className="text-xs text-slate-500">
                Sélectionnez un athlète pour démarrer la surveillance en direct et la détection du risque de récidive.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-400">Profil de l'athlète actif</label>
                <div className="p-4 rounded-xl border border-slate-800/50 bg-slate-950/60 flex items-center gap-4 text-left">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${serverUrl}/static/hafidi_image.webp`}
                    alt="Hafidi"
                    className="w-14 h-14 rounded-xl object-cover border border-slate-700/50 shadow-md"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                  />
                  <div className="flex-1">
                    <h4 className="font-extrabold text-sm text-slate-200">Abdelilah Hafidi</h4>
                    <p className="text-[10px] text-slate-500 mt-0.5">#18 | Milieu | Raja Casablanca</p>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/10">
                        Maillot vert (Cible)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Status indicators */}
              <div className="p-3 rounded-lg border border-slate-800/50 bg-slate-950/60 space-y-1.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Pipeline actif :</span>
                  <span className={`font-bold uppercase ${isAnalyzing ? "text-emerald-400" : "text-slate-500"}`}>
                    {isAnalyzing ? "Actif" : "Inactif"}
                  </span>
                </div>
                {analyzerPid && (
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="text-slate-500">PID du sous-processus :</span>
                    <span className="font-mono text-sky-400 font-bold">{analyzerPid}</span>
                  </div>
                )}
              </div>
            </CardContent>
          </div>

          {/* Action Trigger Buttons */}
          <CardContent className="pt-2 pb-4 border-t border-slate-800/40 mt-4 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleStartAnalysis(false)}
                disabled={starting || isAnalyzing}
                className="h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/15 hover:shadow-emerald-500/30 hover:brightness-110 active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none"
              >
                {starting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Lancement...
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" /> Lancer l'analyse
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleStopAnalysis}
                disabled={stopping || !isAnalyzing}
                className="h-10 rounded-xl bg-slate-800/80 border border-slate-700/50 text-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-800 active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none"
              >
                {stopping ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Arrêt...
                  </>
                ) : (
                  <>
                    <StopCircle className="w-3.5 h-3.5 text-red-500" /> Arrêter le flux
                  </>
                )}
              </button>
            </div>
            
            <button
              type="button"
              onClick={() => handleStartAnalysis(true)}
              disabled={starting || isAnalyzing}
              className="w-full h-9 rounded-xl border border-slate-800/50 hover:border-slate-700 bg-slate-900/60 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-900 transition-all disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5 text-indigo-400" /> Démarrer la simulation
            </button>
          </CardContent>
        </Card>

        {/* Live Video Stream Display Widget (7/12 column width) */}
        <Card className="lg:col-span-7 glass-card shadow-2xl shadow-black/40 flex flex-col justify-between overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-800/40">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-bold text-slate-200 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400 animate-pulse" /> Flux d'analyse en direct
              </CardTitle>
              {isAnalyzing && (
                <span className="flex items-center gap-1 text-[10px] font-bold text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/25 animate-pulse">
                  ● DÉCODAGE EN DIRECT (Abdelilah Hafidi)
                </span>
              )}
            </div>
          </CardHeader>
          
          <CardContent className="p-0 bg-slate-950/60 aspect-video flex items-center justify-center relative group min-h-[300px]">
            {isAnalyzing ? (
              <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${serverUrl}/static/live_stream.jpg?t=${streamTimestamp}`}
                  alt="Flux d'analyse en direct"
                  className={`w-full h-full object-contain select-none transition-opacity duration-300 ${
                    imgError ? "opacity-0" : "opacity-100"
                  }`}
                  onLoad={() => setImgError(false)}
                  onError={() => setImgError(true)}
                />
                {imgError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-slate-400 space-y-3 p-4">
                    <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
                    <div className="text-center">
                      <h4 className="font-bold text-slate-300 text-sm">Initialisation du pipeline vidéo</h4>
                      <p className="text-xs text-slate-500 max-w-xs mt-1">
                        Démarrage du modèle d'estimation de pose... Veuillez patienter.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-500 p-8 text-center space-y-3">
                <div className="w-16 h-16 rounded-full glass border border-slate-800/50 flex items-center justify-center text-slate-600 shadow-inner animate-float">
                  <Eye className="w-8 h-8" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-400 text-sm">Flux biomécanique hors ligne</h4>
                  <p className="text-xs text-slate-500 max-w-sm mt-1">
                    Cliquez sur « Lancer l'analyse » pour commencer le suivi en direct avec MediaPipe.
                  </p>
                </div>
              </div>
            )}
            
            <div className="absolute top-2 left-2 text-[9px] font-mono text-emerald-500 bg-slate-950/80 px-1.5 py-0.5 rounded border border-slate-800/50 pointer-events-none select-none opacity-80">
              HUD: STABLE_V2.0
            </div>
            <div className="absolute bottom-2 right-2 text-[9px] font-mono text-emerald-500 bg-slate-950/80 px-1.5 py-0.5 rounded border border-slate-800/50 pointer-events-none select-none opacity-80">
              FRAME_BUFF: 30FPS
            </div>
          </CardContent>
          
          <div className="p-3 border-t border-slate-800/40 bg-slate-950/30 flex justify-between items-center text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
            <span>Résolution vidéo : 640 x 480</span>
            <span>Échelle : Biomécanique normalisée</span>
          </div>
        </Card>
      </div>

      {/* Players Feed Grid */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-300 flex items-center gap-2">
          <Activity className="w-4 h-4 text-teal-400" />
          Flux de surveillance en direct des athlètes
        </h3>
        {totalPlayers === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center border border-dashed border-slate-800 rounded-xl bg-slate-900/20 text-slate-500">
            <Activity className="w-8 h-8 text-slate-600 animate-pulse mb-2" />
            <p className="text-xs">En attente du flux de données de l'analyseur de pose...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {playerList.map((player, idx) => {
              const riskPct = Math.round(player.risk_score * 100);
              const cardBorder = getCardBorder(player.status);

              // Extract active anomalies
              const anomalies: string[] = [];
              if (player.features?.limp_detected) anomalies.push("Asymétrie de la marche");
              if (player.features?.unstable_knee_detected) anomalies.push("Instabilité du genou");
              if (player.features?.sudden_stop_detected) anomalies.push("Choc d'impact");
              if (player.features?.fall_detected) anomalies.push("Perte d'équilibre / Chute");
              if (player.features?.shoulder_tilt_detected || player.features?.shoulder_guarding_detected) anomalies.push("Protection de l'épaule");

              // Find matching Kaggle data
              const kaggleMatch = kaggleData.find(k => k.id === player.id);

              return (
                <div
                  key={player.id}
                  onClick={() => onSelectPlayer(player.id)}
                  className={`border rounded-xl p-4 cursor-pointer transition-all duration-300 flex flex-col justify-between relative group animate-fade-in ${cardBorder}`}
                  style={{ animationDelay: `${idx * 100}ms` }}
                >
                  {/* Card Header info */}
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-bold text-slate-100 group-hover:text-teal-400 transition-colors text-lg">
                        {player.name}
                      </h4>
                      <p className="text-xs text-slate-500">
                        #{player.number} | {player.position === "Midfielder" ? "Milieu" : player.position}
                      </p>
                    </div>
                    {/* Circular Dial representation */}
                    <div className={`w-14 h-14 rounded-full border-2 flex flex-col items-center justify-center ${
                      player.status === "OUT (INJURED)" || player.status === "CRITICAL"
                        ? "border-red-500/80 bg-red-950/10 text-red-400 animate-pulse"
                        : player.status === "RED"
                        ? "border-rose-500/60 bg-rose-950/10 text-rose-400"
                        : player.status === "YELLOW"
                        ? "border-amber-500/60 bg-amber-950/10 text-amber-500"
                        : "border-emerald-500/60 bg-emerald-950/10 text-emerald-500"
                    }`}>
                      <span className="text-sm font-extrabold">{riskPct}%</span>
                      <span className="text-[7px] font-bold uppercase tracking-wider">Risque</span>
                    </div>
                  </div>

                  {/* Anomaly quick indicator bar */}
                  <div className="grid grid-cols-4 gap-2 bg-slate-950/80 rounded-lg p-2 my-4 border border-slate-800/50">
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.limp_detected ? "bg-amber-500" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Marche</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.unstable_knee_detected ? "bg-rose-400" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Genou</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.sudden_stop_detected ? "bg-amber-500" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Impact</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.fall_detected || player.features?.shoulder_guarding_detected ? "bg-red-500 animate-pulse" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Haut</span>
                    </div>
                  </div>

                  {/* Warning message if anomalies found */}
                  {anomalies.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-red-950/20 border border-red-500/20 rounded-lg p-2 mb-3">
                      <ShieldAlert className="w-3.5 h-3.5 text-red-500 animate-bounce" />
                      <span className="text-[10px] font-bold text-red-400">
                        Anomalies : {anomalies.join(", ")}
                      </span>
                    </div>
                  )}

                  {/* Kaggle injury history preview */}
                  {kaggleMatch && kaggleMatch.previous_injuries.length > 0 && (
                    <div className="mb-3 space-y-1">
                      <span className="text-[9px] font-bold text-slate-500 uppercase">Historique médical connu</span>
                      <div className="flex flex-wrap gap-1">
                        {kaggleMatch.previous_injuries.slice(0, 3).map((inj, i) => (
                          <span key={i} className="injury-pill bg-purple-500/10 text-purple-400 border border-purple-500/15">
                            {inj.replace(/_/g, " ").replace("acl tear", "rupture LCA").replace("knee instability", "instabilite genou").replace("thigh muscle strain", "dechirure cuisse")}
                          </span>
                        ))}
                        {kaggleMatch.previous_injuries.length > 3 && (
                          <span className="injury-pill bg-slate-800 text-slate-400 border border-slate-700">
                            +{kaggleMatch.previous_injuries.length - 3} de plus
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Card Footer */}
                  <div className="flex items-center justify-between border-t border-slate-800/60 pt-3">
                    <div className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">Flux de surveillance</span>
                    </div>
                    <span className="text-xs font-bold text-sky-400 flex items-center gap-0.5 group-hover:underline">
                      Voir l'analyse <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
