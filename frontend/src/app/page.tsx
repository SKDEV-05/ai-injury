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
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex flex-col md:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full md:w-64 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex flex-row md:flex-col justify-between p-4 md:p-6 shrink-0 z-40 sticky top-0 md:h-screen shadow-sm">
        <div className="flex flex-row md:flex-col gap-4 md:gap-8 w-full items-center md:items-start justify-between md:justify-start">
          {/* Logo Brand */}
          <div
            onClick={() => { setSelectedPlayerId(null); setActiveTab("dashboard"); }}
            className="flex items-center gap-2.5 cursor-pointer text-slate-900 group"
          >
            <div className="w-8 h-8 rounded-lg bg-sky-50 flex items-center justify-center border border-sky-100 shadow-sm">
              <img 
                src="/dr_safety_logo.png" 
                alt="Dr. Safety Logo" 
                className="w-6 h-6 object-contain"
              />
            </div>
            <span className="font-extrabold text-sm tracking-wider uppercase hidden sm:inline md:inline">
              Safety
            </span>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-row md:flex-col gap-1 md:w-full">
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("dashboard"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === "dashboard" && !selectedPlayerId
                  ? "bg-sky-50 text-sky-600 border border-sky-100 shadow-sm"
                  : "text-slate-600 hover:text-slate-950 hover:bg-slate-50"
              }`}
            >
              <Activity className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Tableau de bord</span>
            </button>
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("rapports"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 relative cursor-pointer ${
                activeTab === "rapports" && !selectedPlayerId
                  ? "bg-sky-50 text-sky-600 border border-sky-100 shadow-sm"
                  : "text-slate-600 hover:text-slate-950 hover:bg-slate-50"
              }`}
            >
              <FileText className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Rapports</span>
              {rapports.length > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-sky-500 text-[10px] font-extrabold flex items-center justify-center text-white border-2 border-white shadow-sm">
                  {rapports.length}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Bottom Section: Connection status and Logout */}
        <div className="hidden md:flex flex-col gap-4 w-full border-t border-slate-100 pt-6">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
            <span className={`w-2.5 h-2.5 rounded-full ${
              connectionStatus === "connected"
                ? "bg-emerald-500 animate-pulse"
                : connectionStatus === "connecting"
                ? "bg-amber-500 animate-pulse"
                : "bg-red-500"
            }`} />
            <span className="text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
              {connectionStatus === "connected"
                ? "Serveur en direct"
                : connectionStatus === "connecting"
                ? "Connexion..."
                : "Déconnecté"}
            </span>
          </div>

          <button
            onClick={handleLogout}
            className="h-10 w-full px-3.5 rounded-xl text-xs font-bold text-slate-500 hover:text-red-600 hover:bg-red-50 transition-all flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" /> Déconnexion
          </button>
        </div>

        {/* Mobile logout indicator */}
        <div className="flex md:hidden items-center gap-2">
          <button
            onClick={handleLogout}
            className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-500 hover:text-red-600 transition-all cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Pane */}
      <main className="flex-1 p-4 md:p-8 max-w-6xl w-full mx-auto overflow-y-auto md:h-screen">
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
          <div className="space-y-6 animate-fade-in text-slate-800">
            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-sky-500" /> Rapports médicaux cliniques signés
              </h2>
              <p className="text-xs text-slate-500 mt-1 font-medium">Rapports d'incidents archivés signés par les médecins de l'équipe</p>
            </div>
            
            {rapports.length === 0 ? (
              <div className="h-40 flex flex-col items-center justify-center border border-dashed border-slate-200 rounded-xl bg-white text-slate-400 shadow-sm">
                <FileText className="w-8 h-8 text-slate-300 mb-2 animate-pulse" />
                <p className="text-xs font-bold">Aucun rapport médical signé ou archivé pour le moment.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {rapports.map((rap, idx) => (
                  <Card key={idx} className="bg-white border border-slate-200 hover:border-slate-300 transition-all p-4 space-y-3 shadow-md flex flex-col justify-between animate-fade-in" style={{ animationDelay: `${idx * 80}ms` }}>
                    <CardContent className="p-0 space-y-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-extrabold text-slate-900 text-base">{rap.player_name}</h4>
                          <span className="text-[10px] text-slate-400 font-bold">ID du joueur : {rap.player_id}</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase bg-red-50 text-red-600 border border-red-100">
                          {rap.status}
                        </span>
                      </div>
                      
                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Diagnostic de l'IA</span>
                          <p className="text-[11px] text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-100 leading-relaxed font-medium">{rap.description}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Remarques du médecin</span>
                          <p className="text-[11px] text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-100 leading-relaxed font-medium">{rap.comments}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Plan de traitement</span>
                          <p className="text-[11px] text-teal-800 bg-teal-50/50 p-2.5 rounded-lg border border-teal-100 leading-relaxed font-medium whitespace-pre-wrap">{rap.treatment_plan}</p>
                        </div>
                      </div>
                    </CardContent>
                    
                    <div className="flex justify-between items-center border-t border-slate-100 pt-2.5 mt-3 text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                      <span>Médecin : <strong className="text-slate-800 normal-case">Dr. {rap.doctor_name}</strong></span>
                      <div className="flex items-center gap-3">
                        {rap.pdf_url && (
                          <button
                            onClick={() => handleDownloadPDF(rap.pdf_url)}
                            className="text-sky-600 hover:text-sky-500 flex items-center gap-1 font-extrabold bg-transparent border-none cursor-pointer transition-colors uppercase tracking-wider"
                          >
                            <Download className="w-3.5 h-3.5 text-sky-600" /> Télécharger PDF
                          </button>
                        )}
                        <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {rap.timestamp}</span>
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
