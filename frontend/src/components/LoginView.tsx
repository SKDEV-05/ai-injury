"use client";
import React, { useState } from "react";
import { Shield, Server, Mail, Lock, ArrowRight, Activity, Cpu, Film } from "lucide-react";
import { ServerConfig } from "../types";

interface LoginViewProps {
  onLogin: (config: ServerConfig & { email: string }) => void;
}

export default function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState("dr.safety@athleteshield.ma");
  const [password, setPassword] = useState("••••••••••••");
  const [ip, setIp] = useState("127.0.0.1");
  const [port, setPort] = useState("8050");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLogin({ ip: ip.trim() || "127.0.0.1", port: port.trim() || "8050", email });
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-slate-800/80 bg-[#0b1222]/90 backdrop-blur-xl shadow-2xl shadow-sky-950/30">
        {/* Left Hero Panel */}
        <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-between bg-gradient-to-br from-sky-950/60 via-[#0b1326] to-teal-950/40 border-b lg:border-b-0 lg:border-r border-slate-800/80">
          <div>
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-sky-500/10 border border-sky-500/25 text-sky-300 text-xs font-semibold tracking-wider uppercase mb-6">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Engine v3.0 • Multi-Pose + FFmpeg
            </div>

            <div className="flex items-center gap-3.5 mb-5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-teal-400 flex items-center justify-center shadow-lg shadow-sky-500/25">
                <Shield className="w-6 h-6 text-slate-950 stroke-[2.4]" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">ATHLETE SHIELD</h1>
                <p className="text-xs font-medium text-sky-400 tracking-wide uppercase">Dr. Safety • Biomechanical AI</p>
              </div>
            </div>

            <p className="text-slate-300 text-sm leading-relaxed mb-8">
              Plateforme de surveillance biomécanique et d&apos;identification multi-joueurs. Extraction complète des métadonnées vidéo via FFmpeg, suivi persistant par identifiant et évaluation des risques fondée sur des preuves visuelles.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl p-3.5 bg-slate-900/70 border border-slate-800/90">
              <Cpu className="w-4 h-4 text-sky-400 mb-2" />
              <div className="text-sm font-bold text-white tabular-nums">26.7 FPS</div>
              <div className="text-[11px] text-slate-400">Pipeline v3.0</div>
            </div>
            <div className="rounded-xl p-3.5 bg-slate-900/70 border border-slate-800/90">
              <Activity className="w-4 h-4 text-emerald-400 mb-2" />
              <div className="text-sm font-bold text-white tabular-nums">97.6%</div>
              <div className="text-[11px] text-slate-400">Couverture Pose</div>
            </div>
            <div className="rounded-xl p-3.5 bg-slate-900/70 border border-slate-800/90">
              <Film className="w-4 h-4 text-teal-400 mb-2" />
              <div className="text-sm font-bold text-white">FFmpeg</div>
              <div className="text-[11px] text-slate-400">Inspecteur Vidéo</div>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-center">
          <div className="mb-7">
            <h2 className="text-xl font-bold text-white mb-1">Connexion Command Center</h2>
            <p className="text-sm text-slate-400">Connectez-vous au serveur d&apos;analyse biomécanique FastAPI.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Email Médical / Staff</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Mot de passe</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-sm text-white focus:outline-none focus:border-sky-500 transition-colors"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Serveur IA (IP / Host)</label>
                <div className="relative">
                  <Server className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={ip}
                    onChange={(e) => setIp(e.target.value)}
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Port</label>
                <input
                  type="text"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-400 hover:to-teal-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 transition-all cursor-pointer"
            >
              Ouvrir la Console d&apos;Analyse
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
