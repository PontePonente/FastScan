import React, { useState, useEffect, useMemo } from "react";
import {
  type StatusKey,
  processingStatuses,
  type TranslatorKey,
  type FileStatus,
  type ChunkProcessingResult,
  type QueuedImage,
  type TranslationSettings,
  type FinishedImage,
} from "@/types";
import { imageMimeTypes } from "@/config";
import { OptionsPanel } from "@/components/OptionsPanel";
import { ScriptTranslationArea } from "@/components/ScriptTranslationArea";
import { UrlDownloaderArea } from "@/components/UrlDownloaderArea";
import { StudioEditor } from "@/components/StudioEditor";
import { ImageHandlingArea } from "@/components/ImageHandlingArea";
import { ImageQueue } from "@/components/ImageQueue";
import { ResultGallery } from "@/components/ResultGallery";
import { Header } from "@/components/Header";
import { LoginGate } from "@/components/LoginGate";
import { AuthProvider } from "@/context/AuthContext";
import { apiFetch } from "@/utils/api";
import { loadSettings, saveSettings, loadFinishedImages, addFinishedImage } from "@/utils/localStorage";

export const App: React.FC = () => {
  // State Hooks
  const [fileStatuses, setFileStatuses] = useState<Map<string, FileStatus>>(
    new Map()
  );
  const [shouldTranslate, setShouldTranslate] = useState(false);
  const [files, setFiles] = useState<File[]>([]);

  // New state for improved UI features
  const [queuedImages, setQueuedImages] = useState<QueuedImage[]>([]);
  const [finishedImages, setFinishedImages] = useState<FinishedImage[]>([]);
  const [currentProcessingImage, setCurrentProcessingImage] = useState<QueuedImage | null>(null);

  // Translation Options State Hooks
  const [detectionResolution, setDetectionResolution] = useState("1536");
  const [textDetector, setTextDetector] = useState("default");
  const [renderTextDirection, setRenderTextDirection] = useState("auto");
  const [translator, setTranslator] = useState<TranslatorKey>("youdao");
  const [targetLanguage, setTargetLanguage] = useState("ITA");
  const [manualText, setManualText] = useState("");
  const [manualMode, setManualMode] = useState<"direct" | "context">("direct");
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [appMode, setAppMode] = useState<"quick" | "studio">("studio");

  const [inpaintingSize, setInpaintingSize] = useState("2048");
  const [customUnclipRatio, setCustomUnclipRatio] = useState<number>(2.3);
  const [customBoxThreshold, setCustomBoxThreshold] = useState<number>(0.7);
  const [maskDilationOffset, setMaskDilationOffset] = useState<number>(30);
  const [inpainter, setInpainter] = useState("default");

  // Computed State (useMemo)
  const isProcessing = useMemo(() => {
    // If there are no files or no statuses, we're not processing
    if (files.length === 0 || fileStatuses.size === 0) return false;

    // Check if any file has a processing status
    return Array.from(fileStatuses.values()).some((fileStatus) => {
      if (!fileStatus || fileStatus.status === null) return false;
      return processingStatuses.includes(fileStatus.status);
    });
  }, [files, fileStatuses]);

  const isProcessingAllFinished = useMemo(() => {
    // If there are no files or no statuses, we're not finished
    if (files.length === 0 || fileStatuses.size === 0) return false;

    // Check if all files are finished
    return Array.from(fileStatuses.values()).every((status) => {
      if (!status || status.status === null) return false;
      return status.status === "finished";
    });
  }, [files, fileStatuses]);

  // Effects
  /** Load saved settings and finished images from localStorage */
  useEffect(() => {
    const savedSettings = loadSettings();
    if (savedSettings.detectionResolution) setDetectionResolution(savedSettings.detectionResolution);
    if (savedSettings.textDetector) setTextDetector(savedSettings.textDetector);
    if (savedSettings.renderTextDirection) setRenderTextDirection(savedSettings.renderTextDirection);
    if (savedSettings.translator) setTranslator(savedSettings.translator);
    if (savedSettings.targetLanguage) setTargetLanguage(savedSettings.targetLanguage);
    if (savedSettings.inpaintingSize) setInpaintingSize(savedSettings.inpaintingSize);
    if (savedSettings.customUnclipRatio) setCustomUnclipRatio(savedSettings.customUnclipRatio);
    if (savedSettings.customBoxThreshold) setCustomBoxThreshold(savedSettings.customBoxThreshold);
    if (savedSettings.maskDilationOffset) setMaskDilationOffset(savedSettings.maskDilationOffset);
    if (savedSettings.inpainter) setInpainter(savedSettings.inpainter);

    const savedFinishedImages = loadFinishedImages();
    setFinishedImages(savedFinishedImages);
  }, []);

  /** Save settings to localStorage whenever they change */
  useEffect(() => {
    const settings: TranslationSettings = {
      detectionResolution,
      textDetector,
      renderTextDirection,
      translator,
      targetLanguage,
      inpaintingSize,
      customUnclipRatio,
      customBoxThreshold,
      maskDilationOffset,
      inpainter,
    };
    saveSettings(settings);
  }, [
    detectionResolution,
    textDetector,
    renderTextDirection,
    translator,
    targetLanguage,
    inpaintingSize,
    customUnclipRatio,
    customBoxThreshold,
    maskDilationOffset,
    inpainter,
  ]);

  /** ã‚¯ãƒªãƒƒãƒ—ãƒœãƒ¼ãƒ‰ ãƒšãƒ¼ã‚¹ãƒˆå¯¾å¿œ */
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.kind === "file") {
          const pastedFile = item.getAsFile();
          if (pastedFile && imageMimeTypes.includes(pastedFile.type)) {
            setFiles((prev) => [...prev, pastedFile]);
            break;
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste as EventListener);
    return () =>
      window.removeEventListener("paste", handlePaste as EventListener);
  }, []);

  useEffect(() => {
    if (shouldTranslate) {
      processTranslation();
      setShouldTranslate(false);
    }
  }, [fileStatuses]);

  // Event Handlers
  /** ãƒ•ã‚©ãƒ¼ãƒ å†ã‚»ãƒƒãƒˆ */
  const clearForm = () => {
    setFiles([]);
    setFileStatuses(() => new Map());
  };

  /** ãƒ‰ãƒ©ãƒƒã‚°ï¼†ãƒ‰ãƒ­ãƒƒãƒ—å¯¾å¿œ */
  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    const droppedFiles = Array.from(e.dataTransfer?.files || []);
    const validFiles = droppedFiles.filter((file) =>
      imageMimeTypes.includes(file.type)
    );
    setFiles((prev) => [...prev, ...validFiles]);
  };

  /** ãƒ•ã‚¡ã‚¤ãƒ«é¸æŠžæ™‚ */
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    const validFiles = selectedFiles.filter((file) =>
      imageMimeTypes.includes(file.type)
    );
    setFiles((prev) => [...prev, ...validFiles]);
  };

  // Remove file handler
  const removeFile = (fileName: string) => {
    setFiles((prev) => prev.filter((file) => file.name !== fileName));
    setFileStatuses((prev) => {
      const newStatuses = new Map(prev);
      newStatuses.delete(fileName);
      return newStatuses;
    });
  };

  // Queue management functions
  const addToQueue = (newFiles: File[]) => {
    const newQueuedImages: QueuedImage[] = newFiles.map(file => ({
      id: `${file.name}-${Date.now()}-${Math.random()}`,
      file,
      addedAt: new Date(),
      status: 'queued' as const,
    }));
    setQueuedImages(prev => [...prev, ...newQueuedImages]);
  };

  const removeFromQueue = (id: string) => {
    setQueuedImages(prev => prev.filter(img => img.id !== id));
  };

  const clearGallery = () => {
    setFinishedImages([]);
    localStorage.removeItem('manga-translator-finished-images');
  };

  /**
   * ãƒ•ã‚©ãƒ¼ãƒ é€ä¿¡ (ç¿»è¨³ãƒªã‚¯ã‚¨ã‚¹ãƒˆ)
   */
  const handleSubmit = () => {
    if (files.length === 0) return;

    resetFileStatuses();
    setShouldTranslate(true);
  };

  // Translation Processing - Configeration
  const buildTranslationConfig = (): string => {
    return JSON.stringify({
      detector: {
        detector: textDetector,
        detection_size: detectionResolution,
        box_threshold: customBoxThreshold,
        unclip_ratio: customUnclipRatio,
      },
      render: {
        direction: renderTextDirection,
      },
      translator: {
        translator: translator,
        target_lang: "ITA",
        manual_text: manualText.trim() ? manualText : undefined,
        manual_mode: manualMode,
      },
      manual_text: manualText.trim() ? manualText : undefined,
      manual_mode: manualMode,
      inpainter: {
        inpainter: inpainter,
        inpainting_size: inpaintingSize,
      },
      mask_dilation_offset: maskDilationOffset,
    });
  };

  // Translation Processing - Network Request
  const requestTranslation = async (file: File, config: string) => {
    const formData = new FormData();
    formData.append("image", file);
    formData.append("config", config);

    const response = await apiFetch(`/api/translate/with-form/image/stream`, {
      method: "POST",
      body: formData,
    });

    if (response.status !== 200) {
      throw new Error("Upload failed");
    }

    return response;
  };

  // Translation Processing - Chunk Processing
  const processChunk = async (
    value: Uint8Array,
    fileId: string,
    currentBuffer: Uint8Array
  ): Promise<ChunkProcessingResult> => {
    // Check for existing errors first
    if (fileStatuses.get(fileId)?.error) {
      throw new Error(
        `Processing stopped due to previous error for file ${fileId}`
      );
    }

    // Combine buffers
    const newBuffer = new Uint8Array(currentBuffer.length + value.length);
    newBuffer.set(currentBuffer);
    newBuffer.set(value, currentBuffer.length);
    let processedBuffer = newBuffer;

    // Process all complete messages in buffer
    while (processedBuffer.length >= 5) {
      const dataSize = new DataView(processedBuffer.buffer).getUint32(1, false);
      const totalSize = 5 + dataSize;
      if (processedBuffer.length < totalSize) break;

      const statusCode = processedBuffer[0];
      const data = processedBuffer.slice(5, totalSize);
      const decodedData = new TextDecoder("utf-8").decode(data);

      processStatusUpdate(statusCode, decodedData, fileId, data);
      processedBuffer = processedBuffer.slice(totalSize);
    }

    return { updatedBuffer: processedBuffer };
  };

  // Translation Processing - Single File Stream Processing
  const processSingleFileStream = async (file: File, config: string) => {
    try {
      const response = await requestTranslation(file, config);
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("Failed to get stream reader");
      }

      let fileBuffer = new Uint8Array();

      while (true) {
        const { done, value } = await reader.read();
        if (done || !value) break;

        try {
          const result = await processChunk(value, file.name, fileBuffer);
          fileBuffer = result.updatedBuffer;
        } catch (error) {
          console.error(`Error processing chunk for ${file.name}:`, error);
          updateFileStatus(file.name, {
            status: "error",
            error:
              error instanceof Error ? error.message : "Error processing chunk",
          });
        }
      }
    } catch (err) {
      console.error("Error processing file: ", file.name, err);
      updateFileStatus(file.name, {
        status: "error",
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  // Translation Processing - Overall Translation Batch Process
  const processTranslation = async () => {
    const config = buildTranslationConfig();

    // Process all files in parallel
    try {
      await Promise.all(
        files.map((file) => processSingleFileStream(file, config))
      );
    } catch (err) {
      console.error("Translation process failed:", err);
    }
  };

  // Helper to reset file statuses
  const resetFileStatuses = () => {
    // Initialize status for all files
    const newStatuses = new Map();
    files.forEach((file) => {
      newStatuses.set(file.name, {
        status: null,
        progress: null,
        queuePos: null,
        result: null,
        error: null,
      });
    });
    setFileStatuses(newStatuses);
  };

  // Helper to update status for a specific file
  const updateFileStatus = (fileId: string, update: Partial<FileStatus>) => {
    setFileStatuses((prev) => {
      const newStatuses = new Map(prev);
      const currentStatus = newStatuses.get(fileId) || {
        status: null,
        progress: null,
        queuePos: null,
        result: null,
        error: null,
      };
      const updatedStatus = { ...currentStatus, ...update };
      newStatuses.set(fileId, updatedStatus);
      return newStatuses;
    });
  };

  // Helper to process status updates
  const processStatusUpdate = (
    statusCode: number,
    decodedData: string,
    fileId: string,
    data: Uint8Array
  ): void => {
    switch (statusCode) {
      case 0: // çµæžœãŒè¿”ã£ã¦ããŸ
        const resultBlob = new Blob([data], { type: "image/png" });
        updateFileStatus(fileId, {
          status: "finished",
          result: resultBlob,
        });
        
        // Add to finished images gallery
        const settings: TranslationSettings = {
          detectionResolution,
          textDetector,
          renderTextDirection,
          translator,
          targetLanguage,
          inpaintingSize,
          customUnclipRatio,
          customBoxThreshold,
          maskDilationOffset,
          inpainter,
        };
        
        const finishedImage: FinishedImage = {
          id: `${fileId}-${Date.now()}`,
          originalName: fileId,
          result: resultBlob,
          finishedAt: new Date(),
          settings,
        };
        
        setFinishedImages(prev => [finishedImage, ...prev]);
        addFinishedImage(finishedImage);
        break;
      case 1: // ç¿»è¨³ä¸­
        const newStatus = decodedData as StatusKey;
        updateFileStatus(fileId, { status: newStatus });
        break;
      case 2: // ã‚¨ãƒ©ãƒ¼
        updateFileStatus(fileId, {
          status: "error",
          error: decodedData,
        });
        break;
      case 3: // ã‚­ãƒ¥ãƒ¼ã«è¿½åŠ ã•ã‚ŒãŸ
        updateFileStatus(fileId, {
          status: "pending",
          queuePos: decodedData,
        });
        break;
      case 4: // ã‚­ãƒ¥ãƒ¼ãŒã‚¯ãƒªã‚¢ã•ã‚ŒãŸ
        updateFileStatus(fileId, {
          status: "pending",
          queuePos: null,
        });
        break;
      default: // æœªçŸ¥ã®ã‚¹ãƒ†ãƒ¼ã‚¿ã‚¹ã‚³ãƒ¼ãƒ‰
        console.warn(`Unknown status code ${statusCode} for file ${fileId}`);
        break;
    }
  };

  return (
    <AuthProvider>
      <LoginGate>
        <div>
          <Header />
      <div className="bg-gray-100 min-h-screen flex flex-col pt-10 items-center">
        <div className="bg-white shadow-md rounded-lg p-6 w-full max-w-6xl space-y-6">
          {/* Selettore ModalitÃ  Operativa: Studio Editoriale vs Automatica Rapida */}
          <div className="flex items-center justify-between p-2 bg-indigo-50/70 border border-indigo-200/80 rounded-2xl">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAppMode("studio")}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                  appMode === "studio"
                    ? "bg-indigo-600 text-white shadow-md ring-2 ring-indigo-300"
                    : "bg-white text-gray-700 hover:bg-gray-100 border border-gray-200"
                }`}
              >
                <span className="carbon--draw w-4 h-4" />
                <span>Studio Editoriale Passo-Passo (Controllo Totale)</span>
                <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.2 rounded font-extrabold uppercase">
                  Consigliato
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAppMode("quick")}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                  appMode === "quick"
                    ? "bg-indigo-600 text-white shadow-md ring-2 ring-indigo-300"
                    : "bg-white text-gray-700 hover:bg-gray-100 border border-gray-200"
                }`}
              >
                <span className="carbon--operations-record w-4 h-4" />
                <span>ModalitÃ  Rapida Automatica (Tutto in 1 Clic)</span>
              </button>
            </div>
          </div>
          {/* ============================================================ */}
          {/* STUDIO EDITORIALE PASSO-PASSO                              */}
          {/* ============================================================ */}
          {appMode === "studio" && (
            <StudioEditor />
          )}

          {/* ============================================================ */}
          {/* MODALITA' RAPIDA AUTOMATICA                                 */}
          {/* ============================================================ */}
          {appMode === "quick" && (
            <>
              {/* Opzioni avanzate (menu a scomparsa) */}
              <div className="border border-gray-200 rounded-xl bg-white shadow-sm overflow-hidden transition-all">
                <div
                  onClick={() => setIsOptionsOpen(!isOptionsOpen)}
                  className="px-5 py-3.5 flex items-center justify-between cursor-pointer hover:bg-gray-50 transition-colors select-none"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-gray-100 text-gray-700 flex items-center justify-center">
                      <span className="carbon--settings-adjust text-indigo-600 w-4 h-4" />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-gray-800 text-sm">Opzioni & Impostazioni Avanzate</span>
                      <span className="text-xs text-gray-400 font-normal hidden sm:inline">(Risoluzione, Detector, Inpainter, Maschera...)</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-medium text-indigo-600">
                    <span>{isOptionsOpen ? "Nascondi opzioni" : "Mostra opzioni"}</span>
                    <span className={isOptionsOpen ? "carbon--chevron-up" : "carbon--chevron-down"} />
                  </div>
                </div>
                {isOptionsOpen && (
                  <div className="p-5 border-t border-gray-100 bg-gray-50/50">
                    <OptionsPanel
                      detectionResolution={detectionResolution}
                      textDetector={textDetector}
                      renderTextDirection={renderTextDirection}
                      translator={translator}
                      targetLanguage={targetLanguage}
                      inpaintingSize={inpaintingSize}
                      customUnclipRatio={customUnclipRatio}
                      customBoxThreshold={customBoxThreshold}
                      maskDilationOffset={maskDilationOffset}
                      inpainter={inpainter}
                      setDetectionResolution={setDetectionResolution}
                      setTextDetector={setTextDetector}
                      setRenderTextDirection={setRenderTextDirection}
                      setTranslator={setTranslator}
                      setTargetLanguage={setTargetLanguage}
                      setInpaintingSize={setInpaintingSize}
                      setCustomUnclipRatio={setCustomUnclipRatio}
                      setCustomBoxThreshold={setCustomBoxThreshold}
                      setMaskDilationOffset={setMaskDilationOffset}
                      setInpainter={setInpainter}
                    />
                  </div>
                )}
              </div>

              {/* Script + URL Downloader */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                <ScriptTranslationArea
                  manualText={manualText}
                  setManualText={setManualText}
                  manualMode={manualMode}
                  setManualMode={setManualMode}
                />
                <UrlDownloaderArea
                  onImportFiles={(downloaded) => {
                    setFiles((prev) => [...prev, ...downloaded]);
                  }}
                />
              </div>

              {/* Area Immagini */}
              <div className="border-t pt-6">
                <ImageHandlingArea
                  files={files}
                  fileStatuses={fileStatuses}
                  isProcessing={isProcessing}
                  isProcessingAllFinished={isProcessingAllFinished}
                  handleFileChange={handleFileChange}
                  handleDrop={handleDrop}
                  handleSubmit={handleSubmit}
                  clearForm={clearForm}
                  removeFile={removeFile}
                />
              </div>

              {/* Galleria Risultati */}
              <div className="border-t pt-6">
                <ResultGallery
                  finishedImages={finishedImages}
                  onClearGallery={clearGallery}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
      </LoginGate>
    </AuthProvider>
  );
};

export default App;