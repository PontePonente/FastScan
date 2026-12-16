import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import {
  getAllowedEmailsFromEnv,
  getFirebaseAuth,
  googleProvider,
  isFirebaseConfigured,
} from "@/utils/firebase";
import { checkFirestoreMembership, subscribeBackendTunnelUrl } from "@/utils/firestoreSync";
import { setApiBaseUrl } from "@/utils/api";

interface AuthContextValue {
  firebaseEnabled: boolean;
  user: User | null;
  role: "admin" | "member" | null;
  isAuthorized: boolean;
  authLoading: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseEnabled: false,
  user: null,
  role: null,
  isAuthorized: true,
  authLoading: false,
  authError: null,
  signInWithGoogle: async () => {},
  logout: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<"admin" | "member" | null>(null);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(!isFirebaseConfigured);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setIsAuthorized(true);
      setAuthLoading(false);
      return;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setAuthLoading(false);
      return;
    }

    let unsubTunnel: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubTunnel) {
        unsubTunnel();
        unsubTunnel = null;
      }

      setUser(fbUser);
      setAuthError(null);

      if (!fbUser) {
        setIsAuthorized(false);
        setRole(null);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      const email = (fbUser.email || "").trim().toLowerCase();
      const envAllowed = getAllowedEmailsFromEnv();

      // 1. Controlla Firestore `allowedUsers/{email}` (enforcement lato server con Firestore Rules)
      const membership = await checkFirestoreMembership(email);

      if (membership.allowed) {
        setIsAuthorized(true);
        setRole(membership.role);
        // Sincronizza in tempo reale l'URL del Motore AI condiviso dal team
        unsubTunnel = subscribeBackendTunnelUrl((tunnelUrl) => {
          if (tunnelUrl) {
            setApiBaseUrl(tunnelUrl);
          }
        });
      } else if (envAllowed.length > 0 && envAllowed.includes(email)) {
        // Fallback se l'utente ha configurato VITE_ALLOWED_EMAILS ma deve ancora creare allowedUsers in Firestore
        setIsAuthorized(true);
        setRole("admin");
      } else {
        setIsAuthorized(false);
        setRole(null);
        setAuthError(
          `L'account ${email || "(senza email)"} non è nella lista del team autorizzato. Aggiungilo in Firestore → collection "allowedUsers" con ID "${email}" e campo role: "admin".`
        );
      }

      setAuthLoading(false);
    });

    return () => {
      unsubAuth();
      if (unsubTunnel) unsubTunnel();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      if (err?.code === "auth/unauthorized-domain") {
        setAuthError(
          "Dominio non autorizzato in Firebase Auth. Aggiungi questo dominio su Firebase Console → Authentication → Settings → Authorized domains."
        );
      } else if (err?.code !== "auth/popup-closed-by-user") {
        setAuthError(err?.message || "Errore durante l'accesso con Google.");
      }
    }
  }, []);

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseEnabled: isFirebaseConfigured,
        user,
        role,
        isAuthorized,
        authLoading,
        authError,
        signInWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
