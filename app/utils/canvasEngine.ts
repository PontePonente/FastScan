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
 * Lazo Modalita' 2 (100% GRATUITA nel browser):
 * Criminisi Exemplar-Based Manga Inpainting su HTML5 Canvas.
 * Ricostruisce retini (halftone), linee di china e sfondi complessi copiando patch reali
 * dalle aree pulite adiacenti con priorita' isophote (prolungamento linee/bordi).
 */
export async function inpaintMangaAreaClient(
  cleanDataUrl: string,
  points: Point2D[]
): Promise<string> {
  if (points.length < 3) return cleanDataUrl;

  const baseImg = await loadImageElement(cleanDataUrl);
  const imgW = baseImg.naturalWidth || baseImg.width;
  const imgH = baseImg.naturalHeight || baseImg.height;

  // 1. Calcola bounding box del poligono + margine generoso di contesto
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

  const selW = Math.max(16, maxX - minX);
  const selH = Math.max(16, maxY - minY);
  const pad = Math.max(72, Math.min(140, Math.round(Math.max(selW, selH) * 0.75)));

  const cx = Math.max(0, Math.floor(minX - pad));
  const cy = Math.max(0, Math.floor(minY - pad));
  const cw = Math.min(imgW - cx, Math.ceil(selW + pad * 2));
  const ch = Math.min(imgH - cy, Math.ceil(selH + pad * 2));

  // Scala temporaneamente solo se il ritaglio supera 340px (per velocita' ~0.3s)
  const MAX_WORK_DIM = 340;
  const scale = Math.min(1, MAX_WORK_DIM / Math.max(cw, ch));
  const w = Math.max(24, Math.round(cw * scale));
  const h = Math.max(24, Math.round(ch * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const wCtx = workCanvas.getContext("2d")!;
  wCtx.drawImage(baseImg, cx, cy, cw, ch, 0, 0, w, h);
  const imgData = wCtx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // 2. Rasterizza maschera binaria del poligono del lazo
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mCtx = maskCanvas.getContext("2d")!;
  mCtx.fillStyle = "#000000";
  mCtx.fillRect(0, 0, w, h);
  mCtx.beginPath();
  mCtx.moveTo((points[0].x - cx) * scale, (points[0].y - cy) * scale);
  for (let i = 1; i < points.length; i++) {
    mCtx.lineTo((points[i].x - cx) * scale, (points[i].y - cy) * scale);
  }
  mCtx.closePath();
  mCtx.fillStyle = "#ffffff";
  mCtx.fill();
  mCtx.strokeStyle = "#ffffff";
  mCtx.lineWidth = 2; // leggera dilatazione 1px per rimuovere bordi anti-alias del testo
  mCtx.stroke();

  const maskPixels = mCtx.getImageData(0, 0, w, h).data;
  const total = w * h;
  const origMask = new Uint8Array(total);
  const mask = new Uint8Array(total);
  const confidence = new Float32Array(total);

  let remaining = 0;
  for (let i = 0; i < total; i++) {
    if (maskPixels[i * 4] > 127) {
      origMask[i] = 1;
      mask[i] = 1;
      confidence[i] = 0;
      remaining++;
    } else {
      confidence[i] = 1;
    }
  }

  if (remaining === 0 || remaining >= total - 36) {
    return cleanDataUrl;
  }

  // 3. Patch radius 3..5 (7x7 .. 11x11: ideale per retini manga + linee di china)
  const R = Math.max(3, Math.min(5, Math.round(Math.min(selW, selH) * scale * 0.08)));

  // Precalcola centri patch sorgenti 100% fuori dalla maschera originale
  const sourceValid = new Uint8Array(total);
  for (let y = R; y < h - R; y++) {
    for (let x = R; x < w - R; x++) {
      let clean = 1;
      for (let dy = -R; dy <= R && clean; dy++) {
        const row = (y + dy) * w;
        for (let dx = -R; dx <= R; dx++) {
          if (origMask[row + x + dx]) {
            clean = 0;
            break;
          }
        }
      }
      sourceValid[y * w + x] = clean;
    }
  }

  const lumAt = (x: number, y: number): number => {
    const p = (y * w + x) * 4;
    return 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  };

  // 4. Loop principale Criminisi Exemplar-Based Inpainting
  const maxIterations = Math.ceil(remaining / Math.max(1, R)) + 400;
  const searchRadius = Math.max(48, Math.min(96, Math.round(Math.max(w, h) * 0.45)));

  for (let iter = 0; iter < maxIterations && remaining > 0; iter++) {
    // 4a. Trova il pixel sul fronte con priorita' massima P(p) = C(p) * D(p)
    let bestPx = -1;
    let bestPy = -1;
    let bestPriority = -1;
    let bestConf = 0;

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        if (!mask[idx]) continue;
        // Deve essere adiacente (4-connesso) ad almeno un pixel noto
        if (mask[idx - 1] && mask[idx + 1] && mask[idx - w] && mask[idx + w]) continue;

        // Normale al bordo della maschera
        const nx = (mask[idx + 1] ? 1 : 0) - (mask[idx - 1] ? 1 : 0);
        const ny = (mask[idx + w] ? 1 : 0) - (mask[idx - w] ? 1 : 0);
        const nLen = Math.hypot(nx, ny) || 1;
        const unx = nx / nLen;
        const uny = ny / nLen;

        // Confidenza media C(p) e gradiente massimo nella patch
        let cSum = 0;
        let cCount = 0;
        let maxGradSq = -1;
        let maxGx = 0;
        let maxGy = 0;

        const y0 = Math.max(1, y - R);
        const y1 = Math.min(h - 2, y + R);
        const x0 = Math.max(1, x - R);
        const x1 = Math.min(w - 2, x + R);

        for (let py = y0; py <= y1; py++) {
          const pRow = py * w;
          for (let px = x0; px <= x1; px++) {
            const pIdx = pRow + px;
            cCount++;
            if (!mask[pIdx]) {
              cSum += confidence[pIdx];
              if (!mask[pIdx - 1] && !mask[pIdx + 1] && !mask[pIdx - w] && !mask[pIdx + w]) {
                const gx = (lumAt(px + 1, py) - lumAt(px - 1, py)) * 0.5;
                const gy = (lumAt(px, py + 1) - lumAt(px, py - 1)) * 0.5;
                const gSq = gx * gx + gy * gy;
                if (gSq > maxGradSq) {
                  maxGradSq = gSq;
                  maxGx = gx;
                  maxGy = gy;
                }
              }
            }
          }
        }

        const cTerm = cCount > 0 ? cSum / cCount : 0;
        // Isophote I⊥ = (-gy, gx)
        const dTerm = Math.abs(-maxGy * unx + maxGx * uny) / 255 + 0.08;
        const priority = cTerm * dTerm;

        if (priority > bestPriority) {
          bestPriority = priority;
          bestPx = x;
          bestPy = y;
          bestConf = cTerm;
        }
      }
    }

    if (bestPx < 0) break;

    // 4b. Raccoglie gli offset noti nella patch target per velocizzare il matching SSD
    const knownOffsets: number[] = [];
    for (let dy = -R; dy <= R; dy++) {
      const ty = bestPy + dy;
      if (ty < 0 || ty >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const tx = bestPx + dx;
        if (tx < 0 || tx >= w) continue;
        if (!mask[ty * w + tx]) {
          knownOffsets.push(dx, dy);
        }
      }
    }

    const evalSource = (sx: number, sy: number, currentBest: number): number => {
      const distSq = (sx - bestPx) * (sx - bestPx) + (sy - bestPy) * (sy - bestPy);
      // Leggera preferenza per texture/retini vicini
      let err = distSq * 0.35;
      if (err >= currentBest) return currentBest + 1;

      for (let k = 0; k < knownOffsets.length; k += 2) {
        const dx = knownOffsets[k];
        const dy = knownOffsets[k + 1];
        const tPos = ((bestPy + dy) * w + (bestPx + dx)) * 4;
        const sPos = ((sy + dy) * w + (sx + dx)) * 4;
        const dr = data[tPos] - data[sPos];
        const dg = data[tPos + 1] - data[sPos + 1];
        const db = data[tPos + 2] - data[sPos + 2];
        err += dr * dr + dg * dg + db * db;
        if (err >= currentBest) return currentBest + 1;
      }
      return err;
    };

    // Ricerca coarse (passo 2) nella finestra locale attorno a (bestPx, bestPy)
    const syMin = Math.max(R, bestPy - searchRadius);
    const syMax = Math.min(h - 1 - R, bestPy + searchRadius);
    const sxMin = Math.max(R, bestPx - searchRadius);
    const sxMax = Math.min(w - 1 - R, bestPx + searchRadius);

    let bestSx = -1;
    let bestSy = -1;
    let bestErr = Number.POSITIVE_INFINITY;

    for (let sy = syMin; sy <= syMax; sy += 2) {
      const sRow = sy * w;
      for (let sx = sxMin; sx <= sxMax; sx += 2) {
        if (!sourceValid[sRow + sx]) continue;
        const e = evalSource(sx, sy, bestErr);
        if (e < bestErr) {
          bestErr = e;
          bestSx = sx;
          bestSy = sy;
        }
      }
    }

    // Fallback globale se la finestra locale non aveva sorgenti valide
    if (bestSx < 0) {
      for (let sy = R; sy < h - R; sy += 3) {
        const sRow = sy * w;
        for (let sx = R; sx < w - R; sx += 3) {
          if (!sourceValid[sRow + sx]) continue;
          const e = evalSource(sx, sy, bestErr);
          if (e < bestErr) {
            bestErr = e;
            bestSx = sx;
            bestSy = sy;
          }
        }
      }
    }

    // Raffinamento fine +-1px attorno al miglior candidato
    if (bestSx >= 0) {
      const rx0 = Math.max(R, bestSx - 1);
      const rx1 = Math.min(w - 1 - R, bestSx + 1);
      const ry0 = Math.max(R, bestSy - 1);
      const ry1 = Math.min(h - 1 - R, bestSy + 1);
      for (let sy = ry0; sy <= ry1; sy++) {
        for (let sx = rx0; sx <= rx1; sx++) {
          if (!sourceValid[sy * w + sx]) continue;
          const e = evalSource(sx, sy, bestErr);
          if (e < bestErr) {
            bestErr = e;
            bestSx = sx;
            bestSy = sy;
          }
        }
      }
    }

    if (bestSx < 0) break;

    // 4c. Copia i pixel mancanti dalla patch sorgente migliore
    let filledAny = false;
    for (let dy = -R; dy <= R; dy++) {
      const ty = bestPy + dy;
      const sy = bestSy + dy;
      if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const tx = bestPx + dx;
        const sx = bestSx + dx;
        if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
        const tIdx = ty * w + tx;
        if (mask[tIdx]) {
          const tPos = tIdx * 4;
          const sPos = (sy * w + sx) * 4;
          data[tPos] = data[sPos];
          data[tPos + 1] = data[sPos + 1];
          data[tPos + 2] = data[sPos + 2];
          data[tPos + 3] = 255;
          mask[tIdx] = 0;
          confidence[tIdx] = bestConf;
          remaining--;
          filledAny = true;
        }
      }
    }

    if (!filledAny) break;
  }

  wCtx.putImageData(imgData, 0, 0);

  // 5. Ricomposizione HD sull'immagine originale SOLO dentro il poligono del lazo
  return compositeRedrawIntoClean(
    cleanDataUrl,
    points,
    workCanvas.toDataURL("image/png"),
    { x: cx, y: cy, w: cw, h: ch }
  );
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
