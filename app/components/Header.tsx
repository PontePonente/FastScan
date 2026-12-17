import React, { useEffect, useState, useCallback } from "react";
import { Icon } from "@iconify/react";
import { useAuth } from "@/context/AuthContext";
import {
  checkBackendHealth,
  getApiBaseUrl,
  getBackendToken,
  isCloudStandaloneMode,
  setApiBaseUrl,
  setBackendToken,
  subscribeApiConfig,
  type BackendHealthResult,
} from "@/utils/api";
import { saveBackendTunnelUrl } from "@/utils/firestoreSync";

export const Header: React.FC = () => {
  const { firebaseEnabled, user, profile, userLabel, logout } = useAuth();
  const [health, setHealth] = useState<BackendHealthResult>({ online: true, mode: "cloud" });
  const [checking, setChecking] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const runHealthCheck = useCallback(async (customUrl?: string) => {
    setChecking(true);
    const res = await checkBackendHealth(customUrl);
    setHealth(res);
    setChecking(false);
  }, []);

  useEffect(() => {
    setUrlInput(getApiBaseUrl());
    setTokenInput(getBackendToken());
    runHealthCheck();

    const unsub = subscribeApiConfig(() => {
      setUrlInput(getApiBaseUrl());
      setTokenInput(getBackendToken());
      runHealthCheck();
    });

    const interval = setInterval(() => {
      runHealthCheck();
    }, 60000);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [runHealthCheck]);

  const handleSaveBackend = async () => {
    setSaving(true);
    setSaveFeedback(null);
    try {
      setApiBaseUrl(urlInput);
      setBackendToken(tokenInput);
      if (firebaseEnabled && user) {
        await saveBackendTunnelUrl(urlInput.trim(), userLabel);
        setSaveFeedback(
          urlInput.trim()
            ? "Tunnel salvato e sincronizzato su Firestore!"
            : "Modalità 100% Cloud (Gemini AI) attiva!"
        );
      } else {
        setSaveFeedback("Impostazioni Motore AI aggiornate.");
      }
      await runHealthCheck(urlInput);
    } catch (err: any) {
      setSaveFeedback(`Salvato in locale (${err?.message || "sync non riuscito"})`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetToCloud = async () => {
    setUrlInput("");
    setTokenInput("");
    setApiBaseUrl("");
    setBackendToken("");
    if (firebaseEnabled && user) {
      try {
        await saveBackendTunnelUrl("", userLabel);
      } catch {}
    }
    setSaveFeedback("Modalità 100% Cloud (Vercel + Gemini AI) attiva!");
    await runHealthCheck("");
  };

  const modeLabel =
    health.mode === "cloud" || isCloudStandaloneMode()
      ? "Cloud AI (Gemini)"
      : health.mode === "tunnel"
      ? "Tunnel PC"
      : "PC Locale";

  return (
    <header className="bg-white border-b border-gray-200 sticky top-0 z-50 shadow-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 justify-between items-center gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-blue-500 flex items-center justify-center text-white shadow-md shrink-0">
              <Icon icon="carbon:document-sentiment" className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-black bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent">
                  FastScanAI
                </span>
                <span className="hidden md:inline-block text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Studio Cloud
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 relative">
            {/* Stato Motore AI */}
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-2 transition-all cursor-pointer ${
                health.online
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
              }`}
              title="Impostazioni Motore AI"
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  checking
                    ? "bg-blue-500 animate-pulse"
                    : health.online
                    ? "bg-emerald-500"
                    : "bg-red-500 animate-pulse"
                }`}
              />
              <span>{health.online ? `${modeLabel} • Online` : "Motore AI: Offline"}</span>
              <Icon icon="carbon:settings" className="w-3.5 h-3.5 opacity-70" />
            </button>

            {/* Popover impostazioni motore */}
            {panelOpen && (
              <div className="absolute right-0 top-12 w-96 max-w-[92vw] bg-white rounded-2xl shadow-2xl border border-gray-200 p-4 z-50 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Icon icon="carbon:cloud-service-management" className="w-4 h-4 text-indigo-600" />
                    Motore AI
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPanelOpen(false)}
                    className="text-gray-400 hover:text-gray-600 p-1"
                  >
                    <Icon icon="carbon:close" className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 leading-relaxed">
                  <strong>Modalità Cloud attiva di default:</strong> funziona 100% online con Gemini Vision + Gemini Image + Canvas senza avviare nulla sul PC.
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-gray-700">
                    (Opzionale) URL Tunnel PC Locale — lascia vuoto per usare Cloud AI
                  </label>
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Lascia vuoto per 100% Cloud AI"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>

                {urlInput.trim() && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-gray-700">
                      Token Sicurezza PC Locale (opzionale)
                    </label>
                    <input
                      type="password"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="FASTSCAN_ACCESS_TOKEN"
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                    />
                  </div>
                )}

                {saveFeedback && (
                  <div className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                    {saveFeedback}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  {urlInput.trim() ? (
                    <button
                      type="button"
                      onClick={handleResetToCloud}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200"
                    >
                      Torna a Cloud AI
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runHealthCheck(urlInput)}
                      disabled={checking}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700"
                    >
                      {checking ? "Test..." : "Testa"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveBackend}
                      disabled={saving}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-50"
                    >
                      {saving ? "Salvataggio..." : "Salva"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Profilo utente registrato (Nome + @nickname) */}
            {firebaseEnabled && user && (
              <div className="flex items-center gap-2 pl-2 border-l border-gray-200">
                <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center uppercase">
                  {(profile?.name || userLabel || "U")[0]}
                </div>
                <div className="hidden md:block leading-tight">
                  <div className="text-xs font-bold text-gray-800 max-w-[130px] truncate">
                    {profile?.name || user.displayName || userLabel}
                  </div>
                  <div className="text-[10px] text-indigo-600 font-semibold max-w-[130px] truncate">
                    @{profile?.nickname || userLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                  title="Esci dall'account"
                >
                  <Icon icon="carbon:logout" className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
