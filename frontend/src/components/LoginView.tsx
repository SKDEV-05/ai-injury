"use client";
import React, { useState } from "react";
import { ArrowRight } from "lucide-react";
import { ServerConfig } from "../types";

interface LoginViewProps {
  onLogin: (config: ServerConfig & { email: string }) => void;
}

export default function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState("dr.safety@athleteshield.ma");
  const [password, setPassword] = useState("••••••••••••");
  const [ip, setIp] = useState("127.0.0.1");
  const [port, setPort] = useState("8050");
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanIp = ip.trim();
    const cleanPort = port.trim();
    if (!cleanIp || !cleanPort) {
      setError("Veuillez renseigner l'adresse IP et le port du serveur FastAPI.");
      return;
    }
    setError("");
    onLogin({ ip: cleanIp, port: cleanPort, email: email.trim() });
  };

  return (
    <main className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--bg-canvas)]">
      {/* Left: Quiet editorial context panel */}
      <section className="lg:col-span-5 bg-[var(--bg-subtle)] border-b lg:border-b-0 lg:border-r border-[var(--border-default)] p-8 sm:p-12 lg:p-14 flex flex-col justify-between gap-10">
        <div>
          <div className="flex items-center gap-3 mb-10">
            <img
              src="/dr_safety_logo.png"
              alt="Logo Athlete Shield Dr. Safety"
              className="w-9 h-9 object-contain"
            />
            <div>
              <div className="text-sm font-semibold tracking-tight text-[var(--ink-primary)]">
                Athlete Shield
              </div>
              <div className="text-xs text-[var(--ink-muted)]">Dr. Safety</div>
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[var(--ink-primary)] leading-tight max-w-md">
            Surveillance biomécanique et suivi médical de terrain
          </h1>

          <p className="mt-4 text-sm leading-relaxed text-[var(--ink-secondary)] max-w-md">
            Connectez le poste de contrôle au serveur d&apos;analyse vidéo pour inspecter la cinématique articulaire, suivre plusieurs athlètes simultanément et archiver vos bilans cliniques en PDF.
          </p>
        </div>

        <dl className="border-t border-[var(--border-default)] pt-6 space-y-3 text-xs">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-[var(--ink-muted)]">Détection &amp; suivi</dt>
            <dd className="font-medium text-[var(--ink-primary)] text-right">
              Multi-pose + suivi persistant
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-[var(--ink-muted)]">Traitement vidéo</dt>
            <dd className="font-medium text-[var(--ink-primary)] text-right">
              Normalisation &amp; métadonnées FFmpeg
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-[var(--ink-muted)]">Archivage clinique</dt>
            <dd className="font-medium text-[var(--ink-primary)] text-right">
              Rapports signés exportables en PDF
            </dd>
          </div>
        </dl>
      </section>

      {/* Right: Clean daylight connection form */}
      <section className="lg:col-span-7 bg-[var(--bg-surface)] p-8 sm:p-12 lg:p-16 flex items-center justify-center">
        <div className="w-full max-w-md">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Connexion au poste médical
          </h2>
          <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
            Vérifiez l&apos;adresse du serveur d&apos;analyse local ou réseau avant d&apos;ouvrir la session.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
            <div>
              <label
                htmlFor="staff-email"
                className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
              >
                Identifiant du staff médical
              </label>
              <input
                id="staff-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-data)] transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="staff-password"
                className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
              >
                Mot de passe
              </label>
              <input
                id="staff-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-sm text-[var(--ink-primary)] focus:border-[var(--accent-data)] transition-colors"
              />
            </div>

            <div className="pt-2 border-t border-[var(--border-default)]">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label
                    htmlFor="server-ip"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    Adresse du serveur IA
                  </label>
                  <input
                    id="server-ip"
                    type="text"
                    value={ip}
                    onChange={(e) => setIp(e.target.value)}
                    placeholder="127.0.0.1"
                    className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-sm font-mono tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-data)] transition-colors"
                  />
                </div>
                <div>
                  <label
                    htmlFor="server-port"
                    className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5"
                  >
                    Port
                  </label>
                  <input
                    id="server-port"
                    type="text"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    placeholder="8050"
                    className="w-full h-10 px-3 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-sm font-mono tabular-nums text-[var(--ink-primary)] focus:border-[var(--accent-data)] transition-colors"
                  />
                </div>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="text-xs text-[var(--status-critical)] bg-[var(--status-critical-bg)] border border-[var(--status-critical-border)] rounded-[6px] px-3 py-2"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              className="w-full h-11 px-4 rounded-[6px] bg-[var(--accent-data)] hover:bg-[var(--accent-data-hover)] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              Ouvrir le poste médical
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
