import React, { useState } from "react";
import { Icon } from "@iconify/react";
import { useAuth } from "@/context/AuthContext";

export const LoginGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    firebaseEnabled,
    user,
    authLoading,
    authError,
    clearAuthError,
    registerWithNickname,
    loginWithNickname,
  } = useAuth();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!firebaseEnabled) {
    return <>{children}</>;
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-lg border border-indigo-100 p-8 flex flex-col items-center gap-3 max-w-sm w-full">
          <Icon icon="carbon:progress-bar-round" className="w-8 h-8 text-indigo-600 animate-spin" />
          <p className="text-sm font-semibold text-gray-700">Caricamento FastScanAI...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setSubmitting(true);
      try {
        if (mode === "register") {
          await registerWithNickname(name, nickname, password, confirmPassword);
        } else {
          await loginWithNickname(nickname, password);
        }
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-2xl border border-indigo-100 p-7 sm:p-8 max-w-md w-full space-y-5">
          {/* Logo */}
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 flex items-center justify-center text-white shadow-lg">
              <Icon icon="carbon:document-sentiment" className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent">
                FastScanAI Studio
              </h1>
              <p className="text-xs text-gray-500 mt-0.5">
                Manga Translation • Inpainting • Lettering
              </p>
            </div>
          </div>

          {/* Switch Accedi / Registrati */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-gray-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                clearAuthError();
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                mode === "login"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              Accedi
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                clearAuthError();
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                mode === "register"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              Registrati
            </button>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <Icon icon="carbon:warning-filled" className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nome</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Es. Michele"
                  autoComplete="name"
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-gray-50 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Nickname</label>
              <input
                type="text"
                required
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Es. michelekun"
                autoComplete="username"
                className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-gray-50 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
              />
              {mode === "register" && (
                <p className="text-[11px] text-gray-400 mt-1">
                  3–24 caratteri (lettere, numeri, _ o -), senza spazi.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Almeno 6 caratteri"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-gray-50 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
              />
            </div>

            {mode === "register" && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Ripeti Password</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Scrivi di nuovo la password"
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 text-sm text-gray-900 bg-gray-50 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              {submitting ? (
                <>
                  <Icon icon="carbon:progress-bar-round" className="w-4 h-4 animate-spin" />
                  {mode === "register" ? "Creazione account..." : "Accesso in corso..."}
                </>
              ) : (
                <>
                  <Icon icon={mode === "register" ? "carbon:user-follow" : "carbon:login"} className="w-4 h-4" />
                  {mode === "register" ? "Crea account ed entra" : "Accedi"}
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
