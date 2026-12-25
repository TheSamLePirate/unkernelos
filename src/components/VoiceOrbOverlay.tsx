import { Mic, MicOff, Send, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { useVoiceOs, voiceOsEngine } from "../core/voice-os.ts";

const EXAMPLES = ["Ouvre le terminal", "Ouvre l’éditeur", "Aperçu 3000", "Verrouille l’écran"];

/** Says or types what the desktop should do. */
export const VoiceOrbOverlay: React.FC = () => {
  const voice = useVoiceOs();
  const [input, setInput] = useState("");
  const field = useRef<HTMLInputElement>(null);

  // No recognition here: the keyboard's own dictation works in the field.
  useEffect(() => {
    if (voice.open && voice.errorCode) field.current?.focus();
  }, [voice.open, voice.errorCode]);

  if (!voice.open) return null;
  const run = (command: string) => {
    setInput("");
    if (command.trim()) void voiceOsEngine.executeNaturalCommand(command.trim());
  };
  return (
    <section className="hz-surface hz-voice" aria-label="Commandes vocales" onKeyDown={(e) => e.key === "Escape" && voiceOsEngine.setOpen(false)}>
      <header>
        <button
          type="button"
          className="hz-btn hz-btn-primary"
          aria-pressed={voice.listening}
          style={{ "--level": voice.listening ? voice.audioLevel : 0 } as React.CSSProperties}
          onClick={() => (voice.listening ? voiceOsEngine.stopListening() : void voiceOsEngine.startListening())}
        >
          {voice.listening ? <MicOff size={17} /> : <Mic size={17} />}
          {voice.listening ? "Arrêter" : "Parler"}
        </button>
        <p role="status">{voice.error || (voice.listening ? voice.transcript || "Je vous écoute" : voice.lastResponse || "Dites ce que vous voulez faire.")}</p>
        <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={() => voiceOsEngine.setOpen(false)}><X size={18} /></button>
      </header>
      <form onSubmit={(e) => { e.preventDefault(); run(input); }}>
        <input ref={field} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ou écrivez-le" aria-label="Commande" />
        <button className="hz-icon-btn" aria-label="Envoyer" disabled={!input.trim()}><Send size={17} /></button>
      </form>
      <div>{EXAMPLES.map((x) => <button key={x} type="button" className="hz-btn" onClick={() => run(x)}>{x}</button>)}</div>
    </section>
  );
};
