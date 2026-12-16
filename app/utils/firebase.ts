import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || "",
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || "",
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || "",
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || "",
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || "",
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || "",
};

export const isFirebaseConfigured: boolean = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
);

let _app: FirebaseApp | null = null;
let _auth: Auth | null = null;
let _db: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured || typeof window === "undefined") return null;
  if (!_app) {
    _app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return _app;
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!_auth) {
    _auth = getAuth(app);
  }
  return _auth;
}

export function getFirebaseDb(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  if (!_db) {
    _db = getFirestore(app);
  }
  return _db;
}

/**
 * Normalizza il nickname e lo converte nell'identificativo interno per Firebase Auth (Email/Password).
 * L'utente non inserisce mai un'email: usa solo Nome, Nickname e Password.
 */
export function normalizeNickname(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidNickname(raw: string): boolean {
  return /^[a-z0-9_-]{3,24}$/.test(normalizeNickname(raw));
}

export function nicknameToAuthEmail(nickname: string): string {
  return `${normalizeNickname(nickname)}@fastscan.local`;
}

export function authEmailToNickname(email?: string | null): string {
  if (!email) return "";
  return email.replace(/@fastscan\.local$/i, "");
}
