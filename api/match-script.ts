const TEXT_MODEL_CHAIN = [
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.5-flash",
  "gemini-flash-latest",
];

export async function POST(request: Request) {
  try {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    const body = (await request.json()) as {
      script_text?: string;
      balloons?: { id: number; original_text?: string; translation?: string }[];
    };

    const scriptText = (body.script_text || "").trim();
    const balloons = body.balloons || [];
    if (!scriptText || balloons.length === 0) {
      return Response.json({ success: false, error: "Copione o balloon vuoti." });
    }

    if (!apiKey) {
      const blocks = scriptText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      return Response.json({
        success: true,
        matches: balloons.map((b, i) => ({
          id: b.id,
          translation: (blocks[i] || b.translation || "").toLowerCase(),
        })),
      });
    }

    const balloonListText = balloons
      .map((b) => `ID ${b.id} | Originale: "${b.original_text || ""}" | Bozza: "${b.translation || ""}"`)
      .join("\n");

    const prompt = `Abbina le battute del copione italiano fornito qui sotto ai balloon numerati della pagina manga.
Usa ESATTAMENTE le parole del copione italiano per il balloon corrispondente.

BALLOON DELLA PAGINA:
${balloonListText}

COPIONE ITALIANO:
${scriptText}

Rispondi SOLO con JSON valido:
{"matches": [{"id": 1, "translation": "testo italiano dal copione"}]}`;

    for (const model of TEXT_MODEL_CHAIN) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
          }),
        });
        if (!res.ok) continue;

        const data = (await res.json()) as any;
        const txt = data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || "").join("").trim() || "";
        const parsed = JSON.parse(txt);
        const matches = Array.isArray(parsed?.matches) ? parsed.matches : [];
        if (matches.length > 0) {
          return Response.json({
            success: true,
            matches: matches.map((m: any) => ({
              id: Number(m.id),
              translation: String(m.translation || "").trim().toLowerCase(),
            })),
          });
        }
      } catch {}
    }

    // Fallback posizionale
    const blocks = scriptText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    return Response.json({
      success: true,
      matches: balloons.map((b, i) => ({
        id: b.id,
        translation: (blocks[i] || b.translation || "").toLowerCase(),
      })),
    });
  } catch (err: any) {
    return Response.json({ success: false, error: err?.message || "Errore distribuzione copione." });
  }
}
