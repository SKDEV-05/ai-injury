"use client";
import React, { useState, useEffect } from "react";
import { Activity, AlertTriangle, Download, FileText, LogOut } from "lucide-react";
import LoginView from "../components/LoginView";
import DashboardView from "../components/DashboardView";
import PlayerDetailView from "../components/PlayerDetailView";
import AlertsView from "../components/AlertsView";
import InjuryWebSocketClient from "../services/websocket";
import { Player, AlertEntry, ServerConfig } from "../types";
import { getBadgeClasses, getStatusLabel, getStatusTone } from "../lib/status";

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

interface SignedRapport {
  player_id: string;
  player_name: string;
  doctor_name: string;
  status: string;
  description: string;
  treatment_plan: string;
  comments: string;
  timestamp: string;
  pdf_url?: string;
}

export default function Home() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [serverConfig, setServerConfig] = useState<ServerConfig>({ ip: "127.0.0.1", port: "8050" });
  const [connectionStatus, setConnectionStatus] = useState<"disconnected" | "connecting" | "connected">("disconnected");

  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [alerts, setAlerts] = useState<AlertEntry[]>([]);
  const [rapports, setRapports] = useState<SignedRapport[]>([]);
  const [kaggleData, setKaggleData] = useState<KagglePlayer[]>([]);

  const [activeTab, setActiveTab] = useState<"dashboard" | "alerts" | "rapports">("dashboard");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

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

  const handleLogin = (config: ServerConfig & { email: string }) => {
    setServerConfig({ ip: config.ip, port: config.port });
    setIsLoggedIn(true);
    fetchKaggleData(config.ip, config.port);

    const wsUrl = `ws://${config.ip}:${config.port}/live`;
    InjuryWebSocketClient.connect(
      wsUrl,
      (message) => {
        if (message.type === "SNAPSHOT") {
          const playersDict: Record<string, Player> = {};
          ((message.players as Player[]) || []).forEach((p: Player) => {
            playersDict[p.id] = p;
          });
          setPlayers(playersDict);
          setAlerts((message.alerts as AlertEntry[]) || []);
          setRapports((message.rapports as SignedRapport[]) || []);
        } else if (message.type === "PLAYER_UPDATE" && message.player_id && message.data) {
          const pid = message.player_id;
          const pdata = message.data as Player;
          setPlayers((prev) => ({
            ...prev,
            [pid]: pdata,
          }));
        } else if (message.type === "INJURY_ALERT" && message.alert) {
          setAlerts((prev) => [message.alert as AlertEntry, ...prev]);
        } else if (message.type === "RAPPORT_SIGNED" && message.rapport) {
          setRapports((prev) => [message.rapport as SignedRapport, ...prev]);
        }
      },
      (status) => {
        setConnectionStatus(status);
      }
    );
  };

  const handleLogout = () => {
    InjuryWebSocketClient.disconnect();
    setIsLoggedIn(false);
    setPlayers({});
    setAlerts([]);
    setRapports([]);
    setSelectedPlayerId(null);
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [activeTab, selectedPlayerId]);

  useEffect(() => {
    return () => {
      InjuryWebSocketClient.disconnect();
    };
  }, []);

  const handleTriggerMockEvent = async (
    playerId: string,
    riskScore: number,
    status: string,
    eventType: string,
    description: string
  ) => {
    try {
      await fetch(`http://${serverConfig.ip}:${serverConfig.port}/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player_id: playerId,
          risk_score: riskScore,
          status,
          event_type: eventType,
          description,
        }),
      });
    } catch (err) {
      console.error("Failed to trigger event:", err);
    }
  };

  const handleClearAlert = (alertId: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId));
  };

  const handleDownloadPDF = async (pdfUrl: string) => {
    if (!pdfUrl) return;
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
    } catch {
      window.open(downloadUrl, "_blank");
    }
  };

  if (!isLoggedIn) {
    return <LoginView onLogin={handleLogin} />;
  }

  const serverUrl = `http://${serverConfig.ip}:${serverConfig.port}`;
  const connText =
    connectionStatus === "connected"
      ? "Serveur connecté"
      : connectionStatus === "connecting"
      ? "Connexion..."
      : "Hors ligne";
  const connDot =
    connectionStatus === "connected"
      ? "bg-[var(--status-safe)]"
      : connectionStatus === "connecting"
      ? "bg-[var(--status-observe)]"
      : "bg-[var(--status-critical)]";

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Top Clinical Navigation Bar */}
      <header className="sticky top-0 z-40 bg-[var(--bg-surface)] border-b border-[var(--border-default)]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              setSelectedPlayerId(null);
              setActiveTab("dashboard");
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
          >
            <img
              src="/dr_safety_logo.png"
              alt="Logo Athlete Shield"
              className="w-7 h-7 object-contain"
            />
            <span className="text-sm font-semibold tracking-tight text-[var(--ink-primary)]">
              Athlete Shield
            </span>
          </button>

          {/* Desktop Navigation Tabs (lg+ to prevent 768px tablet header overflow) */}
          <nav aria-label="Navigation principale" className="hidden lg:flex items-center h-full gap-1">
            <button
              type="button"
              onClick={() => {
                setSelectedPlayerId(null);
                setActiveTab("dashboard");
              }}
              aria-current={activeTab === "dashboard" && !selectedPlayerId ? "page" : undefined}
              className={`h-full px-3.5 text-sm font-medium whitespace-nowrap inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
                activeTab === "dashboard" && !selectedPlayerId
                  ? "border-[var(--accent-data)] text-[var(--accent-data)]"
                  : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Activity className="w-4 h-4" />
              Analyse vidéo
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedPlayerId(null);
                setActiveTab("alerts");
              }}
              aria-current={activeTab === "alerts" && !selectedPlayerId ? "page" : undefined}
              className={`h-full px-3.5 text-sm font-medium whitespace-nowrap inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
                activeTab === "alerts" && !selectedPlayerId
                  ? "border-[var(--accent-data)] text-[var(--accent-data)]"
                  : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              Alertes
              {alerts.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-full bg-[var(--status-critical-bg)] text-[var(--status-critical)] border border-[var(--status-critical-border)]">
                  {alerts.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedPlayerId(null);
                setActiveTab("rapports");
              }}
              aria-current={activeTab === "rapports" && !selectedPlayerId ? "page" : undefined}
              className={`h-full px-3.5 text-sm font-medium whitespace-nowrap inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer ${
                activeTab === "rapports" && !selectedPlayerId
                  ? "border-[var(--accent-data)] text-[var(--accent-data)]"
                  : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <FileText className="w-4 h-4" />
              Rapports PDF
              {rapports.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                  {rapports.length}
                </span>
              )}
            </button>
          </nav>

          {/* Right Status + Sign Out */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="inline-flex items-center gap-2 text-xs text-[var(--ink-secondary)] whitespace-nowrap">
              <span className={`w-2 h-2 rounded-full ${connDot}`} aria-hidden="true" />
              <span className="hidden sm:inline">{connText}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Déconnexion"
              className="h-9 px-3 rounded-[6px] border border-[var(--border-default)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          </div>
        </div>

        {/* Tablet & Mobile Secondary Tab Bar (< lg) */}
        <nav
          aria-label="Navigation mobile et tablette"
          className="flex lg:hidden border-t border-[var(--border-default)] px-2 bg-[var(--bg-surface)]"
        >
          {[
            { id: "dashboard" as const, label: "Analyse vidéo", count: 0 },
            { id: "alerts" as const, label: "Alertes", count: alerts.length },
            { id: "rapports" as const, label: "Rapports", count: rapports.length },
          ].map((item) => {
            const active = activeTab === item.id && !selectedPlayerId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedPlayerId(null);
                  setActiveTab(item.id);
                }}
                className={`flex-1 py-2.5 text-xs font-medium border-b-2 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  active
                    ? "border-[var(--accent-data)] text-[var(--accent-data)]"
                    : "border-transparent text-[var(--ink-muted)]"
                }`}
              >
                {item.label}
                {item.count > 0 && (
                  <span className="font-mono text-[10px] tabular-nums px-1.5 rounded-full bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {selectedPlayerId && players[selectedPlayerId] ? (
          <PlayerDetailView
            player={players[selectedPlayerId]}
            onBack={() => setSelectedPlayerId(null)}
            serverUrl={serverUrl}
            kaggleData={kaggleData}
          />
        ) : activeTab === "dashboard" ? (
          <DashboardView
            players={players}
            connectionStatus={connectionStatus}
            onSelectPlayer={(id) => setSelectedPlayerId(id)}
            onTriggerMockEvent={handleTriggerMockEvent}
            serverUrl={serverUrl}
            kaggleData={kaggleData}
          />
        ) : activeTab === "alerts" ? (
          <AlertsView
            alerts={alerts}
            onSelectPlayer={(id) => setSelectedPlayerId(id)}
            onClearAlert={handleClearAlert}
          />
        ) : (
          /* Medical Reports Clinical Archive Table */
          <section aria-labelledby="reports-heading" className="space-y-6">
            <div className="flex flex-wrap items-baseline justify-between gap-4 pb-4 border-b border-[var(--border-default)]">
              <div>
                <h1 id="reports-heading" className="text-xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                  Archives des rapports médicaux
                </h1>
                <p className="text-sm text-[var(--ink-secondary)] mt-1">
                  Bilans biomécaniques générés automatiquement et comptes-rendus signés par le staff médical.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums px-2.5 py-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]">
                {rapports.length} {rapports.length > 1 ? "rapports" : "rapport"}
              </span>
            </div>

            {rapports.length === 0 ? (
              <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-14 text-center">
                <FileText className="w-6 h-6 text-[var(--ink-muted)] mx-auto mb-2.5" />
                <p className="text-sm font-medium text-[var(--ink-primary)]">
                  Aucun rapport médical archivé
                </p>
                <p className="text-xs text-[var(--ink-muted)] mt-1 max-w-md mx-auto">
                  Un rapport PDF est généré automatiquement à la fin d&apos;une analyse ou lors de la signature d&apos;un dossier clinique.
                </p>
              </div>
            ) : (
              <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs font-medium text-[var(--ink-secondary)]">
                        <th className="py-2.5 px-4">Athlète</th>
                        <th className="py-2.5 px-4">Verdict</th>
                        <th className="py-2.5 px-4">Synthèse clinique</th>
                        <th className="py-2.5 px-4">Médecin</th>
                        <th className="py-2.5 px-4">Heure</th>
                        <th className="py-2.5 px-4 text-right">Document</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)] text-sm">
                      {rapports.map((rap, idx) => {
                        const tone = getStatusTone(rap.status);
                        return (
                          <tr key={idx} className="hover:bg-[var(--bg-hover)] transition-colors align-top">
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="font-medium text-[var(--ink-primary)]">{rap.player_name}</div>
                              <div className="text-xs font-mono text-[var(--ink-muted)]">{rap.player_id}</div>
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${getBadgeClasses(tone)}`}>
                                {getStatusLabel(rap.status)}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 max-w-md">
                              <p className="text-xs text-[var(--ink-primary)] leading-relaxed whitespace-pre-line">{rap.description}</p>
                              {rap.comments && (
                                <p className="text-xs text-[var(--ink-muted)] mt-1 whitespace-pre-line">{rap.comments}</p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-xs text-[var(--ink-secondary)] whitespace-nowrap">
                              Dr. {rap.doctor_name.replace(/^Dr\.?\s*/i, "")}
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                              {rap.timestamp}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              {rap.pdf_url ? (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadPDF(rap.pdf_url!)}
                                  className="h-8 px-3 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  PDF
                                </button>
                              ) : (
                                <span className="text-xs text-[var(--ink-muted)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
