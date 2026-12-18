import crypto from "node:crypto";

const IMAGE_EDIT_MODEL_CHAIN = [
  "gemini-3.1-flash-lite-image",
  "gemini-2.5-flash-image",
  "gemini-3.1-flash-image-preview",
  "gemini-3.1-flash-image",
  "gemini-3-pro-image-preview",
];

const MAX_WEEKLY_AI_CLEANS = 5;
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

export async function GET(request: Request) {
  const apiKey = (process.env.GEMINI_API_KEY || "ose-quota-secret").trim();
  const weekKey = getCurrentIsoWeekKey();
  const used = readQuotaFromCookie(request, weekKey, apiKey);
  return Response.json({
    success: true,
    weekKey,
    limit: MAX_WEEKLY_AI_CLEANS,
    used,
    remaining: Math.max(0, MAX_WEEKLY_AI_CLEANS - used),
  });
}

export async function POST(request: Request) {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      return Response.json(
        { success: false, error: "GEMINI_API_KEY non configurata su Vercel." },
        { status: 500 }
      );
    }

    const weekKey = getCurrentIsoWeekKey();
    const usedSoFar = readQuotaFromCookie(request, weekKey, apiKey);

    if (usedSoFar >= MAX_WEEKLY_AI_CLEANS) {
      return Response.json(
        {
          success: false,
          limitReached: true,
          weekKey,
          limit: MAX_WEEKLY_AI_CLEANS,
          used: usedSoFar,
          remaining: 0,
          error: `Limite settimanale raggiunto (${usedSoFar}/${MAX_WEEKLY_AI_CLEANS} clean IA usati questa settimana). Il contatore si azzera lunedì.`,
        },
        { status: 200 }
      );
    }

    const body = (await request.json()) as {
      cropBase64?: string;
      maskedCropBase64?: string;
      mimeType?: string;
      preferredModel?: string;
    };

    const cropBase64 = (body.cropBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    const maskedBase64 = (body.maskedCropBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cropBase64) {
      return Response.json({ success: false, error: "Ritaglio immagine mancante." }, { status: 400 });
    }

    const mimeType = body.mimeType || "image/png";
    const envImageModel = (process.env.GEMINI_IMAGE_MODEL || "").trim();
    const modelsToTry = Array.from(
      new Set([body.preferredModel, envImageModel, ...IMAGE_EDIT_MODEL_CHAIN].filter(Boolean) as string[])
    );

    const instruction = maskedBase64
      ? `You are a professional manga redrawer and cleaner.
Image 1 is the original manga crop. Image 2 shows the exact region to clean highlighted in semi-transparent bright magenta/red.
Task: Completely remove all text, letters, Japanese kanji/kana, or sound effects inside the highlighted magenta/red region, and seamlessly reconstruct the underlying manga artwork, black ink lines, screentones, halftones, hatching, or clean white speech bubble background.
CRITICAL RULES:
- Keep everything outside the highlighted region 100% identical in style, contrast, and alignment.
- Output ONLY the cleaned image at the exact same framing and aspect ratio as Image 1, with NO magenta highlight remaining and NO new text added.`
      : `You are a professional manga redrawer and cleaner.
Remove any text, characters, or sound effects in the center of this manga crop and seamlessly reconstruct the underlying black-and-white manga line art, screentones, or white bubble background. Keep the framing and outer edges identical. Output only the cleaned image with no text.`;

    const parts: any[] = [
      { text: instruction },
      { inlineData: { mimeType, data: cropBase64 } },
    ];
    if (maskedBase64) {
      parts.push({ inlineData: { mimeType: "image/png", data: maskedBase64 } });
    }

    let lastError = "Nessun modello Gemini Image disponibile";

    for (const model of modelsToTry) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              responseModalities: ["IMAGE", "TEXT"],
              temperature: 0.25,
            },
            safetySettings: [
              { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
              { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
              { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
              { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
            ],
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          lastError = `${model} HTTP ${res.status}: ${errText.slice(0, 220)}`;
          continue;
        }

        const data = (await res.json()) as any;
        const respParts = data?.candidates?.[0]?.content?.parts || [];
        const imgPart = respParts.find((p: any) => p?.inlineData?.data);

        if (!imgPart?.inlineData?.data) {
          lastError = `${model}: nessuna immagine generata nella risposta`;
          continue;
        }

        const newUsed = usedSoFar + 1;
        const outMime = imgPart.inlineData.mimeType || "image/png";

        return Response.json(
          {
            success: true,
            model,
            imageDataUrl: `data:${outMime};base64,${imgPart.inlineData.data}`,
            quota: {
              weekKey,
              limit: MAX_WEEKLY_AI_CLEANS,
              used: newUsed,
              remaining: Math.max(0, MAX_WEEKLY_AI_CLEANS - newUsed),
            },
          },
          {
            headers: {
              "Set-Cookie": buildQuotaCookieHeader(weekKey, newUsed, apiKey),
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
        error: `Redraw Gemini Image non riuscito (verifica che il progetto della chiave su Google AI Studio non sia in Free Tier con quota 0): ${lastError}`,
      },
      { status: 200 }
    );
  } catch (err: any) {
    return Response.json(
      { success: false, error: err?.message || "Errore durante il redraw Gemini." },
      { status: 200 }
    );
  }
}
