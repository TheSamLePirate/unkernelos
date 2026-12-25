/** Pointing at a part of the previewed page, so a request can say "this". */
export interface Picked {
  /** For the person: "bouton « Jouer »". */
  readonly label: string;
  /** For the agent. */
  readonly context: string;
}

const NAMES: Readonly<Record<string, string>> = {
  a: "lien", button: "bouton", img: "image", h1: "titre", h2: "titre", h3: "titre", p: "texte", input: "champ", textarea: "champ",
  select: "liste", form: "formulaire", header: "en-tête", footer: "pied de page", nav: "menu", ul: "liste", ol: "liste", li: "ligne",
  canvas: "zone de dessin", video: "vidéo", section: "section", main: "page", label: "étiquette", svg: "icône", span: "texte",
};

function selector(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e.localName !== "html" && parts.length < 4; e = e.parentElement) {
    if (e.id) {
      parts.unshift(`#${e.id}`);
      break;
    }
    const cls = [...e.classList].slice(0, 2).map((c) => `.${c}`).join("");
    const same = e.parentElement ? [...e.parentElement.children].filter((s) => s.localName === e.localName) : [];
    parts.unshift(e.localName + cls + (same.length > 1 && !cls ? `:nth-of-type(${same.indexOf(e) + 1})` : ""));
  }
  return parts.join(" > ");
}

export function describeElement(el: Element): Picked {
  const text = (el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("placeholder") || el.textContent || "").trim().replace(/\s+/g, " ");
  const name = NAMES[el.localName] ?? "élément";
  const clone = el.cloneNode(true) as Element;
  const html = clone.outerHTML.replace(/\s+/g, " ").slice(0, 600);
  return {
    label: text ? `${name} « ${text.length > 28 ? `${text.slice(0, 27)}…` : text} »` : name,
    context: `La demande porte sur cet élément de la page :\n- sélecteur : ${selector(el)}\n- HTML : ${html}`,
  };
}

/** Outlines what the pointer is on; a click picks it instead of reaching the page. */
export function startPicking(doc: Document, onPick: (p: Picked) => void, onCancel: () => void): () => void {
  const box = doc.createElement("div");
  box.setAttribute("style", "all:initial;position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #f2a65a;background:#f2a65a2e;border-radius:4px;display:none");
  doc.documentElement.append(box);
  const at = (e: PointerEvent) => doc.elementFromPoint(e.clientX, e.clientY);
  const move = (e: PointerEvent) => {
    const el = at(e);
    if (!el || el === doc.documentElement || el === doc.body) {
      box.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: "block", left: `${r.left - 2}px`, top: `${r.top - 2}px`, width: `${r.width}px`, height: `${r.height}px` });
  };
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const click = (e: MouseEvent) => {
    swallow(e);
    const el = doc.elementFromPoint(e.clientX, e.clientY);
    if (el) onPick(describeElement(el));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") onCancel();
  };
  const blocked = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"];
  doc.addEventListener("pointermove", move, true);
  doc.addEventListener("click", click, true);
  doc.addEventListener("keydown", key, true);
  for (const t of blocked) doc.addEventListener(t, stopOnly, { capture: true, passive: true });
  return () => {
    box.remove();
    doc.removeEventListener("pointermove", move, true);
    doc.removeEventListener("click", click, true);
    doc.removeEventListener("keydown", key, true);
    for (const t of blocked) doc.removeEventListener(t, stopOnly, true);
  };
}

const stopOnly = (e: Event) => {
  e.stopImmediatePropagation();
};
