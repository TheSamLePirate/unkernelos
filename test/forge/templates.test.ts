import { describe, expect, test } from "bun:test";
import { portFromLog } from "../../src/core/forge/guest-scripts.ts";
import { guessTemplate, TEMPLATES, titleFromPrompt } from "../../src/core/forge/templates.ts";

describe("modèles", () => {
  for (const t of TEMPLATES) {
    test(`${t.id} : code valide, titre échappé`, () => {
      const files = t.files('L\'été <b>"5€" `${x}`');
      for (const [name, text] of Object.entries(files)) {
        if (/\.(tsx?|js)$/.test(name)) new Bun.Transpiler({ loader: name.endsWith("x") ? "tsx" : "ts" }).transformSync(text);
        if (name.endsWith(".json")) JSON.parse(text);
        if (name.endsWith(".html")) expect(text).not.toContain("<b>");
      }
      const { scripts } = JSON.parse(files["package.json"]!);
      expect(Boolean(scripts.build)).toBe(t.publishable);
      expect(scripts.dev).toBeTruthy();
    });
  }
});

test("devine le type d'app", () => {
  expect(guessTemplate("Un jeu de cartes")).toBe("game");
  expect(guessTemplate("une API météo en Node.js")).toBe("node");
  expect(guessTemplate("Un serveur de discussion")).toBe("server");
  expect(guessTemplate("le site de mon association")).toBe("site");
  expect(guessTemplate("Un suivi de budget")).toBe("react");
});

test("tire un nom court de la demande", () => {
  expect(titleFromPrompt("Un suivi de budget en couple, avec catégories")).toBe("Suivi de budget en couple");
  expect(titleFromPrompt("Crée-moi un minuteur")).toBe("Minuteur");
  expect(titleFromPrompt("Je voudrais faire un jeu de mots quotidien à partager avec mes amis")).toBe("Jeu de mots quotidien à partager");
  expect(titleFromPrompt("???")).toBe("Nouvelle app");
});

test("lit le port dans le journal du serveur", () => {
  expect(portFromLog("  ➜  Local:   http://localhost:5173/\n  ➜  Network: use --host", 1)).toBe(5173);
  expect(portFromLog("rien", 4100)).toBe(4100);
});
