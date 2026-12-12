"use client";
import React from "react";
import {
  Camera, CheckCircle2, ChevronRight, Film, Loader2, Play,
  Repeat, ShieldAlert, ShieldCheck, StopCircle, Upload, Volume2, VolumeX
} from "lucide-react";
import { Player, PresetScenario, SimilarPlayer, VideoMetadata } from "../types";
import { KagglePlayer } from "../app/page";
import { formatBodyRegionFr, formatInjuryTagFr, getBadgeClasses, getEffectiveVerdict } from "../lib/status";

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
  const primaryVerdict = primaryPlayer ? getEffectiveVerdict(primaryPlayer) : null;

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
  const [streamSession, setStreamSession] = React.useState<number>(0);

  const [presets, setPresets] = React.useState<PresetScenario[]>([]);
  const [sourceMode, setSourceMode] = React.useState<"hafidi" | "upload" | "camera">("hafidi");
  const [selectedCatalogId, setSelectedCatalogId] = React.useState<string>("abdelilah_hafidi");
  const [uploadedFilePath, setUploadedFilePath] = React.useState<string>("");
  const [uploadedMeta, setUploadedMeta] = React.useState<VideoMetadata | null>(null);
  const [hafidiMeta, setHafidiMeta] = React.useState<VideoMetadata | null>(null);
  const [uploading, setUploading] = React.useState<boolean>(false);
  const [uploadError, setUploadError] = React.useState<string>("");
  const [allowTwoPasses, setAllowTwoPasses] = React.useState<boolean>(false);

  // Always-available Historical Player Search & Similar Players Cohort
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [searchResults, setSearchResults] = React.useState<KagglePlayer[]>([]);
  const [inspectedHistPlayer, setInspectedHistPlayer] = React.useState<KagglePlayer | null>(null);
  const [similarCohort, setSimilarCohort] = React.useState<SimilarPlayer[]>([]);
  const [cohortRecurrencePct, setCohortRecurrencePct] = React.useState<number>(0);

  React.useEffect(() => {
    const controller = new AbortController();
    const fallbackFilter = () => {
      const q = searchQuery.trim().toLowerCase();
      const filtered = !q
        ? kaggleData.slice(0, 8)
        : kaggleData
            .filter((p) => {
              const hay = [
                p.name,
                p.club || "",
                p.position || "",
                ...(p.previous_injuries || []),
                ...(p.surgeries || []),
              ]
                .join(" ")
                .toLowerCase();
              return hay.includes(q);
            })
            .slice(0, 8);
      setSearchResults(filtered);
      if (!inspectedHistPlayer && filtered.length > 0) {
        setInspectedHistPlayer(filtered[0]);
      }
    };

    const runSearch = async () => {
      try {
        const res = await fetch(
          `${serverUrl}/players/search?q=${encodeURIComponent(searchQuery)}&limit=8`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setSearchResults(data);
            if (!inspectedHistPlayer && data.length > 0) {
              setInspectedHistPlayer(data[0]);
            }
            return;
          }
        }
        fallbackFilter();
      } catch {
        if (!controller.signal.aborted) {
          fallbackFilter();
        }
      }
    };
    const timer = setTimeout(runSearch, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, serverUrl, inspectedHistPlayer, kaggleData]);

  const activeSimTargetId = primaryPlayer?.id || inspectedHistPlayer?.id || "abdelilah_hafidi";
  const activeSimRegion = primaryPlayer?.evidence?.body_region || "knee";

  React.useEffect(() => {
    let active = true;
    const fallbackSimilar = () => {
      const target = kaggleData.find((p) => p.id === activeSimTargetId);
      if (!target) return;
      const tInj = new Set(target.previous_injuries || []);
      const computed: SimilarPlayer[] = kaggleData
        .filter((c) => c.id !== target.id)
        .map((c) => {
          const cInj = new Set(c.previous_injuries || []);
          const shared = [...tInj].filter((x) => cInj.has(x));
          const unionSize = new Set([...tInj, ...cInj]).size || 1;
          const pct = Math.min(100, Math.round((shared.length / unionSize) * 100));
          return {
            id: c.id,
            name: c.name,
            club: c.club || "Botola Pro",
            position: c.position || "Milieu",
            jersey_number: c.jersey_number || 0,
            similarity_pct: pct,
            shared_factors: shared,
            previous_injuries: c.previous_injuries || [],
            surgeries: c.surgeries || [],
            repeated_injury_history: Boolean(c.repeated_injury_history),
          };
        })
        .filter((m) => m.similarity_pct >= 20)
        .sort((a, b) => b.similarity_pct - a.similarity_pct)
        .slice(0, 4);
      if (active) {
        setSimilarCohort(computed);
        const rec = computed.length > 0
          ? Math.round((computed.filter((m) => m.repeated_injury_history).length / computed.length) * 100)
          : 0;
        setCohortRecurrencePct(rec);
      }
    };

    const loadSimilar = async () => {
      try {
        const res = await fetch(
          `${serverUrl}/players/${encodeURIComponent(activeSimTargetId)}/similar?body_region=${encodeURIComponent(activeSimRegion)}&top_k=4`
        );
        if (res.ok && active) {
          const data = await res.json();
          if (Array.isArray(data?.similar_players)) {
            setSimilarCohort(data.similar_players);
            setCohortRecurrencePct(Number(data.cohort_recurrence_pct || 0));
            return;
          }
        }
        fallbackSimilar();
      } catch {
        fallbackSimilar();
      }
    };
    loadSimilar();
    return () => {
      active = false;
    };
  }, [serverUrl, activeSimTargetId, activeSimRegion, kaggleData]);

  // Audio alert state (muted by default for clinical composure)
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

  const hasCriticalAlert = Boolean(primaryVerdict?.isCritical);

  React.useEffect(() => {
    if (hasCriticalAlert && !isMuted && isAnalyzing) {
      startSiren();
    } else {
      stopSiren();
    }
    return () => stopSiren();
  }, [hasCriticalAlert, isMuted, isAnalyzing, startSiren, stopSiren]);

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
    tag: "Botola Pro",
  };

  const activeCatalogPlayer = kaggleData.find((k) => k.id === selectedCatalogId);
  const activeVideoMeta: VideoMetadata | null =
    sourceMode === "hafidi" ? hafidiMeta : sourceMode === "upload" ? uploadedMeta : null;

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
        setUploadError(data.message || "Échec du traitement FFmpeg sur ce fichier.");
      }
    } catch {
      setUploadError("Serveur inaccessible pendant l'importation. Vérifiez que FastAPI tourne sur le port configuré.");
    } finally {
      setUploading(false);
    }
  };

  const handleStartAnalysis = async () => {
    setStarting(true);
    setCompleted(false);
    setUploadError("");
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
          setUploadError("Sélectionnez une vidéo à importer avant de démarrer l'analyse.");
          setStarting(false);
          return;
        }
        payload = {
          source: uploadedFilePath,
          player_id: activeCatalogPlayer?.id || "custom_athlete",
          player_name: activeCatalogPlayer?.name || "Athlète importé",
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
          player_name: activeCatalogPlayer?.name || "Athlète en direct",
          player_number: activeCatalogPlayer?.jersey_number || 10,
          player_position: activeCatalogPlayer?.position || "Milieu",
          club: activeCatalogPlayer?.club || "Terrain",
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
      } else {
        setUploadError("Impossible de démarrer le moteur d'analyse sur le serveur.");
      }
    } catch {
      setUploadError("Connexion au serveur impossible. Vérifiez l'adresse et le port.");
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

  return (
    <div className="space-y-6">
      {/* Unified Clinical Instrument Bar (crisp 1px hairline grid, even on 2x2 mobile & 4-col desktop) */}
      <section
        aria-label="Indicateurs de session"
        className="rounded-[8px] border border-[var(--border-default)] bg-[var(--border-default)] overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px"
      >
        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="text-xs text-[var(--ink-muted)]">Cadence du pipeline</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-semibold font-mono tabular-nums text-[var(--ink-primary)]">
              {liveFps > 0 ? `${liveFps} FPS` : "Prêt"}
            </span>
            {liveLatency > 0 && (
              <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                {liveLatency} ms
              </span>
            )}
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="text-xs text-[var(--ink-muted)]">Avancement vidéo</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-semibold font-mono tabular-nums text-[var(--ink-primary)]">
              {completed && !isAnalyzing ? "100%" : `${Math.round(progressPct)}%`}
            </span>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
              {totalFrames > 0 ? `${frameIndex}/${totalFrames}f` : `Pass ${Math.max(1, passCount)}/${maxPasses}`}
            </span>
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="text-xs text-[var(--ink-muted)]">Suivi multi-athlètes</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-semibold font-mono tabular-nums text-[var(--ink-primary)]">
              {primaryPlayer?.active_tracks ?? playerList.length}
            </span>
            <span className="text-xs text-[var(--ink-muted)]">
              {primaryPlayer?.track_id ? `Track #${primaryPlayer.track_id}` : "En attente"}
            </span>
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="text-xs text-[var(--ink-muted)]">Verdict de session</div>
          <div className="mt-1 flex items-center gap-2">
            {primaryVerdict ? (
              <>
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${getBadgeClasses(primaryVerdict.tone)}`}>
                  {primaryVerdict.label}
                </span>
                <span className="text-sm font-semibold font-mono tabular-nums text-[var(--ink-primary)]">
                  {primaryVerdict.riskPct}%
                </span>
              </>
            ) : (
              <span className="text-sm font-medium text-[var(--ink-muted)]">Aucune session</span>
            )}
          </div>
        </div>
      </section>

      {/* Main Split Workbench: 8 cols Video Studio + 4 cols Divided Clinical Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT (8 cols): Video Analysis Studio */}
        <section
          aria-label="Poste d'analyse vidéo"
          className="xl:col-span-8 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
        >
          {/* Source Selector & Playback Controls */}
          <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Source vidéo"
              className="inline-flex p-0.5 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-default)] w-full sm:w-auto"
            >
              {[
                { id: "hafidi" as const, label: "Abdelilah Hafidi", shortLabel: "Hafidi", icon: Film },
                { id: "upload" as const, label: "Importer vidéo", shortLabel: "Importer", icon: Upload },
                { id: "camera" as const, label: "Caméra live", shortLabel: "Caméra", icon: Camera },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = sourceMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSourceMode(tab.id);
                      setUploadError("");
                    }}
                    className={`flex-1 sm:flex-none h-9 px-3 rounded-[5px] text-xs font-medium whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">{tab.shortLabel}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {sourceMode !== "camera" && (
                <button
                  type="button"
                  onClick={() => setAllowTwoPasses((v) => !v)}
                  className={`h-9 px-3 rounded-[6px] border text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    allowTwoPasses
                      ? "bg-[var(--accent-data-soft)] border-[var(--accent-data)]/30 text-[var(--accent-data)]"
                      : "bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  {allowTwoPasses ? "2 passes max" : "1 pass unique"}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!isMuted) stopSiren();
                  setIsMuted((m) => !m);
                }}
                aria-label={isMuted ? "Activer le signal sonore" : "Couper le signal sonore"}
                title={isMuted ? "Signal sonore coupé" : "Signal sonore actif"}
                className={`h-9 w-9 rounded-[6px] border inline-flex items-center justify-center transition-colors cursor-pointer ${
                  isMuted
                    ? "bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    : "bg-[var(--status-observe-bg)] border-[var(--status-observe-border)] text-[var(--status-observe)]"
                }`}
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {!isAnalyzing ? (
                <button
                  type="button"
                  onClick={handleStartAnalysis}
                  disabled={starting || uploading || (sourceMode === "upload" && !uploadedFilePath)}
                  className="h-9 px-4 rounded-[6px] bg-[var(--accent-data)] hover:bg-[var(--accent-data-hover)] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {starting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  Lancer l&apos;analyse
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopAnalysis}
                  disabled={stopping}
                  className="h-9 px-4 rounded-[6px] bg-[var(--status-critical)] hover:bg-[#991b1b] text-white text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {stopping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <StopCircle className="w-3.5 h-3.5" />}
                  Arrêter
                </button>
              )}
            </div>
          </div>

          {/* Contextual Source Configuration Strip */}
          <div className="px-4 py-3 border-b border-[var(--border-default)] bg-[var(--bg-canvas)]/60">
            {sourceMode === "hafidi" && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-semibold px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
                    #18
                  </span>
                  <span className="font-medium text-[var(--ink-primary)]">{hafidiPreset.player_name}</span>
                  <span className="text-[var(--ink-muted)]">
                    {hafidiPreset.club} — {hafidiPreset.player_position}
                  </span>
                </div>
                <span className="font-mono text-[var(--ink-muted)]">{hafidiPreset.source}</span>
              </div>
            )}

            {sourceMode === "upload" && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                <label className="md:col-span-7 flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[6px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent-data)] cursor-pointer transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {uploading ? (
                      <Loader2 className="w-4 h-4 text-[var(--accent-data)] animate-spin shrink-0" />
                    ) : (
                      <Upload className="w-4 h-4 text-[var(--ink-secondary)] shrink-0" />
                    )}
                    <span className="text-xs font-medium text-[var(--ink-primary)] truncate">
                      {uploading
                        ? "Normalisation FFmpeg et extraction des métadonnées..."
                        : uploadedMeta
                        ? `Fichier chargé : ${uploadedMeta.original_filename || uploadedMeta.file_name}`
                        : "Choisir une vidéo (.mp4, .mov, .avi) — traitée par FFmpeg"}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--accent-data)] font-medium shrink-0">Parcourir</span>
                  <input type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
                </label>

                <div className="md:col-span-5">
                  <label htmlFor="athlete-profile-select" className="sr-only">
                    Profil athlète associé
                  </label>
                  <select
                    id="athlete-profile-select"
                    value={selectedCatalogId}
                    onChange={(e) => setSelectedCatalogId(e.target.value)}
                    className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-[var(--ink-primary)] focus:border-[var(--accent-data)]"
                  >
                    {kaggleData.length === 0 ? (
                      <option value="abdelilah_hafidi">Abdelilah Hafidi (Raja CA)</option>
                    ) : (
                      kaggleData.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.club || "Botola Pro"})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            )}

            {sourceMode === "camera" && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-secondary)]">
                <span>Capture temps réel sur caméra locale (index 0) avec file asynchrone sans latence accumulée.</span>
                <span className="font-mono text-[var(--ink-muted)]">Webcam / RTSP</span>
              </div>
            )}

            {uploadError && (
              <p role="alert" className="mt-2 text-xs text-[var(--status-critical)]">
                {uploadError}
              </p>
            )}
          </div>

          {/* Optical Dark 16:9 Video Viewport (unobstructed footage) */}
          <div className="relative aspect-video bg-[var(--bg-viewport)] flex items-center justify-center">
            {isAnalyzing ? (
              <img
                key={streamSession}
                src={`${serverUrl}/stream/live?session=${streamSession}`}
                alt="Flux d'analyse biomécanique en direct"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-center px-6 py-10 max-w-md">
                {completed ? (
                  <>
                    <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto mb-3" />
                    <p className="text-sm font-medium text-white">Analyse terminée</p>
                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                      La séquence a été inspectée en {passCount || 1} pass sans boucle infinie. Consultez le verdict clinique ou ouvrez le dossier complet.
                    </p>
                  </>
                ) : (
                  <>
                    <Film className="w-7 h-7 text-slate-400 mx-auto mb-3" />
                    <p className="text-sm font-medium text-white">Moniteur vidéo prêt</p>
                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                      Cliquez sur « Lancer l&apos;analyse » pour démarrer la détection multi-athlètes et le suivi biomécanique sur la source sélectionnée.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Integrated Progress & Stream Status Footer */}
          <div className="px-4 py-2.5 border-t border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--ink-secondary)] shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${isAnalyzing ? "bg-[var(--status-critical)]" : completed ? "bg-[var(--status-safe)]" : "bg-[var(--ink-muted)]"}`} />
              {isAnalyzing ? "Direct" : completed ? "Terminé" : "Veille"}
              <span className="text-[var(--ink-muted)]">({connectionStatus})</span>
            </span>
            <div className="flex-1 min-w-[100px] h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent-data)] transition-[width] duration-200"
                style={{ width: `${completed && !isAnalyzing ? 100 : progressPct}%` }}
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)] shrink-0">
              {totalFrames > 0
                ? `${frameIndex} / ${totalFrames}f (${Math.round(completed && !isAnalyzing ? 100 : progressPct)}%)`
                : "En attente"}
            </span>
          </div>
        </section>

        {/* RIGHT (4 cols): Divided Clinical Inspector */}
        <aside className="xl:col-span-4 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)]">
          {/* Section 1: Tracked Athlete & Latched Clinical Verdict */}
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                Suivi athlète &amp; verdict
              </h2>
              {primaryPlayer && (
                <span className="text-xs font-mono text-[var(--ink-muted)]">
                  Pose {Math.round((primaryPlayer.pose_confidence ?? 0) * 100)}%
                </span>
              )}
            </div>

            {playerList.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed py-4">
                Aucune télémétrie active. Lancez l&apos;analyse pour afficher les mesures articulaires, l&apos;identifiant de suivi et les preuves visuelles.
              </p>
            ) : (
              playerList.map((player) => {
                const verdict = getEffectiveVerdict(player);
                const ev = player.evidence;
                return (
                  <div key={player.id} className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[var(--ink-primary)]">
                          {player.name}
                          <span className="ml-2 text-xs font-mono font-normal text-[var(--ink-muted)]">
                            #{player.number}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                          {player.club || "Botola Pro"} — {player.position}
                        </div>
                      </div>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border shrink-0 ${getBadgeClasses(verdict.tone)}`}>
                        {verdict.isCritical ? <ShieldAlert className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                        {verdict.label}
                      </span>
                    </div>

                    {/* Kinematic vs Contextual Risk Meters */}
                    <div className="space-y-2.5 pt-1">
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[var(--ink-secondary)]">Risque cinématique</span>
                          <span className="font-mono tabular-nums font-medium text-[var(--ink-primary)]">
                            {verdict.kinematicPct}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                          <div
                            className={`h-full ${
                              verdict.kinematicPct >= 45
                                ? "bg-[var(--status-critical)]"
                                : verdict.kinematicPct >= 20
                                ? "bg-[var(--status-observe)]"
                                : "bg-[var(--status-safe)]"
                            }`}
                            style={{ width: `${verdict.kinematicPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex justify-between text-xs text-[var(--ink-muted)]">
                        <span>Score contextuel (avec historique)</span>
                        <span className="font-mono tabular-nums font-medium text-[var(--ink-primary)]">
                          {verdict.riskPct}%
                        </span>
                      </div>
                    </div>

                    {/* Structured Evidence Strip */}
                    {ev && (
                      <dl className="border-t border-[var(--border-default)] pt-3 space-y-1.5 text-xs">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--ink-muted)]">Identité suivi</dt>
                          <dd className={`font-medium ${ev.identity_status === "CONFIRMED" ? "text-[var(--status-safe)]" : "text-[var(--status-observe)]"}`}>
                            {ev.identity_status === "CONFIRMED" ? `Confirmée (Track #${ev.track_id})` : "Identité incertaine"}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--ink-muted)]">Zone observée</dt>
                          <dd className="font-medium text-[var(--ink-primary)]">{formatBodyRegionFr(ev.body_region)}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--ink-muted)]">Confiance suivi / détect.</dt>
                          <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                            {Math.round(ev.tracking_confidence * 100)}% / {Math.round(ev.detection_confidence * 100)}%
                          </dd>
                        </div>
                      </dl>
                    )}

                    {/* Compact Biomechanical & Physics Measurements */}
                    {player.features && (
                      <div className="grid grid-cols-3 border border-[var(--border-default)] rounded-[6px] divide-x divide-[var(--border-default)] bg-[var(--bg-canvas)]/50 text-center">
                        <div className="py-2 px-1">
                          <div className="text-[11px] text-[var(--ink-muted)]">Genou G/D</div>
                          <div className="text-xs font-mono tabular-nums font-semibold text-[var(--ink-primary)] mt-0.5">
                            {player.features.knee_angle_left}° / {player.features.knee_angle_right}°
                          </div>
                        </div>
                        <div className="py-2 px-1">
                          <div className="text-[11px] text-[var(--ink-muted)]">Freinage</div>
                          <div className="text-xs font-mono tabular-nums font-semibold text-[var(--ink-primary)] mt-0.5">
                            {player.physics ? `${player.physics.deceleration_g} G` : `${player.features.speed} m/s`}
                          </div>
                        </div>
                        <div className="py-2 px-1">
                          <div className="text-[11px] text-[var(--ink-muted)]">Couple</div>
                          <div className="text-xs font-mono tabular-nums font-semibold text-[var(--ink-primary)] mt-0.5">
                            {player.physics ? `${player.physics.estimated_knee_torque_nm} N·m` : "—"}
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectPlayer(player.id)}
                      className="w-full h-9 px-3 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-primary)] inline-flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>Ouvrir le dossier clinique complet</span>
                      <ChevronRight className="w-4 h-4 text-[var(--ink-muted)]" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Section 2: FFmpeg Technical Video Metadata Table */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                Spécifications vidéo (FFmpeg)
              </h2>
              {activeVideoMeta?.ffmpeg_available && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--status-safe-bg)] text-[var(--status-safe)] border border-[var(--status-safe-border)]">
                  {activeVideoMeta.ffmpeg_normalized ? "Normalisée" : "Vérifiée"}
                </span>
              )}
            </div>

            {activeVideoMeta ? (
              <dl className="divide-y divide-[var(--border-default)] text-xs">
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)] shrink-0">Fichier</dt>
                  <dd className="font-mono text-[var(--ink-primary)] truncate text-right">
                    {activeVideoMeta.original_filename || activeVideoMeta.file_name}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Résolution</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {activeVideoMeta.resolution} ({activeVideoMeta.aspect_ratio})
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Fréquence / Frames</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {activeVideoMeta.fps} FPS — {activeVideoMeta.total_frames} frames
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Durée</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {activeVideoMeta.duration_formatted} ({activeVideoMeta.duration_s} s)
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Codec / Pixel</dt>
                  <dd className="font-mono text-[var(--ink-primary)]">
                    {activeVideoMeta.video_codec} / {activeVideoMeta.pixel_format}
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Débit / Taille</dt>
                  <dd className="font-mono tabular-nums text-[var(--ink-primary)]">
                    {activeVideoMeta.bitrate_kbps} kb/s — {activeVideoMeta.size_mb} Mo
                  </dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-[var(--ink-muted)]">Audio / SHA-256</dt>
                  <dd className="font-mono text-[var(--ink-primary)]">
                    {activeVideoMeta.has_audio ? activeVideoMeta.audio_codec : "Aucun"} — {activeVideoMeta.sha256.slice(0, 10)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                {sourceMode === "camera"
                  ? "Flux caméra en direct — les métadonnées fichier s'affichent pour les vidéos importées ou sélectionnées."
                  : "Importez une vidéo pour extraire automatiquement ses propriétés via FFmpeg."}
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Always-On Historical Player Search & Similar Players Cohort */}
      <section
        aria-labelledby="historical-cohort-heading"
        className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="historical-cohort-heading" className="text-sm font-semibold text-[var(--ink-primary)]">
              Base médicale historique &amp; joueurs similaires
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Recherchez un joueur, un club ou un antécédent (ex. LCA, genou, épaule, ischio) pour comparer les profils de blessure.
            </p>
          </div>
          <div className="w-full sm:w-72">
            <label htmlFor="player-history-search" className="sr-only">
              Rechercher un joueur ou un antécédent
            </label>
            <input
              id="player-history-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher : Hafidi, Raja, LCA, genou..."
              className="w-full h-9 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-data)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-default)]">
          {/* Search Results List */}
          <div className="lg:col-span-6 p-4">
            <div className="text-xs font-medium text-[var(--ink-secondary)] mb-2.5">
              Résultats base historique ({searchResults.length})
            </div>
            {searchResults.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)] py-4">Aucun profil trouvé pour « {searchQuery} ».</p>
            ) : (
              <ul className="divide-y divide-[var(--border-default)] text-xs">
                {searchResults.map((p) => {
                  const selected = (inspectedHistPlayer?.id || activeSimTargetId) === p.id;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setInspectedHistPlayer(p)}
                        className={`w-full py-2.5 px-2.5 text-left flex items-start justify-between gap-3 rounded-[4px] transition-colors cursor-pointer ${
                          selected ? "bg-[var(--accent-data-soft)]" : "hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--ink-primary)]">
                            {p.name}
                            <span className="ml-1.5 font-normal text-[var(--ink-muted)]">
                              {p.club || "Botola Pro"}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--ink-secondary)] mt-0.5 truncate">
                            {p.previous_injuries.map(formatInjuryTagFr).join(", ") || "Aucun antécédent"}
                          </div>
                        </div>
                        {p.repeated_injury_history && (
                          <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--status-critical-bg)] text-[var(--status-critical)] border border-[var(--status-critical-border)]">
                            Récidive
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Mathematically Matched Similar Players */}
          <div className="lg:col-span-6 p-4">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                Joueurs similaires à {primaryPlayer?.name || inspectedHistPlayer?.name || "Abdelilah Hafidi"}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--accent-data)] font-medium">
                Récidive cohorte : {cohortRecurrencePct}%
              </span>
            </div>

            {similarCohort.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)] py-4">Chargement de la cohorte similaire...</p>
            ) : (
              <ul className="divide-y divide-[var(--border-default)] text-xs">
                {similarCohort.map((sp) => (
                  <li key={sp.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--ink-primary)]">
                        {sp.name}
                        <span className="ml-1.5 font-normal text-[var(--ink-muted)]">
                          {sp.club} — {sp.position}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-secondary)] mt-0.5">
                        Facteurs communs :{" "}
                        {sp.shared_factors.length > 0
                          ? sp.shared_factors.map(formatInjuryTagFr).join(", ")
                          : sp.previous_injuries.map(formatInjuryTagFr).join(", ")}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono tabular-nums text-xs font-semibold px-2 py-0.5 rounded-[5px] bg-[var(--accent-data-soft)] text-[var(--accent-data)] border border-[var(--accent-data-border)]">
                      {sp.similarity_pct}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
