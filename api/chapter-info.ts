const HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "ja,en-US;q=0.9,en;q=0.8,it;q=0.7",
};

interface ExtractedPage {
  index: number;
  src: string;
  width: number;
  height: number;
  is_scrambled: boolean;
}

function unescapeHtml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function fetchWeebCentral(url: string): Promise<{ title: string; pages: ExtractedPage[] }> {
  const cleanUrl = url.trim().split("?")[0].replace(/\/+$/, "");
  const mId = cleanUrl.match(/\/chapters\/([A-Za-z0-9_-]+)/);
  if (!mId) {
    throw new Error("URL WeebCentral non valido. Deve contenere /chapters/{id}");
  }
  const chapterId = mId[1];

  let title = `WeebCentral Chapter ${chapterId}`;
  try {
    const mainRes = await fetch(cleanUrl, { headers: HEADERS });
    if (mainRes.ok) {
      const mainHtml = await mainRes.text();
      const mTitle = mainHtml.match(/<title>([^<]+)<\/title>/i);
      if (mTitle) {
        title = mTitle[1]
          .replace(/\|\s*Weeb Central/gi, "")
          .replace(/Weeb Central/gi, "")
          .replace(/^[\s|\-\t\n\r]+|[\s|\-\t\n\r]+$/g, "");
      }
    }
  } catch {}

  const imagesUrl = `https://weebcentral.com/chapters/${chapterId}/images?is_prev=False`;
  const imgsRes = await fetch(imagesUrl, {
    headers: { ...HEADERS, Referer: cleanUrl },
  });
  if (!imgsRes.ok) {
    throw new Error(`WeebCentral ha risposto HTTP ${imgsRes.status}`);
  }
  const imgsHtml = await imgsRes.text();

  const pages: ExtractedPage[] = [];
  const imgTags = imgsHtml.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgTags) {
    const mSrc = tag.match(/src=["'](https?:\/\/[^"']+)["']/i);
    if (mSrc && !mSrc[1].includes("broken_image")) {
      pages.push({
        index: pages.length,
        src: mSrc[1],
        width: 0,
        height: 0,
        is_scrambled: false,
      });
    }
  }
  return { title, pages };
}

async function fetchGigaViewer(url: string): Promise<{ title: string; pages: ExtractedPage[] }> {
  const res = await fetch(url.trim(), { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`Impossibile leggere la pagina (HTTP ${res.status})`);
  }
  const rawHtml = await res.text();

  let title = "Manga Chapter";
  const mTitle = rawHtml.match(/<title>([^<]+)<\/title>/i);
  if (mTitle) {
    title = mTitle[1].split("|")[0].trim();
  }

  let match =
    rawHtml.match(/id=['"]episode-json['"][^>]*data-value=(['"])([\s\S]*?)\1/) ||
    rawHtml.match(/data-value=(['"])([\s\S]*?)\1[^>]*id=['"]episode-json['"]/) ||
    rawHtml.match(/data-json=(['"])([\s\S]*?)\1[^>]*class=['"][^'"]*js-readable-product/) ||
    rawHtml.match(/class=['"][^'"]*js-readable-product[^'"]*['"][^>]*data-json=(['"])([\s\S]*?)\1/);

  const pages: ExtractedPage[] = [];
  if (match && match[2]) {
    const jsonStr = unescapeHtml(match[2]);
    const data = JSON.parse(jsonStr);
    const rp = data?.readableProduct || {};
    if (rp.title) title = String(rp.title);
    const rawPages = rp?.pageStructure?.pages || [];
    for (const p of rawPages) {
      if ((p?.type === "main" || !p?.type) && p?.src) {
        pages.push({
          index: pages.length,
          src: String(p.src),
          width: Number(p.width || 0),
          height: Number(p.height || 0),
          is_scrambled: true,
        });
      }
    }
  }

  return { title, pages };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { url?: string };
    const url = (body?.url || "").trim();
    if (!url || !url.startsWith("http")) {
      return Response.json({ success: false, error: "Inserisci un URL valido (http/https)." }, { status: 400 });
    }

    const lower = url.toLowerCase();
    let result: { title: string; pages: ExtractedPage[] };

    if (lower.includes("weebcentral.com")) {
      result = await fetchWeebCentral(url);
    } else if (
      lower.includes("tonarinoyj.jp") ||
      lower.includes("shonenjumpplus.com") ||
      lower.includes("comic-days.com") ||
      lower.includes("viewer")
    ) {
      result = await fetchGigaViewer(url);
    } else if (url.includes("/chapters/")) {
      try {
        result = await fetchWeebCentral(url);
      } catch {
        result = await fetchGigaViewer(url);
      }
    } else {
      result = await fetchGigaViewer(url);
    }

    if (!result.pages.length) {
      return Response.json({
        success: false,
        error: "Nessuna pagina trovata nell'URL fornito. Verifica che sia un link diretto al capitolo.",
      });
    }

    return Response.json({
      success: true,
      title: result.title,
      total_pages: result.pages.length,
      pages: result.pages,
    });
  } catch (err: any) {
    return Response.json(
      { success: false, error: err?.message || "Errore durante l'estrazione del capitolo." },
      { status: 200 }
    );
  }
}
