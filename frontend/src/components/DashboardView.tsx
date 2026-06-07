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
        return "text-red-600 border-red-200 bg-red-50";
      case "HIGH RISK":
        return "text-orange-600 border-orange-200 bg-orange-50";
      case "WARNING":
      case "YELLOW":
        return "text-amber-600 border-amber-200 bg-amber-50";
      case "SAFE":
      case "GREEN":
      default:
        return "text-emerald-600 border-emerald-200 bg-emerald-50";
    }
  };

  const getCardBorder = (status: string) => {
    switch (status) {
      case "OUT (INJURED)":
      case "CRITICAL":
      case "RED":
        return "border-red-200 shadow-md bg-gradient-to-br from-red-50 to-white";
      case "HIGH RISK":
        return "border-orange-200 shadow-md bg-gradient-to-br from-orange-50 to-white";
      case "WARNING":
      case "YELLOW":
        return "border-amber-200 bg-gradient-to-br from-amber-50 to-white";
      case "SAFE":
      case "GREEN":
      default:
        return "border-slate-200 hover:border-slate-300 bg-white shadow-sm hover:shadow-md";
    }
  };

  return (
    <div className="space-y-6 select-none font-sans animate-fade-in text-slate-800">
      {/* Top Status Header */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 flex items-center gap-2">
            <Zap className="w-5 h-5 text-sky-500" />
            SAFETY
          </h1>
          <p className="text-sm text-slate-500">Flux de surveillance médicale au bord du terrain</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-200 bg-white shadow-sm">
          <span className={`w-2.5 h-2.5 rounded-full ${
            connectionStatus === "connected"
              ? "bg-emerald-500 animate-pulse"
              : connectionStatus === "connecting"
              ? "bg-amber-500 animate-pulse"
              : "bg-red-500"
          }`} />
          <span className="text-xs font-bold text-slate-600 capitalize">
            {connectionStatus === "connected" ? "Flux en direct" : connectionStatus === "connecting" ? "Reconnexion" : "Hors ligne"}
          </span>
        </div>
      </div>

      {/* Ambulance Siren Alert Panel for Club Doctor */}
      {activeWarnings > 0 && (
        <div className="animate-siren-strobe border rounded-xl p-4 md:p-5 flex flex-col md:flex-row items-center justify-between gap-4 transition-all">
          <div className="flex items-center gap-3.5 w-full md:w-auto">
            <div className="w-12 h-12 rounded-full bg-red-100 border border-red-200 flex items-center justify-center animate-pulse text-red-500 shrink-0 shadow-sm">
              <Activity className="w-6 h-6 animate-bounce" />
            </div>
            <div className="flex-1 min-w-0 text-slate-800">
              <h3 className="text-sm font-extrabold uppercase text-slate-900 tracking-wider flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500 animate-ping shrink-0" />
                🚨 ALERTE AMBULANCE - CRITIQUE (RAJA CASABLANCA) 🚨
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Rupture de liaison biomécanique critique détectée ! Le médecin du Raja Club Athletic doit procéder à l'examen et signer le rapport immédiatement.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {playerList.filter(p => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)").map((cp) => (
                  <span key={cp.id} className="px-2 py-0.5 rounded bg-red-100 border border-red-200 text-[10px] text-red-800 font-extrabold">
                    {cp.name} - Instabilité LCA détectée ({Math.round(cp.risk_score * 100)}% Risque)
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end shrink-0">
            <button
              onClick={toggleMute}
              className="p-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-all cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold shadow-sm"
              title={isMuted ? "Activer le son de la sirène" : "Couper la sirène"}
            >
              {isMuted ? (
                <>
                  <VolumeX className="w-4 h-4 text-red-500" />
                  <span>Activer Son</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 text-emerald-600 animate-pulse" />
                  <span>Couper Son</span>
                </>
              )}
            </button>
            {playerList.filter(p => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)").length > 0 && (
              <button
                onClick={() => onSelectPlayer(playerList.filter(p => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)")[0].id)}
                className="px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-all cursor-pointer flex items-center gap-1.5 text-xs font-black uppercase tracking-wider shadow-md hover:shadow-lg border border-red-500"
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
        <Card className="bg-white border border-slate-200 shadow-sm animate-fade-in" style={{ animationDelay: "0ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Athlètes suivis
            </CardTitle>
            <div className="w-8 h-8 rounded-lg bg-sky-50 flex items-center justify-center border border-sky-100">
              <Users className="w-4 h-4 text-sky-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-950">{totalPlayers}</div>
            <p className="text-[10px] text-slate-500 mt-1 font-medium">Flux actifs en direct connectés</p>
          </CardContent>
        </Card>

        <Card className="bg-white border border-slate-200 shadow-sm animate-fade-in" style={{ animationDelay: "80ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Risque moyen
            </CardTitle>
            <div className="w-8 h-8 rounded-lg bg-teal-50 flex items-center justify-center border border-teal-100">
              <TrendingUp className="w-4 h-4 text-teal-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-950">{avgRisk}%</div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 mt-2 overflow-hidden border border-slate-50">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-400 to-red-500 animate-bar-fill" style={{ width: `${avgRisk}%` }} />
            </div>
          </CardContent>
        </Card>

        <Card className={`bg-white border shadow-sm animate-fade-in ${activeWarnings > 0 ? "border-red-200 bg-red-50/10" : "border-slate-200"}`} style={{ animationDelay: "160ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Alertes critiques
            </CardTitle>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${activeWarnings > 0 ? "bg-red-50 border-red-200" : "bg-slate-50 border-slate-200"}`}>
              <AlertTriangle className={`w-4 h-4 ${activeWarnings > 0 ? "text-red-600 animate-bounce" : "text-slate-400"}`} />
            </div>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-extrabold ${activeWarnings > 0 ? "text-red-600" : "text-slate-950"}`}>
              {activeWarnings}
            </div>
            <p className="text-[10px] text-slate-500 mt-1 font-medium">Nécessite une évaluation immédiate</p>
          </CardContent>
        </Card>

        <Card className="bg-white border border-slate-200 shadow-sm animate-fade-in" style={{ animationDelay: "240ms" }}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Base de blessures
            </CardTitle>
            <div className="w-8 h-8 rounded-lg bg-rose-50 flex items-center justify-center border border-rose-100">
              <Heart className="w-4 h-4 text-rose-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-950">{kaggleData.length}</div>
            <p className="text-[10px] text-slate-500 mt-1 font-medium">Profils d'athlètes Kaggle chargés</p>
          </CardContent>
        </Card>
      </div>

      {/* BIOMECHANICAL STREAM CONTROL HUB & LIVE SCREEN PREVIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Stream Source & Upload Widget (5/12 column width) */}
        <Card className="lg:col-span-5 bg-white border border-slate-200 shadow-lg flex flex-col justify-between">
          <div>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Video className="w-4 h-4 text-sky-500" /> Centre de contrôle biomécanique
              </CardTitle>
              <p className="text-xs text-slate-500 font-medium">
                Sélectionnez un athlète pour démarrer la surveillance en direct et la détection du risque de récidive.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600">Profil de l'athlète actif</label>
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-4 text-left shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${serverUrl}/static/hafidi_image.webp`}
                    alt="Hafidi"
                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 shadow-sm"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                  />
                  <div className="flex-1">
                    <h4 className="font-extrabold text-sm text-slate-900">Abdelilah Hafidi</h4>
                    <p className="text-[10px] text-slate-500 mt-0.5 font-semibold">#18 | Milieu | Raja Casablanca</p>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full uppercase bg-sky-50 text-sky-600 border border-sky-100">
                        Maillot vert (Cible)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Status indicators */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5 text-xs text-slate-700 font-medium shadow-sm">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Pipeline actif :</span>
                  <span className={`font-bold uppercase ${isAnalyzing ? "text-emerald-600 animate-pulse" : "text-slate-400"}`}>
                    {isAnalyzing ? "Actif" : "Inactif"}
                  </span>
                </div>
                {analyzerPid && (
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="text-slate-500">PID du sous-processus :</span>
                    <span className="font-mono text-sky-600 font-bold">{analyzerPid}</span>
                  </div>
                )}
              </div>
            </CardContent>
          </div>

          {/* Action Trigger Buttons */}
          <CardContent className="pt-4 pb-4 border-t border-slate-100 mt-4 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleStartAnalysis(false)}
                disabled={starting || isAnalyzing}
                className="h-10 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm hover:shadow active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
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
                className="h-10 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-50 active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none shadow-sm cursor-pointer"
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
              className="w-full h-9 rounded-xl border border-slate-200 hover:border-slate-300 bg-white text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-50 transition-all disabled:opacity-50 shadow-sm cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-sky-500 animate-spin-slow" /> Démarrer la simulation
            </button>
          </CardContent>
        </Card>

        {/* Live Video Stream Display Widget (7/12 column width) */}
        <Card className="lg:col-span-7 bg-white border border-slate-200 shadow-lg flex flex-col justify-between overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-500 animate-pulse" /> Flux d'analyse en direct
              </CardTitle>
              {isAnalyzing && (
                <span className="flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-100 animate-pulse">
                  ● DÉCODAGE EN DIRECT (Abdelilah Hafidi)
                </span>
              )}
            </div>
          </CardHeader>
          
          <CardContent className="p-0 bg-slate-100 aspect-video flex items-center justify-center relative group min-h-[300px]">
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
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-100/90 text-slate-600 space-y-3 p-4">
                    <Loader2 className="w-8 h-8 text-sky-500 animate-spin" />
                    <div className="text-center">
                      <h4 className="font-bold text-slate-800 text-sm">Initialisation du pipeline vidéo</h4>
                      <p className="text-xs text-slate-500 max-w-xs mt-1">
                        Démarrage du modèle d'estimation de pose... Veuillez patienter.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-400 p-8 text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-500 shadow-sm animate-float">
                  <Eye className="w-8 h-8" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-700 text-sm">Flux biomécanique hors ligne</h4>
                  <p className="text-xs text-slate-500 max-w-sm mt-1">
                    Cliquez sur « Lancer l'analyse » pour commencer le suivi en direct avec MediaPipe.
                  </p>
                </div>
              </div>
            )}
            
            <div className="absolute top-2 left-2 text-[9px] font-mono text-slate-700 bg-white/90 shadow-sm px-1.5 py-0.5 rounded border border-slate-200 pointer-events-none select-none opacity-80">
              HUD: STABLE_V2.0
            </div>
            <div className="absolute bottom-2 right-2 text-[9px] font-mono text-slate-700 bg-white/90 shadow-sm px-1.5 py-0.5 rounded border border-slate-200 pointer-events-none select-none opacity-80">
              FRAME_BUFF: 30FPS
            </div>
          </CardContent>
          
          <div className="p-3 border-t border-slate-100 bg-slate-50 flex justify-between items-center text-[10px] text-slate-500 font-bold uppercase tracking-wider">
            <span>Résolution vidéo : 640 x 480</span>
            <span>Échelle : Biomécanique normalisée</span>
          </div>
        </Card>
      </div>

      {/* Players Feed Grid */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
          <Activity className="w-4 h-4 text-teal-600" />
          Flux de surveillance en direct des athlètes
        </h3>
        {totalPlayers === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center border border-dashed border-slate-250 rounded-xl bg-white text-slate-400 shadow-inner">
            <Activity className="w-8 h-8 text-slate-300 animate-pulse mb-2" />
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
                      <h4 className="font-bold text-slate-900 group-hover:text-sky-600 transition-colors text-lg">
                        {player.name}
                      </h4>
                      <p className="text-xs text-slate-500 font-semibold">
                        #{player.number} | {player.position === "Midfielder" ? "Milieu" : player.position}
                      </p>
                    </div>
                    {/* Circular Dial representation */}
                    <div className={`w-14 h-14 rounded-full border-2 flex flex-col items-center justify-center ${
                      player.status === "OUT (INJURED)" || player.status === "CRITICAL"
                        ? "border-red-500 bg-red-50 text-red-600 animate-pulse font-extrabold"
                        : player.status === "RED"
                        ? "border-rose-400 bg-rose-50 text-rose-600 font-bold"
                        : player.status === "YELLOW"
                        ? "border-amber-400 bg-amber-50 text-amber-600 font-bold"
                        : "border-emerald-400 bg-emerald-50 text-emerald-600 font-bold"
                    }`}>
                      <span className="text-sm font-extrabold">{riskPct}%</span>
                      <span className="text-[7px] font-black uppercase tracking-wider">Risque</span>
                    </div>
                  </div>

                  {/* Anomaly quick indicator bar */}
                  <div className="grid grid-cols-4 gap-2 bg-slate-50 rounded-lg p-2 my-4 border border-slate-200 shadow-inner">
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.limp_detected ? "bg-amber-500" : "bg-slate-300"}`} />
                      <span className="text-[10px] font-bold text-slate-500">Marche</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.unstable_knee_detected ? "bg-rose-500" : "bg-slate-300"}`} />
                      <span className="text-[10px] font-bold text-slate-500">Genou</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.sudden_stop_detected ? "bg-amber-500" : "bg-slate-300"}`} />
                      <span className="text-[10px] font-bold text-slate-500">Impact</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.fall_detected || player.features?.shoulder_guarding_detected ? "bg-red-500 animate-pulse" : "bg-slate-300"}`} />
                      <span className="text-[10px] font-bold text-slate-500">Haut</span>
                    </div>
                  </div>

                  {/* Warning message if anomalies found */}
                  {anomalies.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-red-50 border border-red-100 rounded-lg p-2 mb-3">
                      <ShieldAlert className="w-3.5 h-3.5 text-red-600 animate-bounce" />
                      <span className="text-[10px] font-bold text-red-700 leading-snug">
                        Anomalies : {anomalies.join(", ")}
                      </span>
                    </div>
                  )}

                  {/* Kaggle injury history preview */}
                  {kaggleMatch && kaggleMatch.previous_injuries.length > 0 && (
                    <div className="mb-3 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Historique médical connu</span>
                      <div className="flex flex-wrap gap-1">
                        {kaggleMatch.previous_injuries.slice(0, 3).map((inj, i) => (
                          <span key={i} className="injury-pill bg-purple-50 text-purple-700 border border-purple-100 shadow-sm font-semibold">
                            {inj.replace(/_/g, " ").replace("acl tear", "rupture LCA").replace("knee instability", "instabilité genou").replace("thigh muscle strain", "déchirure cuisse")}
                          </span>
                        ))}
                        {kaggleMatch.previous_injuries.length > 3 && (
                          <span className="injury-pill bg-slate-100 text-slate-600 border border-slate-200">
                            +{kaggleMatch.previous_injuries.length - 3} de plus
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Card Footer */}
                  <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                    <div className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Flux de surveillance</span>
                    </div>
                    <span className="text-xs font-bold text-sky-600 flex items-center gap-0.5 group-hover:underline">
                      Voir l'analyse <ChevronRight className="w-3.5 h-3.5 text-sky-500" />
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
