// Motore grafico 100% client-side (HTML5 Canvas) per FastScanAI Cloud
// Gestisce descramble GigaViewer, pulizia intelligente balloon bianchi, Lazo Bianco Puro,
// compositing Gemini Image Redraw, formattazione ovale e rendering tipografico HD.

export interface CanvasBalloon {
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
  font_family?: string;
  is_white_balloon?: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FONT_CSS_MAP: Record<string, string> = {
  "anime-ace": "'Anime Ace', sans-serif",
  "cc-meanwhile": "'CC Meanwhile', sans-serif",
  "gill-sans-ext-condensed": "'Gill Sans MT Ext Condensed', sans-serif",
  "gill-sans-ultra-condensed": "'Gill Sans Ultra Condensed', sans-serif",
  impact: "'Impact Custom', Impact, sans-serif",
  "franklin-gothic-cond": "'Franklin Gothic Cond', sans-serif",
  chiller: "'Chiller Custom', cursive",
  rockwell: "'Rockwell Custom', serif",
  "ink-free": "'Ink Free Custom', cursive",
  georgia: "'Georgia Custom', Georgia, serif",
};

export function resolveCanvasCssFont(fontSize: number, fontStyle?: string, fontFamily?: string): string {
  const family = FONT_CSS_MAP[(fontFamily || "anime-ace").toLowerCase()] || FONT_CSS_MAP["anime-ace"];
  const style = fontStyle === "italic" ? "italic" : "normal";
  const weight = fontStyle === "bold" ? "bold" : "normal";
  return `${style} ${weight} ${Math.max(4, Math.round(fontSize))}px ${family}`;
}

export function loadImageElement(src: string | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let objectUrl: string | null = null;
    if (src instanceof Blob) {
      objectUrl = URL.createObjectURL(src);
    }
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (e) => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error("Impossibile decodificare l'immagine."));
    };
    img.src = objectUrl || (src as string);
  });
}

/**
 * Descramble 4x4 GigaViewer (Tonari no Young Jump, Shonen Jump+, Comic Days) su Canvas.
 */
export function descrambleGigaViewerToCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const DIVIDE_NUM = 4;
  const MULTIPLE = 8;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const cellW = Math.floor(w / (DIVIDE_NUM * MULTIPLE)) * MULTIPLE;
  const cellH = Math.floor(h / (DIVIDE_NUM * MULTIPLE)) * MULTIPLE;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  for (let x = 0; x < DIVIDE_NUM; x++) {
    for (let y = 0; y < DIVIDE_NUM; y++) {
      const destX = x * cellW;
      const destY = y * cellH;
      const srcX = y * cellW;
      const srcY = x * cellH;
      ctx.drawImage(img, srcX, srcY, cellW, cellH, destX, destY, cellW, cellH);
    }
  }
  return canvas;
}

export async function descrambleBlobIfNeeded(blob: Blob, isScrambled: boolean): Promise<Blob> {
  if (!isScrambled) return blob;
  const img = await loadImageElement(blob);
  const canvas = descrambleGigaViewerToCanvas(img);
  return new Promise((resolve) => {
    canvas.toBlob((out) => resolve(out || blob), "image/jpeg", 0.95);
  });
}

/**
 * Prepara una copia JPEG leggera (max lato 1600px) per invio rapido a Gemini Vision su Vercel.
 */
export function prepareImageForGeminiVision(img: HTMLImageElement): {
  base64: string;
  mimeType: string;
  originalWidth: number;
  originalHeight: number;
} {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const MAX_SIDE = 1600;
  let targetW = origW;
  let targetH = origH;
  if (Math.max(origW, origH) > MAX_SIDE) {
    const scale = MAX_SIDE / Math.max(origW, origH);
    targetW = Math.round(origW * scale);
    targetH = Math.round(origH * scale);
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
  return { base64, mimeType: "image/jpeg", originalWidth: origW, originalHeight: origH };
}

/**
 * Disegna i riquadri rossi e i badge numerati #1, #2... (Step 1).
 */
export function drawAnnotatedImage(img: HTMLImageElement, balloons: CanvasBalloon[]): string {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  for (const b of balloons) {
    ctx.strokeStyle = "#e61414";
    ctx.lineWidth = Math.max(2, Math.round(w / 320));
    ctx.strokeRect(b.x, b.y, b.w, b.h);

    const badge = `#${b.id}`;
    const fontSize = Math.max(14, Math.round(w / 55));
    ctx.font = `bold ${fontSize}px sans-serif`;
    const tw = ctx.measureText(badge).width;
    const padX = 6;
    const padY = 4;
    const bx = Math.max(2, b.x);
    const by = Math.max(fontSize + padY * 2, b.y);

    ctx.fillStyle = "#e61414";
    ctx.fillRect(bx, by - fontSize - padY * 2, tw + padX * 2, fontSize + padY * 2);
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "bottom";
    ctx.fillText(badge, bx + padX, by - padY);
  }

  return canvas.toDataURL("image/jpeg", 0.92);
}

/**
 * Pulizia automatica intelligente dei balloon bianchi:
 * Rimuove le isole scure (testo/kanji/lettere) dentro i balloon bianchi proteggendo al 100%
 * il bordo nero del balloon (tutto cio' che tocca il perimetro del box resta intatto!).
 */
export function autoCleanWhiteBalloons(img: HTMLImageElement, balloons: CanvasBalloon[]): string {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  for (const b of balloons) {
    if (b.is_white_balloon === false) continue;

    const x0 = Math.max(0, Math.floor(b.x));
    const y0 = Math.max(0, Math.floor(b.y));
    const rw = Math.min(imgW - x0, Math.ceil(b.w));
    const rh = Math.min(imgH - y0, Math.ceil(b.h));
    if (rw < 10 || rh < 10) continue;

    const imgData = ctx.getImageData(x0, y0, rw, rh);
    const data = imgData.data;
    const total = rw * rh;

    // 1. Identifica i pixel non-bianchi (potenziale testo o bordo balloon)
    const isDark = new Uint8Array(total);
    let whiteCount = 0;
    for (let i = 0; i < total; i++) {
      const p = i * 4;
      const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      if (luma < 225) {
        isDark[i] = 1;
      } else {
        whiteCount++;
      }
    }

    // Se meno del 40% del box e' bianco, probabilmente e' su disegno/sfondo: non toccare (l'utente usera' il Lazo!)
    if (whiteCount / total < 0.4) continue;

    // 2. Flood-fill BFS dai 4 bordi del box su tutti i pixel scuri: questi sono bordi/disegni esterni -> PROTETTI
    const protectedDark = new Uint8Array(total);
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;

    const enqueueIfDark = (idx: number) => {
      if (isDark[idx] && !protectedDark[idx]) {
        protectedDark[idx] = 1;
        queue[qTail++] = idx;
      }
    };

    for (let x = 0; x < rw; x++) {
      enqueueIfDark(x);
      enqueueIfDark((rh - 1) * rw + x);
    }
    for (let y = 0; y < rh; y++) {
      enqueueIfDark(y * rw);
      enqueueIfDark(y * rw + (rw - 1));
    }

    while (qHead < qTail) {
      const cur = queue[qHead++];
      const cx = cur % rw;
      const cy = (cur - cx) / rw;
      if (cx > 0) enqueueIfDark(cur - 1);
      if (cx < rw - 1) enqueueIfDark(cur + 1);
      if (cy > 0) enqueueIfDark(cur - rw);
      if (cy < rh - 1) enqueueIfDark(cur + rw);
    }

    // 3. I pixel scuri NON protetti sono il testo interno -> dilata di 2px (senza invadere protectedDark) e sbianca!
    const toErase = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (isDark[i] && !protectedDark[i]) {
        toErase[i] = 1;
      }
    }

    const dilated = new Uint8Array(toErase);
    const radius = 2;
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        if (!toErase[y * rw + x]) continue;
        for (let dy = -radius; dy <= radius; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= rh) continue;
          for (let dx = -radius; dx <= radius; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= rw) continue;
            const nIdx = ny * rw + nx;
            if (!protectedDark[nIdx]) {
              dilated[nIdx] = 1;
            }
          }
        }
      }
    }

    for (let i = 0; i < total; i++) {
      if (dilated[i]) {
        const p = i * 4;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
        data[p + 3] = 255;
      }
    }

    ctx.putImageData(imgData, x0, y0);
  }

  return canvas.toDataURL("image/png");
}

/**
 * Lazo Modalita' 1: riempie di bianco puro (255,255,255) il poligono selezionato (istantaneo!).
 */
export async function applyWhitePolygonToImage(cleanDataUrl: string, points: Point2D[]): Promise<string> {
  const img = await loadImageElement(cleanDataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  if (points.length >= 3) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();
  }

  return canvas.toDataURL("image/png");
}

/**
 * Estrae il ritaglio attorno al Lazo con contesto + versione mascherata in magenta per Gemini Image Redraw.
 */
export async function extractLassoCropForGemini(
  cleanDataUrl: string,
  points: Point2D[]
): Promise<{
  cropBase64: string;
  maskedCropBase64: string;
  cropRect: CropRect;
}> {
  const img = await loadImageElement(cleanDataUrl);
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;

  let minX = imgW;
  let minY = imgH;
  let maxX = 0;
  let maxY = 0;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }

  const selW = Math.max(20, maxX - minX);
  const selH = Math.max(20, maxY - minY);
  const padX = Math.max(64, Math.round(selW * 0.5));
  const padY = Math.max(64, Math.round(selH * 0.5));

  const cx = Math.max(0, Math.floor(minX - padX));
  const cy = Math.max(0, Math.floor(minY - padY));
  const cw = Math.min(imgW - cx, Math.ceil(selW + padX * 2));
  const ch = Math.min(imgH - cy, Math.ceil(selH + padY * 2));

  // Ritaglio pulito
  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = cw;
  cropCanvas.height = ch;
  const cCtx = cropCanvas.getContext("2d")!;
  cCtx.drawImage(img, cx, cy, cw, ch, 0, 0, cw, ch);

  // Ritaglio con maschera magenta evidenziata sul poligono esatto del Lazo
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = cw;
  maskCanvas.height = ch;
  const mCtx = maskCanvas.getContext("2d")!;
  mCtx.drawImage(cropCanvas, 0, 0);
  mCtx.save();
  mCtx.beginPath();
  mCtx.moveTo(points[0].x - cx, points[0].y - cy);
  for (let i = 1; i < points.length; i++) {
    mCtx.lineTo(points[i].x - cx, points[i].y - cy);
  }
  mCtx.closePath();
  mCtx.fillStyle = "rgba(255, 0, 200, 0.55)";
  mCtx.fill();
  mCtx.strokeStyle = "rgba(255, 0, 128, 0.95)";
  mCtx.lineWidth = 2;
  mCtx.stroke();
  mCtx.restore();

  return {
    cropBase64: cropCanvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, ""),
    maskedCropBase64: maskCanvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, ""),
    cropRect: { x: cx, y: cy, w: cw, h: ch },
  };
}

/**
 * Reincolla il risultato di Gemini Image Redraw SOLO dentro il poligono del Lazo,
 * mantenendo il resto della pagina 100% intatto pixel-per-pixel!
 */
export async function compositeRedrawIntoClean(
  cleanDataUrl: string,
  points: Point2D[],
  redrawnDataUrl: string,
  cropRect: CropRect
): Promise<string> {
  const [baseImg, redrawnImg] = await Promise.all([
    loadImageElement(cleanDataUrl),
    loadImageElement(redrawnDataUrl),
  ]);

  const imgW = baseImg.naturalWidth || baseImg.width;
  const imgH = baseImg.naturalHeight || baseImg.height;

  const canvas = document.createElement("canvas");
  canvas.width = imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(baseImg, 0, 0);

  // Layer patch con clipping morbido sul poligono del Lazo
  const patchCanvas = document.createElement("canvas");
  patchCanvas.width = cropRect.w;
  patchCanvas.height = cropRect.h;
  const pCtx = patchCanvas.getContext("2d")!;

  // Disegna la maschera poligonale sfumata di 2px per fusione invisibile
  pCtx.save();
  pCtx.filter = "blur(2px)";
  pCtx.beginPath();
  pCtx.moveTo(points[0].x - cropRect.x, points[0].y - cropRect.y);
  for (let i = 1; i < points.length; i++) {
    pCtx.lineTo(points[i].x - cropRect.x, points[i].y - cropRect.y);
  }
  pCtx.closePath();
  pCtx.fillStyle = "#ffffff";
  pCtx.fill();
  pCtx.restore();

  pCtx.globalCompositeOperation = "source-in";
  pCtx.drawImage(redrawnImg, 0, 0, cropRect.w, cropRect.h);

  ctx.drawImage(patchCanvas, cropRect.x, cropRect.y);
  return canvas.toDataURL("image/png");
}

/**
 * Formattazione ovale/capsula lato client usando le vere metriche del font caricato.
 */
export function formatTextToOvalClient(
  text: string,
  width: number,
  height: number,
  fontSize: number = 20,
  fontStyle: string = "regular",
  fontFamily: string = "anime-ace"
): { text: string; font_size: number } {
  const raw = String(text || "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[—–]/g, "-")
    .replace(/-\s*\n\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return { text: "", font_size: fontSize };

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const words = raw.split(" ");
  const curFs = Math.max(8, Math.round(fontSize));

  const a = (Math.max(30, width) * 0.78) / 2.0;
  const b = (Math.max(20, height) * 0.80) / 2.0;
  const isVertical = height > 1.25 * width;

  for (let fs = curFs; fs >= 6; fs--) {
    ctx.font = resolveCanvasCssFont(fs, fontStyle, fontFamily);
    const lh = Math.round(fs * 1.25);
    const maxLines = Math.max(1, Math.floor((2 * b) / lh));

    for (let numLines = 1; numLines <= maxLines; numLines++) {
      const totalH = numLines * lh;
      const allowedWidths: number[] = [];
      for (let i = 0; i < numLines; i++) {
        const y = -totalH / 2 + (i + 0.5) * lh;
        const yNorm = Math.min(0.95, Math.abs(y) / Math.max(1, b));
        let rowW: number;
        if (isVertical) {
          if (yNorm <= 0.65) {
            rowW = 2 * a;
          } else {
            const cap = (yNorm - 0.65) / 0.35;
            rowW = 2 * a * Math.sqrt(Math.max(0.18, 1 - cap * cap));
          }
        } else {
          rowW = 2 * a * Math.sqrt(Math.max(0.1, 1 - yNorm * yNorm));
        }
        allowedWidths.push(Math.max(fs * 2.2, rowW));
      }

      const lines: string[] = Array(numLines).fill("");
      let lineIdx = 0;
      let failed = false;

      for (const word of words) {
        let placed = false;
        while (lineIdx < numLines) {
          const candidate = lines[lineIdx] ? `${lines[lineIdx]} ${word}` : word;
          if (ctx.measureText(candidate).width <= allowedWidths[lineIdx]) {
            lines[lineIdx] = candidate;
            placed = true;
            break;
          }
          if (!lines[lineIdx]) {
            // Parola singola troppo larga per questa riga
            lineIdx++;
          } else {
            lineIdx++;
          }
        }
        if (!placed) {
          failed = true;
          break;
        }
      }

      if (!failed) {
        const cleanLines = lines.map((l) => l.trim()).filter(Boolean);
        return { text: cleanLines.join("\n"), font_size: fs };
      }
    }
  }

  return { text: raw, font_size: Math.max(8, Math.min(curFs, 12)) };
}

/**
 * Rendering finale HD su Canvas HTML5 con veri font TTF, corsivo/grassetto e outline bianco.
 */
export async function renderBalloonsOnCleanCanvas(
  cleanDataUrl: string,
  balloons: CanvasBalloon[]
): Promise<string> {
  if (typeof document !== "undefined" && document.fonts) {
    await document.fonts.ready;
  }

  const img = await loadImageElement(cleanDataUrl);
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;

  const canvas = document.createElement("canvas");
  canvas.width = imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  for (const b of balloons) {
    const rawText = String(b.translation || "").trim();
    if (!rawText) continue;

    let fs = Math.max(4, Math.round(b.font_size || 18));
    const style = b.font_style || "regular";
    const fam = b.font_family || "anime-ace";
    ctx.font = resolveCanvasCssFont(fs, style, fam);

    let lines = rawText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const needsReformat =
      (lines.length <= 1 && rawText.split(/\s+/).length > 1) ||
      lines.some((l) => ctx.measureText(l).width > b.w * 1.05);

    if (needsReformat) {
      const formatted = formatTextToOvalClient(rawText, b.w, b.h, fs, style, fam);
      lines = formatted.text
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      fs = formatted.font_size;
      ctx.font = resolveCanvasCssFont(fs, style, fam);
    }

    if (!lines.length) continue;

    const lineHeight = Math.round(fs * 1.25);
    const totalHeight = lines.length * lineHeight;
    const startY = b.y + (b.h - totalHeight) / 2 + lineHeight / 2;

    let anchorX = b.x + b.w / 2;
    if (b.alignment === "left") {
      anchorX = b.x + 4;
      ctx.textAlign = "left";
    } else if (b.alignment === "right") {
      anchorX = b.x + b.w - 4;
      ctx.textAlign = "right";
    } else {
      ctx.textAlign = "center";
    }

    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(2, Math.round(fs * 0.16));
    ctx.fillStyle = "#000000";

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      ctx.strokeText(line, anchorX, y);
      ctx.fillText(line, anchorX, y);
    });
  }

  return canvas.toDataURL("image/jpeg", 0.96);
}
