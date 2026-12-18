import React, { useState, useRef, useCallback, useEffect } from "react";
import { Icon } from "@iconify/react";
import JSZip from "jszip";
import { apiFetch, apiUrl, isCloudStandaloneMode, subscribeApiConfig } from "@/utils/api";
import {
  applyWhitePolygonToImage,
  autoCleanWhiteBalloons,
  compositeRedrawIntoClean,
  descrambleBlobIfNeeded,
  drawAnnotatedImage,
  extractLassoCropForGemini,
  formatTextToOvalClient,
  loadImageElement,
  prepareImageForGeminiVision,
  renderBalloonsOnCleanCanvas,
} from "@/utils/canvasEngine";
import { useAuth } from "@/context/AuthContext";
import {
  makeChapterDocId,
  saveChapterMetaToFirestore,
  savePageStateToFirestore,
  saveUserSessionToFirestore,
} from "@/utils/firestoreSync";

// ─── Chiavi localStorage ───────────────────────────────────────────────────
const LS_SESSION = "fastscanai_session_v2";
const LS_CHAPTER = "fastscanai_chapter_v2";
const LS_WEEKLY_AI_CLEAN = "ose_weekly_ai_clean_v1";
const WEEKLY_AI_CLEAN_LIMIT = 15;

function getClientIsoWeekKey(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function readLocalWeeklyAiCleans(): { weekKey: string; used: number } {
  const currentWeek = getClientIsoWeekKey();
  try {
    const raw = localStorage.getItem(LS_WEEKLY_AI_CLEAN);
    if (!raw) return { weekKey: currentWeek, used: 0 };
    const parsed = JSON.parse(raw);
    if (parsed?.weekKey === currentWeek && typeof parsed?.used === "number") {
      return { weekKey: currentWeek, used: Math.max(0, parsed.used) };
    }
  } catch {}
  return { weekKey: currentWeek, used: 0 };
}

function saveLocalWeeklyAiCleans(weekKey: string, used: number): void {
  try {
    localStorage.setItem(LS_WEEKLY_AI_CLEAN, JSON.stringify({ weekKey, used }));
  } catch {}
}

// ─── Font Base (automatici per capitolo) & Font Extra ─────────────────────
type BaseFontFamily = "anime-ace" | "cc-meanwhile";
type ExtraFontFamily =
  | "gill-sans-ext-condensed"
  | "gill-sans-ultra-condensed"
  | "impact"
  | "franklin-gothic-cond"
  | "chiller"
  | "rockwell"
  | "ink-free"
  | "georgia";
type FontFamily = BaseFontFamily | ExtraFontFamily;

const BASE_FONT_LABELS: Record<BaseFontFamily, string> = {
  "anime-ace": "Anime Ace (One-Punch Man)",
  "cc-meanwhile": "CC Meanwhile (Versus)",
};

const EXTRA_FONT_OPTIONS: { id: ExtraFontFamily; label: string; cssFamily: string }[] = [
  { id: "gill-sans-ext-condensed", label: "Gill Sans MT Ext Condensed", cssFamily: "'Gill Sans MT Ext Condensed', sans-serif" },
  { id: "gill-sans-ultra-condensed", label: "Gill Sans Ultra Condensed", cssFamily: "'Gill Sans Ultra Condensed', sans-serif" },
  { id: "impact", label: "Impact", cssFamily: "'Impact Custom', Impact, sans-serif" },
  { id: "franklin-gothic-cond", label: "Franklin Gothic Cond", cssFamily: "'Franklin Gothic Cond', sans-serif" },
  { id: "chiller", label: "Chiller (Horror/Mostri)", cssFamily: "'Chiller Custom', cursive" },
  { id: "rockwell", label: "Rockwell (Cartelli/Titoli)", cssFamily: "'Rockwell Custom', serif" },
  { id: "ink-free", label: "Ink Free (A mano/Note)", cssFamily: "'Ink Free Custom', cursive" },
  { id: "georgia", label: "Georgia (Narrazione)", cssFamily: "'Georgia Custom', Georgia, serif" },
];

function detectChapterBaseFont(url?: string | null, title?: string | null, filename?: string | null): BaseFontFamily {
  const haystack = `${url || ""} ${title || ""} ${filename || ""}`.toLowerCase();
  if (haystack.includes("weebcentral") || haystack.includes("versus")) {
    return "cc-meanwhile";
  }
  if (
    haystack.includes("tonarinoyj") ||
    haystack.includes("one-punch") ||
    haystack.includes("one punch") ||
    haystack.includes("onepunch") ||
    haystack.includes("ワンパンマン")
  ) {
    return "anime-ace";
  }
  return "anime-ace";
}

// ─── Interfacce ───────────────────────────────────────────────────────────
interface BalloonData {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  original_text: string;
  translation: string;
  font_size: number;
  alignment: "center" | "left" | "right";
  font_style?: "regular" | "italic" | "bold";
  font_family?: FontFamily;
  is_white_balloon?: boolean;
}

interface ChapterPage {
  id: string;
  url: string;
  sessionId: string;
  filename: string;
  savedAt: string;
  status: "downloaded" | "translated";
  pageIndex?: number;
  chapterUrl?: string;
  sourceType?: "upload" | "url";
  src?: string;
  isScrambled?: boolean;
}

interface StudioEditorProps {
  initialFile?: File | null;
  onClose?: () => void;
}

async function parseJsonResponse(res: Response, fallbackErrMsg: string = "Errore di risposta dal server"): Promise<any> {
  const text = await res.text();
  if (!text) {
    if (!res.ok) {
      throw new Error(`${fallbackErrMsg} (HTTP ${res.status}: ${res.statusText || "Risposta vuota"})`);
    }
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    if (!res.ok) {
      throw new Error(`${fallbackErrMsg} (HTTP ${res.status}): ${text.slice(0, 150)}`);
    }
    throw new Error(`${fallbackErrMsg}: formato risposta non valido`);
  }
}

export const StudioEditor: React.FC<StudioEditorProps> = ({ initialFile, onClose }) => {
  const { firebaseEnabled, user, userLabel } = useAuth();
  const [, setApiConfigTick] = useState(0);
  useEffect(() => subscribeApiConfig(() => setApiConfigTick((t) => t + 1)), []);

  // ─── State sessione corrente ───────────────────────────────────────────
  const [file, setFile] = useState<File | null>(initialFile || null);
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [balloons, setBalloons] = useState<BalloonData[]>([]);
  const [selectedBalloonId, setSelectedBalloonId] = useState<number | null>(null);
  const [inlineEditingId, setInlineEditingId] = useState<number | null>(null);
  const [imageSize, setImageSize] = useState<{ w: number; h: number }>({ w: 800, h: 1200 });
  const [showCleanCompare, setShowCleanCompare] = useState(false);
  const [annotatedImageUrl, setAnnotatedImageUrl] = useState<string | null>(null);
  const [cleanImageUrl, setCleanImageUrl] = useState<string | null>(null);
  const [cleanHistory, setCleanHistory] = useState<string[]>([]);
  const [weeklyAiCleanUsed, setWeeklyAiCleanUsed] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    return readLocalWeeklyAiCleans().used;
  });

  useEffect(() => {
    if (!isCloudStandaloneMode()) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch("/api/redraw", { method: "GET" });
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data?.success) return;
        const local = readLocalWeeklyAiCleans();
        const serverUsed = typeof data.used === "number" ? data.used : 0;
        const syncedUsed = Math.max(local.used, serverUsed);
        const wk = data.weekKey || local.weekKey;
        saveLocalWeeklyAiCleans(wk, syncedUsed);
        setWeeklyAiCleanUsed(syncedUsed);
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);
  const [finalImageUrl, setFinalImageUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [displayScale, setDisplayScale] = useState<number>(0.5);
  const [sessionRestored, setSessionRestored] = useState(false);

  // ─── State Traduzione Unica / Script in possesso (Fase 1) ───────────────
  const [bulkScriptText, setBulkScriptText] = useState("");
  const [isMatchingScript, setIsMatchingScript] = useState(false);
  const [scriptApplied, setScriptApplied] = useState(false);

  // ─── State Strumento Lazo per Inpainting Manuale (Fase 2) ───────────────
  const [isLassoActive, setIsLassoActive] = useState(false);
  const [lassoPoints, setLassoPoints] = useState<{ x: number; y: number }[]>([]);
  const [isDrawingLasso, setIsDrawingLasso] = useState(false);
  const [isInpaintingArea, setIsInpaintingArea] = useState(false);
  const [cleanImageKey, setCleanImageKey] = useState<number>(Date.now());
  const lassoSvgRef = useRef<SVGSVGElement>(null);

  // ─── State capitolo (galleria pagine salvate) ──────────────────────────
  const [chapterPages, setChapterPages] = useState<ChapterPage[]>([]);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);

  // ─── State URL Downloader & Gestione Pagine Capitolo ──────────────────
  const [chapterUrlInput, setChapterUrlInput] = useState("");
  const [isFetchingChapter, setIsFetchingChapter] = useState(false);
  const [chapterTitle, setChapterTitle] = useState<string | null>(null);
  const [chapterBaseFont, setChapterBaseFont] = useState<BaseFontFamily>("anime-ace");
  const [activeEditingPageId, setActiveEditingPageId] = useState<string | null>(null);
  const [loadingPageId, setLoadingPageId] = useState<string | null>(null);

  // ─── Refs ──────────────────────────────────────────────────────────────
  const containerRef = useRef<HTMLDivElement>(null);
  const imageOverlayRef = useRef<HTMLDivElement>(null);

  // ─── Ripristino da localStorage al mount ──────────────────────────────
  useEffect(() => {
    try {
      const savedChapter = localStorage.getItem(LS_CHAPTER);
      if (savedChapter) {
        const pages: ChapterPage[] = JSON.parse(savedChapter);
        if (Array.isArray(pages) && pages.length > 0) {
          setChapterPages(pages);
          const firstUrlPage = pages.find((p) => p.chapterUrl);
          if (firstUrlPage?.chapterUrl) {
            setChapterBaseFont(detectChapterBaseFont(firstUrlPage.chapterUrl));
          }
        }
      }
    } catch {}

    try {
      const savedSession = localStorage.getItem(LS_SESSION);
      if (savedSession) {
        const data = JSON.parse(savedSession);
        if (data.sessionId) {
          setSessionId(data.sessionId);
          setBalloons(data.balloons || []);
          setImageSize(data.imageSize || { w: 800, h: 1200 });
          setCurrentStep(data.currentStep || 1);
          if (data.chapterBaseFont === "cc-meanwhile" || data.chapterBaseFont === "anime-ace") {
            setChapterBaseFont(data.chapterBaseFont);
          }
          if (data.finalImageUrl) setFinalImageUrl(data.finalImageUrl);
          if (data.balloons && data.balloons.length > 0) {
            setSelectedBalloonId(data.balloons[0].id);
          }
          setSessionRestored(true);
        }
      }
    } catch {}
  }, []);

  // ─── Salvataggio automatico sessione in localStorage ──────────────────
  useEffect(() => {
    if (!sessionId) return;
    try {
      localStorage.setItem(LS_SESSION, JSON.stringify({
        sessionId,
        balloons,
        imageSize,
        currentStep,
        finalImageUrl: finalImageUrl && finalImageUrl.startsWith("data:") ? null : finalImageUrl,
        chapterBaseFont,
      }));
    } catch {}

    if (firebaseEnabled && user?.uid) {
      const timer = setTimeout(() => {
        const chapterId = makeChapterDocId(chapterUrlInput || "", chapterTitle);
        saveUserSessionToFirestore(user.uid, {
          sessionId,
          chapterId,
          chapterBaseFont,
          currentStep,
          imageSize,
          balloons,
        });
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [sessionId, balloons, imageSize, currentStep, finalImageUrl, chapterBaseFont, firebaseEnabled, user, chapterUrlInput, chapterTitle]);

  // ─── Salvataggio automatico capitolo in localStorage ──────────────────
  useEffect(() => {
    try {
      const safePages = chapterPages.map((p) => (p.url.startsWith("data:") ? { ...p, url: p.src ? `/api/chapter-page?src=${encodeURIComponent(p.src)}&referer=${encodeURIComponent(p.chapterUrl || "")}` : "" } : p));
      localStorage.setItem(LS_CHAPTER, JSON.stringify(safePages));
    } catch {}
  }, [chapterPages]);

  // ─── Calcolo displayScale ─────────────────────────────────────────────
  useEffect(() => {
    const updateScale = () => {
      const el = imageOverlayRef.current || containerRef.current;
      if (el && imageSize.w > 0) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0) {
          setDisplayScale(rect.width / imageSize.w);
        }
      }
    };
    updateScale();
    const t = setTimeout(updateScale, 300);
    window.addEventListener("resize", updateScale);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", updateScale);
    };
  }, [imageSize, currentStep]);

  // ─── Resize state balloon ─────────────────────────────────────────────
  const resizeState = useRef<{
    balloonId: number | null;
    startMouseX: number;
    startMouseY: number;
    startW: number;
    startH: number;
  }>({ balloonId: null, startMouseX: 0, startMouseY: 0, startW: 0, startH: 0 });

  const handleResizeMouseDown = useCallback((
    e: React.MouseEvent,
    b: BalloonData,
    overlayEl: HTMLDivElement | null
  ) => {
    if (!overlayEl) return;
    e.stopPropagation();
    e.preventDefault();
    resizeState.current = {
      balloonId: b.id,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startW: b.w,
      startH: b.h,
    };
    setSelectedBalloonId(b.id);

    const overlayRect = overlayEl.getBoundingClientRect();
    const scaleX = imageSize.w / overlayRect.width;
    const scaleY = imageSize.h / overlayRect.height;

    const onMouseMove = (moveEvt: MouseEvent) => {
      const { balloonId, startMouseX, startMouseY, startW, startH } = resizeState.current;
      if (balloonId === null) return;
      const dw = (moveEvt.clientX - startMouseX) * scaleX;
      const dh = (moveEvt.clientY - startMouseY) * scaleY;
      setBalloons((prev) =>
        prev.map((item) =>
          item.id === balloonId
            ? {
                ...item,
                w: Math.max(40, Math.round(startW + dw)),
                h: Math.max(30, Math.round(startH + dh)),
              }
            : item
        )
      );
    };

    const onMouseUp = () => {
      resizeState.current.balloonId = null;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [imageSize]);

  // ─── Aggiornamento dimensioni box balloon ─────────────────────────────
  const handleUpdateDimensions = (id: number, deltaW: number, deltaH: number) => {
    setBalloons((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              w: Math.max(30, b.w + deltaW),
              h: Math.max(20, b.h + deltaH),
            }
          : b
      )
    );
  };

  // ─── Formatta a ovale ─────────────────────────────────────────────────
  const handleFormatOval = async (id: number) => {
    const b = balloons.find((item) => item.id === id);
    if (!b || !b.translation) return;
    if (isCloudStandaloneMode()) {
      const formatted = formatTextToOvalClient(
        b.translation,
        b.w,
        b.h,
        b.font_size,
        b.font_style || "regular",
        b.font_family || chapterBaseFont
      );
      setBalloons((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, translation: formatted.text || item.translation, font_size: Math.max(4, formatted.font_size) }
            : item
        )
      );
      return;
    }
    try {
      const res = await apiFetch("/api/workflow/format_oval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: b.translation,
          width: b.w,
          height: b.h,
          font_size: b.font_size,
          font_style: b.font_style || "regular",
          font_family: b.font_family || chapterBaseFont,
        }),
      });
      const data = await parseJsonResponse(res, "Errore nel calcolo dell'ovale");
      if (data.success && data.formatted_text) {
        const textVal = typeof data.formatted_text === "object" ? data.formatted_text.text : data.formatted_text;
        const fontVal = typeof data.formatted_text === "object" ? data.formatted_text.font_size : data.recommended_font_size;
        setBalloons((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  translation: textVal || item.translation,
                  font_size: fontVal ? Math.max(4, fontVal) : item.font_size,
                }
              : item
          )
        );
      }
    } catch (err) {
      console.error("Format oval error:", err);
    }
  };

  // ─── Drag balloon ─────────────────────────────────────────────────────
  const dragState = useRef<{
    balloonId: number | null;
    startMouseX: number;
    startMouseY: number;
    startBalloonX: number;
    startBalloonY: number;
  }>({ balloonId: null, startMouseX: 0, startMouseY: 0, startBalloonX: 0, startBalloonY: 0 });

  const handleBalloonMouseDown = useCallback((
    e: React.MouseEvent,
    b: BalloonData,
    overlayEl: HTMLDivElement | null
  ) => {
    if (!overlayEl) return;
    e.stopPropagation();
    e.preventDefault();
    dragState.current = {
      balloonId: b.id,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startBalloonX: b.x,
      startBalloonY: b.y,
    };
    setSelectedBalloonId(b.id);

    const overlayRect = overlayEl.getBoundingClientRect();
    const scaleX = imageSize.w / overlayRect.width;
    const scaleY = imageSize.h / overlayRect.height;

    const onMouseMove = (moveEvt: MouseEvent) => {
      const { balloonId, startMouseX, startMouseY, startBalloonX, startBalloonY } = dragState.current;
      if (balloonId === null) return;
      const dx = (moveEvt.clientX - startMouseX) * scaleX;
      const dy = (moveEvt.clientY - startMouseY) * scaleY;
      setBalloons((prev) =>
        prev.map((item) =>
          item.id === balloonId
            ? {
                ...item,
                x: Math.max(0, Math.round(startBalloonX + dx)),
                y: Math.max(0, Math.round(startBalloonY + dy)),
              }
            : item
        )
      );
    };

    const onMouseUp = () => {
      dragState.current.balloonId = null;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [imageSize]);

  // ─── Helper Cloud Mode: Analisi Gemini Vision + Pulizia Canvas locale ──
  const runCloudAnalysis = async (imgFile: File, baseFont: BaseFontFamily) => {
    const imgEl = await loadImageElement(imgFile);
    const prepared = prepareImageForGeminiVision(imgEl);

    const res = await apiFetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: prepared.base64,
        mimeType: prepared.mimeType,
        imageWidth: prepared.originalWidth,
        imageHeight: prepared.originalHeight,
        fontFamily: baseFont,
      }),
    });

    const data = await parseJsonResponse(res, "Errore durante l'analisi Gemini Vision");
    if (!data.success) {
      throw new Error(data.error || "Errore durante l'analisi Gemini Vision.");
    }

    const rawBalloons: BalloonData[] = (data.balloons || []).map((b: any) => {
      const lowerTranslation = String(b.translation || "").trim().toLowerCase();
      const formatted = formatTextToOvalClient(
        lowerTranslation,
        b.w,
        b.h,
        b.font_size || 18,
        b.font_style || "regular",
        baseFont
      );
      return {
        ...b,
        translation: (formatted.text || lowerTranslation).toLowerCase(),
        font_size: Math.max(8, formatted.font_size || b.font_size || 16),
        font_family: baseFont,
      };
    });

    const annotatedUrl = drawAnnotatedImage(imgEl, rawBalloons);
    const cleanUrl = autoCleanWhiteBalloons(imgEl, rawBalloons);
    const newSessionId = `cloud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    setSessionId(newSessionId);
    setAnnotatedImageUrl(annotatedUrl);
    setCleanImageUrl(cleanUrl);
    setCleanHistory([]);
    setBalloons(rawBalloons);
    setImageSize({ w: prepared.originalWidth, h: prepared.originalHeight });
    setCurrentStep(1);
    setFinalImageUrl(null);
    setSessionRestored(false);
    setBulkScriptText("");
    setScriptApplied(false);
    setCleanImageKey(Date.now());
    if (rawBalloons.length > 0) {
      setSelectedBalloonId(rawBalloons[0].id);
    }
  };

  // ─── STEP 1: Analisi OCR + Traduzione ────────────────────────────────
  const handleStartAnalysis = async () => {
    if (!file) return;
    setIsAnalyzing(true);
    setError(null);

    try {
      const detectedBaseFont = detectChapterBaseFont(chapterUrlInput || undefined, chapterTitle || undefined, file.name);
      setChapterBaseFont(detectedBaseFont);

      if (isCloudStandaloneMode()) {
        await runCloudAnalysis(file, detectedBaseFont);
        return;
      }

      const formData = new FormData();
      formData.append("image", file);
      formData.append("font_family", detectedBaseFont);
      formData.append("config", JSON.stringify({
        translator: { translator: "gemini", target_lang: "ITA" }
      }));

      const res = await apiFetch("/api/workflow/analyze", {
        method: "POST",
        body: formData,
      });

      const data = await parseJsonResponse(res, "Errore durante l'analisi della pagina");
      if (!data.success) {
        throw new Error(data.error || "Errore durante l'analisi della pagina.");
      }

      setAnnotatedImageUrl(null);
      setCleanImageUrl(null);
      setSessionId(data.session_id);
      const normalizedLocalBalloons = (data.balloons || []).map((b: any) => ({
        ...b,
        translation: String(b.translation || "").toLowerCase(),
      }));
      setBalloons(normalizedLocalBalloons);
      setImageSize({ w: data.image_width, h: data.image_height });
      setCurrentStep(1);
      setFinalImageUrl(null);
      setSessionRestored(false);
      setBulkScriptText("");
      setScriptApplied(false);
      if (data.balloons && data.balloons.length > 0) {
        setSelectedBalloonId(data.balloons[0].id);
      }
    } catch (err: any) {
      setError(err?.message || "Errore di connessione.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  // ─── STEP 1: Distribuzione Script Esterno Incollato ──────────────────
  const handleApplyBulkScript = async () => {
    if (!bulkScriptText.trim()) return;
    setIsMatchingScript(true);
    setError(null);
    try {
      const res = await apiFetch(isCloudStandaloneMode() ? "/api/match-script" : "/api/workflow/match_script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script_text: bulkScriptText,
          balloons: balloons.map((b) => ({
            id: b.id,
            original_text: b.original_text,
            translation: b.translation,
          })),
        }),
      });

      const data = await parseJsonResponse(res, "Errore nella distribuzione dello script");
      if (!data.success) {
        throw new Error(data.error || "Impossibile distribuire lo script.");
      }

      if (data.matches && Array.isArray(data.matches)) {
        setBalloons((prev) =>
          prev.map((b) => {
            const m = data.matches.find((item: any) => item.id === b.id);
            return m && m.translation ? { ...b, translation: String(m.translation).toLowerCase() } : b;
          })
        );
        setScriptApplied(true);
      }
    } catch (err: any) {
      setError(err?.message || "Errore durante il caricamento dello script.");
    } finally {
      setIsMatchingScript(false);
    }
  };

  // ─── STEP 2: Disegno Lazo & Inpainting Manuale ───────────────────────
  const getLassoCoords = (e: React.MouseEvent) => {
    if (!lassoSvgRef.current) return null;
    const rect = lassoSvgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const scaleX = imageSize.w / rect.width;
    const scaleY = imageSize.h / rect.height;
    return {
      x: Math.round(clickX * scaleX),
      y: Math.round(clickY * scaleY),
    };
  };

  const handleLassoMouseDown = (e: React.MouseEvent) => {
    if (!isLassoActive) return;
    e.preventDefault();
    const pt = getLassoCoords(e);
    if (!pt) return;
    setIsDrawingLasso(true);
    setLassoPoints([pt]);
  };

  const handleLassoMouseMove = (e: React.MouseEvent) => {
    if (!isLassoActive || !isDrawingLasso) return;
    e.preventDefault();
    const pt = getLassoCoords(e);
    if (!pt) return;
    setLassoPoints((prev) => {
      // Evita duplicati ravvicinati
      const last = prev[prev.length - 1];
      if (last && Math.hypot(last.x - pt.x, last.y - pt.y) < 4) return prev;
      return [...prev, pt];
    });
  };

  const handleLassoMouseUp = () => {
    if (!isLassoActive) return;
    setIsDrawingLasso(false);
  };

  const handleExecuteLassoInpaint = async (mode: "white" | "inpaint" = "white") => {
    if (!sessionId || lassoPoints.length < 3) return;
    setIsInpaintingArea(true);
    setError(null);
    try {
      if (isCloudStandaloneMode()) {
        if (!cleanImageUrl) {
          throw new Error("Immagine pulita non caricata in memoria.");
        }

        if (mode === "white") {
          setCleanHistory((prev) => [...prev.slice(-9), cleanImageUrl]);
          const updated = await applyWhitePolygonToImage(cleanImageUrl, lassoPoints);
          setCleanImageUrl(updated);
        } else {
          // Controllo limite settimanale (max 5 clean IA a settimana)
          const localQuota = readLocalWeeklyAiCleans();
          const currentUsed = Math.max(weeklyAiCleanUsed, localQuota.used);
          if (currentUsed >= WEEKLY_AI_CLEAN_LIMIT) {
            setWeeklyAiCleanUsed(currentUsed);
            throw new Error(
              `Hai raggiunto il limite di ${WEEKLY_AI_CLEAN_LIMIT} clean IA per questa settimana. Il contatore si azzera lunedì.`
            );
          }

          const { cropBase64, maskedCropBase64, cropRect } = await extractLassoCropForGemini(
            cleanImageUrl,
            lassoPoints
          );
          const res = await apiFetch("/api/redraw", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              cropBase64,
              maskedCropBase64,
              mimeType: "image/png",
              cropWidth: cropRect.w,
              cropHeight: cropRect.h,
            }),
          });
          const data = await parseJsonResponse(res, "Errore durante la ricostruzione del disegno");
          if (data?.quota && typeof data.quota.used === "number") {
            const nextUsed = Math.max(currentUsed, data.quota.used);
            saveLocalWeeklyAiCleans(data.quota.weekKey || localQuota.weekKey, nextUsed);
            setWeeklyAiCleanUsed(nextUsed);
          }
          if (!data.success || !data.imageDataUrl) {
            throw new Error(data.error || "Gemini Image non ha restituito un'immagine ricostruita.");
          }

          // Salva snapshot precedente per Undo solo dopo successo
          setCleanHistory((prev) => [...prev.slice(-9), cleanImageUrl]);
          const composited = await compositeRedrawIntoClean(
            cleanImageUrl,
            lassoPoints,
            data.imageDataUrl,
            cropRect
          );
          setCleanImageUrl(composited);

          if (!data?.quota) {
            const nextUsed = currentUsed + 1;
            saveLocalWeeklyAiCleans(localQuota.weekKey, nextUsed);
            setWeeklyAiCleanUsed(nextUsed);
          }
        }
        setCleanImageKey(Date.now());
        setLassoPoints([]);
        setIsLassoActive(false);
        return;
      }

      const res = await apiFetch("/api/workflow/inpaint_area", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          points: lassoPoints,
          mode: mode,
        }),
      });

      const data = await parseJsonResponse(res, "Errore durante l'inpainting dell'area selezionata");
      if (!data.success) {
        throw new Error(data.error || "Errore durante la pulizia dell'area selezionata.");
      }

      // Ricarica immagine con timestamp univoco per invalidare la cache
      setCleanImageKey(data.timestamp || Date.now());
      setLassoPoints([]);
      setIsLassoActive(false);
    } catch (err: any) {
      setError(err?.message || "Errore inpainting lazo.");
    } finally {
      setIsInpaintingArea(false);
    }
  };

  // ─── Aggiornamento traduzione ─────────────────────────────────────────
  const handleUpdateTranslation = (id: number, newText: string) => {
    setBalloons((prev) =>
      prev.map((b) => (b.id === id ? { ...b, translation: newText } : b))
    );
  };

  const handleUpdateStyle = (id: number, deltaFontSize: number) => {
    setBalloons((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, font_size: Math.max(4, b.font_size + deltaFontSize) } : b
      )
    );
  };

  const handleUpdateAlignment = (id: number, align: "center" | "left" | "right") => {
    setBalloons((prev) =>
      prev.map((b) => (b.id === id ? { ...b, alignment: align } : b))
    );
  };

  const getBalloonFontFamily = (fam?: string) => {
    const resolved = fam || chapterBaseFont;
    if (resolved === "cc-meanwhile") {
      return "'CC Meanwhile', sans-serif";
    }
    if (resolved === "anime-ace") {
      return "'Anime Ace', AnimeAce, cursive, sans-serif";
    }
    const extra = EXTRA_FONT_OPTIONS.find((opt) => opt.id === resolved);
    if (extra) {
      return extra.cssFamily;
    }
    return chapterBaseFont === "cc-meanwhile"
      ? "'CC Meanwhile', sans-serif"
      : "'Anime Ace', AnimeAce, cursive, sans-serif";
  };

  const handleUpdateFontStyle = (id: number, style: "regular" | "italic" | "bold") => {
    setBalloons((prev) =>
      prev.map((b) => (b.id === id ? { ...b, font_style: style } : b))
    );
  };

  const handleUpdateFontFamily = (id: number, family: FontFamily) => {
    setBalloons((prev) =>
      prev.map((b) => (b.id === id ? { ...b, font_family: family } : b))
    );
  };

  const handleApplyFontToAll = (family: FontFamily, style: "regular" | "italic" | "bold") => {
    setBalloons((prev) =>
      prev.map((item) => ({ ...item, font_family: family, font_style: style }))
    );
  };

  // ─── STEP 4: Rendering finale ─────────────────────────────────────────
  const handleRenderFinal = async () => {
    if (!sessionId) return;
    setIsRendering(true);
    setError(null);

    try {
      if (isCloudStandaloneMode()) {
        if (!cleanImageUrl) {
          throw new Error("Immagine pulita non disponibile in memoria.");
        }
        const renderedDataUrl = await renderBalloonsOnCleanCanvas(cleanImageUrl, balloons);
        setFinalImageUrl(renderedDataUrl);
        setCurrentStep(4);
        return;
      }

      const res = await apiFetch("/api/workflow/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          balloons: balloons,
        }),
      });

      const data = await parseJsonResponse(res, "Errore durante il rendering finale");
      if (!data.success) {
        throw new Error(data.error || "Errore durante il rendering finale.");
      }

      setFinalImageUrl(`${data.final_image_url}?t=${Date.now()}`);
      setCurrentStep(4);
    } catch (err: any) {
      setError(err?.message || "Errore durante il rendering.");
    } finally {
      setIsRendering(false);
    }
  };

  // ─── Scarica capitolo da URL (tonarinoyj, jump, etc.) ──────────────────
  const handleFetchChapterPages = async () => {
    if (!chapterUrlInput.trim()) return;
    setIsFetchingChapter(true);
    setError(null);

    try {
      const cloudMode = isCloudStandaloneMode();
      const res = await apiFetch(cloudMode ? "/api/chapter-info" : "/api/download-chapter-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: chapterUrlInput.trim() }),
      });

      const data = await parseJsonResponse(res, "Errore nel recupero delle info del capitolo");
      if (!data.success) {
        throw new Error(data.error || "Impossibile scaricare le info del capitolo dall'URL fornito.");
      }

      setChapterTitle(data.title || "Capitolo");
      setChapterBaseFont(detectChapterBaseFont(chapterUrlInput.trim(), data.title || ""));
      const fetchedPages = data.pages || [];
      if (fetchedPages.length === 0) {
        throw new Error("Nessuna pagina trovata a questo URL.");
      }

      const newChapterPages: ChapterPage[] = fetchedPages.map((p: any, idx: number) => {
        const pIndex = typeof p.index === "number" ? p.index : idx;
        const pNum = pIndex + 1;
        const imgUrl =
          cloudMode && p.src
            ? `/api/chapter-page?src=${encodeURIComponent(p.src)}&referer=${encodeURIComponent(chapterUrlInput.trim())}`
            : `/api/download-chapter-page?url=${encodeURIComponent(chapterUrlInput.trim())}&page_index=${pIndex}`;
        return {
          id: `url_${chapterUrlInput.trim()}_${pIndex}`,
          url: imgUrl,
          sessionId: "",
          filename: `pag_${String(pNum).padStart(3, "0")}.jpg`,
          savedAt: new Date().toISOString(),
          status: "downloaded" as const,
          pageIndex: pIndex,
          chapterUrl: chapterUrlInput.trim(),
          sourceType: "url" as const,
          src: p.src,
          isScrambled: Boolean(p.is_scrambled),
        };
      });

      const detectedFont = detectChapterBaseFont(chapterUrlInput.trim(), data.title || "");
      setChapterPages((prev) => {
        // Unisci mantenendo le pagine già tradotte
        const merged = newChapterPages.map((np) => {
          const existing = prev.find(
            (op) => op.chapterUrl === np.chapterUrl && op.pageIndex === np.pageIndex && op.status === "translated"
          );
          return existing || np;
        });
        if (firebaseEnabled && user) {
          const chId = makeChapterDocId(chapterUrlInput.trim(), data.title || "Capitolo");
          saveChapterMetaToFirestore(chId, {
            title: data.title || "Capitolo",
            sourceUrl: chapterUrlInput.trim(),
            baseFont: detectedFont,
            totalPages: merged.length,
            translatedCount: merged.filter((p) => p.status === "translated").length,
            updatedAt: new Date().toISOString(),
            updatedBy: userLabel,
          }).catch(() => {});
        }
        return merged;
      });
    } catch (err: any) {
      setError(err.message || "Errore scaricamento capitolo.");
    } finally {
      setIsFetchingChapter(false);
    }
  };

  // ─── Carica pagina della galleria nell'Editor ─────────────────────────
  const handleLoadPageIntoEditor = async (page: ChapterPage) => {
    if (loadingPageId) return;
    setLoadingPageId(page.id);
    setError(null);

    try {
      setActiveEditingPageId(page.id);

      // Scarica il blob dell'immagine (con descramble automatico lato browser in Cloud Mode)
      const cloudMode = isCloudStandaloneMode();
      let imgBlob: Blob;
      if (cloudMode && page.src) {
        const res = await apiFetch(
          `/api/chapter-page?src=${encodeURIComponent(page.src)}&referer=${encodeURIComponent(page.chapterUrl || "")}`
        );
        if (!res.ok) throw new Error("Errore recupero immagine della pagina dal proxy cloud.");
        const rawBlob = await res.blob();
        imgBlob = await descrambleBlobIfNeeded(rawBlob, Boolean(page.isScrambled));
      } else if (!cloudMode && page.sourceType === "url" && page.chapterUrl !== undefined && page.pageIndex !== undefined) {
        const res = await apiFetch(
          `/api/download-chapter-page?url=${encodeURIComponent(page.chapterUrl)}&page_index=${page.pageIndex}`
        );
        if (!res.ok) throw new Error("Errore recupero immagine della pagina dal server.");
        imgBlob = await res.blob();
      } else {
        const res = await apiFetch(page.url);
        if (!res.ok) throw new Error("Errore recupero immagine dal server.");
        const rawBlob = await res.blob();
        imgBlob = cloudMode ? await descrambleBlobIfNeeded(rawBlob, Boolean(page.isScrambled)) : rawBlob;
      }

      const newFile = new File([imgBlob], page.filename, { type: "image/jpeg" });
      setFile(newFile);

      // Reset stato sessione e avvia OCR/analisi
      setIsAnalyzing(true);
      setCurrentStep(1);
      setFinalImageUrl(null);
      setSessionRestored(false);
      setBulkScriptText("");
      setScriptApplied(false);
      setLassoPoints([]);
      setIsLassoActive(false);

      const detectedBaseFont = detectChapterBaseFont(
        page.chapterUrl || chapterUrlInput || undefined,
        chapterTitle || undefined,
        page.filename
      );
      setChapterBaseFont(detectedBaseFont);

      if (cloudMode) {
        await runCloudAnalysis(newFile, detectedBaseFont);
      } else {
        const formData = new FormData();
        formData.append("image", newFile);
        formData.append("font_family", detectedBaseFont);
        formData.append("config", JSON.stringify({
          translator: { translator: "gemini", target_lang: "ITA" }
        }));

        const res = await apiFetch("/api/workflow/analyze", {
          method: "POST",
          body: formData,
        });

        const data = await parseJsonResponse(res, "Errore durante l'analisi della pagina");
        if (!data.success) {
          throw new Error(data.error || "Errore durante l'analisi della pagina.");
        }

        setAnnotatedImageUrl(null);
        setCleanImageUrl(null);
        setSessionId(data.session_id);
        setBalloons(data.balloons || []);
        setImageSize({ w: data.image_width, h: data.image_height });
        if (data.balloons && data.balloons.length > 0) {
          setSelectedBalloonId(data.balloons[0].id);
        }
      }

      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      setError(err.message || "Errore nel caricamento della pagina nell'editor.");
    } finally {
      setLoadingPageId(null);
      setIsAnalyzing(false);
    }
  };

  // ─── Salva pagina nel capitolo ─────────────────────────────────────────
  const handleSaveToChapter = () => {
    if (!sessionId || !finalImageUrl) return;
    const cleanUrl = finalImageUrl.split("?")[0];

    if (firebaseEnabled && user) {
      const activePage = chapterPages.find((p) => p.id === activeEditingPageId || p.sessionId === sessionId);
      const sourceUrl = activePage?.chapterUrl || chapterUrlInput.trim() || "";
      const chId = makeChapterDocId(sourceUrl, chapterTitle || "Capitolo");
      const pageIdx = activePage?.pageIndex ?? Math.max(0, chapterPages.length);
      const authorName = userLabel;
      const translatedNow = chapterPages.filter((p) => p.status === "translated" || p.id === activeEditingPageId).length;
      (async () => {
        try {
          // Scrive prima il capitolo padre per soddisfare existsAfter nelle Firestore Rules
          await saveChapterMetaToFirestore(chId, {
            title: chapterTitle || "Capitolo",
            sourceUrl,
            baseFont: chapterBaseFont,
            totalPages: Math.max(chapterPages.length, 1),
            translatedCount: Math.max(translatedNow, 1),
            updatedAt: new Date().toISOString(),
            updatedBy: authorName,
          });
          await savePageStateToFirestore(chId, pageIdx, {
            pageIndex: pageIdx,
            filename: activePage?.filename || `pag_${String(pageIdx + 1).padStart(3, "0")}.jpg`,
            status: "translated",
            chapterUrl: sourceUrl,
            sessionId,
            imageSize,
            balloons,
            updatedAt: new Date().toISOString(),
            updatedBy: authorName,
          });
        } catch {}
      })();
    }

    setChapterPages((prev) => {
      // 1. Se stiamo lavorando su una pagina specifica dal capitolo
      if (activeEditingPageId) {
        const exists = prev.some((p) => p.id === activeEditingPageId);
        if (exists) {
          return prev.map((p) =>
            p.id === activeEditingPageId
              ? {
                  ...p,
                  url: cleanUrl,
                  sessionId,
                  status: "translated",
                  savedAt: new Date().toISOString(),
                }
              : p
          );
        }
      }

      // 2. Se una pagina con questo sessionId esiste già
      const existingIdx = prev.findIndex((p) => p.sessionId === sessionId);
      if (existingIdx >= 0) {
        return prev.map((p, idx) =>
          idx === existingIdx
            ? { ...p, url: cleanUrl, status: "translated", savedAt: new Date().toISOString() }
            : p
        );
      }

      // 3. Nuova pagina caricata da file singolo
      const pageNum = prev.length + 1;
      const filename = `pagina_${String(pageNum).padStart(3, "0")}_${sessionId.slice(0, 8)}.jpg`;
      const newPage: ChapterPage = {
        id: `${sessionId}_${Date.now()}`,
        url: cleanUrl,
        sessionId,
        filename,
        savedAt: new Date().toISOString(),
        status: "translated",
        sourceType: "upload",
      };
      return [...prev, newPage];
    });
  };

  // ─── Rimuovi pagina dal capitolo ──────────────────────────────────────
  const handleRemoveFromChapter = (pageId: string) => {
    setChapterPages((prev) => prev.filter((p) => p.id !== pageId));
    if (activeEditingPageId === pageId) {
      setActiveEditingPageId(null);
    }
  };

  // ─── Riordina pagine nel capitolo ─────────────────────────────────────
  const handleReorderPage = (index: number, direction: "up" | "down") => {
    setChapterPages((prev) => {
      const arr = [...prev];
      const target = direction === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= arr.length) return arr;
      [arr[index], arr[target]] = [arr[target], arr[index]];
      return arr;
    });
  };

  // ─── Download ZIP capitolo completo ───────────────────────────────────
  // ─── Download singola pagina dalla galleria capitolo ─────────────────────
  const handleDownloadGalleryPage = async (page: ChapterPage) => {
    try {
      let imageUrl: string;
      const cloudMode = isCloudStandaloneMode();
      if (page.status === "translated") {
        imageUrl = page.url;
      } else if (cloudMode && page.src) {
        imageUrl = `/api/chapter-page?src=${encodeURIComponent(page.src)}&referer=${encodeURIComponent(page.chapterUrl || "")}`;
      } else if (!cloudMode && page.sourceType === "url" && page.chapterUrl !== undefined && page.pageIndex !== undefined) {
        imageUrl = `/api/download-chapter-page?url=${encodeURIComponent(page.chapterUrl)}&page_index=${page.pageIndex}`;
      } else {
        imageUrl = page.url;
      }
      const res = await apiFetch(imageUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rawBlob = await res.blob();
      const blob =
        cloudMode && page.status !== "translated"
          ? await descrambleBlobIfNeeded(rawBlob, Boolean(page.isScrambled))
          : rawBlob;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = page.filename || `pagina_${page.id}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError("Errore download pagina: " + err.message);
    }
  };

  const handleDownloadChapterZip = async () => {
    if (chapterPages.length === 0) {
      alert("Nessuna pagina nel capitolo!");
      return;
    }
    const translatedCount = chapterPages.filter((p) => p.status === "translated").length;
    const untranslatedCount = chapterPages.length - translatedCount;

    if (untranslatedCount > 0 && translatedCount > 0) {
      const ok = window.confirm(
        `Il capitolo ha ${translatedCount} pagine tradotte e ${untranslatedCount} non tradotte.\n` +
        `Le pagine non tradotte verranno incluse nello ZIP come originali.\n\nContinuare?`
      );
      if (!ok) return;
    } else if (translatedCount === 0) {
      const ok = window.confirm(
        `Nessuna pagina tradotta. Vuoi scaricare tutte le ${chapterPages.length} pagine originali?`
      );
      if (!ok) return;
    }

    setIsDownloadingZip(true);
    try {
      const zip = new JSZip();
      const folderName = chapterTitle ? `capitolo_${chapterTitle.replace(/[^a-zA-Z0-9_-]/g, "_")}` : "capitolo_manga";
      const folder = zip.folder(folderName);
      if (!folder) throw new Error("Errore creazione cartella ZIP");

      for (let i = 0; i < chapterPages.length; i++) {
        const page = chapterPages[i];
        try {
          const cloudMode = isCloudStandaloneMode();
          let imageUrl: string;
          if (page.status === "translated") {
            imageUrl = page.url;
          } else if (cloudMode && page.src) {
            imageUrl = `/api/chapter-page?src=${encodeURIComponent(page.src)}&referer=${encodeURIComponent(page.chapterUrl || "")}`;
          } else if (!cloudMode && page.sourceType === "url" && page.chapterUrl !== undefined && page.pageIndex !== undefined) {
            imageUrl = `/api/download-chapter-page?url=${encodeURIComponent(page.chapterUrl)}&page_index=${page.pageIndex}`;
          } else {
            imageUrl = page.url;
          }
          const response = await apiFetch(imageUrl);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const rawBlob = await response.blob();
          const blob =
            cloudMode && page.status !== "translated"
              ? await descrambleBlobIfNeeded(rawBlob, Boolean(page.isScrambled))
              : rawBlob;
          const arrayBuffer = await blob.arrayBuffer();
          const pageNum = page.pageIndex !== undefined ? page.pageIndex + 1 : i + 1;
          const filename = `pag_${String(pageNum).padStart(3, "0")}.jpg`;
          folder.file(filename, arrayBuffer);
        } catch (e) {
          console.error(`Errore download pagina ${i + 1}:`, e);
        }
      }

      const content = await zip.generateAsync({ type: "blob" });
      const downloadUrl = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `${folderName}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(downloadUrl);
    } catch (err: any) {
      setError("Errore durante la creazione del file ZIP: " + err.message);
    } finally {
      setIsDownloadingZip(false);
    }
  };
  // ─── Download singola pagina ──────────────────────────────────────────
  const handleDownloadFinal = async () => {
    if (!finalImageUrl) return;
    try {
      const res = await apiFetch(finalImageUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `onestudio_${file?.name || "pagina"}_tradotta.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      const a = document.createElement("a");
      a.href = apiUrl(finalImageUrl);
      a.download = `onestudio_${file?.name || "pagina"}_tradotta.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  // ─── Reset sessione corrente ──────────────────────────────────────────
  const handleNewPage = () => {
    localStorage.removeItem(LS_SESSION);
    setSessionId(null);
    setBalloons([]);
    setAnnotatedImageUrl(null);
    setCleanImageUrl(null);
    setFinalImageUrl(null);
    setCurrentStep(1);
    setFile(null);
    setSessionRestored(false);
    setSelectedBalloonId(null);
    setLassoPoints([]);
    setIsLassoActive(false);
  };

  const isCurrentPageSaved = sessionId ? chapterPages.some((p) => p.sessionId === sessionId) : false;

  // ═══════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════
  return (
    <div className="bg-white rounded-2xl border border-indigo-200 shadow-xl overflow-hidden transition-all duration-300">
      {/* Header semplificato: solo Nuova Pagina quando una sessione è attiva */}
      {(sessionId || onClose) && (
        <div className="px-5 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-end gap-2">
          {sessionId && (
            <button
              onClick={handleNewPage}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors text-xs font-semibold flex items-center gap-1.5 shadow-sm"
              title="Inizia una nuova pagina (salva prima il lavoro corrente)"
            >
              <Icon icon="carbon:add-alt" className="w-4 h-4" />
              Nuova Pagina
            </button>
          )}
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-700 transition-colors"
              title="Chiudi Studio"
            >
              <Icon icon="carbon:close" className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {/* Banner ripristino sessione */}
      {sessionRestored && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2 flex items-center gap-2 text-xs text-amber-800">
          <Icon icon="carbon:renew" className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Sessione ripristinata automaticamente.</strong> Il tuo lavoro in corso è stato recuperato dal salvataggio precedente.
          </span>
          <button
            onClick={() => setSessionRestored(false)}
            className="ml-auto text-amber-600 hover:text-amber-900"
          >
            <Icon icon="carbon:close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stepper */}
      <div className="bg-gray-50 border-b border-gray-200 px-6 py-3">
        <div className="grid grid-cols-4 gap-2">
          {[
            { num: 1, label: "1. Individua & Traduci", icon: "carbon:search-locate" },
            { num: 2, label: "2. Pulisci Disegno", icon: "carbon:paint-brush" },
            { num: 3, label: "3. Editor Lettering", icon: "carbon:text-annotation-toggle" },
            { num: 4, label: "4. Renderizza & Scarica", icon: "carbon:download" },
          ].map((st) => (
            <button
              key={st.num}
              onClick={() => {
                if (sessionId || st.num === 1) setCurrentStep(st.num as any);
              }}
              disabled={!sessionId && st.num > 1}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all ${
                currentStep === st.num
                  ? "bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-300"
                  : currentStep > st.num
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "bg-white text-gray-500 border border-gray-200 opacity-60"
              }`}
            >
              <Icon icon={st.icon} className="w-4 h-4 shrink-0" />
              <span className="truncate">{st.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Errori */}
      {error && (
        <div className="m-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center gap-2">
          <Icon icon="carbon:warning" className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Area contenuto */}
      <div className="p-6">
        {/* Schermata iniziale */}
        {!sessionId && (
          <div className="text-center py-10 space-y-4 max-w-md mx-auto">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto flex items-center justify-center">
              <Icon icon="carbon:image" className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-800">Seleziona una pagina per iniziare</h3>
              <p className="text-xs text-gray-500 mt-1">
                L'IA individuerà i balloon cerchiandoli in rosso e ti mostrerà la traduzione editabile.
              </p>
            </div>
            <div>
              <input
                type="file"
                id="studio-file-input"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    setFile(e.target.files[0]);
                  }
                }}
              />
              <label
                htmlFor="studio-file-input"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold cursor-pointer shadow-sm transition-all"
              >
                <Icon icon="carbon:upload" className="w-4 h-4" />
                {file ? `File: ${file.name}` : "Carica Pagina Manga"}
              </label>
            </div>

            {file && (
              <div className="pt-2">
                <button
                  onClick={handleStartAnalysis}
                  disabled={isAnalyzing}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-all disabled:opacity-50"
                >
                  {isAnalyzing ? (
                    <>
                      <Icon icon="carbon:progress-bar-round" className="w-5 h-5 animate-spin" />
                      Analisi OCR & Traduzione Gemini AI in corso...
                    </>
                  ) : (
                    <>
                      <Icon icon="carbon:play-filled" className="w-5 h-5" />
                      1. Individua & Traduci Testo
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* WORKFLOW ATTIVO */}
        {sessionId && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* COLONNA SINISTRA: anteprima grafica */}
            <div className="lg:col-span-7 bg-gray-100 rounded-2xl p-4 border border-gray-200 flex flex-col items-center justify-center min-h-[500px] relative overflow-hidden">
              <div className="w-full flex items-center justify-between pb-3 text-xs">
                <span className="font-semibold text-gray-700 flex items-center gap-2">
                  {currentStep === 1 && "Fase 1: Bounding Box Rossi Rilevati"}
                  {currentStep === 2 && (
                    <>
                      <span>{isCloudStandaloneMode() ? "Fase 2: Pagina Pulita (Cloud AI)" : "Fase 2: Pagina Pulita (Inpainting LaMa)"}</span>
                      {isLassoActive && (
                        <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded text-[10px] font-bold animate-pulse">
                          🖊️ Modalità Lazo Attiva: Traccia l'area da pulire
                        </span>
                      )}
                    </>
                  )}
                  {currentStep === 3 && "Fase 3: Anteprima Lettering Interattivo"}
                  {currentStep === 4 && "Fase 4: Pagina Finale Pronta"}
                </span>

                {/* Controlli specifici per Fase 2: Confronto */}
                {currentStep === 2 && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setShowCleanCompare(!showCleanCompare)}
                      className="px-2.5 py-1 bg-white hover:bg-gray-50 border border-gray-300 rounded-lg text-gray-700 font-medium flex items-center gap-1 shadow-sm transition-colors text-xs"
                    >
                      <Icon icon="carbon:compare" className="w-3.5 h-3.5" />
                      {showCleanCompare ? "Mostra Pulita" : "Mostra Originale con Box"}
                    </button>
                  </div>
                )}
              </div>

              <div ref={containerRef} className="relative max-h-[700px] overflow-auto rounded-lg shadow-md bg-white border border-gray-300 flex items-center justify-center p-2">
                {currentStep === 1 && (
                  <div className="relative inline-block select-none">
                    <img
                      src={annotatedImageUrl || apiUrl(`/api/workflow/image/${sessionId}/annotated`)}
                      alt="Balloon Rilevati"
                      className="block max-h-[650px] w-auto select-none"
                    />
                  </div>
                )}

                {currentStep === 2 && (
                  <div className="relative inline-block select-none">
                    <img
                      src={showCleanCompare ? (annotatedImageUrl || apiUrl(`/api/workflow/image/${sessionId}/annotated`)) : (cleanImageUrl || apiUrl(`/api/workflow/image/${sessionId}/clean?t=${cleanImageKey}`))}
                      alt="Pagina Pulita"
                      className="block max-h-[650px] w-auto select-none"
                    />

                    {/* SVG interattivo per tracciare il lazo */}
                    {isLassoActive && !showCleanCompare && (
                      <svg
                        ref={lassoSvgRef}
                        viewBox={`0 0 ${imageSize.w} ${imageSize.h}`}
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full cursor-crosshair select-none z-30"
                        onMouseDown={handleLassoMouseDown}
                        onMouseMove={handleLassoMouseMove}
                        onMouseUp={handleLassoMouseUp}
                      >
                        {lassoPoints.length > 1 && (
                          <polygon
                            points={lassoPoints
                              .map((p) => `${p.x},${p.y}`)
                              .join(" ")}
                            fill="rgba(239, 68, 68, 0.28)"
                            stroke="rgb(239, 68, 68)"
                            strokeWidth="2.5"
                            strokeDasharray="5 3"
                          />
                        )}
                      </svg>
                    )}
                  </div>
                )}

                {currentStep === 3 && (
                  <div className="relative inline-block select-none">
                    <img
                      src={cleanImageUrl || apiUrl(`/api/workflow/image/${sessionId}/clean?t=${cleanImageKey}`)}
                      alt="Pagina Pulita per Lettering"
                      className="block max-h-[650px] w-auto select-none"
                    />

                    {/* Overlay balloon */}
                    <div ref={imageOverlayRef} className="absolute inset-0">
                      {balloons.map((b) => {
                        const isSelected = selectedBalloonId === b.id;
                        const leftPct = (b.x / imageSize.w) * 100;
                        const topPct = (b.y / imageSize.h) * 100;
                        const widthPct = (b.w / imageSize.w) * 100;
                        const heightPct = (b.h / imageSize.h) * 100;
                        const visualFontSize = Math.max(4, Math.round(b.font_size * displayScale));

                        return (
                          <div
                            key={b.id}
                            style={{
                              left: `${leftPct}%`,
                              top: `${topPct}%`,
                              width: `${widthPct}%`,
                              height: `${heightPct}%`,
                              cursor: "grab",
                              userSelect: "none",
                            }}
                            className={`absolute rounded transition-all flex flex-col items-center justify-center ${
                              isSelected
                                ? "bg-indigo-500/20 ring-2 ring-indigo-600 shadow-md"
                                : "hover:bg-indigo-500/10 hover:ring-1 hover:ring-indigo-400"
                            }`}
                            onClick={() => setSelectedBalloonId(b.id)}
                            onMouseDown={(e) => handleBalloonMouseDown(e, b, imageOverlayRef.current)}
                          >
                            {/* Piccolo indicatore del balloon con font sans-serif pulito (NON copre il testo) */}
                            {isSelected && (
                              <div
                                style={{ fontFamily: "Inter, system-ui, sans-serif" }}
                                className="absolute -top-5 left-0 z-30 font-sans text-[10px] font-bold bg-indigo-600 text-white px-1.5 py-0.5 rounded shadow pointer-events-none select-none tracking-normal uppercase"
                              >
                                #{b.id}
                              </div>
                            )}

                            {/* Handle resize discreto in basso a destra */}
                            {isSelected && inlineEditingId !== b.id && (
                              <div
                                onMouseDown={(e) => handleResizeMouseDown(e, b, imageOverlayRef.current)}
                                style={{ fontFamily: "Inter, system-ui, sans-serif" }}
                                className="absolute -bottom-1 -right-1 w-4 h-4 bg-indigo-600 text-white rounded-br cursor-se-resize flex items-center justify-center text-[9px] shadow select-none z-30 hover:scale-125 transition-transform"
                                title="Trascina per allargare o alzare il box del balloon"
                              >
                                ◢
                              </div>
                            )}

                            {inlineEditingId === b.id ? (
                              <textarea
                                autoFocus
                                value={b.translation}
                                onChange={(e) => handleUpdateTranslation(b.id, e.target.value)}
                                onBlur={() => setInlineEditingId(null)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") setInlineEditingId(null);
                                }}
                                style={{
                                  fontFamily: getBalloonFontFamily(b.font_family),
                                  fontStyle: b.font_style === "italic" ? "italic" : "normal",
                                  fontWeight: b.font_style === "bold" ? "bold" : "normal",
                                  fontSize: `${visualFontSize}px`,
                                  textAlign: b.alignment,
                                  color: "#000000",
                                  backgroundColor: "rgba(255,255,255,0.98)",
                                  width: "100%",
                                  height: "100%",
                                  lineHeight: 1.25,
                                  resize: "none",
                                  boxSizing: "border-box",
                                }}
                                className="p-1 border-2 border-indigo-600 rounded outline-none shadow-xl block z-20"
                                onClick={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                              />
                            ) : (
                              <span
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setInlineEditingId(b.id);
                                }}
                                style={{
                                  fontFamily: getBalloonFontFamily(b.font_family),
                                  fontStyle: b.font_style === "italic" ? "italic" : "normal",
                                  fontWeight: b.font_style === "bold" ? "bold" : "normal",
                                  fontSize: `${visualFontSize}px`,
                                  color: "#000000",
                                  textShadow: "0 0 3px #ffffff, 0 0 5px #ffffff",
                                  lineHeight: 1.25,
                                  whiteSpace: "pre-wrap",
                                  textAlign: b.alignment,
                                }}
                                className="select-none block w-full"
                                title="Doppio clic per modificare direttamente sulla pagina"
                              >
                                {b.translation || "..."}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {currentStep === 4 && finalImageUrl && (
                  <img
                    src={apiUrl(finalImageUrl)}
                    alt="Pagina Finale"
                    className="max-h-[650px] w-auto object-contain shadow-lg"
                  />
                )}
              </div>
            </div>

            {/* COLONNA DESTRA: pannello controllo */}
            <div className="lg:col-span-5 space-y-4">
              {/* STEP 1: Traduzioni & Spazio Unico Script */}
              {currentStep === 1 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-gray-800">
                        1. Traduzioni Rilevate ({balloons.length} balloon)
                      </h4>
                      <p className="text-xs text-gray-500">Modifica o perfeziona le battute in italiano:</p>
                    </div>
                    <button
                      onClick={() => setCurrentStep(2)}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      Avanti (Passo 2)
                      <Icon icon="carbon:arrow-right" className="w-4 h-4" />
                    </button>
                  </div>

                  {/* ─── SPAZIO UNICO: Traduzione già in possesso (Script completo) ─── */}
                  <div className="p-3.5 bg-gradient-to-br from-indigo-50/80 to-blue-50/50 rounded-xl border border-indigo-200 shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                        <Icon icon="carbon:document-import" className="w-4 h-4 text-indigo-600" />
                        <span>Traduzione Già in Possesso (Script Completo)</span>
                      </div>
                      {scriptApplied && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                          ✓ Applicata ai balloon
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-600 leading-snug">
                      Incolla qui la traduzione già pronta (da Word, Notepad o script). Il sistema la distribuirà automaticamente tra i vari balloon:
                    </p>
                    <textarea
                      value={bulkScriptText}
                      onChange={(e) => {
                        setBulkScriptText(e.target.value);
                        setScriptApplied(false);
                      }}
                      placeholder={"Incolla qui il testo intero...\nEs: \n#1 Ciao, come stai?\n#2 Tutto bene grazie\n(oppure semplicemente blocchi di testo separati da righe vuote)"}
                      rows={3}
                      className="w-full p-2.5 text-xs font-sans text-gray-900 bg-white border border-indigo-200 rounded-lg focus:ring-2 focus:ring-indigo-500 shadow-inner"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleApplyBulkScript}
                        disabled={isMatchingScript || !bulkScriptText.trim()}
                        className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                      >
                        {isMatchingScript ? (
                          <>
                            <Icon icon="carbon:progress-bar-round" className="w-3.5 h-3.5 animate-spin" />
                            Riconoscimento in corso...
                          </>
                        ) : (
                          <>
                            <Icon icon="carbon:flash" className="w-3.5 h-3.5" />
                            ⚡ Riconosci & Distribuisci sui Balloon
                          </>
                        )}
                      </button>
                      {bulkScriptText.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setBulkScriptText("");
                            setScriptApplied(false);
                          }}
                          className="text-[11px] text-gray-400 hover:text-gray-600 underline"
                        >
                          Svuota
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Lista singoli balloon */}
                  <div className="max-h-[420px] overflow-y-auto space-y-3 pr-1">
                    {balloons.map((b) => (
                      <div
                        key={b.id}
                        className={`p-3 rounded-xl border transition-all ${
                          selectedBalloonId === b.id
                            ? "border-indigo-400 bg-indigo-50/40 ring-1 ring-indigo-200"
                            : "border-gray-200 bg-white hover:border-gray-300"
                        }`}
                        onClick={() => setSelectedBalloonId(b.id)}
                      >
                        <div className="flex items-center justify-between pb-1.5 text-xs">
                          <span className="font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full">
                            Balloon #{b.id}
                          </span>
                          <span className="text-[11px] text-gray-400 italic truncate max-w-[180px]">
                            {b.original_text}
                          </span>
                        </div>
                        <textarea
                          value={b.translation}
                          onChange={(e) => handleUpdateTranslation(b.id, e.target.value)}
                          rows={2}
                          style={{
                            color: "#111827",
                            backgroundColor: "#ffffff",
                            fontFamily: getBalloonFontFamily(b.font_family),
                            fontStyle: b.font_style === "italic" ? "italic" : "normal",
                            fontWeight: b.font_style === "bold" ? "bold" : "normal",
                          }}
                          className="w-full p-2 text-xs font-sans text-gray-900 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 shadow-inner"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* STEP 2: Inpainting e Pulizia con Strumento Lazo */}
              {currentStep === 2 && (
                <div className="space-y-4 p-5 bg-white rounded-xl border border-gray-200">
                  <div className="space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                      <Icon icon="carbon:paint-brush" className="w-5 h-5" />
                    </div>
                    <h4 className="text-base font-bold text-gray-800">2. Pulizia Balloon & Ricostruzione Disegni</h4>
                  </div>

                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
                    <Icon icon="carbon:checkmark-filled" className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Inpainting automatico completato.</span>
                  </div>

                  {/* ─── BOX STRUMENTO LAZO ─── */}
                  <div className="p-3.5 bg-amber-50/70 rounded-xl border border-amber-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                        <Icon icon="carbon:lasso-polygon" className="w-4 h-4 text-amber-600" />
                        <span>Strumento Lazo per Ritocchi Manuali</span>
                      </div>
                      {isCloudStandaloneMode() && (
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                            weeklyAiCleanUsed >= WEEKLY_AI_CLEAN_LIMIT
                              ? "bg-red-100 text-red-700 border-red-200"
                              : "bg-indigo-50 text-indigo-700 border-indigo-200"
                          }`}
                          title="Limite massimo di 15 ricostruzioni a settimana (si azzera ogni lunedì)"
                        >
                          Clean: {Math.max(0, WEEKLY_AI_CLEAN_LIMIT - weeklyAiCleanUsed)}/{WEEKLY_AI_CLEAN_LIMIT} rimasti
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-600 leading-snug">
                      Se è rimasto del testo sfuggito o una sbavatura nel disegno, attiva il lazo, traccia una sagoma col mouse attorno all'area e premi il tasto qui sotto per forzare la pulizia IA su quell'area:
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsLassoActive(!isLassoActive);
                          setLassoPoints([]);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all ${
                          isLassoActive
                            ? "bg-red-600 text-white ring-2 ring-red-300"
                            : "bg-white hover:bg-gray-50 border border-gray-300 text-gray-700"
                        }`}
                      >
                        <Icon icon="carbon:pen" className="w-3.5 h-3.5" />
                        {isLassoActive ? "Disattiva Lazo" : "Attiva Lazo sulla Pagina"}
                      </button>

                      {isCloudStandaloneMode() && cleanHistory.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const prevImg = cleanHistory[cleanHistory.length - 1];
                            setCleanHistory((h) => h.slice(0, -1));
                            setCleanImageUrl(prevImg);
                            setCleanImageKey(Date.now());
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 shadow-sm transition-all"
                          title="Ripristina lo stato precedente all'ultimo ritocco"
                        >
                          <Icon icon="carbon:undo" className="w-3.5 h-3.5" />
                          Annulla ultimo ritocco
                        </button>
                      )}

                      {lassoPoints.length >= 3 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleExecuteLassoInpaint("white")}
                            disabled={isInpaintingArea}
                            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                            title="Rende l'area perfettamente bianca senza alcuna sbavatura (ideale per i balloon)"
                          >
                            {isInpaintingArea ? (
                              <Icon icon="carbon:progress-bar-round" className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Icon icon="carbon:paint-brush" className="w-3.5 h-3.5" />
                            )}
                            ⚪ Sbianca Balloon (Bianco Puro)
                          </button>

                          <button
                            type="button"
                            onClick={() => handleExecuteLassoInpaint("inpaint")}
                            disabled={
                              isInpaintingArea ||
                              (isCloudStandaloneMode() && weeklyAiCleanUsed >= WEEKLY_AI_CLEAN_LIMIT)
                            }
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                            title={
                              isCloudStandaloneMode() && weeklyAiCleanUsed >= WEEKLY_AI_CLEAN_LIMIT
                                ? "Limite settimanale raggiunto (15/15): si azzera lunedì"
                                : "Ricostruisce disegni, retini e sfondi complessi (max 15/settimana)"
                            }
                          >
                            {isInpaintingArea ? (
                              <Icon icon="carbon:progress-bar-round" className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Icon icon="carbon:clean" className="w-3.5 h-3.5" />
                            )}
                            {isCloudStandaloneMode()
                              ? weeklyAiCleanUsed >= WEEKLY_AI_CLEAN_LIMIT
                                ? "Limite raggiunto (0/15)"
                                : `✨ Ricostruisci Disegno (${Math.max(0, WEEKLY_AI_CLEAN_LIMIT - weeklyAiCleanUsed)}/${WEEKLY_AI_CLEAN_LIMIT})`
                              : "🎨 Ricostruisci Disegno"}
                          </button>

                          <button
                            type="button"
                            onClick={() => setLassoPoints([])}
                            className="text-xs text-gray-400 hover:text-gray-600 underline ml-1"
                          >
                            Annulla selezione
                          </button>
                        </div>
                      )}
                    </div>

                    {error && (
                      <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700 leading-snug break-words">
                        <strong>Errore:</strong> {error}
                      </div>
                    )}
                  </div>

                  <div className="pt-2">
                    <button
                      onClick={() => setCurrentStep(3)}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                    >
                      3. Vai all'Editor di Lettering Interattivo
                      <Icon icon="carbon:arrow-right" className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: Strumenti Lettering (Senza frecce di spostamento) */}
              {currentStep === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-gray-800">3. Strumenti di Formattazione & Lettering</h4>
                      <p className="text-xs text-gray-500">Seleziona un balloon per regolarne font size e allineamento:</p>
                    </div>
                    <button
                      onClick={handleRenderFinal}
                      disabled={isRendering}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                    >
                      {isRendering ? (
                        <>
                          <Icon icon="carbon:progress-bar-round" className="w-4 h-4 animate-spin" />
                          Rendering...
                        </>
                      ) : (
                        <>
                          Renderizza Finale
                          <Icon icon="carbon:arrow-right" className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>

                  {selectedBalloonId && (
                    <div className="p-4 bg-white rounded-xl border border-indigo-200 shadow-sm space-y-3">
                      {(() => {
                        const b = balloons.find((item) => item.id === selectedBalloonId);
                        if (!b) return null;

                        return (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-xs text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-100 flex items-center gap-1">
                                <Icon icon="carbon:drag-horizontal" className="w-3.5 h-3.5" />
                                Balloon #{b.id} — trascina sulla pagina
                              </span>
                              <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg">
                                {(["left", "center", "right"] as const).map((al) => (
                                  <button
                                    key={al}
                                    onClick={() => handleUpdateAlignment(b.id, al)}
                                    className={`p-1 rounded ${
                                      b.alignment === al ? "bg-white text-indigo-600 shadow-sm" : "text-gray-500"
                                    }`}
                                  >
                                    <Icon
                                      icon={
                                        al === "left"
                                          ? "carbon:text-align-left"
                                          : al === "center"
                                          ? "carbon:text-align-center"
                                          : "carbon:text-align-right"
                                      }
                                      className="w-4 h-4"
                                    />
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Selettore Font e Stile */}
                            <div className="p-2.5 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                              {/* Indicatore Font Base Automatico del Capitolo */}
                              <div className="flex items-center justify-between gap-2 text-[10px]">
                                <span className="font-semibold text-gray-500 uppercase">Font Base Capitolo:</span>
                                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-100">
                                  {BASE_FONT_LABELS[chapterBaseFont]}
                                </span>
                              </div>

                              {/* Scelta Font del singolo balloon (Base automatico + Font Extra) */}
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold text-gray-500 uppercase shrink-0">Font:</span>
                                <select
                                  value={
                                    b.font_family && EXTRA_FONT_OPTIONS.some((opt) => opt.id === b.font_family)
                                      ? b.font_family
                                      : chapterBaseFont
                                  }
                                  onChange={(e) => handleUpdateFontFamily(b.id, e.target.value as FontFamily)}
                                  className="flex-1 max-w-[230px] px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-lg font-medium text-gray-800 shadow-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                  <option value={chapterBaseFont}>
                                    Font Base — {chapterBaseFont === "cc-meanwhile" ? "CC Meanwhile" : "Anime Ace"}
                                  </option>
                                  <optgroup label="Font Extra (Urla, Cartelli, Effetti)">
                                    {EXTRA_FONT_OPTIONS.map((opt) => (
                                      <option key={opt.id} value={opt.id}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </optgroup>
                                </select>
                              </div>

                              {/* Scelta Stile Carattere (Regular, Italic, Bold) */}
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold text-gray-500 uppercase shrink-0">Stile:</span>
                                <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-gray-200 shadow-xs">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateFontStyle(b.id, "regular")}
                                    className={`px-2 py-1 text-xs rounded-md transition-all ${
                                      (b.font_style || "regular") === "regular"
                                        ? "bg-indigo-600 text-white font-bold shadow-xs"
                                        : "text-gray-600 hover:text-gray-900 font-medium hover:bg-gray-50"
                                    }`}
                                  >
                                    Regular
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateFontStyle(b.id, "italic")}
                                    className={`px-2 py-1 text-xs rounded-md italic transition-all ${
                                      b.font_style === "italic"
                                        ? "bg-indigo-600 text-white font-bold shadow-xs"
                                        : "text-gray-600 hover:text-gray-900 font-medium hover:bg-gray-50"
                                    }`}
                                  >
                                    Italic
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateFontStyle(b.id, "bold")}
                                    className={`px-2 py-1 text-xs rounded-md font-bold transition-all ${
                                      b.font_style === "bold"
                                        ? "bg-indigo-600 text-white font-bold shadow-xs"
                                        : "text-gray-600 hover:text-gray-900 font-medium hover:bg-gray-50"
                                    }`}
                                  >
                                    Bold
                                  </button>
                                </div>
                              </div>

                              {/* Applica questo font e stile a tutti i balloon */}
                              <div className="pt-0.5 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => handleApplyFontToAll(b.font_family || chapterBaseFont, b.font_style || "regular")}
                                  className="text-[10px] text-indigo-600 hover:text-indigo-800 font-medium hover:underline flex items-center gap-1"
                                >
                                  <Icon icon="carbon:copy" className="w-3 h-3" />
                                  Applica font e stile a tutti i balloon
                                </button>
                              </div>
                            </div>

                            {/* Font + W + H */}
                            <div className="grid grid-cols-3 gap-2">
                              <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-semibold text-gray-500 uppercase">Font</span>
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => handleUpdateStyle(b.id, -2)}
                                    className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center justify-center text-xs transition-colors"
                                  >-</button>
                                  <input
                                    type="number"
                                    min={4}
                                    max={100}
                                    value={b.font_size}
                                    onChange={(e) => {
                                      const v = parseInt(e.target.value, 10);
                                      if (!isNaN(v)) {
                                        setBalloons((prev) =>
                                          prev.map((item) => item.id === b.id ? { ...item, font_size: Math.max(4, v) } : item)
                                        );
                                      }
                                    }}
                                    className="w-10 text-center text-xs font-mono font-bold bg-white border border-gray-300 rounded p-0.5"
                                  />
                                  <button
                                    onClick={() => handleUpdateStyle(b.id, 2)}
                                    className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center justify-center text-xs transition-colors"
                                  >+</button>
                                </div>
                              </div>

                              <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-semibold text-gray-500 uppercase">Larghezza (W)</span>
                                <div className="flex items-center gap-1">
                                  <button onClick={() => handleUpdateDimensions(b.id, -15, 0)} className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center justify-center text-xs transition-colors">-</button>
                                  <span className="text-xs font-mono font-bold w-10 text-center">{b.w}px</span>
                                  <button onClick={() => handleUpdateDimensions(b.id, 15, 0)} className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center justify-center text-xs transition-colors">+</button>
                                </div>
                              </div>

                              <div className="flex flex-col gap-1">
                                <span className="text-[10px] font-semibold text-gray-500 uppercase">Altezza (H)</span>
                                <div className="flex items-center gap-1">
                                  <button onClick={() => handleUpdateDimensions(b.id, 0, -15)} className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center justify-center text-xs transition-colors">-</button>
                                  <span className="text-xs font-mono font-bold w-10 text-center">{b.h}px</span>
                                  <button onClick={() => handleUpdateDimensions(b.id, 0, 15)} className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center justify-center text-xs transition-colors">+</button>
                                </div>
                              </div>
                            </div>

                            {/* Adatta Ovale */}
                            <button
                              type="button"
                              onClick={() => handleFormatOval(b.id)}
                              className="w-full py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all"
                            >
                              <Icon icon="carbon:shape-oval" className="w-4 h-4" />
                              📐 Adatta a Ovale / Ricalcola a Capo (Auto)
                            </button>

                            {/* Modifica testo */}
                            <div>
                              <label className="text-[11px] font-semibold text-gray-500 uppercase block pb-1">
                                Testo del Balloon:
                              </label>
                              <textarea
                                value={b.translation}
                                onChange={(e) => handleUpdateTranslation(b.id, e.target.value)}
                                rows={3}
                                style={{
                                  color: "#111827",
                                  backgroundColor: "#ffffff",
                                  fontFamily: getBalloonFontFamily(b.font_family),
                                  fontStyle: b.font_style === "italic" ? "italic" : "normal",
                                  fontWeight: b.font_style === "bold" ? "bold" : "normal",
                                }}
                                className="w-full p-2.5 text-xs font-sans text-gray-900 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                              />
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}

                  {/* Lista balloon */}
                  <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                    {balloons.map((b) => (
                      <button
                        key={b.id}
                        onClick={() => setSelectedBalloonId(b.id)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between border transition-all ${
                          selectedBalloonId === b.id
                            ? "bg-indigo-50 border-indigo-300 text-indigo-900"
                            : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        <span>Balloon #{b.id}</span>
                        <span className="text-gray-400 text-[11px] truncate max-w-[180px]">{b.translation}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* STEP 4 */}
              {currentStep === 4 && (
                <div className="space-y-3 p-5 bg-white rounded-xl border border-gray-200">
                  <div className="space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <Icon icon="carbon:checkmark-outline" className="w-5 h-5" />
                    </div>
                    <h4 className="text-base font-bold text-gray-800">4. Pagina Renderizzata con Successo!</h4>
                    <p className="text-xs text-gray-600 leading-relaxed">
                      Il lettering Anime Ace è stato fuso con la pagina pulita ad alta definizione.
                    </p>
                  </div>

                  <button
                    onClick={handleDownloadFinal}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-all"
                  >
                    <Icon icon="carbon:download" className="w-5 h-5" />
                    Scarica Pagina JPEG
                  </button>

                  <button
                    onClick={handleSaveToChapter}
                    disabled={isCurrentPageSaved}
                    className={`w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all ${
                      isCurrentPageSaved
                        ? "bg-gray-100 text-gray-400 cursor-default"
                        : "bg-indigo-600 hover:bg-indigo-700 text-white"
                    }`}
                  >
                    <Icon icon={isCurrentPageSaved ? "carbon:checkmark-filled" : "carbon:add-to-artifact"} className="w-5 h-5" />
                    {isCurrentPageSaved ? "✓ Già salvata nel Capitolo" : "📚 Salva nel Capitolo"}
                  </button>

                  <button
                    onClick={() => setCurrentStep(3)}
                    className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Icon icon="carbon:undo" className="w-4 h-4" />
                    Torna all'Editor per Ritocchi
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════
          GALLERIA CAPITOLO — in fondo alla pagina (Bordi Rossi / Verdi)
      ═══════════════════════════════════════════════════════════════════ */}
      <div className="border-t border-gray-200 bg-gray-50/90 px-6 py-6 mt-8">
        {/* Barra Download Capitolo da URL */}
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm mb-5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Icon icon="carbon:cloud-download" className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-800">
                {chapterTitle ? `Capitolo: ${chapterTitle}` : "Scarica Capitolo da URL Web"}
              </h4>
              <p className="text-[11px] text-gray-500">
                Supporta tonarinoyj.jp, shonenjumpplus, comic-walker, ecc.
              </p>
            </div>
          </div>

          <div className="flex-1 max-w-xl flex items-center gap-2">
            <input
              type="text"
              placeholder="Incolla l'URL del capitolo (es. weebcentral.com/chapters/... o tonarinoyj.jp/episode/...)"
              value={chapterUrlInput}
              onChange={(e) => setChapterUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleFetchChapterPages();
              }}
              className="flex-1 px-3 py-2 text-xs text-gray-900 placeholder:text-gray-400 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            />
            <button
              type="button"
              onClick={handleFetchChapterPages}
              disabled={isFetchingChapter || !chapterUrlInput.trim()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 shrink-0"
            >
              {isFetchingChapter ? (
                <>
                  <Icon icon="carbon:progress-bar-round" className="w-4 h-4 animate-spin" />
                  Scaricamento...
                </>
              ) : (
                <>
                  <Icon icon="carbon:download" className="w-4 h-4" />
                  Scarica Info & Pagine
                </>
              )}
            </button>
          </div>
        </div>

        {/* Intestazione Galleria & Progresso */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center">
              <Icon icon="carbon:book" className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-gray-800">
                  Pagine del Capitolo
                </h3>
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                  {chapterPages.length} {chapterPages.length === 1 ? "pagina" : "pagine"}
                </span>
                {chapterPages.length > 0 && (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                    <Icon icon="carbon:checkmark-filled" className="w-3.5 h-3.5 text-emerald-600" />
                    {chapterPages.filter((p) => p.status === "translated").length} tradotte
                  </span>
                )}
                {chapterPages.some((p) => p.status === "downloaded") && (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
                    {chapterPages.filter((p) => p.status === "downloaded").length} da tradurre
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5">
                🔴 Bordo Rosso: scaricata (da tradurre) • 🟢 Bordo Verde: tradotta & salvata • Clicca per caricare nell'editor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            {chapterPages.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadChapterZip}
                  disabled={isDownloadingZip || chapterPages.length === 0}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-40"
                  title="Scarica tutte le pagine del capitolo in ZIP (tradotte + originali)"
                >
                  {isDownloadingZip ? (
                    <>
                      <Icon icon="carbon:progress-bar-round" className="w-4 h-4 animate-spin" />
                      Creazione ZIP...
                    </>
                  ) : (
                    <>
                      <Icon icon="carbon:zip" className="w-4 h-4" />
                      📦 Scarica Capitolo ZIP ({chapterPages.length})
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Svuotare tutta la lista delle pagine del capitolo?")) {
                      setChapterPages([]);
                      setActiveEditingPageId(null);
                    }
                  }}
                  className="px-3 py-2 bg-white hover:bg-red-50 text-red-600 border border-red-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-all"
                  title="Svuota capitolo"
                >
                  <Icon icon="carbon:trash-can" className="w-4 h-4" />
                  Svuota
                </button>
              </>
            )}
          </div>
        </div>

        {/* Barra di Avanzamento */}
        {chapterPages.length > 0 && (
          <div className="w-full bg-gray-200 h-2 rounded-full overflow-hidden mb-5 shadow-inner">
            <div
              className="bg-emerald-500 h-full transition-all duration-500"
              style={{
                width: `${Math.round(
                  (chapterPages.filter((p) => p.status === "translated").length / chapterPages.length) * 100
                )}%`,
              }}
            />
          </div>
        )}

        {/* Griglia Thumbnails Pagine */}
        {chapterPages.length === 0 ? (
          <div className="py-8 text-center text-gray-400 text-xs border border-dashed border-gray-300 rounded-xl bg-white">
            Nessuna pagina ancora scaricata. Incolla un URL del capitolo qui sopra per caricarle tutte!
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
            {chapterPages.map((page, index) => {
              const isTranslated = page.status === "translated";
              const isCurrentlyEditing = activeEditingPageId === page.id;
              const isLoadingThis = loadingPageId === page.id;
              const pageNumber = page.pageIndex !== undefined ? page.pageIndex + 1 : index + 1;

              return (
                <div
                  key={page.id}
                  onClick={() => handleLoadPageIntoEditor(page)}
                  className={`relative group bg-white rounded-xl shadow-sm overflow-hidden transition-all cursor-pointer ${
                    isTranslated
                      ? "border-2 border-emerald-500 hover:shadow-emerald-200/50 hover:shadow-md ring-1 ring-emerald-400/40"
                      : "border-2 border-red-500 hover:shadow-red-200/50 hover:shadow-md ring-1 ring-red-400/40"
                  } ${isCurrentlyEditing ? "ring-4 ring-indigo-500 ring-offset-2 scale-[1.02]" : ""}`}
                >
                  <div className="aspect-[3/4] bg-gray-100 overflow-hidden relative">
                    <img
                      src={apiUrl(page.url)}
                      alt={page.filename}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />

                    {/* Overlay stato caricamento */}
                    {isLoadingThis && (
                      <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white text-xs gap-1 z-20">
                        <Icon icon="carbon:progress-bar-round" className="w-5 h-5 animate-spin" />
                        <span className="text-[10px] font-bold">Caricamento...</span>
                      </div>
                    )}
                  </div>

                  {/* Badge Numero Pagina + Stato Bordo */}
                  <div
                    className={`absolute top-1.5 left-1.5 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow flex items-center gap-1 z-10 ${
                      isTranslated ? "bg-emerald-600" : "bg-red-600 animate-pulse"
                    }`}
                  >
                    <span>Pag. {pageNumber}</span>
                    {isTranslated ? (
                      <Icon icon="carbon:checkmark" className="w-3 h-3 text-white" />
                    ) : (
                      <span className="text-[9px] opacity-90">• Da tradurre</span>
                    )}
                  </div>

                  {/* Badge "In modifica" se attivo */}
                  {isCurrentlyEditing && (
                    <div className="absolute top-1.5 right-1.5 bg-indigo-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow z-10 uppercase">
                      In Editor
                    </div>
                  )}

                  {/* Hover Overlay con pulsante Traduci / Ritocca e riordino */}
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2 p-2 z-10">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleLoadPageIntoEditor(page);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold text-white shadow-md flex items-center gap-1 transition-transform hover:scale-105 ${
                        isTranslated ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"
                      }`}
                    >
                      {isTranslated ? (
                        <>
                          <Icon icon="carbon:edit" className="w-3.5 h-3.5" />
                          Ritocca
                        </>
                      ) : (
                        <>
                          <Icon icon="carbon:play-filled-alt" className="w-3.5 h-3.5" />
                          Traduci
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadGalleryPage(page);
                      }}
                      className="px-3 py-1 rounded-lg text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 shadow-md flex items-center gap-1 transition-transform hover:scale-105"
                      title={isTranslated ? "Scarica pagina tradotta" : "Scarica pagina originale"}
                    >
                      <Icon icon="carbon:download" className="w-3.5 h-3.5" />
                      Scarica
                    </button>

                    <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleReorderPage(index, "up")}
                        disabled={index === 0}
                        className="w-6 h-6 rounded bg-white/90 hover:bg-white text-gray-700 flex items-center justify-center disabled:opacity-30 shadow text-xs"
                        title="Sposta prima"
                      >
                        <Icon icon="carbon:arrow-left" className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReorderPage(index, "down")}
                        disabled={index === chapterPages.length - 1}
                        className="w-6 h-6 rounded bg-white/90 hover:bg-white text-gray-700 flex items-center justify-center disabled:opacity-30 shadow text-xs"
                        title="Sposta dopo"
                      >
                        <Icon icon="carbon:arrow-right" className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveFromChapter(page.id)}
                        className="w-6 h-6 rounded bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow text-xs"
                        title="Rimuovi dal capitolo"
                      >
                        <Icon icon="carbon:close" className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="px-2 py-1 text-[9px] text-gray-600 truncate border-t border-gray-100 font-mono">
                    {page.filename}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
