import { FastForward, RotateCcw, Square, Volume2 } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { narrate, parseGlossary, type GlossaryEntry } from "../../../core/poule-story.ts";
import { CopyButton, IconButton, Segmented } from "../shared/tool.tsx";
import { GlossaryEditor } from "./GlossaryEditor.tsx";
import { prettyFormula, type PouleTheorem } from "../../../core/poule.ts";

const plain = (t: string) => t.replace(/`/g, "");

/** Texte avec `identifiants` en police mono. */
const Rich: React.FC<{ text: string }> = ({ text }) => {
  const parts = text.split("`");
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <code key={i}>{p}</code>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        )
      )}
    </>
  );
};

type Speed = "normal" | "fast" | "instant";

/** Le récit d'une preuve, qui s'écrit sous les yeux du lecteur. */
export const StoryView: React.FC<{
  theorem: PouleTheorem;
  source: string;
  glossarySource: string;
  onChangeSource: (source: string) => void;
  selectedId: number | null;
  onSelect: (nodeId: number) => void;
  onHover: (nodeId: number | null) => void;
}> = ({ theorem, source, glossarySource, onChangeSource, selectedId, onSelect, onHover }) => {
  // Unchecked code edits must not restart the last verified story. Only vocabulary
  // edits can change its wording immediately, independently of proof verification.
  const vocabulary = useMemo(() => JSON.stringify([...parseGlossary(glossarySource)]), [glossarySource]);
  const story = useMemo(() => narrate(theorem, source, new Map(JSON.parse(vocabulary) as [string, GlossaryEntry][])), [theorem, source, vocabulary]);
  const total = useMemo(() => (story ? story.lines.reduce((n, l) => n + l.text.length, 0) : 0), [story]);
  const [speed, setSpeed] = useState<Speed>("normal");
  const [shown, setShown] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // (ré)écrire à chaque nouveau récit ; instantané si l'utilisateur préfère moins d'animations
  useEffect(() => {
    let reduce = false;
    try {
      reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      // ignore
    }
    setShown(reduce || speed === "instant" ? total : 0);
  }, [story, total, speed]);

  useEffect(() => {
    if (shown >= total) return;
    const stepChars = speed === "fast" ? 10 : 4;
    const t = setTimeout(() => setShown((s) => Math.min(total, s + stepChars)), 14);
    return () => clearTimeout(t);
  }, [shown, total, speed]);

  useEffect(() => {
    if (shown < total && !document.activeElement?.closest("[data-proof-glossary]"))
      endRef.current?.scrollIntoView({ block: "nearest" });
  }, [shown, total]);

  // arrêter la lecture à voix haute si on change de théorème ou quitte la vue
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  useEffect(() => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, [story]);

  if (!story) return null;

  const fullText = story.lines.map((l) => `${"  ".repeat(l.depth)}${plain(l.text)}`).join("\n");

  const speak = () => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(
      story.lines.map((l) => plain(l.text).replace("C.Q.F.D. ∎", "Ce qu'il fallait démontrer.")).join(" ")
    );
    u.lang = "fr-FR";
    const fr = synth.getVoices().find((v) => v.lang.startsWith("fr"));
    if (fr) u.voice = fr;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    synth.speak(u);
    setSpeaking(true);
  };

  let budget = shown;
  const done = shown >= total;
  const formula = theorem.formula ?? theorem.tree?.concl ?? "";

  return (
    <div className="tl-page !max-w-3xl">
      <div className="tl-between">
        <div className="tl-grow basis-52">
          <h2>{story.title}</h2>
          {formula && <p className="tl-small tl-mono [overflow-wrap:anywhere]">{prettyFormula(formula)}</p>}
        </div>
        <div className="tl-actions !gap-1">
          <Segmented label="Vitesse d’écriture" value={speed} onChange={setSpeed} options={[{ value: "normal", label: "Lent" }, { value: "fast", label: "Rapide" }, { value: "instant", label: "Direct" }]} />
          {done
            ? <IconButton label="Réécrire le récit" icon={RotateCcw} onClick={() => { if (speed === "instant") setSpeed("normal"); setShown(0); }} />
            : <IconButton label="Tout afficher" icon={FastForward} onClick={() => setShown(total)} />}
          {"speechSynthesis" in window && <IconButton label={speaking ? "Arrêter la lecture" : "Lire à voix haute"} icon={speaking ? Square : Volume2} on={speaking} onClick={speak} />}
          <CopyButton title="Copier le récit" text={() => `${story.title}\n\n${fullText}\n`} />
        </div>
      </div>

      <div className="pf-story" title="Une phrase choisie montre son étape dans le code">
        {story.lines.map((l, i) => {
          if (budget <= 0) return null;
          const visible = l.text.slice(0, budget);
          budget -= l.text.length;
          return (
            <p
              key={i}
              data-kind={l.kind}
              data-end={l.text.startsWith("C.Q.F.D.") || undefined}
              data-on={(l.nodeId !== null && l.nodeId === selectedId) || undefined}
              style={{ paddingLeft: Math.min(l.depth, 6) * 16 + 10 }}
              onClick={() => l.nodeId !== null && onSelect(l.nodeId)}
              onMouseEnter={() => onHover(l.nodeId)}
              onMouseLeave={() => onHover(null)}
            >
              {l.depth > 0 && <i style={{ left: Math.min(l.depth, 6) * 16 - 2 }} />}
              <Rich text={visible} />
              {budget < 0 && <span className="pf-caret" />}
            </p>
          );
        })}
        <div ref={endRef} />
      </div>

      <GlossaryEditor source={glossarySource} usedKeys={story.vocabulary.map((entry) => entry.key)} onChange={onChangeSource} />
    </div>
  );
};
