import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  authEmailToNickname,
  getFirebaseAuth,
  isFirebaseConfigured,
  isValidNickname,
  nicknameToAuthEmail,
  normalizeNickname,
} from "@/utils/firebase";
import {
  createUserProfileInFirestore,
  loadUserProfileFromFirestore,
  subscribeBackendTunnelUrl,
  type UserProfile,
} from "@/utils/firestoreSync";
import { setApiBaseUrl } from "@/utils/api";

interface AuthContextValue {
  firebaseEnabled: boolean;
  user: User | null;
  profile: UserProfile | null;
  userLabel: string;
  authLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  registerWithNickname: (name: string, nickname: string, password: string, confirmPassword: string) => Promise<void>;
  loginWithNickname: (nickname: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseEnabled: false,
  user: null,
  profile: null,
  userLabel: "locale",
  authLoading: false,
  authError: null,
  clearAuthError: () => {},
  registerWithNickname: async () => {},
  loginWithNickname: async () => {},
  logout: async () => {},
});

export const useAuth = () => useContext(AuthContext);

function mapFirebaseAuthError(code?: string, fallback?: string): string {
  switch (code) {
    case "auth/email-already-in-use":
      return "Questo nickname è già registrato. Scegline un altro oppure accedi.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Nickname o password non corretti.";
    case "auth/weak-password":
      return "La password deve contenere almeno 6 caratteri.";
    case "auth/too-many-requests":
      return "Troppi tentativi falliti. Riprova tra qualche minuto.";
    case "auth/operation-not-allowed":
      return "Attiva il metodo 'Email/Password' in Firebase Console → Authentication → Sign-in method.";
    default:
      return fallback || "Errore di autenticazione. Riprova.";
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured) {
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

      if (!fbUser) {
        setProfile(null);
        setAuthLoading(false);
        return;
      }

      const loaded = await loadUserProfileFromFirestore(fbUser.uid);
      if (loaded) {
        setProfile(loaded);
      } else {
        const fallbackNick = authEmailToNickname(fbUser.email) || fbUser.uid.slice(0, 8);
        setProfile({
          name: fbUser.displayName || fallbackNick,
          nickname: fallbackNick,
          role: "member",
          createdAt: "",
          updatedAt: "",
        });
      }

      // Sincronizza in tempo reale l'URL del Motore AI condiviso su Firestore
      unsubTunnel = subscribeBackendTunnelUrl((tunnelUrl) => {
        if (tunnelUrl) {
          setApiBaseUrl(tunnelUrl);
        }
      });

      setAuthLoading(false);
    });

    return () => {
      unsubAuth();
      if (unsubTunnel) unsubTunnel();
    };
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const registerWithNickname = useCallback(
    async (name: string, nickname: string, password: string, confirmPassword: string) => {
      setAuthError(null);
      const cleanName = name.trim();
      const cleanNick = normalizeNickname(nickname);

      if (cleanName.length < 2) {
        setAuthError("Inserisci il tuo nome (almeno 2 caratteri).");
        return;
      }
      if (!isValidNickname(cleanNick)) {
        setAuthError("Il nickname deve avere 3–24 caratteri (solo lettere, numeri, _ o -).");
        return;
      }
      if (password.length < 6) {
        setAuthError("La password deve avere almeno 6 caratteri.");
        return;
      }
      if (password !== confirmPassword) {
        setAuthError("Le due password non coincidono.");
        return;
      }

      const auth = getFirebaseAuth();
      if (!auth) {
        setAuthError("Firebase non è configurato.");
        return;
      }

      try {
        const cred = await createUserWithEmailAndPassword(auth, nicknameToAuthEmail(cleanNick), password);
        await updateProfile(cred.user, { displayName: cleanName });
        try {
          const createdProfile = await createUserProfileInFirestore(cred.user.uid, cleanName, cleanNick);
          setProfile(createdProfile);
        } catch (fsErr) {
          console.warn("[Firestore] Impossibile salvare profilo utente:", fsErr);
        }
      } catch (err: any) {
        setAuthError(mapFirebaseAuthError(err?.code, err?.message));
      }
    },
    []
  );

  const loginWithNickname = useCallback(async (nickname: string, password: string) => {
    setAuthError(null);
    const cleanNick = normalizeNickname(nickname);

    if (!isValidNickname(cleanNick)) {
      setAuthError("Inserisci un nickname valido (3–24 caratteri).");
      return;
    }
    if (!password) {
      setAuthError("Inserisci la password.");
      return;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setAuthError("Firebase non è configurato.");
      return;
    }

    try {
      await signInWithEmailAndPassword(auth, nicknameToAuthEmail(cleanNick), password);
    } catch (err: any) {
      setAuthError(mapFirebaseAuthError(err?.code, err?.message));
    }
  }, []);

  const logout = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await signOut(auth);
  }, []);

  const userLabel =
    profile?.nickname ||
    authEmailToNickname(user?.email) ||
    user?.displayName ||
    user?.uid ||
    "locale";

  return (
    <AuthContext.Provider
      value={{
        firebaseEnabled: isFirebaseConfigured,
        user,
        profile,
        userLabel,
        authLoading,
        authError,
        clearAuthError,
        registerWithNickname,
        loginWithNickname,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
