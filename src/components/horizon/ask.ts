/** Small questions, in the system's own look: the browser's native modal handles focus and Escape. */

interface Ask {
  readonly title: string;
  readonly text?: string;
  /** Shown whole, as it is, in a box that scrolls. */
  readonly detail?: string;
  readonly action: string;
  readonly danger?: boolean;
}

function open(q: Ask, value?: string): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "hz-surface hz-ask";
    const form = document.createElement("form");
    form.method = "dialog";
    const title = document.createElement("h2");
    title.textContent = q.title;
    title.id = "hz-ask-title";
    dialog.setAttribute("aria-labelledby", title.id);
    form.append(title);
    if (q.text) {
      const p = document.createElement("p");
      p.textContent = q.text;
      form.append(p);
    }
    if (q.detail) {
      const pre = document.createElement("pre");
      pre.textContent = q.detail;
      pre.tabIndex = 0;
      form.append(pre);
    }
    const input = document.createElement("input");
    if (value !== undefined) {
      input.value = value;
      input.required = true;
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("aria-label", q.title);
      form.append(input);
    }
    const row = document.createElement("div");
    const no = document.createElement("button");
    no.type = "button";
    no.className = "hz-btn";
    no.textContent = "Annuler";
    no.onclick = () => dialog.close();
    const yes = document.createElement("button");
    yes.className = "hz-btn hz-btn-primary";
    yes.value = "ok";
    yes.textContent = q.action;
    if (q.danger) yes.dataset.danger = "";
    row.append(no, yes);
    form.append(row);
    dialog.append(form);
    // Typed letters are for the question, not for the desktop's shortcuts.
    dialog.addEventListener("keydown", (e) => e.stopPropagation());
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "ok" ? input.value.trim() : null);
    });
    document.body.append(dialog);
    dialog.showModal();
    if (q.detail) no.focus();
    if (value !== undefined) {
      input.focus();
      const dot = value.lastIndexOf(".");
      input.setSelectionRange(0, dot > 0 ? dot : value.length);
    }
  });
}

/** The typed text, or null when cancelled or empty. */
export const askText = async (q: Ask & { readonly value?: string }): Promise<string | null> => (await open(q, q.value ?? "")) || null;
export const askConfirm = async (q: Ask): Promise<boolean> => (await open(q)) !== null;
export const askReplace = (names: readonly string[]): Promise<boolean> => {
  const one = names.length === 1;
  return askConfirm({
    title: one ? `Remplacer « ${names[0]} » ?` : `Remplacer ${names.length} fichiers ?`,
    text: one ? "Un fichier de ce nom existe déjà ici. Il n’y a pas de corbeille : son contenu sera perdu." : "Des fichiers de ces noms existent déjà ici. Il n’y a pas de corbeille : leur contenu sera perdu.",
    detail: one ? undefined : names.join("\n"),
    action: "Remplacer",
    danger: true,
  });
};
