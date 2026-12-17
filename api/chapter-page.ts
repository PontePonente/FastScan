const HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
};

export async function GET(request: Request) {
  try {
    const reqUrl = new URL(request.url);
    const src = (reqUrl.searchParams.get("src") || "").trim();
    const referer = (reqUrl.searchParams.get("referer") || "").trim();

    if (!src || (!src.startsWith("http://") && !src.startsWith("https://"))) {
      return new Response("Parametro src mancante o non valido", { status: 400 });
    }

    const headers: Record<string, string> = { ...HEADERS };
    if (referer && (referer.startsWith("http://") || referer.startsWith("https://"))) {
      headers["Referer"] = referer;
    }

    const imgRes = await fetch(src, { headers });
    if (!imgRes.ok) {
      return new Response(`Errore download immagine (HTTP ${imgRes.status})`, { status: imgRes.status });
    }

    const contentType = imgRes.headers.get("content-type") || "image/jpeg";
    const buf = await imgRes.arrayBuffer();

    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  } catch (err: any) {
    return new Response(`Errore proxy immagine: ${err?.message || "sconosciuto"}`, { status: 500 });
  }
}
