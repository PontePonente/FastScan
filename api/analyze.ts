const VISION_MODEL_CHAIN = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.5-flash",
  "gemini-flash-latest",
];

interface RawGeminiBalloon {
  box_2d?: number[];
  original_text?: string;
  translation?: string;
  is_white_balloon?: boolean;
  font_style?: string;
}

function extractJsonArray(text: string): RawGeminiBalloon[] {
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.balloons)) return parsed.balloons;
  } catch {}

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    const parsed = JSON.parse(fenced[1].trim());
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.balloons)) return parsed.balloons;
  }

  const start = trimmed.indexOf("[");
  const end = trimmed.lastIndexOf("]");
  if (start >= 0 && end > start) {
    const parsed = JSON.parse(trimmed.slice(start, end + 1));
    if (Array.isArray(parsed)) return parsed;
  }
  return [];
}

export async function POST(request: Request) {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      return Response.json(
        { success: false, error: "GEMINI_API_KEY non configurata nelle Environment Variables di Vercel." },
        { status: 500 }
      );
    }

    const body = (await request.json()) as {
      imageBase64?: string;
      mimeType?: string;
      imageWidth?: number;
      imageHeight?: number;
      fontFamily?: string;
    };

    const imageBase64 = (body.imageBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!imageBase64) {
      return Response.json({ success: false, error: "Immagine mancante." }, { status: 400 });
    }

    const mimeType = body.mimeType || "image/jpeg";
    const imgW = Math.max(100, Number(body.imageWidth || 800));
    const imgH = Math.max(100, Number(body.imageHeight || 1200));
    const fontFamily = (body.fontFamily || "anime-ace").trim().toLowerCase();

    const prompt = `Sei un esperto traduttore ed editor di manga giapponesi/inglesi verso l'italiano.
Analizza questa pagina manga e individua TUTTI i balloon di dialogo, box narrativi e testi parlati (ignora eventuali piccole onomatopee grafiche SFX disegnate a mano a meno che non siano testo leggibile importante).

Per ogni balloon trovato, restituisci un oggetto JSON nell'array "balloons" in ordine di lettura manga (da destra a sinistra, dall'alto in basso) con:
- "box_2d": [ymin, xmin, ymax, xmax] coordinate normalizzate tra 0 e 1000 che racchiudono l'intera area interna del balloon (leggermente piu' ampia del testo, incorporando il balloon).
- "original_text": il testo originale esatto presente nel balloon.
- "translation": traduzione naturale, scorrevole e fedele in italiano (stile manga professionale, senza commenti extra).
- "is_white_balloon": true se il testo e' dentro un balloon a sfondo bianco/chiaro uniforme; false se il testo e' direttamente sopra un disegno, retino o sfondo scuro.
- "font_style": "bold" se e' un urlo/enfasi forte, "italic" se e' un pensiero/voce fuori campo/sussurro, altrimenti "regular".

Rispondi ESCLUSIVAMENTE con JSON valido nel formato:
{"balloons": [{"box_2d": [ymin, xmin, ymax, xmax], "original_text": "...", "translation": "...", "is_white_balloon": true, "font_style": "regular"}]}`;

    const envModel = (process.env.GEMINI_MODEL || "").trim();
    const modelsToTry = Array.from(new Set([envModel, ...VISION_MODEL_CHAIN].filter(Boolean)));

    let lastError = "Nessun modello Gemini disponibile";
    let rawBalloons: RawGeminiBalloon[] | null = null;
    let usedModel = "";

    for (const model of modelsToTry) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType, data: imageBase64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.35,
              responseMimeType: "application/json",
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
          lastError = `${model} HTTP ${res.status}: ${errText.slice(0, 180)}`;
          continue;
        }

        const data = (await res.json()) as any;
        const textOut =
          data?.candidates?.[0]?.content?.parts
            ?.map((p: any) => p?.text || "")
            .join("")
            .trim() || "";

        if (!textOut) {
          lastError = `${model}: risposta vuota`;
          continue;
        }

        rawBalloons = extractJsonArray(textOut);
        usedModel = model;
        break;
      } catch (e: any) {
        lastError = `${model}: ${e?.message || "errore rete"}`;
      }
    }

    if (rawBalloons === null) {
      return Response.json({ success: false, error: `Errore Gemini Vision: ${lastError}` }, { status: 200 });
    }

    const balloons = rawBalloons
      .filter((b) => Array.isArray(b.box_2d) && b.box_2d.length === 4)
      .map((b, idx) => {
        const [ymin, xmin, ymax, xmax] = b.box_2d!.map((n) => Math.max(0, Math.min(1000, Number(n) || 0)));
        const x1 = Math.round((Math.min(xmin, xmax) / 1000) * imgW);
        const y1 = Math.round((Math.min(ymin, ymax) / 1000) * imgH);
        const x2 = Math.round((Math.max(xmin, xmax) / 1000) * imgW);
        const y2 = Math.round((Math.max(ymin, ymax) / 1000) * imgH);

        // Piccolo margine esterno (+1%, 2-4px) per incorporare bene il balloon
        const rawW = Math.max(30, x2 - x1);
        const rawH = Math.max(30, y2 - y1);
        const padX = Math.max(2, Math.min(4, Math.round(rawW * 0.01)));
        const padY = Math.max(2, Math.min(4, Math.round(rawH * 0.01)));

        const bx = Math.max(0, x1 - padX);
        const by = Math.max(0, y1 - padY);
        const bw = Math.min(imgW - bx, rawW + padX * 2);
        const bh = Math.min(imgH - by, rawH + padY * 2);

        const estFontSize = Math.max(12, Math.min(26, Math.round(Math.min(bw, bh) * 0.16)));
        const styleRaw = String(b.font_style || "regular").toLowerCase();
        const fontStyle = styleRaw === "italic" || styleRaw === "bold" ? styleRaw : "regular";

        return {
          id: idx + 1,
          x: bx,
          y: by,
          w: bw,
          h: bh,
          original_text: String(b.original_text || "").trim(),
          translation: String(b.translation || "").trim().toLowerCase(),
          font_size: estFontSize,
          alignment: "center" as const,
          font_style: fontStyle,
          font_family: fontFamily,
          is_white_balloon: b.is_white_balloon !== false,
        };
      });

    return Response.json({
      success: true,
      model: usedModel,
      total_balloons: balloons.length,
      balloons,
      image_width: imgW,
      image_height: imgH,
    });
  } catch (err: any) {
    return Response.json(
      { success: false, error: err?.message || "Errore durante l'analisi Gemini." },
      { status: 200 }
    );
  }
}
