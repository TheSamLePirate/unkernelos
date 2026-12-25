/**
 * Pointing at a part of the previewed page, so a request can say "this". The page itself
 * (public/vm-ws.js) finds the element: it may be at another address, out of reach from here.
 */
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

/** What the page answered; null: the person gave up. The page can say anything, so only its size is trusted. */
export function readPicked(m: Readonly<Record<string, unknown>>): Picked | null {
  const field = (k: string, max: number) => (typeof m[k] === "string" ? m[k].slice(0, max) : "");
  const tag = field("tag", 40);
  if (!tag) return null;
  const text = field("text", 80);
  const name = Object.hasOwn(NAMES, tag) ? NAMES[tag]! : "élément";
  return {
    label: text ? `${name} « ${text.length > 28 ? `${text.slice(0, 27)}…` : text} »` : name,
    context: `La demande porte sur cet élément de la page :\n- sélecteur : ${field("selector", 300)}\n- HTML : ${field("html", 600)}`,
  };
}
