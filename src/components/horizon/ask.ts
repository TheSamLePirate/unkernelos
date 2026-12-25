/** Small questions, in the system's own look: the browser's native modal handles focus and Escape. */

interface Ask {
  readonly title: string;
  readonly text?: string;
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
