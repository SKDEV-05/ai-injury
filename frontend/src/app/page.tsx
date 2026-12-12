"use client";
import React, { useState, useEffect } from "react";
import { Activity, LogOut, FileText, Clock, Download } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import LoginView from "../components/LoginView";
import DashboardView from "../components/DashboardView";
import PlayerDetailView from "../components/PlayerDetailView";
import InjuryWebSocketClient from "../services/websocket";
import { Player, AlertEntry, ServerConfig } from "../types";

export interface KagglePlayer {
  name: string;
  id: string;
  club?: string;
  jersey_number?: number;
  position?: string;
  previous_injuries: string[];
  surgeries: string[];
  repeated_injury_history: boolean;
}

export default function Home() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [serverConfig, setServerConfig] = useState<ServerConfig>({ ip: "", port: "" });
  const [connectionStatus, setConnectionStatus] = useState<"disconnected" | "connecting" | "connected">("disconnected");
  
  // Core dynamic states
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [alerts, setAlerts] = useState<AlertEntry[]>([]);
  const [rapports, setRapports] = useState<any[]>([]);
  
  // Kaggle injury database
  const [kaggleData, setKaggleData] = useState<KagglePlayer[]>([]);
  
  // Navigation states (Tab routing)
  const [activeTab, setActiveTab] = useState<"dashboard" | "rapports">("dashboard");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  // Fetch Kaggle data after login
  const fetchKaggleData = async (ip: string, port: string) => {
    try {
      const res = await fetch(`http://${ip}:${port}/kaggle-data`);
      if (res.ok) {
        const data = await res.json();
        setKaggleData(data);
      }
    } catch (err) {
      console.error("Failed to fetch Kaggle data:", err);
    }
  };

  // Handle Login and start WebSocket
  const handleLogin = (config: ServerConfig & { email: string }) => {
    setServerConfig({ ip: config.ip, port: config.port });
    setIsLoggedIn(true);

    // Fetch Kaggle injury database
    fetchKaggleData(config.ip, config.port);

    const wsUrl = `ws://${config.ip}:${config.port}/live`;
    
    InjuryWebSocketClient.connect(
      wsUrl,
      // onMessage callback
      (message: any) => {
        if (message.type === "SNAPSHOT") {
          const playerMap: Record<string, Player> = {};
          message.players.forEach((p: Player) => {
            playerMap[p.id] = p;
          });
          setPlayers(playerMap);
          setAlerts(message.alerts || []);
          setRapports(message.rapports || []);
        } else if (message.type === "PLAYER_UPDATE") {
          setPlayers((prev) => ({
            ...prev,
            [message.player_id]: message.data,
          }));
        } else if (message.type === "RAPPORT_SIGNED") {
          const newRapport = { ...message.rapport, pdf_url: message.pdf_url };
          setRapports((prev) => [...prev, newRapport]);
          
          // Trigger HTML5 Web Notification if granted
          if (typeof window !== "undefined" && "Notification" in window) {
            if (Notification.permission === "granted") {
              new Notification(`✓ RAPPORT MÉDICAL ARCHIVÉ`, {
                body: message.message,
              });
            }
          }
        } else if (message.type === "INJURY_ALERT") {
          const alert: AlertEntry = message.alert;
          setAlerts((prev) => [alert, ...prev]);

          // Trigger HTML5 Web Notification if granted
          if (typeof window !== "undefined" && "Notification" in window) {
            if (Notification.permission === "granted") {
              new Notification(`🚨 ALERTE SAFETY`, {
                body: `${alert.player_name} (${alert.status}): ${alert.description}`,
              });
            }
          }
        }
      },
      // onStatusChange callback
      (status: "disconnected" | "connecting" | "connected") => {
        setConnectionStatus(status);
      }
    );
  };

  // Notification Permission Handlers
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        Notification.requestPermission();
      }
    }
  }, []);

  const handleLogout = () => {
    InjuryWebSocketClient.disconnect();
    setIsLoggedIn(false);
    setPlayers({});
    setAlerts([]);
    setRapports([]);
    setKaggleData([]);
    setSelectedPlayerId(null);
    setActiveTab("dashboard");
  };

  // REST API simulated incident post triggers
  const handleTriggerMockEvent = async (
    playerId: string,
    riskScore: number,
    status: string,
    eventType: string,
    description: string
  ) => {
    const endpoint = `http://${serverConfig.ip}:${serverConfig.port}/event`;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          player_id: playerId,
          risk_score: riskScore,
          status: status,
          event_type: eventType,
          description: description,
        }),
      });
      await response.json();
    } catch (error) {
      console.error("Failed to trigger mock event:", error);
    }
  };

  const handleClearAlert = (alertId: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId));
  };

  const handleDownloadPDF = async (pdfUrl: string) => {
    if (!pdfUrl) return;
    
    // The pdfUrl is now a relative path like "static/rapports/Rapport_xxx.pdf"
    // Extract just the filename for the download-rapport endpoint
    const filename = pdfUrl.substring(pdfUrl.lastIndexOf("/") + 1);
    const downloadUrl = `http://${serverConfig.ip}:${serverConfig.port}/download-rapport/${filename}`;
    
    try {
      const res = await fetch(downloadUrl);
      if (!res.ok) throw new Error("Failed to download PDF");
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error("Direct download failed, falling back to open in tab:", err);
      window.open(downloadUrl, "_blank");
    }
  };

  if (!isLoggedIn) {
    return <LoginView onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-[#060b14] text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full md:w-64 bg-[#0b1222]/95 backdrop-blur-xl border-b md:border-b-0 md:border-r border-slate-800/80 flex flex-row md:flex-col justify-between p-4 md:p-6 shrink-0 z-40 sticky top-0 md:h-screen">
        <div className="flex flex-row md:flex-col gap-4 md:gap-8 w-full items-center md:items-start justify-between md:justify-start">
          {/* Logo Brand */}
          <div
            onClick={() => { setSelectedPlayerId(null); setActiveTab("dashboard"); }}
            className="flex items-center gap-3 cursor-pointer text-white group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500/20 to-teal-500/20 flex items-center justify-center border border-sky-500/30 shadow-sm">
              <img
                src="/dr_safety_logo.png"
                alt="Dr. Safety Logo"
                className="w-6 h-6 object-contain"
              />
            </div>
            <div className="hidden sm:block">
              <span className="font-extrabold text-sm tracking-wider uppercase block leading-tight text-white">
                Athlete Shield
              </span>
              <span className="text-[10px] font-mono text-sky-400 tracking-wider uppercase">
                Dr. Safety v3.0
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-row md:flex-col gap-1.5 md:w-full">
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("dashboard"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2.5 cursor-pointer ${
                activeTab === "dashboard" && !selectedPlayerId
                  ? "bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-sm"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <Activity className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Command Center</span>
            </button>
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("rapports"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-2.5 relative cursor-pointer ${
                activeTab === "rapports" && !selectedPlayerId
                  ? "bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-sm"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <FileText className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Rapports PDF</span>
              {rapports.length > 0 && (
                <span className="ml-auto px-1.5 py-0.5 rounded-full bg-sky-500 text-[10px] font-extrabold text-slate-950">
                  {rapports.length}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Bottom Section: Connection status and Logout */}
        <div className="hidden md:flex flex-col gap-3 w-full border-t border-slate-800/80 pt-5">
          <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
            <span className={`w-2 h-2 rounded-full ${
              connectionStatus === "connected"
                ? "bg-emerald-400 animate-pulse"
                : connectionStatus === "connecting"
                ? "bg-amber-400 animate-pulse"
                : "bg-red-500"
            }`} />
            <span className="text-[11px] font-semibold uppercase text-slate-300 tracking-wider">
              {connectionStatus === "connected"
                ? "Serveur Connecté"
                : connectionStatus === "connecting"
                ? "Connexion..."
                : "Déconnecté"}
            </span>
          </div>

          <button
            onClick={handleLogout}
            className="h-10 w-full px-3.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Déconnexion
          </button>
        </div>

        {/* Mobile logout indicator */}
        <div className="flex md:hidden items-center gap-2">
          <button
            onClick={handleLogout}
            className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-red-400 transition-all cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Pane */}
      <main className="flex-1 p-4 md:p-8 max-w-7xl w-full mx-auto overflow-y-auto md:h-screen">
        {selectedPlayerId && players[selectedPlayerId] ? (
          <PlayerDetailView
            player={players[selectedPlayerId]}
            onBack={() => setSelectedPlayerId(null)}
            serverUrl={`http://${serverConfig.ip}:${serverConfig.port}`}
            kaggleData={kaggleData}
          />
        ) : activeTab === "dashboard" ? (
          <DashboardView
            players={players}
            connectionStatus={connectionStatus}
            onSelectPlayer={(id) => setSelectedPlayerId(id)}
            onTriggerMockEvent={handleTriggerMockEvent}
            serverUrl={`http://${serverConfig.ip}:${serverConfig.port}`}
            kaggleData={kaggleData}
          />
        ) : (
          /* Render signed rapports list */
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <FileText className="w-5 h-5 text-sky-400" /> Rapports médicaux cliniques signés
              </h2>
              <p className="text-xs text-slate-400 mt-1">Rapports d&apos;incidents archivés et générés par Athlete Shield v3.0</p>
            </div>

            {rapports.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center border border-dashed border-slate-800 rounded-2xl bg-[#0d1526]/70 text-slate-400">
                <FileText className="w-8 h-8 text-slate-600 mb-2" />
                <p className="text-xs font-semibold">Aucun rapport médical signé ou archivé pour le moment.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {rapports.map((rap, idx) => (
                  <Card key={idx} className="bg-[#0d1526]/90 border border-slate-800 hover:border-sky-500/40 transition-all p-5 space-y-3 flex flex-col justify-between">
                    <CardContent className="p-0 space-y-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-bold text-white text-base">{rap.player_name}</h4>
                          <span className="text-[11px] text-slate-400 font-mono">ID: {rap.player_id}</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-red-500/15 text-red-300 border border-red-500/30">
                          {rap.status}
                        </span>
                      </div>

                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="text-[10px] font-semibold text-slate-400 uppercase">Analyse Biomécanique</span>
                          <p className="text-[11px] text-slate-200 bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 leading-relaxed mt-1">{rap.description}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold text-slate-400 uppercase">Remarques du médecin</span>
                          <p className="text-[11px] text-slate-300 bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 leading-relaxed mt-1">{rap.comments}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-semibold text-slate-400 uppercase">Plan de traitement</span>
                          <p className="text-[11px] text-teal-300 bg-teal-500/10 p-2.5 rounded-xl border border-teal-500/20 leading-relaxed whitespace-pre-wrap mt-1">{rap.treatment_plan}</p>
                        </div>
                      </div>
                    </CardContent>

                    <div className="flex justify-between items-center border-t border-slate-800 pt-3 mt-3 text-[11px] text-slate-400">
                      <span>Médecin: <strong className="text-white">Dr. {rap.doctor_name}</strong></span>
                      <div className="flex items-center gap-3">
                        {rap.pdf_url && (
                          <button
                            onClick={() => handleDownloadPDF(rap.pdf_url)}
                            className="text-sky-400 hover:text-sky-300 flex items-center gap-1 font-semibold bg-transparent border-none cursor-pointer transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
                          </button>
                        )}
                        <span className="flex items-center gap-1 font-mono text-[10px]"><Clock className="w-3 h-3" /> {rap.timestamp}</span>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
