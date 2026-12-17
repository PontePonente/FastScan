// Gestione centralizzata della modalita' Cloud (Vercel Serverless + Gemini API)
// con supporto opzionale al PC locale (Vite proxy su localhost o Cloudflare Tunnel)

const LS_API_URL = "fastscanai_backend_url_v1";
const LS_API_TOKEN = "fastscanai_backend_token_v1";

type Listener = () => void;
const listeners = new Set<Listener>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

export function subscribeApiConfig(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function normalizeBaseUrl(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function isRunningOnLocalhost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const stored = window.localStorage.getItem(LS_API_URL);
    if (stored && stored.trim()) {
      return normalizeBaseUrl(stored);
    }
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (envUrl && envUrl.trim()) {
    return normalizeBaseUrl(envUrl);
  }
  return "";
}

/**
 * True quando la piattaforma gira in modalita' 100% Cloud autonoma su Vercel
 * (usando Vercel Serverless API + Gemini Vision/Image + HTML5 Canvas, ZERO .bat locale!).
 */
export function isCloudStandaloneMode(): boolean {
  if (getApiBaseUrl()) return false; // Se l'utente ha impostato esplicitamente un tunnel PC locale
  return !isRunningOnLocalhost();
}

export function setApiBaseUrl(url: string) {
  if (typeof window === "undefined") return;
  const clean = normalizeBaseUrl(url);
  if (clean) {
    window.localStorage.setItem(LS_API_URL, clean);
  } else {
    window.localStorage.removeItem(LS_API_URL);
  }
  notifyListeners();
}

export function getBackendToken(): string {
  if (typeof window !== "undefined") {
    const stored = window.localStorage.getItem(LS_API_TOKEN);
    if (stored && stored.trim()) return stored.trim();
  }
  const envToken = import.meta.env.VITE_BACKEND_TOKEN as string | undefined;
  return (envToken || "").trim();
}

export function setBackendToken(token: string) {
  if (typeof window === "undefined") return;
  const clean = token.trim();
  if (clean) {
    window.localStorage.setItem(LS_API_TOKEN, clean);
  } else {
    window.localStorage.removeItem(LS_API_TOKEN);
  }
  notifyListeners();
}

export function apiUrl(path: string, includeTokenInQuery: boolean = true): string {
  if (!path) return "";
  if (path.startsWith("blob:") || path.startsWith("data:")) {
    return path;
  }

  let resolved = path;
  if (!path.startsWith("http://") && !path.startsWith("https://")) {
    const base = getApiBaseUrl();
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    resolved = base ? `${base}${cleanPath}` : cleanPath;
  }

  if (includeTokenInQuery && !isCloudStandaloneMode()) {
    const token = getBackendToken();
    if (token && !resolved.includes("token=")) {
      const sep = resolved.includes("?") ? "&" : "?";
      resolved = `${resolved}${sep}token=${encodeURIComponent(token)}`;
    }
  }

  return resolved;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = apiUrl(path, false);
  const headers = new Headers(init.headers || {});
  if (!isCloudStandaloneMode()) {
    const token = getBackendToken();
    if (token) {
      headers.set("X-FastScan-Token", token);
    }
  }
  return fetch(url, {
    ...init,
    headers,
  });
}

export interface BackendHealthResult {
  online: boolean;
  mode?: "cloud" | "local" | "tunnel";
  geminiConfigured?: boolean;
  tokenRequired?: boolean;
  error?: string;
}

export async function checkBackendHealth(overrideUrl?: string): Promise<BackendHealthResult> {
  try {
    const base = overrideUrl !== undefined ? normalizeBaseUrl(overrideUrl) : getApiBaseUrl();
    const target = base ? `${base}/api/health` : "/api/health";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(target, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return { online: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const detectedMode: "cloud" | "local" | "tunnel" = base
      ? "tunnel"
      : data?.mode === "cloud"
      ? "cloud"
      : "local";
    return {
      online: data?.status === "ok",
      mode: detectedMode,
      geminiConfigured: data?.geminiConfigured,
      tokenRequired: Boolean(data?.token_required),
    };
  } catch (err: any) {
    return {
      online: false,
      error: err?.name === "AbortError" ? "Timeout connessione" : err?.message || "Irraggiungibile",
    };
  }
}
