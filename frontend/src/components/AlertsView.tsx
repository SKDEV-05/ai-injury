"use client";
import React from "react";
import { CheckCircle2, ChevronRight, Trash2 } from "lucide-react";
import { AlertEntry } from "../types";
import { formatTimestampShort, getBadgeClasses, getStatusLabel, getStatusTone } from "../lib/status";

interface AlertsViewProps {
  alerts: AlertEntry[];
  onSelectPlayer: (id: string) => void;
  onClearAlert: (id: string) => void;
}

export default function AlertsView({ alerts, onSelectPlayer, onClearAlert }: AlertsViewProps) {
  return (
    <section aria-labelledby="alerts-heading" className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 pb-4 border-b border-[var(--border-default)]">
        <div>
          <h1 id="alerts-heading" className="text-xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Journal des alertes biomécaniques
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            Incidents signalés pendant les analyses vidéo actives et archivées.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums px-2.5 py-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]">
          {alerts.length} {alerts.length > 1 ? "alertes" : "alerte"}
        </span>
      </div>

      {alerts.length === 0 ? (
        <div className="rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-14 text-center">
          <CheckCircle2 className="w-6 h-6 text-[var(--status-safe)] mx-auto mb-2.5" />
          <p className="text-sm font-medium text-[var(--ink-primary)]">
            Aucune alerte critique en attente
          </p>
          <p className="text-xs text-[var(--ink-muted)] mt-1 max-w-md mx-auto">
            Lancez une analyse depuis l&apos;onglet Analyse vidéo pour surveiller les anomalies biomécaniques en direct.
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
                  <th className="py-2.5 px-4">Risque</th>
                  <th className="py-2.5 px-4">Observation</th>
                  <th className="py-2.5 px-4">Horodatage</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)] text-sm">
                {alerts.map((alert) => {
                  const tone = getStatusTone(alert.status);
                  return (
                    <tr key={alert.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                      <td className="py-3 px-4 font-medium text-[var(--ink-primary)] whitespace-nowrap">
                        {alert.player_name}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${getBadgeClasses(tone)}`}>
                          {getStatusLabel(alert.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums font-medium text-[var(--ink-primary)]">
                        {Math.round(alert.risk_score * 100)}%
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--ink-secondary)] max-w-md">
                        {alert.description}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[var(--ink-muted)] whitespace-nowrap">
                        {formatTimestampShort(alert.timestamp)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectPlayer(alert.player_id)}
                            className="h-8 px-2.5 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-primary)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            Dossier
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onClearAlert(alert.id)}
                            aria-label={`Supprimer l'alerte de ${alert.player_name}`}
                            className="h-8 w-8 rounded-[6px] hover:bg-[var(--status-critical-bg)] text-[var(--ink-muted)] hover:text-[var(--status-critical)] inline-flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
  );
}
