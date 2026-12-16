import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from "firebase/firestore";
import { getFirebaseDb, isFirebaseConfigured, normalizeNickname } from "./firebase";

export interface UserProfile {
  name: string;
  nickname: string;
  role: "admin" | "member";
  createdAt: string;
  updatedAt: string;
}

/**
 * Crea il profilo utente in `users/{uid}` al momento della registrazione.
 */
export async function createUserProfileInFirestore(
  uid: string,
  name: string,
  nickname: string
): Promise<UserProfile> {
  const now = new Date().toISOString();
  const profile: UserProfile = {
    name: name.trim().slice(0, 80),
    nickname: normalizeNickname(nickname).slice(0, 24),
    role: "member",
    createdAt: now,
    updatedAt: now,
  };
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured || !uid) return profile;
  await setDoc(doc(db, "users", uid), profile);
  return profile;
}

/**
 * Carica il profilo utente da `users/{uid}`.
 */
export async function loadUserProfileFromFirestore(uid: string): Promise<UserProfile | null> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured || !uid) return null;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      name: String(d.name || ""),
      nickname: String(d.nickname || ""),
      role: d.role === "admin" ? "admin" : "member",
      createdAt: String(d.createdAt || ""),
      updatedAt: String(d.updatedAt || ""),
    };
  } catch (err) {
    console.warn("[Firestore] loadUserProfile error:", err);
    return null;
  }
}

/**
 * Ascolta in tempo reale l'URL del Cloudflare Tunnel salvato in `settings/backend`.
 */
export function subscribeBackendTunnelUrl(
  onUpdate: (tunnelUrl: string, updatedBy?: string) => void
): () => void {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured) return () => {};
  const ref = doc(db, "settings", "backend");
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (typeof data?.tunnelUrl === "string") {
          onUpdate(data.tunnelUrl, typeof data?.updatedBy === "string" ? data.updatedBy : undefined);
        }
      }
    },
    (err) => {
      console.warn("[Firestore] settings/backend listener error:", err?.message || err);
    }
  );
}

/**
 * Salva l'URL del Cloudflare Tunnel su Firestore.
 */
export async function saveBackendTunnelUrl(tunnelUrl: string, updatedBy: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured) return;
  const ref = doc(db, "settings", "backend");
  await setDoc(ref, {
    tunnelUrl: tunnelUrl.trim().replace(/\/+$/, ""),
    updatedAt: new Date().toISOString(),
    updatedBy: (updatedBy || "user").trim().slice(0, 120),
  });
}

/**
 * Genera un ID deterministico e sicuro per un capitolo (da URL o titolo).
 */
export function makeChapterDocId(sourceUrl: string, title?: string | null): string {
  const raw = (sourceUrl || title || "default_chapter").trim().toLowerCase();
  const safe = raw.replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return safe.slice(0, 120) || "default_chapter";
}

export interface CloudChapterMeta {
  id: string;
  title: string;
  sourceUrl: string;
  baseFont: "anime-ace" | "cc-meanwhile";
  totalPages: number;
  translatedCount: number;
  updatedAt: string;
  updatedBy: string;
}

export async function saveChapterMetaToFirestore(
  chapterId: string,
  meta: Omit<CloudChapterMeta, "id">
): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured) return;
  const ref = doc(db, "chapters", chapterId);
  await setDoc(ref, {
    title: String(meta.title || "Capitolo").slice(0, 200),
    sourceUrl: String(meta.sourceUrl || "").slice(0, 500),
    baseFont: meta.baseFont === "cc-meanwhile" ? "cc-meanwhile" : "anime-ace",
    totalPages: Math.max(0, Math.min(500, Math.round(meta.totalPages || 0))),
    translatedCount: Math.max(0, Math.min(500, Math.round(meta.translatedCount || 0))),
    updatedAt: meta.updatedAt || new Date().toISOString(),
    updatedBy: String(meta.updatedBy || "unknown").slice(0, 120),
  });
}

export async function listRecentChaptersFromFirestore(): Promise<CloudChapterMeta[]> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured) return [];
  try {
    const q = query(collection(db, "chapters"), orderBy("updatedAt", "desc"), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || "Capitolo"),
        sourceUrl: String(data.sourceUrl || ""),
        baseFont: data.baseFont === "cc-meanwhile" ? "cc-meanwhile" : "anime-ace",
        totalPages: Number(data.totalPages || 0),
        translatedCount: Number(data.translatedCount || 0),
        updatedAt: String(data.updatedAt || ""),
        updatedBy: String(data.updatedBy || ""),
      };
    });
  } catch (err) {
    console.warn("[Firestore] listRecentChapters error:", err);
    return [];
  }
}

export interface CloudPageRecord {
  pageIndex: number;
  filename: string;
  status: "downloaded" | "translated";
  chapterUrl: string;
  sessionId: string;
  imageSize: { w: number; h: number };
  balloons: any[];
  updatedAt: string;
  updatedBy: string;
}

export async function savePageStateToFirestore(
  chapterId: string,
  pageIndex: number,
  record: CloudPageRecord
): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured) return;
  const pageDocId = `page_${String(pageIndex).padStart(3, "0")}`;
  const ref = doc(db, "chapters", chapterId, "pages", pageDocId);
  await setDoc(ref, {
    pageIndex: Math.max(0, Math.min(500, Math.round(record.pageIndex))),
    filename: String(record.filename || `${pageDocId}.jpg`).slice(0, 200),
    status: record.status === "translated" ? "translated" : "downloaded",
    chapterUrl: String(record.chapterUrl || "").slice(0, 500),
    sessionId: String(record.sessionId || "").slice(0, 100),
    imageSize: {
      w: Number(record.imageSize?.w || 800),
      h: Number(record.imageSize?.h || 1200),
    },
    balloons: Array.isArray(record.balloons) ? record.balloons.slice(0, 150) : [],
    updatedAt: record.updatedAt || new Date().toISOString(),
    updatedBy: String(record.updatedBy || "unknown").slice(0, 120),
  });
}

export async function loadChapterPagesFromFirestore(
  chapterId: string
): Promise<Record<number, CloudPageRecord>> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured) return {};
  try {
    const snap = await getDocs(collection(db, "chapters", chapterId, "pages"));
    const map: Record<number, CloudPageRecord> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as CloudPageRecord;
      if (typeof data.pageIndex === "number") {
        map[data.pageIndex] = data;
      }
    });
    return map;
  } catch (err) {
    console.warn("[Firestore] loadChapterPages error:", err);
    return {};
  }
}

export async function saveUserSessionToFirestore(
  uid: string,
  session: {
    sessionId: string;
    chapterId: string;
    chapterBaseFont: "anime-ace" | "cc-meanwhile";
    currentStep: number;
    imageSize: { w: number; h: number };
    balloons: any[];
  }
): Promise<void> {
  const db = getFirebaseDb();
  if (!db || !isFirebaseConfigured || !uid || !session.sessionId) return;
  try {
    const ref = doc(db, "users", uid, "sessions", "current");
    await setDoc(ref, {
      sessionId: String(session.sessionId).slice(0, 100),
      chapterId: String(session.chapterId || "").slice(0, 200),
      chapterBaseFont: session.chapterBaseFont === "cc-meanwhile" ? "cc-meanwhile" : "anime-ace",
      currentStep: Math.max(1, Math.min(4, Math.round(session.currentStep || 1))),
      imageSize: {
        w: Number(session.imageSize?.w || 800),
        h: Number(session.imageSize?.h || 1200),
      },
      balloons: Array.isArray(session.balloons) ? session.balloons.slice(0, 150) : [],
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn("[Firestore] saveUserSession error:", err);
  }
}
