"use client";
import React, { useState, useEffect } from "react";
import { Activity, Bell, LogOut, Shield, FileText, Clock } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import LoginView from "../components/LoginView";
import DashboardView from "../components/DashboardView";
import PlayerDetailView from "../components/PlayerDetailView";
import AlertsView from "../components/AlertsView";
import InjuryWebSocketClient from "../services/websocket";
import { Player, AlertEntry, ServerConfig } from "../types";

export default function Home() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [serverConfig, setServerConfig] = useState<ServerConfig>({ ip: "", port: "" });
  const [connectionStatus, setConnectionStatus] = useState<"disconnected" | "connecting" | "connected">("disconnected");
  
  // Core dynamic states
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [alerts, setAlerts] = useState<AlertEntry[]>([]);
  const [rapports, setRapports] = useState<any[]>([]);
  
  // Navigation states (Tab routing)
  const [activeTab, setActiveTab] = useState<"dashboard" | "alerts" | "rapports">("dashboard");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  // Handle Login and start WebSocket
  const handleLogin = (config: ServerConfig & { email: string }) => {
    setServerConfig({ ip: config.ip, port: config.port });
    setIsLoggedIn(true);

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
          setRapports((prev) => [...prev, message.rapport]);
          
          // Trigger HTML5 Web Notification if granted
          if (typeof window !== "undefined" && "Notification" in window) {
            if (Notification.permission === "granted") {
              new Notification(`✓ MEDICAL RAPPORT ARCHIVED`, {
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
              new Notification(`🚨 ATHLETE SHIELD WARNING`, {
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

  if (!isLoggedIn) {
    return <LoginView onLogin={handleLogin} />;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar Navigation - Collapsible/Adaptable to topbar on mobile */}
      <aside className="w-full md:w-64 bg-slate-900/60 backdrop-blur-md border-b md:border-b-0 md:border-r border-slate-800 flex flex-row md:flex-col justify-between p-4 md:p-6 shrink-0 z-40 sticky top-0 md:h-screen">
        <div className="flex flex-row md:flex-col gap-4 md:gap-8 w-full items-center md:items-start justify-between md:justify-start">
          {/* Logo Brand */}
          <div
            onClick={() => { setSelectedPlayerId(null); setActiveTab("dashboard"); }}
            className="flex items-center gap-2.5 cursor-pointer text-slate-100"
          >
            <Shield className="w-6 h-6 text-emerald-400" />
            <span className="font-bold text-sm tracking-wider uppercase hidden sm:inline md:inline">
              Athlete Shield
            </span>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-row md:flex-col gap-1 md:w-full">
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("dashboard"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === "dashboard" && !selectedPlayerId
                  ? "bg-slate-800/80 text-teal-400 border border-slate-700/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Activity className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Dashboard</span>
            </button>
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("alerts"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 relative ${
                activeTab === "alerts" && !selectedPlayerId
                  ? "bg-slate-800/80 text-rose-400 border border-slate-700/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Bell className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Warnings</span>
              {alerts.length > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-rose-500 text-[10px] font-extrabold flex items-center justify-center text-white border-2 border-slate-900">
                  {alerts.length}
                </span>
              )}
            </button>
            <button
              onClick={() => { setSelectedPlayerId(null); setActiveTab("rapports"); }}
              className={`h-10 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 relative ${
                activeTab === "rapports" && !selectedPlayerId
                  ? "bg-slate-800/80 text-emerald-400 border border-slate-700/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <FileText className="w-4 h-4" /> <span className="hidden xs:inline md:inline">Rapports</span>
              {rapports.length > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 text-[10px] font-extrabold flex items-center justify-center text-white border-2 border-slate-900">
                  {rapports.length}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Bottom Section: Connection status and Logout */}
        <div className="hidden md:flex flex-col gap-4 w-full border-t border-slate-800/80 pt-6">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-850">
            <span className={`w-2.5 h-2.5 rounded-full ${
              connectionStatus === "connected"
                ? "bg-emerald-500 animate-pulse"
                : connectionStatus === "connecting"
                ? "bg-amber-500 animate-pulse"
                : "bg-red-500"
            }`} />
            <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider">
              {connectionStatus === "connected"
                ? "Server Live"
                : connectionStatus === "connecting"
                ? "Connecting"
                : "Disconnected"}
            </span>
          </div>

          <button
            onClick={handleLogout}
            className="h-10 w-full px-3.5 rounded-xl text-xs font-bold text-slate-400 hover:text-red-400 hover:bg-red-500/5 transition-all flex items-center gap-2"
          >
            <LogOut className="w-4 h-4" /> Logout
          </button>
        </div>

        {/* Mobile logout indicator */}
        <div className="flex md:hidden items-center gap-2">
          <button
            onClick={handleLogout}
            className="p-2.5 rounded-xl bg-slate-900 border border-slate-850 text-slate-400 hover:text-red-400 transition-all"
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
          />
        ) : activeTab === "dashboard" ? (
          <DashboardView
            players={players}
            connectionStatus={connectionStatus}
            onSelectPlayer={(id) => setSelectedPlayerId(id)}
            onTriggerMockEvent={handleTriggerMockEvent}
            serverUrl={`http://${serverConfig.ip}:${serverConfig.port}`}
          />
        ) : activeTab === "alerts" ? (
          <AlertsView
            alerts={alerts}
            onSelectPlayer={(id) => setSelectedPlayerId(id)}
            onClearAlert={handleClearAlert}
          />
        ) : (
          /* Render signed rapports list */
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
                <FileText className="w-5 h-5 text-emerald-400" /> Signed Clinical Medical Rapports
              </h2>
              <p className="text-xs text-slate-400 mt-1">Archived incident reports signed off by team physicians</p>
            </div>
            
            {rapports.length === 0 ? (
              <div className="h-40 flex flex-col items-center justify-center border border-dashed border-slate-800 rounded-xl bg-slate-900/20 text-slate-500">
                <FileText className="w-8 h-8 text-slate-750 mb-2" />
                <p className="text-xs font-semibold">No medical rapports signed or archived yet.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {rapports.map((rap, idx) => (
                  <Card key={idx} className="bg-slate-900/50 border-slate-800 hover:border-slate-700 transition-all p-4 space-y-3 shadow-lg flex flex-col justify-between">
                    <CardContent className="p-0 space-y-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-bold text-slate-100 text-base">{rap.player_name}</h4>
                          <span className="text-[10px] text-slate-500">Player ID: {rap.player_id}</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase bg-red-500/10 text-red-400 border border-red-500/20">
                          {rap.status}
                        </span>
                      </div>
                      
                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">AI Diagnosis</span>
                          <p className="text-[11px] text-slate-300 bg-slate-950/40 p-2 rounded mt-0.5 border border-slate-850 leading-relaxed">{rap.description}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Physician Remarks</span>
                          <p className="text-[11px] text-slate-300 bg-slate-950/40 p-2 rounded mt-0.5 border border-slate-850 leading-relaxed">{rap.comments}</p>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-slate-500 uppercase">Treatment Plan</span>
                          <p className="text-[11px] text-emerald-400 bg-slate-950/40 p-2 rounded mt-0.5 border border-slate-850 leading-relaxed">{rap.treatment_plan}</p>
                        </div>
                      </div>
                    </CardContent>
                    
                    <div className="flex justify-between items-center border-t border-slate-850 pt-2.5 mt-3 text-[10px] text-slate-500 font-semibold">
                      <span>Doctor: <strong className="text-slate-300">Dr. {rap.doctor_name}</strong></span>
                      <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {rap.timestamp}</span>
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
