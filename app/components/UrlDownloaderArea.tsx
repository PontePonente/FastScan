import React, { useState } from "react";
import { Icon } from "@iconify/react";
import { apiFetch } from "@/utils/api";

interface UrlDownloaderAreaProps {
  onImportFiles: (files: File[]) => void;
}

interface ChapterPage {
  index: number;
  width?: number;
  height?: number;
}

export const UrlDownloaderArea: React.FC<UrlDownloaderAreaProps> = ({ onImportFiles }) => {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [chapterTitle, setChapterTitle] = useState<string | null>(null);
  const [pages, setPages] = useState<ChapterPage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isOpen, setIsOpen] = useState(true);

  // Scarica le info del capitolo dall'URL
  const handleFetchChapter = async () => {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    setSaveSuccess(null);
    setChapterTitle(null);
    setPages([]);

    try {
      const res = await apiFetch("/api/download-chapter-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });

      const data = await res.json();
      if (data.success) {
        setChapterTitle(data.title);
        setPages(data.pages || []);
      } else {
        setError(data.error || "Impossibile estrarre le pagine da questo URL.");
      }
    } catch (err: any) {
      setError(err?.message || "Errore di connessione al server.");
    } finally {
      setLoading(false);
    }
  };

  // Importa le pagine direttamente nella coda di traduzione di FastScanAI
  const handleImportToTranslator = async () => {
    if (pages.length === 0 || !url) return;
    setIsImporting(true);
    setError(null);

    try {
      const downloadedFiles: File[] = [];

      for (let i = 0; i < pages.length; i++) {
        const pageRes = await apiFetch(
          `/api/download-chapter-page?url=${encodeURIComponent(url.trim())}&page_index=${i}`
        );
        if (!pageRes.ok) throw new Error(`Errore scaricamento pagina ${i + 1}`);

        const blob = await pageRes.blob();
        const fileName = `page_${String(i + 1).padStart(2, "0")}.jpg`;
        const file = new File([blob], fileName, { type: "image/jpeg" });
        downloadedFiles.push(file);
      }

      onImportFiles(downloadedFiles);
      setSaveSuccess(`Importate con successo ${downloadedFiles.length} pagine nel traduttore!`);
    } catch (err: any) {
      setError(`Errore durante l'importazione: ${err.message}`);
    } finally {
      setIsImporting(false);
    }
  };

  // Salva tutte le pagine JPEG in una cartella su disco
  const handleSaveToFolder = async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    setSaveSuccess(null);

    try {
      const res = await apiFetch("/api/save-chapter-to-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), folder_name: chapterTitle || undefined }),
      });

      const data = await res.json();
      if (data.success) {
        setSaveSuccess(`Salvate ${data.saved_count} pagine JPEG in:\n${data.folder}`);
      } else {
        setError(data.error || "Errore durante il salvataggio nella cartella.");
      }
    } catch (err: any) {
      setError(err?.message || "Errore durante la richiesta di salvataggio.");
    } finally {
      setLoading(false);
    }
  };

  // Scarica ZIP
  const handleDownloadZip = async () => {
    if (!url) return;
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch("/api/download-chapter-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });

      if (!res.ok) throw new Error("Errore nella generazione dello ZIP");

      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = `${chapterTitle || "manga_chapter"}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err: any) {
      setError(err?.message || "Errore scaricamento ZIP.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border border-indigo-100 rounded-xl bg-white shadow-sm overflow-hidden transition-all duration-200 h-full flex flex-col">
      {/* Header */}
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="px-4 py-3 bg-gradient-to-r from-indigo-50/70 to-white flex items-center justify-between cursor-pointer hover:bg-indigo-50 transition-colors select-none border-b border-indigo-100/60"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Icon icon="carbon:cloud-download" className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-900 text-sm">
                Scarica da URL (Tonari no YJ / Web)
              </span>
              {pages.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-green-100 text-green-700">
                  {pages.length} pag.
                </span>
              )}
            </div>
          </div>
        </div>

        <button type="button" className="text-gray-400 hover:text-indigo-600 p-1">
          <Icon icon={isOpen ? "carbon:chevron-up" : "carbon:chevron-down"} className="w-4 h-4" />
        </button>
      </div>

      {/* Contenuto */}
      {isOpen && (
        <div className="p-4 bg-white space-y-3 flex-1 flex flex-col">
          {/* Campo URL con pulsante */}
          <div className="flex gap-2">
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Incolla URL (es. https://tonarinoyj.jp/episode/...)"
              style={{ color: "#111827", backgroundColor: "#ffffff" }}
              className="flex-1 px-3 py-2 text-xs font-sans text-gray-900 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 placeholder-gray-400 shadow-inner"
            />
            <button
              type="button"
              onClick={handleFetchChapter}
              disabled={loading || !url.trim()}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 shrink-0 shadow-sm"
            >
              {loading ? (
                <>
                  <Icon icon="carbon:progress-bar-round" className="w-3.5 h-3.5 animate-spin" />
                  Caricamento...
                </>
              ) : (
                <>
                  <Icon icon="carbon:download" className="w-3.5 h-3.5" />
                  Carica Pagine
                </>
              )}
            </button>
          </div>

          {/* Errori / Feedback */}
          {error && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs flex items-center gap-2">
              <Icon icon="carbon:warning" className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {saveSuccess && (
            <div className="p-2.5 bg-green-50 border border-green-200 rounded-lg text-green-800 text-xs flex items-start gap-2 whitespace-pre-line">
              <Icon icon="carbon:checkmark-filled" className="w-4 h-4 text-green-600 mt-0.5 shrink-0" />
              <span>{saveSuccess}</span>
            </div>
          )}

          {/* Dettagli Capitolo Estratto */}
          {pages.length > 0 && (
            <div className="p-3 bg-indigo-50/50 rounded-lg border border-indigo-100 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-gray-800 truncate max-w-[280px]">
                    {chapterTitle || "Capitolo Manga"}
                  </h4>
                  <p className="text-[11px] text-gray-500">
                    {pages.length} pagine pronte e decifrate
                  </p>
                </div>
                <span className="text-[10px] bg-green-100 text-green-800 font-semibold px-2 py-0.5 rounded-full">
                  Pronto
                </span>
              </div>

              {/* Pulsanti di Azione */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleImportToTranslator}
                  disabled={isImporting || loading}
                  className="w-full px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm disabled:opacity-50"
                  title="Importa direttamente le immagini nella schermata principale per tradurle subito"
                >
                  {isImporting ? (
                    <>
                      <Icon icon="carbon:progress-bar-round" className="w-3.5 h-3.5 animate-spin" />
                      Importazione in corso...
                    </>
                  ) : (
                    <>
                      <Icon icon="carbon:add-alt" className="w-3.5 h-3.5" />
                      Importa nel Traduttore
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleSaveToFolder}
                  disabled={loading || isImporting}
                  className="w-full px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm disabled:opacity-50"
                  title="Salva tutte le pagine come file JPEG nella cartella del progetto"
                >
                  <Icon icon="carbon:folder" className="w-3.5 h-3.5" />
                  Salva in Cartella JPEG
                </button>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleDownloadZip}
                  disabled={loading || isImporting}
                  className="text-xs text-indigo-700 hover:text-indigo-900 font-medium flex items-center gap-1"
                >
                  <Icon icon="carbon:zip" className="w-3.5 h-3.5" />
                  Oppure scarica come archivio .ZIP
                </button>
              </div>
            </div>
          )}

          {/* Messaggio guida quando non ci sono ancora pagine */}
          {pages.length === 0 && !loading && (
            <div className="text-[11px] text-gray-500 bg-gray-50 p-2.5 rounded-lg border border-gray-200/80 flex items-start gap-2">
              <Icon icon="carbon:information" className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
              <span>
                Inserisci il link di un capitolo (es. Tonari no Young Jump). FastScanAI estrarrà le pagine in alta risoluzione ricomponendo automaticamente le tessere protette (descramble).
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
