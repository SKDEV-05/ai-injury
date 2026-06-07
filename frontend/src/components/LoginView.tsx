"use client";
import React, { useState } from "react";
import { Server, Mail, Lock } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ServerConfig } from "../types";

interface LoginViewProps {
  onLogin: (config: ServerConfig & { email: string }) => void;
}

export default function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState("medical@safety.com");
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
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-4 relative overflow-hidden select-none">
      {/* Decorative Light Medical Glows */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-sky-200/40 rounded-full blur-3xl pointer-events-none animate-float" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-teal-200/40 rounded-full blur-3xl pointer-events-none animate-float" style={{ animationDelay: "2s" }} />

      <Card className="w-full max-w-md bg-white border border-slate-200 relative z-10 shadow-xl rounded-2xl overflow-hidden">
        {/* Subtle upper accent gradient bar */}
        <div className="h-1.5 bg-gradient-to-r from-sky-500 to-teal-500" />
        
        <CardHeader className="text-center pb-2 pt-6">
          <div className="mx-auto w-16 h-16 bg-sky-50 rounded-2xl flex items-center justify-center mb-4 shadow-sm border border-sky-100">
            <img 
              src="/dr_safety_logo.png" 
              alt="Dr. Safety Logo" 
              className="w-12 h-12 object-contain"
            />
          </div>
          <CardTitle className="text-2xl font-extrabold tracking-tight text-slate-900">
            SAFETY
          </CardTitle>
          <CardDescription className="text-slate-500 font-medium">
            Biométrie sportive & Détection des risques de blessure
          </CardDescription>
        </CardHeader>
        
        <CardContent className="pb-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" /> Adresse e-mail
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-all"
                placeholder="medical@safety.com"
              />
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-400" /> Mot de passe
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-all"
                placeholder="••••••••"
              />
            </div>

            {/* Server Settings */}
            <div className="border-t border-slate-100 pt-4 space-y-3">
              <h4 className="text-xs font-bold text-slate-400 tracking-wider uppercase flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-slate-400" /> Paramètres de connexion
              </h4>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1">
                  <label className="text-[10px] font-bold text-slate-500">IP du serveur</label>
                  <input
                    type="text"
                    required
                    value={serverIp}
                    onChange={(e) => setServerIp(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-slate-800 text-xs focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-all"
                    placeholder="localhost"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-500">Port</label>
                  <input
                    type="text"
                    required
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg text-slate-800 text-xs focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-all"
                    placeholder="8050"
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-gradient-to-r from-sky-600 to-teal-500 hover:from-sky-500 hover:to-teal-400 text-white font-semibold rounded-lg shadow-md hover:shadow-lg transition-all duration-300 mt-4 cursor-pointer"
            >
              {isLoading ? "Connexion au flux en direct..." : "Accéder au portail médical"}
            </Button>
          </form>
          <div className="text-center mt-4 text-[10px] text-slate-400 font-medium">
            Astuce : Assurez-vous que le serveur uvicorn fonctionne sur l'hôte et le port spécifiés.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
