import React, { useEffect, useState, useCallback } from "react";
import { Icon } from "@iconify/react";
import { useAuth } from "@/context/AuthContext";
import {
  checkBackendHealth,
  subscribeApiConfig,
  type BackendHealthResult,
} from "@/utils/api";

export const Header: React.FC = () => {
  const { firebaseEnabled, user, profile, userLabel, logout } = useAuth();
  const [health, setHealth] = useState<BackendHealthResult>({ online: true, mode: "cloud" });
  const [checking, setChecking] = useState(false);

  const runHealthCheck = useCallback(async () => {
    setChecking(true);
    const res = await checkBackendHealth();
    setHealth(res);
    setChecking(false);
  }, []);

  useEffect(() => {
    runHealthCheck();

    const unsub = subscribeApiConfig(() => {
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

          <div className="flex items-center gap-2.5">
            {/* Stato Cloud AI (solo indicatore, non cliccabile) */}
            <div
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-2 select-none ${
                health.online
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-red-50 text-red-700 border-red-200"
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  checking
                    ? "bg-emerald-400 animate-pulse"
                    : health.online
                    ? "bg-emerald-500"
                    : "bg-red-500"
                }`}
              />
              <span>{health.online ? "Cloud AI • Online" : "Cloud AI • Offline"}</span>
            </div>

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
