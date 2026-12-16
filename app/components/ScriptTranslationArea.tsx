import React, { useState } from "react";
import { Icon } from "@iconify/react";

interface ScriptTranslationAreaProps {
  manualText: string;
  setManualText: (text: string) => void;
  manualMode: "direct" | "context";
  setManualMode: (mode: "direct" | "context") => void;
}

export const ScriptTranslationArea: React.FC<ScriptTranslationAreaProps> = ({
  manualText,
  setManualText,
  manualMode,
  setManualMode,
}) => {
  const [isOpen, setIsOpen] = useState(true);

  const lines = manualText
    ? manualText.split("\n").filter((l) => l.trim().length > 0)
    : [];

  const handleClear = () => {
    setManualText("");
  };

  const handleInsertExample = () => {
    if (manualMode === "direct") {
      setManualText(
        "a quanto pare lo stanno cercando con i satelliti neos...\n" +
        "dicono che se si toglie la maschera sarà un disastro!\n" +
        "ma amai mask sta usando le sue abilità per rendersi irrintracciabile."
      );
    } else {
      setManualText(
        "CAPITOLO 1 - SCENEGGIATURA UFFICIALE:\n" +
        "- Balloon 1: A quanto pare le ricerche satellitari sono attive per rilevare temperature corporee.\n" +
        "- Balloon 2: Se Amai Mask abbassa la guardia, la sua identità verrà scoperta.\n" +
        "- Balloon 3: Sta mutando il suo aspetto per rendersi impossibile da identificare."
      );
    }
  };

  return (
    <div className="border border-indigo-100 rounded-xl bg-white shadow-sm overflow-hidden transition-all duration-200 h-full flex flex-col">
      {/* Header cliccabile per espandere/collassare */}
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="px-4 py-3 bg-gradient-to-r from-indigo-50/70 to-white flex items-center justify-between cursor-pointer hover:bg-indigo-50 transition-colors select-none border-b border-indigo-100/60"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Icon icon="carbon:script" className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-900 text-sm">
                Traduzione / Script
              </span>
              <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-indigo-100 text-indigo-700">
                Opzionale
              </span>
              {lines.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-green-100 text-green-700">
                  {lines.length} righe
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="text-gray-400 hover:text-indigo-600 p-1 transition-colors"
        >
          <Icon
            icon={isOpen ? "carbon:chevron-up" : "carbon:chevron-down"}
            className="w-4 h-4"
          />
        </button>
      </div>

      {/* Contenuto espandibile */}
      {isOpen && (
        <div className="p-4 bg-white space-y-3 flex-1 flex flex-col">
          {/* Selettore modalità */}
          <div className="flex items-center justify-between gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
            <span className="text-[11px] font-semibold text-gray-700 uppercase tracking-wider flex items-center gap-1">
              <Icon icon="carbon:settings-adjust" className="w-3.5 h-3.5 text-indigo-600" />
              Modalità:
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setManualMode("direct")}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                  manualMode === "direct"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-white text-gray-700 hover:bg-gray-100 border border-gray-200"
                }`}
                title="Ogni riga corrisponde a un balloon in sequenza"
              >
                Riga per Riga (Diretta)
              </button>
              <button
                type="button"
                onClick={() => setManualMode("context")}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                  manualMode === "context"
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-white text-gray-700 hover:bg-gray-100 border border-gray-200"
                }`}
                title="Usa il testo come copione per guidare Gemini AI"
              >
                Copione per Gemini AI
              </button>
            </div>
          </div>

          {/* Textarea con TESTO NERO E SFONDO BIANCO GARANTITO */}
          <div className="relative flex-1">
            <textarea
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder={
                manualMode === "direct"
                  ? "Incolla qui le battute in italiano (una riga per ogni balloon della pagina):\n\nesempio:\na quanto pare lo stanno cercando...\nsarà un brutto colpo per la sua reputazione!\nnon lascerò che mi prendano."
                  : "Incolla qui il copione completo del capitolo...\nGemini AI userà questo testo come riferimento ufficiale per tutte le pagine."
              }
              rows={6}
              style={{
                color: "#111827",
                backgroundColor: "#ffffff",
                caretColor: "#4f46e5"
              }}
              className="w-full p-3 text-sm font-sans text-gray-900 bg-white placeholder-gray-400 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors resize-y shadow-inner"
            />
          </div>

          {/* Footer con contatore e pulsanti */}
          <div className="flex items-center justify-between text-xs text-gray-600 pt-1">
            <div className="flex items-center gap-2">
              <span className="font-medium text-gray-700">{manualText.length} car.</span>
              <span>•</span>
              <span className="font-medium text-gray-700">{lines.length} righe</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleInsertExample}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-medium px-2 py-0.5 rounded hover:bg-indigo-50 transition-colors"
              >
                Esempio
              </button>
              {manualText && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-xs text-red-600 hover:text-red-800 font-medium px-2 py-0.5 rounded hover:bg-red-50 transition-colors"
                >
                  Pulisci
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
