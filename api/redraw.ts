import crypto from "node:crypto";

const CLOUDFLARE_FLUX_MODEL_CHAIN = [
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/black-forest-labs/flux-2-dev",
  "@cf/black-forest-labs/flux-2-klein-4b",
];

const MAX_WEEKLY_AI_CLEANS = 15;
const QUOTA_COOKIE_NAME = "ose_ai_clean_quota";

// Calcola la chiave settimana ISO (es. "2026-W51", si azzera ogni lunedì UTC)
function getCurrentIsoWeekKey(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function getQuotaSecret(): string {
  return (
    process.env.CLOUDFLARE_API_TOKEN ||
    process.env.GEMINI_API_KEY ||
    "ose-quota-secret"
  ).trim();
}

function signQuotaPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url").slice(0, 24);
}

function readQuotaFromCookie(request: Request, weekKey: string, secret: string): number {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${QUOTA_COOKIE_NAME}=`));
  if (!match) return 0;

  const raw = decodeURIComponent(match.slice(QUOTA_COOKIE_NAME.length + 1));
  const [wk, countStr, sig] = raw.split(".");
  if (!wk || !countStr || !sig || wk !== weekKey) return 0;

  const expected = signQuotaPayload(`${wk}.${countStr}`, secret);
  if (sig !== expected) return 0;

  const count = Number.parseInt(countStr, 10);
  return Number.isFinite(count) && count >= 0 ? count : 0;
}

function buildQuotaCookieHeader(weekKey: string, used: number, secret: string): string {
  const payload = `${weekKey}.${used}`;
  const sig = signQuotaPayload(payload, secret);
  const value = encodeURIComponent(`${payload}.${sig}`);
  return `${QUOTA_COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=691200`;
}

// Dimensioni ottimali per FLUX.2: multipli di 16 tra 256 e 1024 preservando l'aspect ratio
function computeFluxDimensions(rawW?: number, rawH?: number): { width: number; height: number } {
  let w = Math.max(128, Number(rawW || 512));
  let h = Math.max(128, Number(rawH || 512));
  const maxSide = 768;
  const minSide = 256;

  if (Math.max(w, h) > maxSide) {
    const ratio = maxSide / Math.max(w, h);
    w *= ratio;
    h *= ratio;
  } else if (Math.min(w, h) < minSide) {
    const ratio = minSide / Math.min(w, h);
    w *= ratio;
    h *= ratio;
  }

  const snap16 = (v: number) => Math.max(256, Math.min(1024, Math.round(v / 16) * 16));
  return { width: snap16(w), height: snap16(h) };
}

export async function GET(request: Request) {
  const secret = getQuotaSecret();
  const weekKey = getCurrentIsoWeekKey();
  const used = readQuotaFromCookie(request, weekKey, secret);
  return Response.json({
    success: true,
    weekKey,
    limit: MAX_WEEKLY_AI_CLEANS,
    used,
    remaining: Math.max(0, MAX_WEEKLY_AI_CLEANS - used),
    provider: Boolean(process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim())
      ? "cloudflare-flux2"
      : "unconfigured",
  });
}

export async function POST(request: Request) {
  try {
    const cfAccountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
    const cfToken = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
    const secret = getQuotaSecret();

    if (!cfAccountId || !cfToken) {
      return Response.json(
        {
          success: false,
          error: "CLOUDFLARE_ACCOUNT_ID o CLOUDFLARE_API_TOKEN non configurati su Vercel.",
        },
        { status: 500 }
      );
    }

    const weekKey = getCurrentIsoWeekKey();
    const usedSoFar = readQuotaFromCookie(request, weekKey, secret);

    if (usedSoFar >= MAX_WEEKLY_AI_CLEANS) {
      return Response.json(
        {
          success: false,
          limitReached: true,
          weekKey,
          limit: MAX_WEEKLY_AI_CLEANS,
          used: usedSoFar,
          remaining: 0,
          error: `Limite settimanale raggiunto (${usedSoFar}/${MAX_WEEKLY_AI_CLEANS} ricostruzioni usate questa settimana). Il contatore si azzera lunedì.`,
        },
        { status: 200 }
      );
    }

    const body = (await request.json()) as {
      cropBase64?: string;
      maskedCropBase64?: string;
      mimeType?: string;
      cropWidth?: number;
      cropHeight?: number;
    };

    const cropBase64 = (body.cropBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    const maskedBase64 = (body.maskedCropBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cropBase64) {
      return Response.json({ success: false, error: "Ritaglio immagine mancante." }, { status: 400 });
    }

    const mimeType = body.mimeType || "image/png";
    const cropBytes = Buffer.from(cropBase64, "base64");
    const maskedBytes = maskedBase64 ? Buffer.from(maskedBase64, "base64") : null;
    const { width, height } = computeFluxDimensions(body.cropWidth, body.cropHeight);

    const prompt = maskedBytes
      ? "Professional manga redrawer and cleaner. Edit image 0 by removing all text, Japanese characters, letters, speech bubbles or sound effects inside the magenta highlighted area shown in image 1. Seamlessly reconstruct the underlying black-and-white manga line art, screentones, halftones, hatching, shading, and background. Keep everything outside the highlighted area 100% identical in color, brightness, contrast, and alignment. Output only the clean manga artwork with no magenta highlight and no text."
      : "Professional manga redrawer and cleaner. Edit image 0 by removing any text, letters, or sound effects in the center and seamlessly reconstructing the underlying black-and-white manga artwork, line art, screentones, and background. Keep the framing, brightness, and outer regions identical. Output only the clean manga artwork with no text.";

    let lastError = "Nessun modello Cloudflare FLUX.2 disponibile";

    for (const model of CLOUDFLARE_FLUX_MODEL_CHAIN) {
      try {
        const form = new FormData();
        form.append("prompt", prompt);
        form.append("width", String(width));
        form.append("height", String(height));
        form.append("input_image_0", new Blob([cropBytes], { type: mimeType }), "crop.png");
        if (maskedBytes) {
          form.append("input_image_1", new Blob([maskedBytes], { type: "image/png" }), "masked.png");
        }
        if (model.endsWith("dev")) {
          form.append("steps", "20");
        }

        const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
          cfAccountId
        )}/ai/run/${model}`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfToken}`,
          },
          body: form,
        });

        if (!res.ok) {
          const errText = await res.text();
          lastError = `${model} HTTP ${res.status}: ${errText.slice(0, 220)}`;
          continue;
        }

        const contentType = res.headers.get("content-type") || "";
        let imageDataUrl = "";

        if (contentType.includes("application/json")) {
          const data = (await res.json()) as any;
          const imgB64 = data?.result?.image || data?.image;
          if (typeof imgB64 === "string" && imgB64.length > 100) {
            imageDataUrl = imgB64.startsWith("data:") ? imgB64 : `data:image/jpeg;base64,${imgB64}`;
          }
        } else {
          const arrBuf = await res.arrayBuffer();
          if (arrBuf.byteLength > 100) {
            const outMime = contentType.split(";")[0] || "image/jpeg";
            imageDataUrl = `data:${outMime};base64,${Buffer.from(arrBuf).toString("base64")}`;
          }
        }

        if (!imageDataUrl) {
          lastError = `${model}: nessuna immagine generata nella risposta`;
          continue;
        }

        const newUsed = usedSoFar + 1;
        return Response.json(
          {
            success: true,
            model,
            imageDataUrl,
            quota: {
              weekKey,
              limit: MAX_WEEKLY_AI_CLEANS,
              used: newUsed,
              remaining: Math.max(0, MAX_WEEKLY_AI_CLEANS - newUsed),
            },
          },
          {
            headers: {
              "Set-Cookie": buildQuotaCookieHeader(weekKey, newUsed, secret),
            },
          }
        );
      } catch (e: any) {
        lastError = `${model}: ${e?.message || "errore rete"}`;
      }
    }

    return Response.json(
      {
        success: false,
        quota: {
          weekKey,
          limit: MAX_WEEKLY_AI_CLEANS,
          used: usedSoFar,
          remaining: Math.max(0, MAX_WEEKLY_AI_CLEANS - usedSoFar),
        },
        error: `Ricostruzione disegno non riuscita: ${lastError}`,
      },
      { status: 200 }
    );
  } catch (err: any) {
    return Response.json(
      { success: false, error: err?.message || "Errore durante la ricostruzione del disegno." },
      { status: 200 }
    );
  }
}
