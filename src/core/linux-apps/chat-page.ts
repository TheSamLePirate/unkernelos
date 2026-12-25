/**
 * The page of the "Modèle local" app, served by llama-server itself (--path).
 * Its own page is sent compressed only, which the preview does not ask for, and is in English.
 */
export default `<!doctype html>
<html lang="fr">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>Modèle local</title>
<style>
:root { color-scheme: dark; --bg: #162126; --line: #33434a; --text: #e8eee9; --soft: #a7b5b3; --accent: #d9c39a; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { display: flex; flex-direction: column; background: var(--bg); color: var(--text); font: 15px/1.55 system-ui, sans-serif; }
header { display: flex; align-items: center; gap: 12px; padding: 8px 16px; border-bottom: 1px solid var(--line); }
header p { margin: 0; flex: 1; min-width: 0; font-size: 13px; color: var(--soft); }
main { flex: 1; overflow-y: auto; padding: 16px; }
#list { max-width: 720px; margin: 0 auto; display: grid; gap: 18px; }
.me { justify-self: end; max-width: 85%; padding: 8px 12px; border-radius: 10px; background: #24343a; white-space: pre-wrap; overflow-wrap: anywhere; }
.it { min-width: 0; overflow-wrap: anywhere; }
.it p { margin: 0 0 10px; white-space: pre-wrap; }
.it pre { margin: 0 0 10px; padding: 10px 12px; overflow-x: auto; border-radius: 8px; background: #0e171b; font: 13px/1.5 ui-monospace, monospace; }
.it code { font: 13px ui-monospace, monospace; }
.it small, .bad { font-size: 12px; color: var(--soft); }
.bad { color: #f0a896; }
#empty { color: var(--soft); max-width: 46ch; margin: 12vh auto 0; }
#empty b { display: block; color: var(--text); font-size: 18px; margin-bottom: 6px; }
form { display: flex; gap: 8px; align-items: end; max-width: 752px; width: 100%; margin: 0 auto; padding: 10px 16px 14px; }
textarea { flex: 1; min-width: 0; min-height: 44px; max-height: 180px; padding: 10px 12px; resize: none; color: inherit; background: #0e171b; border: 1px solid var(--line); border-radius: 8px; font: 16px/1.4 system-ui, sans-serif; }
button { min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; font: 500 14px system-ui, sans-serif; cursor: pointer; }
button[type=submit] { background: var(--accent); border-color: var(--accent); color: #162126; }
button:disabled { opacity: .45; cursor: default; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
<header><p>Qwen3 0,6B, un petit modèle : rapide, mais il se trompe souvent.</p><button type="button" id="new">Effacer</button></header>
<main><div id="empty"><b>Que voulez-vous demander ?</b>Le modèle tourne dans cette page. Rien de ce que vous écrivez n’en sort.</div><div id="list" aria-live="polite"></div></main>
<form><textarea id="ask" rows="1" placeholder="Votre question" aria-label="Votre question" autofocus></textarea><button type="submit" id="go">Envoyer</button></form>
<script>
const $ = (id) => document.getElementById(id), list = $("list"), ask = $("ask"), go = $("go"), pane = document.querySelector("main");
let talk = [], running = null;
const add = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text || ""; list.append(d); $("empty").hidden = true; return d; };
// Code blocks, inline code and bold; everything goes in as text, never as HTML.
function inline(parent, text) {
  for (const part of text.split(/(\\x60[^\\x60\\n]+\\x60|\\*\\*[^*\\n]+\\*\\*)/)) {
    if (/^\\x60.+\\x60$/.test(part)) { const c = document.createElement("code"); c.textContent = part.slice(1, -1); parent.append(c); }
    else if (/^\\*\\*.+\\*\\*$/.test(part)) { const b = document.createElement("strong"); b.textContent = part.slice(2, -2); parent.append(b); }
    else parent.append(part);
  }
}
function show(el, text) {
  el.textContent = "";
  text.split(/\\x60{3}/).forEach((part, i) => {
    if (i % 2) { const p = document.createElement("pre"); p.textContent = part.replace(/^[\\w+-]*\\n/, ""); p.tabIndex = 0; el.append(p); }
    else for (const s of part.split(/\\n{2,}/)) if (s.trim()) { const p = document.createElement("p"); inline(p, s.trim()); el.append(p); }
  });
}
const state = () => { go.textContent = running ? "Arrêter" : "Envoyer"; go.disabled = !running && !ask.value.trim(); };
const grow = () => { ask.style.height = "auto"; ask.style.height = ask.scrollHeight + 2 + "px"; };
async function send(text) {
  talk.push({ role: "user", content: text });
  add("me", text);
  const el = add("it", "…");
  let said = "", speed = 0;
  running = new AbortController(); state();
  const follow = () => { if (pane.scrollHeight - pane.scrollTop - pane.clientHeight < 120) pane.scrollTop = pane.scrollHeight; };
  pane.scrollTop = pane.scrollHeight;
  try {
    const r = await fetch("v1/chat/completions", { method: "POST", signal: running.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({
      stream: true, chat_template_kwargs: { enable_thinking: false }, temperature: 0.7, top_p: 0.8, max_tokens: 800,
      messages: [{ role: "system", content: "Tu es un assistant utile et concis. Tu réponds dans la langue de la question." }, ...talk.slice(-8)] }) });
    if (!r.ok) throw new Error(r.status === 503 ? "Le modèle se charge encore. Réessayez dans un instant." : "Le modèle a répondu par une erreur (" + r.status + ").");
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + value).split("\\n"); rest = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
        const d = JSON.parse(line.slice(6));
        said += d.choices?.[0]?.delta?.content || "";
        if (d.timings) speed = d.timings.predicted_per_second;
      }
      if (said) show(el, said);
      follow();
    }
  } catch (e) {
    if (e.name !== "AbortError") { if (!said) el.textContent = ""; const b = document.createElement("div"); b.className = "bad"; b.textContent = e instanceof TypeError ? "Le modèle ne répond plus. Rouvrez-le depuis le catalogue." : e.message; el.append(b); }
    else if (!said) el.textContent = "Arrêté.";
  }
  if (speed) { const s = document.createElement("small"); s.textContent = Math.round(speed) + " jetons par seconde"; el.append(s); }
  if (said) talk.push({ role: "assistant", content: said }); else talk.pop();
  running = null; state(); follow();
}
document.querySelector("form").onsubmit = (e) => { e.preventDefault(); if (running) return running.abort(); const t = ask.value.trim(); if (!t) return; ask.value = ""; grow(); send(t); };
ask.oninput = () => { grow(); state(); };
ask.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!running) document.querySelector("form").requestSubmit(); } };
$("new").onclick = () => { running?.abort(); talk = []; list.textContent = ""; $("empty").hidden = false; ask.focus(); };
state();
</script>
</html>
`;
