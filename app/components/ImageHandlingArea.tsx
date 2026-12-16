import React, { useState, useEffect } from "react";
import { Icon } from "@iconify/react";
import type { FileStatus } from "@/types";
import { getStatusInfo } from "@/utils/statusProgress";
import PreviewImage from "./PreviewImage";

export interface ImageHandlingAreaProps {
  files: File[];
  fileStatuses: Map<string, FileStatus>;
  isProcessing: boolean;
  isProcessingAllFinished: boolean;

  handleFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleDrop: (e: React.DragEvent<HTMLLabelElement>) => void;
  handleSubmit: () => void;
  clearForm: () => void;
  removeFile: (fileName: string) => void;
}

export const ImageHandlingArea: React.FC<ImageHandlingAreaProps> = ({
  files,
  fileStatuses,
  isProcessing,
  isProcessingAllFinished,
  handleFileChange,
  handleDrop,
  handleSubmit,
  clearForm,
  removeFile,
}) => {
  // Timer e calcolo progressione globale
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (isProcessing) {
      interval = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } else if (isProcessingAllFinished) {
      // mantiene l'ultimo tempo
    } else {
      setElapsedSeconds(0);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isProcessing, isProcessingAllFinished]);

  // Calcolo statistiche globali
  const totalFiles = files.length;
  let finishedCount = 0;
  let totalPercentageSum = 0;

  files.forEach((file) => {
    const status = fileStatuses.get(file.name);
    const info = getStatusInfo(
      status?.status || null,
      status?.progress || null,
      status?.queuePos || null,
      status?.error || null
    );
    if (info.isFinished) {
      finishedCount++;
    }
    totalPercentageSum += info.percentage;
  });

  const overallPercentage =
    totalFiles > 0 ? Math.round(totalPercentageSum / totalFiles) : 0;

  // Stima del tempo rimanente
  const estimatedTotalSeconds =
    overallPercentage > 5
      ? Math.round((elapsedSeconds / overallPercentage) * 100)
      : 0;
  const estimatedRemainingSeconds = Math.max(
    0,
    estimatedTotalSeconds - elapsedSeconds
  );

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins}m ${s < 10 ? "0" : ""}${s}s`;
  };

  return (
    <div className="space-y-6 max-w-[1200px] mx-auto">
      {/* Area di Caricamento (Drag & Drop) */}
      {!isProcessing && (
        <form>
          <label
            htmlFor="file-upload-main"
            className="block p-6 border-2 border-dashed border-indigo-300 hover:border-indigo-500 bg-indigo-50/40 hover:bg-indigo-50/70 rounded-xl cursor-pointer transition-all duration-200"
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onDragEnter={(e) => e.preventDefault()}
            onDragLeave={(e) => e.preventDefault()}
          >
            <div className="text-center py-4">
              <div className="inline-flex p-3 bg-indigo-100 rounded-full text-indigo-600 mb-3 shadow-sm">
                <Icon icon="carbon:cloud-upload" className="w-8 h-8" />
              </div>
              <div className="text-lg font-semibold text-gray-800">
                {files.length > 0
                  ? "Trascina altre pagine o clicca per aggiungerne"
                  : "Trascina qui le pagine del fumetto o clicca per selezionarle"}
              </div>
              <div className="mt-1 text-sm text-gray-500">
                Supporta file PNG, JPG, JPEG, WebP (singoli o selezioni multiple)
              </div>
            </div>
            <input
              id="file-upload-main"
              type="file"
              multiple
              accept="image/png,image/jpeg,image/bmp,image/webp"
              className="hidden"
              onChange={handleFileChange}
            />
          </label>
        </form>
      )}

      {/* Barra di Avanzamento Globale & Controlli */}
      {files.length > 0 && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xl font-bold text-gray-800 flex items-center gap-2">
                <span>Pagine caricate:</span>
                <span className="text-indigo-600 font-extrabold">
                  {files.length}
                </span>
                {isProcessing && (
                  <span className="text-sm font-medium bg-indigo-100 text-indigo-700 px-3 py-0.5 rounded-full animate-pulse">
                    Traduzione in corso...
                  </span>
                )}
                {isProcessingAllFinished && (
                  <span className="text-sm font-medium bg-emerald-100 text-emerald-700 px-3 py-0.5 rounded-full flex items-center gap-1">
                    <Icon icon="carbon:checkmark-filled" className="w-4 h-4" />
                    Tutte le pagine completate!
                  </span>
                )}
              </div>
              <div className="text-sm text-gray-500 mt-0.5">
                {finishedCount} di {totalFiles} pagine pronte • {overallPercentage}% completato
                {isProcessing && elapsedSeconds > 0 && (
                  <span>
                    {" "}• Tempo trascorso: {formatTime(elapsedSeconds)}
                    {estimatedRemainingSeconds > 0 && (
                      <span> • Stima rimanente: ~{formatTime(estimatedRemainingSeconds)}</span>
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* Pulsanti di Azione Principali */}
            <div className="flex items-center gap-3">
              {!isProcessing && !isProcessingAllFinished && (
                <>
                  <button
                    type="button"
                    onClick={clearForm}
                    className="px-4 py-3 text-sm font-medium text-gray-600 hover:text-red-600 bg-gray-100 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    Svuota tutto
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white font-bold rounded-lg shadow-md hover:shadow-lg transition-all text-base transform active:scale-95"
                  >
                    <Icon icon="carbon:play-filled" className="w-5 h-5" />
                    AVVIA TRADUZIONE ({files.length} {files.length === 1 ? "PAGINA" : "PAGINE"})
                  </button>
                </>
              )}

              {isProcessing && (
                <div className="flex items-center gap-2 text-indigo-600 font-semibold px-4 py-2 bg-indigo-50 rounded-lg">
                  <Icon icon="carbon:circle-dash" className="w-5 h-5 animate-spin" />
                  Elaborazione in corso...
                </div>
              )}

              {isProcessingAllFinished && (
                <button
                  type="button"
                  onClick={clearForm}
                  className="flex items-center gap-2 px-6 py-3 bg-gray-800 hover:bg-gray-900 text-white font-bold rounded-lg shadow transition-all"
                >
                  <Icon icon="carbon:restart" className="w-5 h-5" />
                  Nuova Traduzione
                </button>
              )}
            </div>
          </div>

          {/* Barra grafica di progresso globale */}
          <div className="w-full bg-gray-200 rounded-full h-3.5 overflow-hidden shadow-inner">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isProcessingAllFinished
                  ? "bg-emerald-500"
                  : "bg-gradient-to-r from-blue-500 via-indigo-600 to-purple-600"
              }`}
              style={{ width: `${Math.max(overallPercentage, isProcessing ? 5 : 0)}%` }}
            />
          </div>
        </div>
      )}

      {/* Griglia delle Pagine con Barre di Avanzamento Individuali */}
      {files.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
          {files.map((file, index) => {
            const status = fileStatuses.get(file.name);
            const statusInfo = getStatusInfo(
              status?.status || null,
              status?.progress || null,
              status?.queuePos || null,
              status?.error || null
            );

            return (
              <div
                key={file.name}
                className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col transition-all hover:shadow-md"
              >
                {/* Header card pagina */}
                <div className="p-3.5 bg-gray-50 border-b flex items-center justify-between">
                  <div className="flex items-center gap-2 truncate max-w-[80%]">
                    <span className="flex-shrink-0 w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center justify-center">
                      {index + 1}
                    </span>
                    <span className="text-sm font-semibold text-gray-800 truncate" title={file.name}>
                      {file.name}
                    </span>
                  </div>

                  {!isProcessing && !isProcessingAllFinished && (
                    <button
                      type="button"
                      onClick={() => removeFile(file.name)}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      title="Rimuovi questa pagina"
                    >
                      <Icon icon="carbon:trash-can" className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Area Anteprima Immagine */}
                <div className="relative w-full h-[360px] bg-gray-900/5 flex items-center justify-center overflow-hidden">
                  <PreviewImage
                    file={file}
                    result={status?.result as File | null}
                  />

                  {/* Overlay durante l'elaborazione */}
                  {status && status.status !== "finished" && !statusInfo.isError && (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-white text-center">
                      <Icon icon="carbon:circle-dash" className="w-10 h-10 animate-spin text-indigo-400 mb-3" />
                      <div className="font-semibold text-base mb-1">
                        {statusInfo.label}
                      </div>
                      <div className="text-xs text-indigo-200">
                        {statusInfo.percentage}% completato
                      </div>
                    </div>
                  )}

                  {/* Overlay Errore */}
                  {statusInfo.isError && (
                    <div className="absolute inset-0 bg-red-950/80 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-white text-center">
                      <Icon icon="carbon:warning-filled" className="w-10 h-10 text-red-400 mb-2" />
                      <div className="font-bold text-sm text-red-200">
                        {statusInfo.label}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer card con stato e barra di progresso individuale */}
                <div className="p-4 space-y-2 bg-white mt-auto">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-gray-700 flex items-center gap-1.5">
                      {statusInfo.isFinished && (
                        <Icon icon="carbon:checkmark-filled" className="w-4 h-4 text-emerald-500" />
                      )}
                      {statusInfo.isError && (
                        <Icon icon="carbon:warning-filled" className="w-4 h-4 text-red-500" />
                      )}
                      {!statusInfo.isFinished && !statusInfo.isError && (
                        <Icon icon="carbon:circle-dash" className="w-3.5 h-3.5 text-indigo-500 animate-spin" />
                      )}
                      {statusInfo.label}
                    </span>
                    <span className="font-bold text-gray-600">
                      {statusInfo.percentage}%
                    </span>
                  </div>

                  {/* Barra di avanzamento per singola pagina */}
                  <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        statusInfo.isFinished
                          ? "bg-emerald-500"
                          : statusInfo.isError
                          ? "bg-red-500"
                          : "bg-indigo-600"
                      }`}
                      style={{ width: `${statusInfo.percentage}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pulsante Inferiore Ripetuto per facilità di click con molte pagine */}
      {files.length > 2 && !isProcessing && !isProcessingAllFinished && (
        <div className="pt-4 flex justify-center">
          <button
            type="button"
            onClick={handleSubmit}
            className="flex items-center gap-2 px-8 py-4 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white font-bold rounded-xl shadow-lg hover:shadow-xl transition-all text-lg transform active:scale-95"
          >
            <Icon icon="carbon:play-filled" className="w-6 h-6" />
            AVVIA TRADUZIONE ({files.length} PAGINE)
          </button>
        </div>
      )}
    </div>
  );
};
