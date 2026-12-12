"use client";
import React from "react";
import {
  Users, TrendingUp, AlertTriangle, Play, ChevronRight, Activity,
  ShieldAlert, Eye, StopCircle, RefreshCw, Loader2, Video, Zap, Heart,
  Volume2, VolumeX, Upload, Camera, Repeat, Cpu
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Player, PresetScenario } from "../types";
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
  serverUrl,
  kaggleData,
}: DashboardViewProps) {
  const playerList = Object.values(players);
  const totalPlayers = playerList.length;
  const avgRisk = totalPlayers > 0
    ? Math.round((playerList.reduce((acc, p) => acc + p.risk_score, 0) / totalPlayers) * 100)
    : 0;
  const criticalPlayers = playerList.filter(
    (p) => p.status === "RED" || p.status === "CRITICAL" || p.status === "HIGH RISK" || p.status === "OUT (INJURED)"
  );
  const activeWarnings = criticalPlayers.length;

  const [isAnalyzing, setIsAnalyzing] = React.useState<boolean>(false);
  const [analyzerPid, setAnalyzerPid] = React.useState<number | null>(null);
  const [liveFps, setLiveFps] = React.useState<number>(0);
  const [liveLatency, setLiveLatency] = React.useState<number>(0);
  const [starting, setStarting] = React.useState<boolean>(false);
  const [stopping, setStopping] = React.useState<boolean>(false);
  const [streamSession, setStreamSession] = React.useState<number>(Date.now());
  const [imgError, setImgError] = React.useState<boolean>(false);

  // Offline presets & custom selection state
  const [presets, setPresets] = React.useState<PresetScenario[]>([]);
  const [selectedPresetId, setSelectedPresetId] = React.useState<string>("hafidi_acl");
  const [sourceMode, setSourceMode] = React.useState<"preset" | "upload" | "camera">("preset");
  const [selectedCatalogId, setSelectedCatalogId] = React.useState<string>("abdelilah_hafidi");
  const [uploadedFilePath, setUploadedFilePath] = React.useState<string>("");
  const [uploading, setUploading] = React.useState<boolean>(false);
  const [loopVideo, setLoopVideo] = React.useState<boolean>(true);

  // Siren audio state and refs
  const [isMuted, setIsMuted] = React.useState<boolean>(false);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const oscRef = React.useRef<OscillatorNode | null>(null);
  const gainRef = React.useRef<GainNode | null>(null);
  const sirenIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const startSiren = React.useCallback(() => {
    if (typeof window === "undefined" || isMuted) return;
    if (audioCtxRef.current) return;

    try {
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioCtxRef.current = ctx;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      oscRef.current = osc;
      gainRef.current = gain;

      let high = false;
      sirenIntervalRef.current = setInterval(() => {
        if (oscRef.current && audioCtxRef.current) {
          const targetFreq = high ? 440 : 660;
          oscRef.current.frequency.exponentialRampToValueAtTime(targetFreq, audioCtxRef.current.currentTime + 0.25);
          high = !high;
        }
      }, 450);
    } catch (err) {
      console.error("Failed to start siren audio:", err);
    }
  }, [isMuted]);

  const stopSiren = React.useCallback(() => {
    if (sirenIntervalRef.current) {
      clearInterval(sirenIntervalRef.current);
      sirenIntervalRef.current = null;
    }
    if (oscRef.current) {
      try { oscRef.current.stop(); } catch {}
      oscRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch {}
      audioCtxRef.current = null;
    }
  }, []);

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

  // Load offline demo presets
  React.useEffect(() => {
    const loadPresets = async () => {
      try {
        const res = await fetch(`${serverUrl}/presets`);
        if (res.ok) {
          const data: PresetScenario[] = await res.json();
          setPresets(data);
          if (data.length > 0) {
            setSelectedPresetId(data[0].id);
            setSelectedCatalogId(data[0].player_id);
          }
        }
      } catch (err) {
        console.error("Failed to fetch presets:", err);
      }
    };
    loadPresets();
  }, [serverUrl]);

  // Poll analysis status + FPS telemetry
  React.useEffect(() => {
    const checkStatus = async () => {
      try {
        const res = await fetch(`${serverUrl}/analysis-status`);
        if (!res.ok) return;
        const data = await res.json();
        setIsAnalyzing(Boolean(data.running));
        setAnalyzerPid(data.pid ?? null);
        if (typeof data.fps === "number") setLiveFps(data.fps);
        if (typeof data.latency_ms === "number") setLiveLatency(data.latency_ms);
      } catch {
        // silent reconnect handling
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 1500);
    return () => clearInterval(interval);
  }, [serverUrl]);

  const activePreset = presets.find((p) => p.id === selectedPresetId) || presets[0];
  const activeCatalogPlayer = kaggleData.find((k) => k.id === selectedCatalogId);

  const displayPlayerName =
    sourceMode === "preset" && activePreset
      ? activePreset.player_name
      : activeCatalogPlayer?.name || "Abdelilah Hafidi";
  const displayClub =
    sourceMode === "preset" && activePreset
      ? activePreset.club
      : activeCatalogPlayer?.club || "Botola Pro";
  const displayNumber =
    sourceMode === "preset" && activePreset
      ? activePreset.player_number
      : activeCatalogPlayer?.jersey_number || 18;
  const displayPosition =
    sourceMode === "preset" && activePreset
      ? activePreset.player_position
      : activeCatalogPlayer?.position || "Milieu";

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${serverUrl}/upload-video`, { method: "POST", body: formData });
      const data = await res.json();
      if (data.status === "success") {
        setUploadedFilePath(data.filePath);
        setSourceMode("upload");
      } else {
        alert(`Échec de l'upload : ${data.message}`);
      }
    } catch {
      alert("Erreur réseau lors de l'upload vidéo.");
    } finally {
      setUploading(false);
    }
  };

  const handleStartAnalysis = async (simulate: boolean = false) => {
    setStarting(true);
    setImgError(false);

    let source = "simulation";
    let playerId = selectedCatalogId;
    let playerName = displayPlayerName;
    let playerNumber = displayNumber;
    let playerPosition = displayPosition;
    let club = displayClub;
    let targetColor = "auto";

    if (!simulate) {
      if (sourceMode === "preset" && activePreset) {
        source = activePreset.source;
        playerId = activePreset.player_id;
        playerName = activePreset.player_name;
        playerNumber = activePreset.player_number;
        playerPosition = activePreset.player_position;
        club = activePreset.club;
        targetColor = activePreset.target_color || "auto";
      } else if (sourceMode === "camera") {
        source = "camera";
      } else if (sourceMode === "upload") {
        source = uploadedFilePath || "static/uploaded_video.mp4";
      }
    }

    try {
      const res = await fetch(`${serverUrl}/start-analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          player_id: playerId,
          player_name: playerName,
          player_number: playerNumber,
          player_position: playerPosition,
          club,
          simulate,
          target_color: targetColor,
          loop_video: loopVideo,
        }),
      });
      const data = await res.json();
      if (data.status === "success") {
        setStreamSession(Date.now());
        setIsAnalyzing(true);
        setAnalyzerPid(data.pid);
      } else {
        alert(`Échec du démarrage : ${data.message}`);
      }
    } catch {
      alert("Impossible de contacter le serveur backend.");
    } finally {
      setStarting(false);
    }
  };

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
            ATHLETE SHIELD — DR. SAFETY
          </h1>
          <p className="text-sm text-slate-500">
            Détection biomécanique des risques de blessures en temps réel • Botola Pro & Sélection
          </p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-200 bg-white shadow-sm">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              connectionStatus === "connected"
                ? "bg-emerald-500 animate-pulse"
                : connectionStatus === "connecting"
                ? "bg-amber-500 animate-pulse"
                : "bg-red-500"
            }`}
          />
          <span className="text-xs font-bold text-slate-600 capitalize">
            {connectionStatus === "connected"
              ? "Flux en direct"
              : connectionStatus === "connecting"
              ? "Reconnexion..."
              : "Hors ligne"}
          </span>
        </div>
      </div>

      {/* Dynamic Medical Siren Alert Panel */}
      {activeWarnings > 0 && (
        <div className="animate-siren-strobe border rounded-xl p-4 md:p-5 flex flex-col md:flex-row items-center justify-between gap-4 transition-all">
          <div className="flex items-center gap-3.5 w-full md:w-auto">
            <div className="w-12 h-12 rounded-full bg-red-100 border border-red-200 flex items-center justify-center animate-pulse text-red-500 shrink-0 shadow-sm">
              <Activity className="w-6 h-6 animate-bounce" />
            </div>
            <div className="flex-1 min-w-0 text-slate-800">
              <h3 className="text-sm font-extrabold uppercase text-slate-900 tracking-wider flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500 animate-ping shrink-0" />
                ALERTE MÉDICALE CRITIQUE ({criticalPlayers[0]?.club || "STAFF MÉDICAL"})
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Anomalie biomécanique majeure détectée. L'équipe médicale doit examiner le joueur et valider le rapport clinique.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {criticalPlayers.map((cp) => (
                  <span key={cp.id} className="px-2 py-0.5 rounded bg-red-100 border border-red-200 text-[10px] text-red-800 font-extrabold">
                    {cp.name} ({cp.status}) — {Math.round(cp.risk_score * 100)}% Risque
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end shrink-0">
            <button
              onClick={toggleMute}
              className="p-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-all cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold shadow-sm"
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
            <button
              onClick={() => onSelectPlayer(criticalPlayers[0].id)}
              className="px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-all cursor-pointer flex items-center gap-1.5 text-xs font-black uppercase tracking-wider shadow-md hover:shadow-lg border border-red-500"
            >
              <span>Consulter Rapport</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-white border border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">Athlètes suivis</CardTitle>
            <div className="w-8 h-8 rounded-lg bg-sky-50 flex items-center justify-center border border-sky-100">
              <Users className="w-4 h-4 text-sky-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-950">{totalPlayers}</div>
            <p className="text-[10px] text-slate-500 mt-1 font-medium">Flux actifs en direct</p>
          </CardContent>
        </Card>

        <Card className="bg-white border border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">Risque moyen</CardTitle>
            <div className="w-8 h-8 rounded-lg bg-teal-50 flex items-center justify-center border border-teal-100">
              <TrendingUp className="w-4 h-4 text-teal-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-950">{avgRisk}%</div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 mt-2 overflow-hidden border border-slate-50">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-400 to-red-500 transition-all duration-300"
                style={{ width: `${avgRisk}%` }}
              />
            </div>
          </CardContent>
        </Card>

        <Card className={`bg-white border shadow-sm ${activeWarnings > 0 ? "border-red-200 bg-red-50/10" : "border-slate-200"}`}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">Alertes critiques</CardTitle>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${activeWarnings > 0 ? "bg-red-50 border-red-200" : "bg-slate-50 border-slate-200"}`}>
              <AlertTriangle className={`w-4 h-4 ${activeWarnings > 0 ? "text-red-600 animate-bounce" : "text-slate-400"}`} />
            </div>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-extrabold ${activeWarnings > 0 ? "text-red-600" : "text-slate-950"}`}>
              {activeWarnings}
            </div>
            <p className="text-[10px] text-slate-500 mt-1 font-medium">Évaluation médicale requise</p>
          </CardContent>
        </Card>

        <Card className="bg-white border border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-500 uppercase tracking-wider">Base Botola & Pro</CardTitle>
            <div className="w-8 h-8 rounded-lg bg-rose-50 flex items-center justify-center border border-rose-100">
              <Heart className="w-4 h-4 text-rose-500" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-950">{kaggleData.length}</div>
            <p className="text-[10px] text-slate-500 mt-1 font-medium">Profils médicaux chargés</p>
          </CardContent>
        </Card>
      </div>

      {/* BIOMECHANICAL STREAM CONTROL HUB & MJPEG LIVE SCREEN */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5 bg-white border border-slate-200 shadow-lg flex flex-col justify-between">
          <div>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Video className="w-4 h-4 text-sky-500" /> Centre de contrôle biomécanique
              </CardTitle>
              <p className="text-xs text-slate-500 font-medium">
                Mode 100% Offline (Stand) : choisissez un scénario réel, une vidéo locale ou la caméra live.
              </p>
            </CardHeader>
            <CardContent className="space-y-3.5">
              {/* Source Mode Tabs */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSourceMode("preset")}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    sourceMode === "preset" ? "bg-white text-sky-600 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Scénarios Réels
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("upload")}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                    sourceMode === "upload" ? "bg-white text-sky-600 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Upload className="w-3 h-3" /> Vidéo MP4
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("camera")}
                  className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                    sourceMode === "camera" ? "bg-white text-sky-600 shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Camera className="w-3 h-3" /> Caméra Live
                </button>
              </div>

              {sourceMode === "preset" ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600">Scénario vidéo de test (Offline)</label>
                  <select
                    value={selectedPresetId}
                    onChange={(e) => {
                      setSelectedPresetId(e.target.value);
                      const found = presets.find((p) => p.id === e.target.value);
                      if (found) setSelectedCatalogId(found.player_id);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-sky-500"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600">Athlète suivi (Base Botola & Pro)</label>
                    <select
                      value={selectedCatalogId}
                      onChange={(e) => setSelectedCatalogId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-sky-500"
                    >
                      {kaggleData.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name} — {k.club || "Pro"}
                        </option>
                      ))}
                    </select>
                  </div>
                  {sourceMode === "upload" && (
                    <div>
                      <label className="flex items-center justify-center gap-2 w-full h-9 rounded-lg border border-dashed border-sky-300 bg-sky-50/60 hover:bg-sky-50 text-sky-700 text-xs font-bold cursor-pointer">
                        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        <span>{uploadedFilePath ? "Vidéo prête ✓ (Changer)" : "Importer une vidéo MP4"}</span>
                        <input type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Active Athlete Summary Box */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-3.5 text-left shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-600 to-teal-500 text-white font-extrabold flex items-center justify-center text-sm shadow-sm shrink-0">
                  #{displayNumber}
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="font-extrabold text-sm text-slate-900 truncate">{displayPlayerName}</h4>
                  <p className="text-[11px] text-slate-500 font-semibold truncate">
                    {displayPosition} | {displayClub}
                  </p>
                  {sourceMode === "preset" && activePreset && (
                    <span className="inline-block mt-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                      {activePreset.tag}
                    </span>
                  )}
                </div>
              </div>

              {/* Loop toggle + Pipeline stats */}
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2 text-xs text-slate-700 font-medium shadow-sm">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Pipeline IA :</span>
                  <span className={`font-bold uppercase ${isAnalyzing ? "text-emerald-600 animate-pulse" : "text-slate-400"}`}>
                    {isAnalyzing ? `Actif (${liveFps} FPS • ${liveLatency} ms)` : "Inactif"}
                  </span>
                </div>
                <label className="flex items-center justify-between cursor-pointer pt-1 border-t border-slate-200/70">
                  <span className="text-[11px] text-slate-600 flex items-center gap-1.5 font-semibold">
                    <Repeat className="w-3.5 h-3.5 text-sky-500" /> Boucle continue (Démo Stand)
                  </span>
                  <input
                    type="checkbox"
                    checked={loopVideo}
                    onChange={(e) => setLoopVideo(e.target.checked)}
                    className="accent-sky-600 w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>
            </CardContent>
          </div>

          <CardContent className="pt-4 pb-4 border-t border-slate-100 mt-2 space-y-2">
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
                    <StopCircle className="w-3.5 h-3.5 text-red-500" /> Arrêter & Bilan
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
              <RefreshCw className="w-3.5 h-3.5 text-sky-500" /> Mode Simulation Biomécanique
            </button>
          </CardContent>
        </Card>

        {/* Native MJPEG Live Stream Viewer */}
        <Card className="lg:col-span-7 bg-white border border-slate-200 shadow-lg flex flex-col justify-between overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-500 animate-pulse" /> Flux vidéo MJPEG temps réel
              </CardTitle>
              {isAnalyzing && (
                <span className="flex items-center gap-1.5 text-[10px] font-bold text-rose-600 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-100 animate-pulse">
                  ● EN DIRECT ({displayPlayerName})
                </span>
              )}
            </div>
          </CardHeader>

          <CardContent className="p-0 bg-slate-950 aspect-video flex items-center justify-center relative group min-h-[300px]">
            {isAnalyzing ? (
              <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${serverUrl}/stream/live?session=${streamSession}`}
                  alt="Flux MJPEG en direct"
                  className="w-full h-full object-contain select-none"
                  onLoad={() => setImgError(false)}
                  onError={() => setImgError(true)}
                />
                {imgError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-slate-200 space-y-2 p-4">
                    <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
                    <p className="text-xs font-semibold">Connexion au flux MJPEG...</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-400 p-8 text-center space-y-3 bg-slate-100 w-full h-full">
                <div className="w-16 h-16 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-500 shadow-sm">
                  <Eye className="w-8 h-8" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-700 text-sm">Flux biomécanique prêt</h4>
                  <p className="text-xs text-slate-500 max-w-sm mt-1">
                    Sélectionnez un scénario puis cliquez sur « Lancer l'analyse » pour démarrer le tracking MediaPipe.
                  </p>
                </div>
              </div>
            )}

            <div className="absolute top-2 left-2 text-[9px] font-mono text-slate-800 bg-white/90 shadow-sm px-2 py-0.5 rounded border border-slate-200 pointer-events-none">
              MJPEG ZERO-DISK • EMA FILTER
            </div>
            <div className="absolute bottom-2 right-2 text-[9px] font-mono text-slate-800 bg-white/90 shadow-sm px-2 py-0.5 rounded border border-slate-200 pointer-events-none flex items-center gap-1">
              <Cpu className="w-3 h-3 text-sky-600" />
              {isAnalyzing ? `${liveFps} FPS | ${liveLatency} ms` : "STANDBY"}
            </div>
          </CardContent>

          <div className="p-3 border-t border-slate-100 bg-slate-50 flex justify-between items-center text-[10px] text-slate-500 font-bold uppercase tracking-wider">
            <span>Lissage Temporel : EMA + Persistance</span>
            <span>Calibrage Vitesse : Taille normalisée (m/s)</span>
          </div>
        </Card>
      </div>

      {/* Players Feed Grid */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
          <Activity className="w-4 h-4 text-teal-600" />
          Télémétrie & Explicabilité IA en direct
        </h3>
        {totalPlayers === 0 ? (
          <div className="h-36 flex flex-col items-center justify-center border border-dashed border-slate-200 rounded-xl bg-white text-slate-400 shadow-inner">
            <Activity className="w-7 h-7 text-slate-300 animate-pulse mb-2" />
            <p className="text-xs">En attente de télémétrie biomécanique...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {playerList.map((player, idx) => {
              const riskPct = Math.round(player.risk_score * 100);
              const cardBorder = getCardBorder(player.status);

              const anomalies: string[] = [];
              if (player.features?.limp_detected) anomalies.push("Asymétrie foulée");
              if (player.features?.unstable_knee_detected) anomalies.push("Instabilité genou");
              if (player.features?.sudden_stop_detected) anomalies.push("Décélération brutale");
              if (player.features?.fall_detected) anomalies.push("Chute");
              if (player.features?.shoulder_tilt_detected || player.features?.shoulder_guarding_detected) anomalies.push("Protection épaule");

              const kaggleMatch = kaggleData.find((k) => k.id === player.id);

              return (
                <div
                  key={player.id}
                  onClick={() => onSelectPlayer(player.id)}
                  className={`border rounded-xl p-4 cursor-pointer transition-all duration-300 flex flex-col justify-between relative group animate-fade-in ${cardBorder}`}
                  style={{ animationDelay: `${idx * 100}ms` }}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-bold text-slate-900 group-hover:text-sky-600 transition-colors text-lg">
                        {player.name}
                      </h4>
                      <p className="text-xs text-slate-500 font-semibold">
                        #{player.number} | {player.position} | {player.club || kaggleMatch?.club || "Botola Pro"}
                      </p>
                    </div>
                    <div
                      className={`w-14 h-14 rounded-full border-2 flex flex-col items-center justify-center ${
                        player.status === "CRITICAL" || player.status === "OUT (INJURED)" || player.status === "RED"
                          ? "border-red-500 bg-red-50 text-red-600 animate-pulse font-extrabold"
                          : player.status === "HIGH RISK"
                          ? "border-orange-500 bg-orange-50 text-orange-600 font-bold"
                          : player.status === "WARNING" || player.status === "YELLOW"
                          ? "border-amber-400 bg-amber-50 text-amber-600 font-bold"
                          : "border-emerald-400 bg-emerald-50 text-emerald-600 font-bold"
                      }`}
                    >
                      <span className="text-sm font-extrabold">{riskPct}%</span>
                      <span className="text-[7px] font-black uppercase tracking-wider">Risque</span>
                    </div>
                  </div>

                  {/* Anomaly quick indicator bar */}
                  <div className="grid grid-cols-4 gap-2 bg-slate-50 rounded-lg p-2 my-3 border border-slate-200 shadow-inner">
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

                  {anomalies.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-red-50 border border-red-100 rounded-lg p-2 mb-2.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      <span className="text-[10px] font-bold text-red-700 leading-snug">
                        Anomalies : {anomalies.join(", ")}
                      </span>
                    </div>
                  )}

                  {/* AI Risk Breakdown Explainability */}
                  {player.risk_breakdown && player.risk_breakdown.length > 0 && (
                    <div className="mb-3 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Facteurs du score IA</span>
                      <div className="flex flex-wrap gap-1">
                        {player.risk_breakdown.map((rb, i) => (
                          <span
                            key={i}
                            className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                              rb.category === "history"
                                ? "bg-purple-50 text-purple-700 border-purple-200"
                                : "bg-rose-50 text-rose-700 border-rose-200"
                            }`}
                          >
                            +{Math.round(rb.points * 100)}% {rb.factor}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {kaggleMatch && kaggleMatch.previous_injuries.length > 0 && (
                    <div className="mb-3 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Antécédents médicaux</span>
                      <div className="flex flex-wrap gap-1">
                        {kaggleMatch.previous_injuries.slice(0, 3).map((inj, i) => (
                          <span key={i} className="injury-pill bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                            {inj.replace(/_/g, " ")}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                    <div className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                        {player.fps ? `${player.fps} FPS` : "Télémétrie"}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-sky-600 flex items-center gap-0.5 group-hover:underline">
                      Voir l'analyse complète <ChevronRight className="w-3.5 h-3.5 text-sky-500" />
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
