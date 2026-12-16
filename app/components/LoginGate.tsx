import React from "react";
import { Icon } from "@iconify/react";
import { useAuth } from "@/context/AuthContext";

export const LoginGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseEnabled, user, isAuthorized, authLoading, authError, signInWithGoogle, logout } = useAuth();

  if (!firebaseEnabled) {
    return <>{children}</>;
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg border border-indigo-100 p-8 flex flex-col items-center gap-3 max-w-sm w-full">
          <Icon icon="carbon:progress-bar-round" className="w-8 h-8 text-indigo-600 animate-spin" />
          <p className="text-sm font-semibold text-gray-700">Verifica accesso FastScanAI...</p>
        </div>
      </div>
    );
  }

  if (!user || !isAuthorized) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-2xl border border-indigo-100 p-8 max-w-md w-full space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 flex items-center justify-center text-white shadow-lg">
              <Icon icon="carbon:document-sentiment" className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent">
                FastScanAI Studio
              </h1>
              <p className="text-xs text-gray-500 mt-1">
                Accesso riservato al team editoriale • Sincronizzato con Firestore
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
              <p className="font-bold mb-1 flex items-center gap-1.5">
                <Icon icon="carbon:warning-filled" className="w-4 h-4 shrink-0" />
                Accesso non autorizzato
              </p>
              <p>{authError}</p>
            </div>
          )}

          {!user ? (
            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2.5 cursor-pointer"
            >
              <Icon icon="logos:google-icon" className="w-5 h-5 bg-white rounded-full p-0.5" />
              Accedi con Google
            </button>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-600 text-center">
                Connesso come <span className="font-bold text-gray-900">{user.email}</span>
              </div>
              <button
                type="button"
                onClick={logout}
                className="w-full py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Icon icon="carbon:logout" className="w-4 h-4" />
                Cambia account Google
              </button>
            </div>
          )}

          <p className="text-[11px] text-center text-gray-400">
            Il calcolo AI gira in sicurezza sul tuo PC locale tramite Cloudflare Tunnel HTTPS.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
