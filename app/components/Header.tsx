import React, { useEffect, useState, useCallback } from "react";
import { Icon } from "@iconify/react";
import { useAuth } from "@/context/AuthContext";
import {
  checkBackendHealth,
  getApiBaseUrl,
  getBackendToken,
  isRunningOnLocalhost,
  setApiBaseUrl,
  setBackendToken,
  subscribeApiConfig,
  type BackendHealthResult,
} from "@/utils/api";
import { saveBackendTunnelUrl } from "@/utils/firestoreSync";

export const Header: React.FC = () => {
  const { firebaseEnabled, user, role, logout } = useAuth();
  const [health, setHealth] = useState<BackendHealthResult>({ online: false });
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
    }, 30000);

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
      if (firebaseEnabled && user?.email && urlInput.trim()) {
        await saveBackendTunnelUrl(urlInput.trim(), user.email);
        setSaveFeedback("URL salvato e sincronizzato su Firestore per tutto il team!");
      } else {
        setSaveFeedback("Impostazioni Motore AI salvate in locale.");
      }
      await runHealthCheck(urlInput);
    } catch (err: any) {
      setSaveFeedback(`Salvato in locale (sync Firestore non riuscito: ${err?.message || "errore"})`);
    } finally {
      setSaving(false);
    }
  };

  const currentUrl = getApiBaseUrl();
  const modeLabel = currentUrl
    ? "Tunnel HTTPS"
    : isRunningOnLocalhost()
    ? "PC Locale"
    : "Non configurato";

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
              <div className="text-[11px] text-gray-500 hidden lg:block">
                Manga Translation • Inpainting • Lettering • Firestore Sync
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 relative">
            {/* Stato Motore AI (PC Locale / Cloudflare Tunnel) */}
            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-2 transition-all cursor-pointer ${
                health.online
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
              }`}
              title="Configura la connessione al tuo PC locale (Cloudflare Tunnel)"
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
              <span>Motore AI: {health.online ? `Online (${modeLabel})` : "Offline"}</span>
              <Icon icon="carbon:settings" className="w-3.5 h-3.5 opacity-70" />
            </button>

            {/* Popover configurazione Tunnel */}
            {panelOpen && (
              <div className="absolute right-0 top-12 w-96 max-w-[92vw] bg-white rounded-2xl shadow-2xl border border-gray-200 p-4 z-50 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Icon icon="carbon:cloud-service-management" className="w-4 h-4 text-indigo-600" />
                    Connessione Motore AI (PC Locale)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPanelOpen(false)}
                    className="text-gray-400 hover:text-gray-600 p-1"
                  >
                    <Icon icon="carbon:close" className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-[11px] text-gray-500 leading-relaxed">
                  Avvia <code className="bg-gray-100 px-1 py-0.5 rounded text-gray-800">Avvia_FastScanAI_Online.bat</code> sul tuo PC e incolla qui l'URL HTTPS generato da Cloudflare Tunnel.
                  {firebaseEnabled && " Verrà sincronizzato automaticamente su Firestore per tutto il team."}
                </p>

                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-gray-700">
                    URL Tunnel Cloudflare (lascia vuoto in locale)
                  </label>
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://esempio-abc.trycloudflare.com"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-gray-700">
                    Token Sicurezza (opzionale, se impostato in .env)
                  </label>
                  <input
                    type="password"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="FASTSCAN_ACCESS_TOKEN"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                </div>

                {!health.online && health.error && (
                  <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Stato: {health.error}
                  </div>
                )}

                {saveFeedback && (
                  <div className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                    {saveFeedback}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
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
                    {saving ? "Salvataggio..." : "Salva & Connetti"}
                  </button>
                </div>
              </div>
            )}

            {/* Profilo utente Google (quando Firebase Auth è attivo) */}
            {firebaseEnabled && user && (
              <div className="flex items-center gap-2 pl-2 border-l border-gray-200">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || user.email || "Utente"}
                    className="w-8 h-8 rounded-full border border-indigo-200"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">
                    {(user.email || "U")[0].toUpperCase()}
                  </div>
                )}
                <div className="hidden md:block leading-tight">
                  <div className="text-xs font-bold text-gray-800 max-w-[120px] truncate">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-[10px] text-indigo-600 font-semibold uppercase">
                    {role || "member"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                  title="Esci dall'account Google"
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
