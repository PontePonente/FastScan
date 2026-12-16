import type { StatusKey } from "@/types";

export interface StatusInfo {
  percentage: number;
  label: string;
  isError: boolean;
  isFinished: boolean;
}

export const getStatusInfo = (
  status: StatusKey | null,
  progress: string | null = null,
  queuePos: string | null = null,
  error: string | null = null
): StatusInfo => {
  if (!status) {
    return { percentage: 0, label: "In attesa...", isError: false, isFinished: false };
  }

  switch (status) {
    case "upload":
      return { percentage: 10, label: progress ? `Caricamento immagine (${progress})...` : "Caricamento in corso...", isError: false, isFinished: false };
    case "pending":
      return { percentage: 15, label: queuePos ? `In coda (posizione ${queuePos})...` : "In attesa di elaborazione...", isError: false, isFinished: false };
    case "detection":
      return { percentage: 30, label: "🔍 Individuazione testo e balloon...", isError: false, isFinished: false };
    case "ocr":
      return { percentage: 45, label: "📝 Riconoscimento caratteri (OCR)...", isError: false, isFinished: false };
    case "mask-generation":
      return { percentage: 60, label: "🎭 Generazione maschere del disegno...", isError: false, isFinished: false };
    case "inpainting":
      return { percentage: 75, label: "🎨 Ricostruzione disegno sottostante (LaMa AI)...", isError: false, isFinished: false };
    case "translating":
      return { percentage: 85, label: "🌐 Traduzione in corso in italiano...", isError: false, isFinished: false };
    case "rendering":
      return { percentage: 95, label: "✏️ Lettering & Rendering del testo...", isError: false, isFinished: false };
    case "finished":
      return { percentage: 100, label: "✅ Completata!", isError: false, isFinished: true };
    case "error":
    case "error-upload":
    case "error-lang":
    case "error-translating":
    case "error-too-large":
    case "error-disconnect":
      return { percentage: 0, label: `❌ Errore: ${error || "Elaborazione non riuscita"}`, isError: true, isFinished: false };
    default:
      return { percentage: 20, label: "Elaborazione in corso...", isError: false, isFinished: false };
  }
};
