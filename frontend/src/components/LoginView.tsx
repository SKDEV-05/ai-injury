"use client";
import React, { useState } from "react";
import { Shield, Server, Mail, Lock } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ServerConfig } from "../types";

interface LoginViewProps {
  onLogin: (config: ServerConfig & { email: string }) => void;
}

export default function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState("medical@athleteshield.com");
  const [password, setPassword] = useState("password123");
  const [serverIp, setServerIp] = useState("127.0.0.1");
  const [port, setPort] = useState("8050");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverIp || !port) return;
    setIsLoading(true);
    setTimeout(() => {
      onLogin({ email, ip: serverIp, port });
      setIsLoading(false);
    }, 800);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4 relative overflow-hidden select-none">
      {/* Decorative Glows */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-rose-500/10 rounded-full blur-3xl pointer-events-none" />

      <Card className="w-full max-w-md bg-slate-900/60 backdrop-blur-md border-slate-800 relative z-10 shadow-2xl">
        <CardHeader className="text-center pb-2">
          <div className="mx-auto w-12 h-12 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-center mb-4 shadow-lg shadow-emerald-500/5">
            <Shield className="w-6 h-6 text-emerald-400" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight text-slate-100">
            SAFETY
          </CardTitle>
          <CardDescription className="text-slate-400">
            Biométrie sportive & Détection des risques de blessure
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" /> Adresse e-mail
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 text-sm focus:outline-none focus:border-teal-500 transition-colors"
                placeholder="medical@athleteshield.com"
              />
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> Mot de passe
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 text-sm focus:outline-none focus:border-teal-500 transition-colors"
                placeholder="••••••••"
              />
            </div>

            {/* Server Settings */}
            <div className="border-t border-slate-800 pt-4 space-y-3">
              <h4 className="text-xs font-bold text-slate-500 tracking-wider uppercase flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" /> Paramètres de connexion
              </h4>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1">
                  <label className="text-[10px] font-semibold text-slate-400">IP du serveur</label>
                  <input
                    type="text"
                    required
                    value={serverIp}
                    onChange={(e) => setServerIp(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-teal-500 transition-colors"
                    placeholder="localhost"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-slate-400">Port</label>
                  <input
                    type="text"
                    required
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full h-9 px-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 text-xs focus:outline-none focus:border-teal-500 transition-colors"
                    placeholder="8050"
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-semibold rounded-lg shadow-lg shadow-emerald-500/10 mt-6 transition-all duration-300"
            >
              {isLoading ? "Connexion au flux en direct..." : "Accéder au portail médical"}
            </Button>
          </form>
          <div className="text-center mt-4 text-[10px] text-slate-500">
            Astuce : Assurez-vous que le serveur uvicorn fonctionne sur l'hôte et le port spécifiés.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
