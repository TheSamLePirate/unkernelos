/** One HTTP request, from the Linux machine or from this browser. */
import { Effect } from "effect";
import { networkStore } from "../../../core/network-store.ts";
import { appRuntime, VmService } from "../../../core/runtime.ts";
import { sq } from "./agent-shell.ts";

export interface HttpRequest {
  readonly method: string;
  readonly url: string;
  readonly target: "vm" | "browser";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}
export interface HttpResponse {
  readonly status: number;
  readonly statusText: string;
  readonly durationMs: number;
  readonly sizeBytes: number;
  readonly headers: readonly [string, string][];
  readonly body: string;
  readonly contentType: string;
}

const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0)(:\d+)?(?=\/|$)/i;
export const isLocal = (url: string): boolean => LOCAL.test(url);
const size = (s: string) => new TextEncoder().encode(s).byteLength;
/** Headers the client sets itself. */
const OWN = new Set(["host", "content-length"]);

async function fromResponse(r: Response) {
  return { status: r.status, statusText: r.statusText, headers: [...r.headers] as [string, string][], body: await r.text() };
}

async function throughCurl(req: HttpRequest, hasBody: boolean) {
  const head = Object.entries(req.headers).map(([k, v]) => `-H ${sq(`${k}: ${v}`)}`).join(" ");
  const data = hasBody ? `--data-binary ${sq(req.body)}` : "";
  const verb = req.method === "HEAD" ? "-I" : `-X ${req.method}`;
  const script = `H=$(mktemp); B=$(mktemp); CODE=$(curl -sS --max-time 60 ${verb} ${head} ${data} -D "$H" -o "$B" -w '%{http_code}' ${sq(req.url)}) || exit 9; echo "$CODE"; cat "$H"; echo "__BODY__"; ${req.method === "HEAD" ? "" : 'cat "$B";'} rm -f "$H" "$B"`;
  const out = await appRuntime.runPromise(Effect.flatMap(VmService, (vm) => vm.execShell(script)));
  if (out.exitCode !== 0) throw new Error(out.stderr.trim() || "La machine Linux n’a pas pu envoyer la requête.");
  const cut = out.stdout.indexOf("__BODY__\n");
  const lines = out.stdout.slice(0, cut).split(/\r?\n/);
  const headers = lines.slice(1).filter((l) => !l.startsWith("HTTP/") && l.includes(":")).map((l): [string, string] => {
    const i = l.indexOf(":");
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  });
  return { status: Number(lines[0]) || 0, statusText: "", headers, body: out.stdout.slice(cut + 9) };
}

/** Sends, and writes the exchange in the network journal. Rejects when no answer came. */
export async function sendHttp(input: HttpRequest, source: "api-client" | "probe"): Promise<HttpResponse> {
  const hasBody = input.method !== "GET" && input.method !== "HEAD" && input.body.trim() !== "";
  const headers = Object.fromEntries(Object.entries(input.headers).filter(([k]) => !OWN.has(k.toLowerCase())));
  if (hasBody && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
  const req = { ...input, headers };
  let port: number | undefined;
  let path = req.url;
  try {
    const u = new URL(req.url);
    path = u.pathname + u.search;
    if (u.port) port = Number(u.port);
  } catch {
    throw new Error("Cette adresse n’est pas complète. Elle commence par http:// ou https://");
  }
  const t0 = performance.now();
  const id = networkStore.startRequest({ source, method: req.method, url: req.url, port, path, reqHeaders: Object.entries(headers), reqBody: hasBody ? req.body : "" });
  try {
    const init: RequestInit = { method: req.method, headers, body: hasBody ? req.body : undefined };
    let res: Awaited<ReturnType<typeof fromResponse>>;
    if (isLocal(req.url)) {
      const vm = await appRuntime.runPromise(Effect.map(VmService, (v) => v.getHandle()));
      if (!vm) throw new Error("La machine Linux ne tourne pas.");
      res = await fromResponse(await vm.fetch(req.url.replace(/localhost|0\.0\.0\.0/i, "127.0.0.1"), init));
    } else if (req.target === "vm") {
      res = await throughCurl(req, hasBody);
    } else {
      res = await fromResponse(await fetch(req.url, init));
    }
    const full: HttpResponse = {
      ...res,
      durationMs: Math.round(performance.now() - t0),
      sizeBytes: size(res.body),
      contentType: res.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "",
    };
    networkStore.finishRequest(id, { ...full, resHeaders: full.headers, resBody: full.body, resSize: full.sizeBytes });
    return full;
  } catch (e) {
    const said = e instanceof Error ? e.message : String(e);
    const blocked = e instanceof TypeError && !isLocal(req.url) && req.target === "browser";
    const error = blocked
      ? "Le site n’a pas répondu, ou il refuse les requêtes venant d’un navigateur. Essayez depuis la machine Linux."
      : /ECONNREFUSED|Failed to connect|Connection refused/i.test(said)
        ? `Rien ne répond${port ? ` sur le port ${port}` : " à cette adresse"}. Le serveur est-il démarré ?`
        : /Could not resolve host/i.test(said)
          ? "Cette adresse n’existe pas, ou Linux n’a pas accès à Internet."
          : said;
    networkStore.finishRequest(id, { status: 0, statusText: "", durationMs: performance.now() - t0, error });
    throw new Error(error);
  }
}

/** Indented when it is JSON, untouched otherwise. */
export function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
/** 2xx is fine, 3xx is neutral, the rest needs a look. */
export const statusTone = (status: number): string => (status >= 200 && status < 300 ? "tl-ok" : status >= 300 && status < 400 ? "tl-muted" : status >= 400 && status < 500 ? "tl-warn" : "tl-bad");
