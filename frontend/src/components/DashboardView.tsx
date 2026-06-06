"use client";
import React from "react";
import { 
  Users, TrendingUp, AlertTriangle, Play, ChevronRight, Activity, 
  ShieldAlert, Upload, Link, Video, Eye, StopCircle, RefreshCw, Loader2, User 
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Player } from "../types";
import dynamic from "next/dynamic";

const ReactPlayer = dynamic(() => import("react-player"), { ssr: false });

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
}

export default function DashboardView({
  players,
  connectionStatus,
  onSelectPlayer,
  onTriggerMockEvent,
  serverUrl,
}: DashboardViewProps) {
  const playerList = Object.values(players);
  const totalPlayers = playerList.length;
  const avgRisk = totalPlayers > 0
    ? Math.round((playerList.reduce((acc, p) => acc + p.risk_score, 0) / totalPlayers) * 100)
    : 0;
  const activeWarnings = playerList.filter(
    (p) => p.status === "RED" || p.status === "CRITICAL" || p.status === "OUT (INJURED)"
  ).length;

  // Source Type selection
  const [selectedSourceType, setSelectedSourceType] = React.useState<"preset" | "upload" | "youtube" | "camera">("preset");
  const [presetVideo, setPresetVideo] = React.useState<string>("salah_injury.mp4");
  const [youtubeUrl, setYoutubeUrl] = React.useState<string>("https://www.youtube.com/watch?v=wysAo_2dQss");
  const [cameraIndex, setCameraIndex] = React.useState<string>("0");
  const [uploadedFilePath, setUploadedFilePath] = React.useState<string | null>(null);
  
  // Custom Player profile metadata
  const [athletePreset, setAthletePreset] = React.useState<string>("salah");
  const [playerName, setPlayerName] = React.useState<string>("Mohamed Salah");
  const [playerNumber, setPlayerNumber] = React.useState<number>(11);
  const [playerPosition, setPlayerPosition] = React.useState<string>("Forward");
  const [playerId, setPlayerId] = React.useState<string>("salah");

  const [uploading, setUploading] = React.useState<boolean>(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = React.useState<string | null>(null);
  
  const [isAnalyzing, setIsAnalyzing] = React.useState<boolean>(false);
  const [analyzerPid, setAnalyzerPid] = React.useState<number | null>(null);
  const [starting, setStarting] = React.useState<boolean>(false);
  const [stopping, setStopping] = React.useState<boolean>(false);
  
  // State for image cache-busting timestamp
  const [streamTimestamp, setStreamTimestamp] = React.useState<number>(Date.now());
  const [imgError, setImgError] = React.useState<boolean>(true);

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
    }, 150); // Refresh every 150ms (~7 FPS) to render frames live
    return () => clearInterval(interval);
  }, [isAnalyzing]);

  // Autofill player profiles based on presets
  React.useEffect(() => {
    if (athletePreset === "salah") {
      setPlayerName("Mohamed Salah");
      setPlayerNumber(11);
      setPlayerPosition("Forward");
      setPlayerId("salah");
    } else if (athletePreset === "messi") {
      setPlayerName("Lionel Messi");
      setPlayerNumber(10);
      setPlayerPosition("Forward");
      setPlayerId("messi");
    } else if (athletePreset === "ronaldo") {
      setPlayerName("Cristiano Ronaldo");
      setPlayerNumber(7);
      setPlayerPosition("Forward");
      setPlayerId("ronaldo");
    } else if (athletePreset === "custom") {
      setPlayerName("");
      setPlayerNumber(0);
      setPlayerPosition("");
      setPlayerId("custom_player");
    }
  }, [athletePreset]);

  // Sync Player ID with Name changes
  const handlePlayerNameChange = (name: string) => {
    setPlayerName(name);
    // Sanitize to alphanumeric lowercase
    const sanitizedId = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    setPlayerId(sanitizedId || "custom_player");
  };

  // File upload handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setUploading(true);
    setUploadError(null);
    setUploadSuccess(null);
    
    const formData = new FormData();
    formData.append("file", file);
    
    try {
      const res = await fetch(`${serverUrl}/upload-video`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Upload failed on server");
      const data = await res.json();
      if (data.status === "success") {
        setUploadedFilePath(data.filePath);
        setUploadSuccess(`Ready: ${file.name}`);
      } else {
        setUploadError(data.message || "Failed to upload file.");
      }
    } catch (err) {
      setUploadError("Network error during file upload.");
    } finally {
      setUploading(false);
    }
  };

  // Start analysis trigger
  const handleStartAnalysis = async (simulate: boolean = false) => {
    setStarting(true);
    let source = "";
    
    if (simulate) {
      source = "simulation";
    } else {
      if (selectedSourceType === "preset") {
        source = presetVideo;
      } else if (selectedSourceType === "upload") {
        if (!uploadedFilePath) {
          alert("Please upload a video file first!");
          setStarting(false);
          return;
        }
        source = uploadedFilePath;
      } else if (selectedSourceType === "youtube") {
        if (!youtubeUrl) {
          alert("Please enter a YouTube link!");
          setStarting(false);
          return;
        }
        source = youtubeUrl;
      } else if (selectedSourceType === "camera") {
        source = cameraIndex;
      }
    }
    
    setImgError(true);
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
        return "text-red-500 border-red-500/30 bg-red-500/10";
      case "RED":
        return "text-rose-400 border-rose-400/30 bg-rose-400/10";
      case "YELLOW":
        return "text-amber-500 border-amber-500/30 bg-amber-500/10";
      default:
        return "text-emerald-500 border-emerald-500/30 bg-emerald-500/10";
    }
  };

  const getCardBorder = (status: string) => {
    switch (status) {
      case "OUT (INJURED)":
      case "CRITICAL":
        return "border-red-500/60 shadow-lg shadow-red-500/5 bg-red-950/10";
      case "RED":
        return "border-rose-500/40 shadow-lg shadow-rose-500/5 bg-rose-950/5";
      case "YELLOW":
        return "border-amber-500/40 bg-amber-950/5";
      default:
        return "border-slate-800 hover:border-slate-700 bg-slate-900/40";
    }
  };

  return (
    <div className="space-y-6 select-none font-sans">
      {/* Top Status Header */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-100 flex items-center gap-2">
            ATHLETE SHIELD
          </h1>
          <p className="text-sm text-slate-400">Pitch-side Medical Monitoring Feed</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-800 bg-slate-900/60">
          <span className={`w-2.5 h-2.5 rounded-full ${
            connectionStatus === "connected"
              ? "bg-emerald-500 animate-pulse"
              : connectionStatus === "connecting"
              ? "bg-amber-500 animate-pulse"
              : "bg-red-500"
          }`} />
          <span className="text-xs font-bold text-slate-300 capitalize">
            {connectionStatus === "connected" ? "Live Feed" : connectionStatus === "connecting" ? "Reconnecting" : "Offline"}
          </span>
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-slate-900/50 border-slate-800 shadow-xl shadow-black/20">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Athletes Tracked
            </CardTitle>
            <Users className="w-4 h-4 text-sky-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-100">{totalPlayers}</div>
            <p className="text-[10px] text-slate-500 mt-1">Active live streams connected</p>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/50 border-slate-800 shadow-xl shadow-black/20">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Avg Injury Risk
            </CardTitle>
            <TrendingUp className="w-4 h-4 text-purple-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-extrabold text-slate-100">{avgRisk}%</div>
            <p className="text-[10px] text-slate-500 mt-1">Mean team joint stress rating</p>
          </CardContent>
        </Card>

        <Card className={`bg-slate-900/50 border-slate-800 shadow-xl shadow-black/20 ${activeWarnings > 0 ? "border-red-500/20 bg-red-950/5" : ""}`}>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Critical Alerts
            </CardTitle>
            <AlertTriangle className={`w-4 h-4 ${activeWarnings > 0 ? "text-red-500 animate-bounce" : "text-slate-500"}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-extrabold ${activeWarnings > 0 ? "text-red-500" : "text-slate-100"}`}>
              {activeWarnings}
            </div>
            <p className="text-[10px] text-slate-500 mt-1">Requires immediate evaluation</p>
          </CardContent>
        </Card>
      </div>

      {/* BIOMECHANICAL STREAM CONTROL HUB & LIVE SCREEN PREVIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Stream Source & Upload Widget (5/12 column width) */}
        <Card className="lg:col-span-5 bg-slate-900/50 border-slate-800 shadow-2xl shadow-black/40 flex flex-col justify-between">
          <div>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-200 flex items-center gap-2">
                <Video className="w-4 h-4 text-emerald-400" /> Biomechanical Control Hub
              </CardTitle>
              <p className="text-xs text-slate-500">
                Configure footage inputs and map them to custom athlete medical diagnostics.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              
              {/* Source Tabs */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-950/80 rounded-lg border border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setSelectedSourceType("preset")}
                  className={`py-1.5 text-[10px] font-bold rounded-md transition-all ${
                    selectedSourceType === "preset" 
                      ? "bg-slate-800 text-emerald-400 border border-slate-700/55" 
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Presets
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSourceType("upload")}
                  className={`py-1.5 text-[10px] font-bold rounded-md transition-all ${
                    selectedSourceType === "upload" 
                      ? "bg-slate-800 text-emerald-400 border border-slate-700/55" 
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Upload
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSourceType("youtube")}
                  className={`py-1.5 text-[10px] font-bold rounded-md transition-all ${
                    selectedSourceType === "youtube" 
                      ? "bg-slate-800 text-emerald-400 border border-slate-700/55" 
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  YouTube
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSourceType("camera")}
                  className={`py-1.5 text-[10px] font-bold rounded-md transition-all ${
                    selectedSourceType === "camera" 
                      ? "bg-slate-800 text-emerald-400 border border-slate-700/55" 
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Camera
                </button>
              </div>

              {/* Dynamic Sub-Forms based on selection */}
              {selectedSourceType === "preset" && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400">Select Preset Clip</label>
                  <select
                    value={presetVideo}
                    onChange={(e) => setPresetVideo(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs font-semibold text-slate-200 outline-none focus:border-slate-700"
                  >
                    <option value="salah_injury.mp4">Salah Shoulder Injury (salah_injury.mp4)</option>
                    <option value="run_test.mp4">Test Runner gait (run_test.mp4)</option>
                  </select>
                </div>
              )}

              {selectedSourceType === "upload" && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400">Upload Video Match File</label>
                  <div className="border border-dashed border-slate-800 bg-slate-950/40 rounded-xl p-3 flex flex-col items-center justify-center relative hover:bg-slate-950/60 transition-all">
                    <input
                      type="file"
                      accept="video/*"
                      onChange={handleFileUpload}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      disabled={uploading}
                    />
                    {uploading ? (
                      <div className="flex flex-col items-center gap-1.5">
                        <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
                        <span className="text-[10px] font-semibold text-slate-400">Uploading to server...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1">
                        <Upload className="w-5 h-5 text-slate-500" />
                        <span className="text-[10px] font-bold text-slate-300">Choose file or drag here</span>
                        <span className="text-[8px] text-slate-500">MP4, MOV up to 100MB</span>
                      </div>
                    )}
                  </div>
                  {uploadSuccess && (
                    <div className="text-[10px] font-bold text-emerald-400 mt-1">✓ {uploadSuccess}</div>
                  )}
                  {uploadError && (
                    <div className="text-[10px] font-bold text-rose-400 mt-1">✗ {uploadError}</div>
                  )}
                </div>
              )}

              {selectedSourceType === "youtube" && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400">YouTube Video Link</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Link className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-500" />
                      <input
                        type="text"
                        placeholder="https://www.youtube.com/watch?v=..."
                        value={youtubeUrl}
                        onChange={(e) => setYoutubeUrl(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 pl-8 pr-2.5 text-xs text-slate-200 outline-none focus:border-slate-700"
                      />
                    </div>
                  </div>
                  <p className="text-[9px] text-slate-500">
                    Paste a YouTube URL. The AI will extract the high-quality stream frame-by-frame.
                  </p>
                </div>
              )}

              {selectedSourceType === "camera" && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400">Pitch Camera Capture Source</label>
                  <input
                    type="text"
                    value={cameraIndex}
                    onChange={(e) => setCameraIndex(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs font-semibold text-slate-200 outline-none focus:border-slate-700"
                    placeholder="e.g. 0 for built-in camera, 1 for external USB"
                  />
                  <p className="text-[9px] text-slate-500">
                    Use an integer index corresponding to a USB webcam or direct HDMI capture card feed.
                  </p>
                </div>
              )}

              {/* Custom Athlete Profiling Configuration */}
              <div className="border-t border-slate-800/80 pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-emerald-400" /> Configure Athlete Profile
                  </label>
                  <select
                    value={athletePreset}
                    onChange={(e) => setAthletePreset(e.target.value)}
                    className="bg-slate-900 border border-slate-700 text-slate-300 text-[10px] rounded px-2 py-1 outline-none"
                  >
                    <option value="salah">Mohamed Salah</option>
                    <option value="messi">Lionel Messi</option>
                    <option value="ronaldo">Cristiano Ronaldo</option>
                    <option value="custom">Custom Profile</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="text-[9px] font-semibold text-slate-500 uppercase">Athlete Name</span>
                    <input
                      type="text"
                      value={playerName}
                      onChange={(e) => handlePlayerNameChange(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-850 rounded p-1.5 text-xs text-slate-200 outline-none focus:border-slate-700"
                      placeholder="Mohamed Salah"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[9px] font-semibold text-slate-500 uppercase">Number/ID</span>
                    <input
                      type="number"
                      value={playerNumber}
                      onChange={(e) => setPlayerNumber(parseInt(e.target.value) || 0)}
                      className="w-full bg-slate-950 border border-slate-850 rounded p-1.5 text-xs text-slate-200 outline-none focus:border-slate-700"
                      placeholder="11"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[9px] font-semibold text-slate-500 uppercase">Position</span>
                    <input
                      type="text"
                      value={playerPosition}
                      onChange={(e) => setPlayerPosition(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-850 rounded p-1.5 text-xs text-slate-200 outline-none focus:border-slate-700"
                      placeholder="Forward"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[9px] font-semibold text-slate-500 uppercase">System Key (ID)</span>
                    <input
                      type="text"
                      disabled
                      value={playerId}
                      className="w-full bg-slate-950/40 border border-slate-850/60 text-slate-500 rounded p-1.5 text-xs outline-none cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              {/* Status indicators */}
              <div className="p-3 rounded-lg border border-slate-800/80 bg-slate-950/60 space-y-1.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Active Pipeline:</span>
                  <span className={`font-bold uppercase ${isAnalyzing ? "text-emerald-400" : "text-slate-500"}`}>
                    {isAnalyzing ? "Active" : "Inactive"}
                  </span>
                </div>
                {analyzerPid && (
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="text-slate-500">Subprocess PID:</span>
                    <span className="font-mono text-sky-400 font-bold">{analyzerPid}</span>
                  </div>
                )}
              </div>
            </CardContent>
          </div>

          {/* Action Trigger Buttons */}
          <CardContent className="pt-2 pb-4 border-t border-slate-800/60 mt-4 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleStartAnalysis(false)}
                disabled={starting || isAnalyzing}
                className="h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/10 hover:brightness-110 active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none"
              >
                {starting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Launching...
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" /> Run Analytics
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleStopAnalysis}
                disabled={stopping || !isAnalyzing}
                className="h-10 rounded-xl bg-slate-850 border border-slate-800 text-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-800 active:scale-[0.98] transition-all disabled:opacity-50 disabled:pointer-events-none"
              >
                {stopping ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Stopping...
                  </>
                ) : (
                  <>
                    <StopCircle className="w-3.5 h-3.5 text-red-500" /> Stop Feed
                  </>
                )}
              </button>
            </div>
            
            <button
              type="button"
              onClick={() => handleStartAnalysis(true)}
              disabled={starting || isAnalyzing}
              className="w-full h-9 rounded-xl border border-slate-800 hover:border-slate-700 bg-slate-900/60 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-900 transition-all disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5 text-indigo-400" /> Start Simulated Run
            </button>
          </CardContent>
        </Card>

        {/* Live Video Stream Display Widget (7/12 column width) */}
        <Card className="lg:col-span-7 bg-slate-900/50 border-slate-800 shadow-2xl shadow-black/40 flex flex-col justify-between overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-850">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-bold text-slate-200 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400 animate-pulse" /> Live Analysis Stream
              </CardTitle>
              {isAnalyzing && (
                <span className="flex items-center gap-1 text-[10px] font-bold text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/25 animate-pulse">
                  ● LIVE DECODING ({playerName})
                </span>
              )}
            </div>
          </CardHeader>
          
          <CardContent className="p-0 bg-slate-950/60 aspect-video flex items-center justify-center relative group min-h-[300px]">
            {isAnalyzing ? (
              <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                {selectedSourceType === "youtube" ? (
                  <div className="w-full h-full">
                    <ReactPlayer 
                      url={youtubeUrl} 
                      playing={true} 
                      controls={true} 
                      width="100%" 
                      height="100%" 
                      style={{ position: 'absolute', top: 0, left: 0 }}
                      onReady={() => setImgError(false)}
                    />
                  </div>
                ) : (
                  <img
                    src={`${serverUrl}/static/live_stream.jpg?t=${streamTimestamp}`}
                    alt="Live analysis stream"
                    className={`w-full h-full object-contain select-none transition-opacity duration-300 ${
                      imgError ? "opacity-0" : "opacity-100"
                    }`}
                    onLoad={() => setImgError(false)}
                    onError={() => setImgError(true)}
                  />
                )}
                {imgError && selectedSourceType !== "youtube" && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-slate-400 space-y-3 p-4">
                    <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
                    <div className="text-center">
                      <h4 className="font-bold text-slate-300 text-sm">Initializing Video Pipeline</h4>
                      <p className="text-xs text-slate-500 max-w-xs mt-1">
                        Starting live pose estimation model... Please wait.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-500 p-8 text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-slate-900 border border-slate-850 flex items-center justify-center text-slate-600 shadow-inner">
                  <Eye className="w-8 h-8" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-400 text-sm">Biomechanical Stream Offline</h4>
                  <p className="text-xs text-slate-500 max-w-sm mt-1">
                    Select a match video clip or device camera source on the left panel, configure the athlete profile name, and click "Run Analytics" to begin real-time tracking.
                  </p>
                </div>
              </div>
            )}
            
            <div className="absolute top-2 left-2 text-[9px] font-mono text-emerald-500 bg-slate-950/80 px-1.5 py-0.5 rounded border border-slate-850 pointer-events-none select-none opacity-80">
              HUD: STABLE_V2.0
            </div>
            <div className="absolute bottom-2 right-2 text-[9px] font-mono text-emerald-500 bg-slate-950/80 px-1.5 py-0.5 rounded border border-slate-850 pointer-events-none select-none opacity-80">
              FRAME_BUFF: 30FPS
            </div>
          </CardContent>
          
          <div className="p-3 border-t border-slate-850 bg-slate-950/30 flex justify-between items-center text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
            <span>Video Resolution: 640 x 480</span>
            <span>Scale: Biomechanical Normalised</span>
          </div>
        </Card>
      </div>

      {/* Simulator Event Trigger Panels */}
      <Card className="bg-slate-900/50 border-slate-800 shadow-xl shadow-black/20">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold text-slate-300">
            Manual Pitch-side Incident Simulators (Alex Rivera - P001)
          </CardTitle>
          <p className="text-xs text-slate-500">
            Trigger custom static events to verify instantaneous alerts and live freeze-frame logs:
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <button
              onClick={() => onTriggerMockEvent("P001", 0.65, "YELLOW", "limp", "Limping gait detected")}
              className="h-9 rounded-lg border border-amber-500/40 text-amber-500 bg-amber-500/5 hover:bg-amber-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
            >
              <Play className="w-3.5 h-3.5" /> Simulate Limp
            </button>
            <button
              onClick={() => onTriggerMockEvent("P001", 0.95, "CRITICAL", "fall", "Severe Fall Incident Detected")}
              className="h-9 rounded-lg border border-red-500/40 text-red-500 bg-red-500/5 hover:bg-red-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
            >
              <Play className="w-3.5 h-3.5" /> Simulate Fall
            </button>
            <button
              onClick={() => onTriggerMockEvent("P001", 0.82, "RED", "unstable_knee", "Knee Extension Collapse")}
              className="h-9 rounded-lg border border-purple-500/40 text-purple-400 bg-purple-500/5 hover:bg-purple-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
            >
              <Play className="w-3.5 h-3.5" /> Knee Collapse
            </button>
            <button
              onClick={() => onTriggerMockEvent("P001", 0.95, "OUT (INJURED)", "shoulder_injury", "Shoulder trauma / pain guarding detected")}
              className="h-9 rounded-lg border border-red-500/50 text-red-400 bg-red-500/5 hover:bg-red-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
            >
              <Play className="w-3.5 h-3.5" /> Shoulder Injury
            </button>
            <button
              onClick={() => onTriggerMockEvent("P001", 0.10, "GREEN", "normal", "Resumed normal movement")}
              className="col-span-2 md:col-span-1 h-9 rounded-lg border border-emerald-500/40 text-emerald-500 bg-emerald-500/5 hover:bg-emerald-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
            >
              Reset to Normal
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Players Feed Grid */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-300">Live Athletes Monitoring Feed</h3>
        {totalPlayers === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center border border-dashed border-slate-800 rounded-xl bg-slate-900/20 text-slate-500">
            <Activity className="w-8 h-8 text-slate-600 animate-pulse mb-2" />
            <p className="text-xs">Waiting for live pose analyzer data stream...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {playerList.map((player) => {
              const riskPct = Math.round(player.risk_score * 100);
              const cardBorder = getCardBorder(player.status);

              // Extract active anomalies
              const anomalies: string[] = [];
              if (player.features?.limp_detected) anomalies.push("Gait Asymmetry");
              if (player.features?.unstable_knee_detected) anomalies.push("Knee Instability");
              if (player.features?.sudden_stop_detected) anomalies.push("Impact Shock");
              if (player.features?.fall_detected) anomalies.push("Balance Fall");
              if (player.features?.shoulder_tilt_detected || player.features?.shoulder_guarding_detected) anomalies.push("Shoulder Guarding");

              return (
                <div
                  key={player.id}
                  onClick={() => onSelectPlayer(player.id)}
                  className={`border rounded-xl p-4 cursor-pointer transition-all duration-300 flex flex-col justify-between relative group ${cardBorder}`}
                >
                  {/* Card Header info */}
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-bold text-slate-100 group-hover:text-teal-400 transition-colors text-lg">
                        {player.name}
                      </h4>
                      <p className="text-xs text-slate-500">
                        #{player.number} | {player.position}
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
                      <span className="text-[7px] font-bold uppercase tracking-wider">Risk</span>
                    </div>
                  </div>

                  {/* Anomaly quick indicator bar */}
                  <div className="grid grid-cols-4 gap-2 bg-slate-950/80 rounded-lg p-2 my-4 border border-slate-800">
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.limp_detected ? "bg-amber-500" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Gait</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.unstable_knee_detected ? "bg-rose-400" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Knee</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.sudden_stop_detected ? "bg-amber-500" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Impact</span>
                    </div>
                    <div className="flex items-center gap-1.5 justify-center">
                      <span className={`w-1.5 h-1.5 rounded-full ${player.features?.fall_detected || player.features?.shoulder_guarding_detected ? "bg-red-500 animate-pulse" : "bg-slate-700"}`} />
                      <span className="text-[10px] font-medium text-slate-400">Upper</span>
                    </div>
                  </div>

                  {/* Warning message if anomalies found */}
                  {anomalies.length > 0 && (
                    <div className="flex items-center gap-1.5 bg-red-950/20 border border-red-500/20 rounded-lg p-2 mb-3">
                      <ShieldAlert className="w-3.5 h-3.5 text-red-500 animate-bounce" />
                      <span className="text-[10px] font-bold text-red-400">
                        Anomalies flagged: {anomalies.join(", ")}
                      </span>
                    </div>
                  )}

                  {/* Card Footer */}
                  <div className="flex items-center justify-between border-t border-slate-800/80 pt-3">
                    <div className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                      <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">Monitoring Feed</span>
                    </div>
                    <span className="text-xs font-bold text-sky-400 flex items-center gap-0.5 group-hover:underline">
                      View Analytics <ChevronRight className="w-3.5 h-3.5" />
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
