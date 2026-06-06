"use client";
import React from "react";
import { AlertCircle, Trash2, ShieldAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertEntry } from "../types";

interface AlertsViewProps {
  alerts: AlertEntry[];
  onSelectPlayer: (id: string) => void;
  onClearAlert: (id: string) => void;
}

export default function AlertsView({ alerts, onSelectPlayer, onClearAlert }: AlertsViewProps) {
  const getStatusColor = (status: string) => {
    switch (status) {
      case "OUT (INJURED)":
      case "CRITICAL":
        return "text-red-500 border-red-500/30 bg-red-500/10";
      case "RED":
        return "text-rose-400 border-rose-400/30 bg-rose-400/10";
      default:
        return "text-amber-500 border-amber-500/30 bg-amber-500/10";
    }
  };

  return (
    <div className="space-y-6 select-none">
      <div className="flex items-center justify-between pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            Active Warning Logs
          </h2>
          <p className="text-xs text-slate-400">Review and acknowledge flagged incident biometrics</p>
        </div>
        <div className="px-3 py-1 bg-red-500/10 border border-red-500/20 text-red-400 rounded-full text-xs font-bold">
          {alerts.length} Pending
        </div>
      </div>

      {alerts.length === 0 ? (
        <Card className="bg-slate-900/40 border-slate-800 border-dashed py-12 text-center text-slate-500">
          <CardContent className="flex flex-col items-center justify-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-slate-950 flex items-center justify-center border border-slate-850">
              <AlertCircle className="w-5 h-5 text-slate-600" />
            </div>
            <p className="text-xs font-semibold">No critical warnings logged</p>
            <p className="text-[10px] text-slate-600">All biomechanical indicators normal</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => (
            <Card
              key={alert.id}
              className={`bg-slate-900/50 border-slate-800 transition-all hover:bg-slate-900/70 border-l-4 ${
                alert.status === "OUT (INJURED)" || alert.status === "CRITICAL"
                  ? "border-l-red-500"
                  : "border-l-rose-500"
              }`}
            >
              <CardContent className="p-4 flex items-center justify-between gap-4">
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-500">{alert.timestamp}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getStatusColor(alert.status)}`}>
                      {alert.status}
                    </span>
                  </div>
                  <h4 className="font-bold text-slate-200 text-sm">
                    {alert.player_name} (Risk Rating: {Math.round(alert.risk_score * 100)}%)
                  </h4>
                  <p className="text-xs text-slate-400 flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-red-500/80 shrink-0" />
                    {alert.description}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onSelectPlayer(alert.player_id)}
                    className="border-slate-850 bg-slate-950/40 hover:bg-slate-800 text-xs text-sky-400 font-semibold"
                  >
                    Details
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onClearAlert(alert.id)}
                    className="h-8 px-2 hover:bg-red-500/10 text-slate-500 hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
