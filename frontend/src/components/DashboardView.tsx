"use client";
import React from "react";
import {
  Activity, AlertTriangle, Camera, CheckCircle2, ChevronRight, Cpu,
  Film, Gauge, Layers, Loader2, Play, Repeat, Shield,
  ShieldAlert, ShieldCheck, StopCircle, Upload, UserCheck, Volume2, VolumeX
} from "lucide-react";
import { Player, PresetScenario, VideoMetadata } from "../types";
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
  const primaryPlayer = playerList[0] || null;
  const criticalPlayers = playerList.filter(
    (p) => p.status === "RED" || p.status === "CRITICAL" || p.status === "HIGH RISK" || p.status === "OUT (INJURED)"
  );
  const activeWarnings = criticalPlayers.length;

  // Analysis runtime telemetry
  const [isAnalyzing, setIsAnalyzing] = React.useState<boolean>(false);
  const [liveFps, setLiveFps] = React.useState<number>(0);
  const [liveLatency, setLiveLatency] = React.useState<number>(0);
  const [progressPct, setProgressPct] = React.useState<number>(0);
  const [frameIndex, setFrameIndex] = React.useState<number>(0);
  const [totalFrames, setTotalFrames] = React.useState<number>(0);
  const [passCount, setPassCount] = React.useState<number>(0);
  const [maxPasses, setMaxPasses] = React.useState<number>(1);
  const [completed, setCompleted] = React.useState<boolean>(false);
  const [starting, setStarting] = React.useState<boolean>(false);
  const [stopping, setStopping] = React.useState<boolean>(false);
  const [streamSession, setStreamSession] = React.useState<number>(Date.now());

  // Source modes: featured Hafidi video, FFmpeg video upload, or live camera
  const [presets, setPresets] = React.useState<PresetScenario[]>([]);
  const [sourceMode, setSourceMode] = React.useState<"hafidi" | "upload" | "camera">("hafidi");
  const [selectedCatalogId, setSelectedCatalogId] = React.useState<string>("abdelilah_hafidi");
  const [uploadedFilePath, setUploadedFilePath] = React.useState<string>("");
  const [uploadedMeta, setUploadedMeta] = React.useState<VideoMetadata | null>(null);
  const [hafidiMeta, setHafidiMeta] = React.useState<VideoMetadata | null>(null);
  const [uploading, setUploading] = React.useState<boolean>(false);
  const [uploadError, setUploadError] = React.useState<string>("");
  // Default FALSE: play once cleanly without infinite replay!
  const [allowTwoPasses, setAllowTwoPasses] = React.useState<boolean>(false);

  // Siren audio state
  const [isMuted, setIsMuted] = React.useState<boolean>(true);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const oscRef = React.useRef<OscillatorNode | null>(null);
  const sirenIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null);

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

  const startSiren = React.useCallback(() => {
    if (typeof window === "undefined" || isMuted || audioCtxRef.current) return;
    try {
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioCtxRef.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      oscRef.current = osc;
      let high = false;
      sirenIntervalRef.current = setInterval(() => {
        if (oscRef.current && audioCtxRef.current) {
          oscRef.current.frequency.exponentialRampToValueAtTime(high ? 440 : 660, audioCtxRef.current.currentTime + 0.25);
          high = !high;
        }
      }, 450);
    } catch {}
  }, [isMuted]);

  React.useEffect(() => {
    if (activeWarnings > 0 && !isMuted && isAnalyzing) {
      startSiren();
    } else {
      stopSiren();
    }
    return () => stopSiren();
  }, [activeWarnings, isMuted, isAnalyzing, startSiren, stopSiren]);

  // Load featured Abdelilah Hafidi preset + FFmpeg metadata
  React.useEffect(() => {
    const loadPresets = async () => {
      try {
        const res = await fetch(`${serverUrl}/presets`);
        if (res.ok) {
          const data: PresetScenario[] = await res.json();
          setPresets(data);
          if (data.length > 0 && data[0].metadata) {
            setHafidiMeta(data[0].metadata);
          }
        }
      } catch (err) {
        console.error("Failed to fetch presets:", err);
      }
    };
    loadPresets();
  }, [serverUrl]);

  // Poll /analysis-status for FPS, latency, progress, pass count
  React.useEffect(() => {
    const checkStatus = async () => {
      try {
        const res = await fetch(`${serverUrl}/analysis-status`);
        if (res.ok) {
          const data = await res.json();
          setIsAnalyzing(Boolean(data.running));
          setLiveFps(Number(data.fps || 0));
          setLiveLatency(Number(data.latency_ms || 0));
          setProgressPct(Number(data.progress_pct || 0));
          setFrameIndex(Number(data.frame_index || 0));
          setTotalFrames(Number(data.total_frames || 0));
          setPassCount(Number(data.pass_count || 0));
          setMaxPasses(Number(data.max_passes || 1));
          setCompleted(Boolean(data.completed));
        }
      } catch {}
    };
    checkStatus();
    const interval = setInterval(checkStatus, 1000);
    return () => clearInterval(interval);
  }, [serverUrl]);

  const hafidiPreset = presets[0] || {
    id: "hafidi_acl",
    label: "Abdelilah Hafidi — Raja CA",
    source: "hafidi_injury.mp4",
    player_id: "abdelilah_hafidi",
    player_name: "Abdelilah Hafidi",
    player_number: 18,
    player_position: "Milieu Offensif",
    club: "Raja Club Athletic",
    target_color: "green",
    tag: "Botola Pro • Vidéo Officielle",
  };

  const activeCatalogPlayer = kaggleData.find((k) => k.id === selectedCatalogId);
  const activeVideoMeta: VideoMetadata | null = sourceMode === "hafidi" ? hafidiMeta : sourceMode === "upload" ? uploadedMeta : null;

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${serverUrl}/upload-video`, { method: "POST", body: formData });
      const data = await res.json();
      if (data.status === "success") {
        setUploadedFilePath(data.filePath);
        setUploadedMeta(data.metadata || null);
        setSourceMode("upload");
      } else {
        setUploadError(data.message || "Erreur lors du traitement FFmpeg.");
      }
    } catch (err) {
      setUploadError("Impossible de contacter le serveur pour l'upload.");
      console.error(err);
    } finally {
      setUploading(false);
    }
  };

  const handleStartAnalysis = async () => {
    setStarting(true);
    setCompleted(false);
    try {
      let payload = {
        source: hafidiPreset.source,
        player_id: hafidiPreset.player_id,
        player_name: hafidiPreset.player_name,
        player_number: hafidiPreset.player_number,
        player_position: hafidiPreset.player_position,
        club: hafidiPreset.club,
        target_color: hafidiPreset.target_color,
        simulate: false,
        loop_video: allowTwoPasses,
      };

      if (sourceMode === "upload") {
        if (!uploadedFilePath) {
          setUploadError("Importez d'abord une vidéo avant de lancer l'analyse.");
          setStarting(false);
          return;
        }
        payload = {
          source: uploadedFilePath,
          player_id: activeCatalogPlayer?.id || "custom_athlete",
          player_name: activeCatalogPlayer?.name || "Athlète Importé",
          player_number: activeCatalogPlayer?.jersey_number || 10,
          player_position: activeCatalogPlayer?.position || "Attaquant",
          club: activeCatalogPlayer?.club || "Botola Pro",
          target_color: "auto",
          simulate: false,
          loop_video: allowTwoPasses,
        };
      } else if (sourceMode === "camera") {
        payload = {
          source: "camera",
          player_id: activeCatalogPlayer?.id || "live_athlete",
          player_name: activeCatalogPlayer?.name || "Athlète Live",
          player_number: activeCatalogPlayer?.jersey_number || 10,
          player_position: activeCatalogPlayer?.position || "Milieu",
          club: activeCatalogPlayer?.club || "Live Cam",
          target_color: "auto",
          simulate: false,
          loop_video: false,
        };
      }

      const res = await fetch(`${serverUrl}/start-analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setIsAnalyzing(true);
        setStreamSession(Date.now());
      }
    } catch (err) {
      console.error("Failed to start analysis:", err);
    } finally {
      setStarting(false);
    }
  };

  const handleStopAnalysis = async () => {
    setStopping(true);
    try {
      await fetch(`${serverUrl}/stop-analysis`, { method: "POST" });
      setIsAnalyzing(false);
      stopSiren();
    } catch (err) {
      console.error("Failed to stop analysis:", err);
    } finally {
      setStopping(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "CRITICAL":
      case "RED":
      case "OUT (INJURED)":
        return "bg-red-500/15 text-red-300 border-red-500/40";
      case "HIGH RISK":
        return "bg-orange-500/15 text-orange-300 border-orange-500/40";
      case "OBSERVE":
      case "WARNING":
        return "bg-amber-500/15 text-amber-300 border-amber-500/40";
      case "ATHLETE_IDENTITY_UNCERTAIN":
      case "INSUFFICIENT_EVIDENCE":
        return "bg-slate-700/50 text-slate-300 border-slate-600";
      default:
        return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Pipeline IA v3.0</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white tabular-nums">{liveFps > 0 ? `${liveFps}` : "—"}</span>
              <span className="text-xs text-sky-400 font-medium">FPS</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Latence: {liveLatency > 0 ? `${liveLatency} ms` : "Prêt"}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
            <Cpu className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Progression Vidéo</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white tabular-nums">
                {completed && !isAnalyzing ? "100%" : `${Math.round(progressPct)}%`}
              </span>
              <span className="text-xs text-teal-400 font-medium">
                {passCount > 0 ? `Pass ${passCount}/${maxPasses}` : "1 Pass"}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {totalFrames > 0 ? `Frame ${frameIndex} / ${totalFrames}` : "Mode Single-Pass"}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-teal-400">
            <Gauge className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Athlètes Suivis</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white tabular-nums">
                {primaryPlayer?.active_tracks ?? playerList.length}
              </span>
              <span className="text-xs text-slate-400">
                {primaryPlayer?.track_id ? `ID #${primaryPlayer.track_id}` : "Multi-Pose"}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Confiance: {primaryPlayer?.pose_confidence ? `${Math.round(primaryPlayer.pose_confidence * 100)}%` : "—"}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Risque Biomécanique</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`text-2xl font-bold tabular-nums ${activeWarnings > 0 ? "text-red-400" : "text-emerald-400"}`}>
                {primaryPlayer ? `${Math.round((primaryPlayer.kinematic_risk_score ?? primaryPlayer.risk_score) * 100)}%` : "0%"}
              </span>
              <span className="text-xs text-slate-400">Cinématique</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {activeWarnings > 0 ? `${activeWarnings} alerte active` : "Aucune anomalie critique"}
            </p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${activeWarnings > 0 ? "bg-red-500/15 border-red-500/30 text-red-400" : "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"}`}>
            {activeWarnings > 0 ? <ShieldAlert className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
        </div>
      </div>

      {/* Main 12-Col Command Center Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* LEFT (8 cols): Live Video Feed + Controls */}
        <div className="xl:col-span-8 space-y-5">
          {/* Source Selector + Action Bar */}
          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-xl bg-slate-900/90 border border-slate-800">
                <button
                  onClick={() => setSourceMode("hafidi")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                    sourceMode === "hafidi"
                      ? "bg-sky-500 text-slate-950 shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Abdelilah Hafidi
                </button>
                <button
                  onClick={() => setSourceMode("upload")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                    sourceMode === "upload"
                      ? "bg-sky-500 text-slate-950 shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importer Vidéo (FFmpeg)
                </button>
                <button
                  onClick={() => setSourceMode("camera")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                    sourceMode === "camera"
                      ? "bg-sky-500 text-slate-950 shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  Caméra Live
                </button>
              </div>

              <div className="flex items-center gap-2">
                {sourceMode !== "camera" && (
                  <button
                    onClick={() => setAllowTwoPasses((v) => !v)}
                    title="Par défaut: 1 seule passe sans boucle infinie"
                    className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                      allowTwoPasses
                        ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                        : "bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    {allowTwoPasses ? "Max 2 Passes" : "1 Pass (Sans boucle)"}
                  </button>
                )}

                <button
                  onClick={() => {
                    if (!isMuted) stopSiren();
                    setIsMuted((m) => !m);
                  }}
                  className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                    isMuted
                      ? "bg-slate-900/80 border-slate-800 text-slate-400 hover:text-white"
                      : "bg-amber-500/15 border-amber-500/40 text-amber-300"
                  }`}
                  title={isMuted ? "Activer l'alerte sonore" : "Couper l'alerte sonore"}
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>

                {!isAnalyzing ? (
                  <button
                    onClick={handleStartAnalysis}
                    disabled={starting || uploading || (sourceMode === "upload" && !uploadedFilePath)}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-400 hover:to-teal-400 disabled:opacity-40 text-slate-950 font-semibold text-xs flex items-center gap-2 shadow-lg shadow-sky-500/20 cursor-pointer"
                  >
                    {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                    Lancer l&apos;Analyse
                  </button>
                ) : (
                  <button
                    onClick={handleStopAnalysis}
                    disabled={stopping}
                    className="px-4 py-2 rounded-xl bg-red-500/90 hover:bg-red-500 text-white font-semibold text-xs flex items-center gap-2 cursor-pointer"
                  >
                    {stopping ? <Loader2 className="w-4 h-4 animate-spin" /> : <StopCircle className="w-4 h-4" />}
                    Arrêter
                  </button>
                )}
              </div>
            </div>

            {/* Mode-Specific Panel */}
            {sourceMode === "hafidi" && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-900/70 border border-slate-800/80">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold text-base">
                    #18
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-white">{hafidiPreset.player_name}</h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {hafidiPreset.club}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {hafidiPreset.player_position} • Vidéo unique officielle ({hafidiPreset.source}) • Analyse fluide 1 pass sans blocage
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-sky-300">
                  Target: Maillot Vert
                </span>
              </div>
            )}

            {sourceMode === "upload" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label className="flex flex-col items-center justify-center p-5 rounded-xl border-2 border-dashed border-slate-700 hover:border-sky-500/70 bg-slate-900/50 cursor-pointer transition-colors">
                    {uploading ? (
                      <div className="flex items-center gap-2 text-sky-400 text-xs font-medium">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Normalisation &amp; extraction FFmpeg en cours...
                      </div>
                    ) : (
                      <>
                        <Upload className="w-5 h-5 text-sky-400 mb-1.5" />
                        <span className="text-xs font-semibold text-white">
                          {uploadedMeta ? `Remplacer: ${uploadedMeta.original_filename || uploadedMeta.file_name}` : "Cliquez pour importer une vidéo (.mp4, .mov, .avi)"}
                        </span>
                        <span className="text-[11px] text-slate-400 mt-0.5">
                          Traitement automatique FFmpeg (H.264 + métadonnées complètes)
                        </span>
                      </>
                    )}
                    <input type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
                  </label>

                  <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-col justify-center">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Profil Athlète Associé (Contexte Médical)
                    </label>
                    <select
                      value={selectedCatalogId}
                      onChange={(e) => setSelectedCatalogId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-sky-500"
                    >
                      {kaggleData.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.club || "Botola Pro"})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {uploadError && (
                  <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                    {uploadError}
                  </p>
                )}
              </div>
            )}

            {sourceMode === "camera" && (
              <div className="p-4 rounded-xl bg-slate-900/70 border border-slate-800/80 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Camera className="w-5 h-5 text-sky-400" />
                  <div>
                    <p className="text-xs font-semibold text-white">Flux Caméra Temps Réel (File d&apos;attente Drop-Oldest)</p>
                    <p className="text-[11px] text-slate-400">Capture asynchrone sans latence accumulée sur caméra locale (index 0).</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-emerald-400">RTSP / Webcam Ready</span>
              </div>
            )}
          </div>

          {/* Live MJPEG Viewport */}
          <div className="rounded-2xl overflow-hidden bg-[#080e1c] border border-slate-800/90 shadow-xl">
            <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between bg-[#0b1222]">
              <div className="flex items-center gap-2.5">
                <span className={`w-2 h-2 rounded-full ${isAnalyzing ? "bg-red-500 animate-pulse" : completed ? "bg-emerald-400" : "bg-slate-600"}`} />
                <span className="text-xs font-semibold text-white">
                  {isAnalyzing ? "FLUX ANALYSE EN DIRECT (MJPEG)" : completed ? "ANALYSE TERMINÉE — 1 PASS COMPLÈTE" : "FLUX VIDÉO PRÊT"}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                <span>WS: {connectionStatus}</span>
                {liveFps > 0 && <span className="text-sky-400">• {liveFps} FPS</span>}
              </div>
            </div>

            <div className="relative aspect-video bg-slate-950 flex items-center justify-center">
              {isAnalyzing ? (
                <img
                  key={streamSession}
                  src={`${serverUrl}/stream/live?session=${streamSession}`}
                  alt="Live AI Biomechanical Stream"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-center p-8 max-w-md">
                  <div className="w-14 h-14 rounded-2xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-center mx-auto mb-4 text-sky-400">
                    {completed ? <CheckCircle2 className="w-7 h-7 text-emerald-400" /> : <Shield className="w-7 h-7" />}
                  </div>
                  <h4 className="text-sm font-bold text-white mb-1">
                    {completed ? "Analyse terminée sans boucle infinie" : "Prêt pour l'analyse biomécanique"}
                  </h4>
                  <p className="text-xs text-slate-400">
                    {completed
                      ? "Le rapport médical automatique a été généré. Cliquez sur l'athlète à droite pour inspecter les courbes ou relancez une analyse."
                      : "Sélectionnez Abdelilah Hafidi ou importez une vidéo via FFmpeg puis cliquez sur « Lancer l'Analyse »."}
                  </p>
                </div>
              )}
            </div>

            {/* Real Frame Progress Bar */}
            {totalFrames > 0 && (
              <div className="px-4 py-2.5 bg-[#0b1222] border-t border-slate-800/80">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5 tabular-nums">
                  <span>Progression de la passe {passCount}/{maxPasses}</span>
                  <span>{frameIndex} / {totalFrames} frames ({Math.round(progressPct)}%)</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 to-teal-400 transition-all duration-300"
                    style={{ width: `${completed && !isAnalyzing ? 100 : progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT (4 cols): FFmpeg Metadata Inspector + Live Evidence & Athlete Cards */}
        <div className="xl:col-span-4 space-y-5">
          {/* FFmpeg Full Video Metadata Card */}
          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-sky-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">Informations Vidéo (FFmpeg)</h3>
              </div>
              {activeVideoMeta?.ffmpeg_available && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30">
                  {activeVideoMeta.ffmpeg_normalized ? "FFmpeg Normalisé" : "FFmpeg Vérifié"}
                </span>
              )}
            </div>

            {activeVideoMeta ? (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="col-span-2 p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">Fichier</div>
                  <div className="font-mono text-white truncate mt-0.5">
                    {activeVideoMeta.original_filename || activeVideoMeta.file_name}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">Résolution</div>
                  <div className="font-mono font-semibold text-sky-300 mt-0.5">{activeVideoMeta.resolution}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">FPS / Frames</div>
                  <div className="font-mono font-semibold text-white mt-0.5 tabular-nums">
                    {activeVideoMeta.fps} • {activeVideoMeta.total_frames}f
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">Durée</div>
                  <div className="font-mono font-semibold text-white mt-0.5 tabular-nums">
                    {activeVideoMeta.duration_formatted} ({activeVideoMeta.duration_s}s)
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">Taille / Bitrate</div>
                  <div className="font-mono font-semibold text-white mt-0.5 tabular-nums">
                    {activeVideoMeta.size_mb} MB • {activeVideoMeta.bitrate_kbps} kb/s
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">Codec / Pixel</div>
                  <div className="font-mono text-teal-300 mt-0.5">
                    {activeVideoMeta.video_codec} / {activeVideoMeta.pixel_format}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800/80">
                  <div className="text-[10px] text-slate-400 uppercase">Audio / SHA-256</div>
                  <div className="font-mono text-slate-300 mt-0.5 truncate">
                    {activeVideoMeta.has_audio ? activeVideoMeta.audio_codec : "Muet"} • {activeVideoMeta.sha256.slice(0, 8)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                {sourceMode === "camera"
                  ? "Mode caméra en direct — les métadonnées fichier ne s'appliquent pas."
                  : "Importez une vidéo pour extraire automatiquement toutes les métadonnées FFmpeg."}
              </p>
            )}
          </div>

          {/* Live Tracked Athlete & Evidence Card */}
          <div className="rounded-2xl bg-[#0d1526]/90 border border-slate-800/90 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-teal-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">Preuves &amp; Suivi Athlète</h3>
              </div>
              <span className="text-[11px] font-mono text-slate-400">{playerList.length} actif</span>
            </div>

            {playerList.length === 0 ? (
              <div className="py-8 text-center rounded-xl bg-slate-900/50 border border-slate-800/70">
                <Activity className="w-6 h-6 text-slate-600 mx-auto mb-2" />
                <p className="text-xs text-slate-400">En attente de télémétrie biomécanique...</p>
              </div>
            ) : (
              playerList.map((player) => {
                const peakHistRisk = player.history && player.history.length > 0
                  ? Math.max(...player.history.map((h) => h.risk_score))
                  : 0;
                const effRisk = Math.max(player.risk_score, peakHistRisk);
                const kinPct = Math.round(Math.max(player.kinematic_risk_score ?? player.risk_score, peakHistRisk) * 100);
                const totalPct = Math.round(effRisk * 100);
                const effStatus =
                  ["CRITICAL", "RED", "OUT (INJURED)"].includes(player.status) || peakHistRisk >= 0.70
                    ? "CRITICAL"
                    : player.status === "HIGH RISK" || peakHistRisk >= 0.45
                    ? "HIGH RISK"
                    : player.status;
                const ev = player.evidence;
                return (
                  <div
                    key={player.id}
                    onClick={() => onSelectPlayer(player.id)}
                    className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-sky-500/50 transition-all cursor-pointer space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{player.name}</span>
                          {player.track_id && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                              Track #{player.track_id}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {player.club || "Botola Pro"} • #{player.number} • {player.position}
                        </p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadge(effStatus)}`}>
                        {effStatus}
                      </span>
                    </div>

                    {/* Kinematic vs Contextual Risk Bars */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[11px] tabular-nums">
                        <span className="text-slate-400">Risque Cinématique Pur</span>
                        <span className="font-mono font-semibold text-white">{kinPct}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${kinPct >= 60 ? "bg-red-500" : kinPct >= 35 ? "bg-amber-400" : "bg-emerald-400"}`}
                          style={{ width: `${kinPct}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
                        <span>Score Contextuel (avec historique): {totalPct}%</span>
                        <span>Pose: {Math.round((player.pose_confidence ?? 0) * 100)}%</span>
                      </div>
                    </div>

                    {/* Structured Evidence Record */}
                    {ev && (
                      <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800/80 space-y-1 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Identité:</span>
                          <span className={ev.identity_status === "CONFIRMED" ? "text-emerald-400 font-semibold" : "text-amber-400 font-semibold"}>
                            {ev.identity_status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Région / Source:</span>
                          <span className="font-mono text-sky-300">{ev.body_region} ({ev.pose_source})</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">Track / Det Conf:</span>
                          <span className="font-mono text-slate-300">
                            {Math.round(ev.tracking_confidence * 100)}% / {Math.round(ev.detection_confidence * 100)}%
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Angles & Speed */}
                    {player.features && (
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        <div className="p-2 rounded-lg bg-slate-950/70 border border-slate-800/60">
                          <div className="text-[10px] text-slate-500">Genou G</div>
                          <div className="text-xs font-mono font-bold text-white tabular-nums">{player.features.knee_angle_left}°</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-950/70 border border-slate-800/60">
                          <div className="text-[10px] text-slate-500">Genou D</div>
                          <div className="text-xs font-mono font-bold text-white tabular-nums">{player.features.knee_angle_right}°</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-950/70 border border-slate-800/60">
                          <div className="text-[10px] text-slate-500">Vitesse</div>
                          <div className="text-xs font-mono font-bold text-sky-300 tabular-nums">{player.features.speed} m/s</div>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-xs text-sky-400 font-medium">
                      <span className="flex items-center gap-1">
                        {player.risk_breakdown && player.risk_breakdown.length > 0 ? (
                          <><AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> {player.risk_breakdown.length} facteur(s) détecté(s)</>
                        ) : (
                          "Voir détails & rapport PDF"
                        )}
                      </span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
