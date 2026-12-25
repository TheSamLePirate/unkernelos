import { isWebPort } from "../../core/ports.ts";
import {
  WindowSessionContext,
  useAppSurface,
  useSurfaceRevision,
} from "../../core/app-surface-registry.tsx";
import { Effect } from "effect";
import { ArrowLeft, ArrowRight, AppWindow, ExternalLink, Globe, Home, LoaderCircle, Monitor, MoreHorizontal, RefreshCw, Server, Smartphone, Tablet, X } from "lucide-react";
import React, { useContext, useEffect, useRef, useState } from "react";
import { appRuntime, useVm, VmService } from "../../core/runtime.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { Tool } from "../horizon/Tool.tsx";
import { wmStore } from "../../wm/wm-store.ts";
import { parseBrowserAddress } from "../../core/browser-address.ts";
import {
  NativeBrowserClient,
  type NativePageState,
} from "../../core/native-browser.ts";
import { getCompanionConfig } from "../../core/companion-config.ts";
import { NativeBrowserView } from "./NativeBrowserView.tsx";
import "./PreviewBrowserApp.css";
type Mode = "home" | "web" | "guest";
type Viewport = "desktop" | "tablet" | "mobile";
export const PreviewBrowserApp: React.FC = () => {
  const session = useContext(WindowSessionContext);
  const requestedAddress =
    typeof session?.props?.browserAddress === "string"
      ? session.props.browserAddress
      : "unkernel:newtab";
  const ports = useVm((v) => v.detectedPorts).filter((p) => isWebPort(p.port));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [address, setAddress] = useState(requestedAddress),
    [mode, setMode] = useState<Mode>("home"),
    [iframe, setIframe] = useState("");
  const [guestRevision, setGuestRevision] = useState(0);
  const [page, setPage] = useState<NativePageState>({
    url: "",
    title: "Nouvel onglet",
    canBack: false,
    canForward: false,
  });
  const [client, setClient] = useState<NativeBrowserClient | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [viewport, setViewport] = useState<Viewport>("desktop");
  const [snapshot, setSnapshot] = useState<unknown>(null),
    [dialog, setDialog] = useState<Record<string, unknown> | null>(null),
    [popup, setPopup] = useState("");
  const clientRef = useRef<NativeBrowserClient | null>(null),
    inputRef = useRef<HTMLInputElement>(null),
    urlFocused = useRef(false),
    navigation = useRef(0),
    alive = useRef(true);
  const snapshotJson = useRef("");
  const loadSnapshot = async (c = clientRef.current) => {
    if (c) {
      try {
        const s = await c.call("snapshot");
        if (alive.current && snapshotJson.current !== JSON.stringify(s)) {
          snapshotJson.current = JSON.stringify(s);
          setSnapshot(s);
        }
      } catch {
        /* Page may be navigating. */
      }
    }
  };
  const engine = () => {
    if (clientRef.current) return clientRef.current;
    const c = new NativeBrowserClient((event) => {
      if (!alive.current) return;
      if (event.type === "state") {
        const state = event.state as NativePageState;
        setPage(state);
        if (!urlFocused.current && state.url && state.url !== "about:blank")
          setAddress(state.url);
      } else if (event.type === "loading") {
        setLoading(Boolean(event.loading));
        if (!event.loading) void loadSnapshot(c);
      } else if (event.type === "dialog")
        setDialog(event.dialog as Record<string, unknown>);
      else if (event.type === "popup") setPopup(String(event.url));
      else if (event.type === "error") {
        setError(String(event.error));
        setLoading(false);
      }
    });
    clientRef.current = c;
    setClient(c);
    return c;
  };
  const navigate = async (raw: string) => {
    const turn = ++navigation.current;
    setError("");
    setPopup("");
    snapshotJson.current = "";
    setSnapshot(null);
    try {
      const target = parseBrowserAddress(raw);
      setAddress(target.address);
      if (target.kind === "home") {
        setMode("home");
        setLoading(false);
        clientRef.current?.close();
        clientRef.current = null;
        setClient(null);
        setPage({
          url: "",
          title: "Nouvel onglet",
          canBack: false,
          canForward: false,
        });
        return { url: target.address };
      }
      if (target.kind === "guest") {
        setMode("guest");
        setLoading(true);
        clientRef.current?.close();
        clientRef.current = null;
        setClient(null);
        const url = await appRuntime.runPromise(
          Effect.gen(function* () {
            const v = yield* VmService;
            yield* Effect.promise(() => v.previewRelay.ready());
            return v.previewRelay.previewUrl(target.port, target.path);
          }),
        );
        if (turn === navigation.current) {
          setIframe(url);
          setGuestRevision((v) => v + 1);
          setLoading(false);
          setPage({
            url: target.address,
            title: "localhost:" + target.port,
            canBack: false,
            canForward: false,
          });
        }
        return { url: target.address };
      }
      setMode("web");
      setLoading(true);
      const c = engine();
      await c.call("navigate", { url: target.url });
      return { url: target.url };
    } catch (e) {
      setLoading(false);
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      throw e;
    }
  };
  const run = (action: string, args: Record<string, unknown> = {}) => {
    if (!clientRef.current || mode !== "web")
      throw new Error("Ouvrez une page Internet avant cette action.");
    return clientRef.current.call(action, args);
  };
  const revision = useSurfaceRevision(
    mode,
    page.url,
    page.title,
    loading,
    error,
    snapshot,
    dialog,
    guestRevision,
  );
  useAppSurface({
    document: mode === "guest" ? iframe : page.url,
    title: page.title || "Navigateur",
    revision,
    status: error
      ? "disconnected"
      : loading
        ? "loading"
        : mode === "guest"
          ? "opaque"
          : "live",
    state: {
      mode,
      url: mode === "home" ? "unkernel:newtab" : page.url,
      title: page.title,
      loading,
      error: error || null,
      engine:
        mode === "web"
          ? "Chromium companion"
          : mode === "guest"
            ? "guest preview"
            : null,
      canBack: page.canBack,
      canForward: page.canForward,
      page: snapshot,
      dialog,
      contentAccess: mode === "guest" ? "opaque" : "structured",
    },
    actions: {
      navigate: {
        label:
          "Ouvrir une adresse HTTP(S), un serveur Linux ou un nouvel onglet",
        paramsSchema: {
          type: "object",
          properties: { url: { type: "string" } },
          required: ["url"],
        },
        run: (a) => navigate(String(a.url ?? "")),
      },
      reload: {
        label: "Recharger la page",
        run: () => (mode === "guest" ? navigate(address) : run("reload")),
      },
      back: { label: "Page précédente", run: () => run("back") },
      forward: { label: "Page suivante", run: () => run("forward") },
      stop: { label: "Arrêter le chargement", run: () => run("stop") },
      snapshot: {
        label:
          "Lire le texte et les contrôles visibles de la page (sans valeurs des champs)",
        run: async () => {
          const value = await run("snapshot");
          setSnapshot(value);
          return value;
        },
      },
      click: {
        label: "Cliquer un contrôle de la page par sélecteur CSS",
        paramsSchema: {
          type: "object",
          properties: { selector: { type: "string" } },
          required: ["selector"],
        },
        run: (a) => run("click", a),
      },
      fill: {
        label: "Saisir du texte dans un champ de la page",
        paramsSchema: {
          type: "object",
          properties: {
            selector: { type: "string" },
            value: { type: "string" },
          },
          required: ["selector", "value"],
        },
        run: (a) => run("fill", a),
      },
      scroll: {
        label: "Faire défiler la page",
        paramsSchema: {
          type: "object",
          properties: {
            deltaX: { type: "number" },
            deltaY: { type: "number" },
          },
        },
        run: (a) =>
          run("pointer", {
            kind: "mouseWheel",
            x: 200,
            y: 200,
            deltaX: Number(a.deltaX) || 0,
            deltaY: Number(a.deltaY) || 0,
          }),
      },
      dialog: {
        label: "Répondre à une boîte de dialogue de la page",
        paramsSchema: {
          type: "object",
          properties: { accept: { type: "boolean" }, text: { type: "string" } },
          required: ["accept"],
        },
        run: async (a) => {
          const result = await run("dialog", a);
          setDialog(null);
          return result;
        },
      },
      key: {
        label: "Envoyer une touche au navigateur",
        run: (a) => run("key", { kind: "keyDown", ...a }),
      },
    },
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      navigation.current++;
      clientRef.current?.close();
      clientRef.current = null;
    };
  }, []);
  useEffect(() => {
    void navigate(requestedAddress).catch(() => {});
  }, [requestedAddress, session?.props?.navigationId]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (wmStore.getSnapshot().activeWindowId !== session?.id) return;
      const letter = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && ["l", "r"].includes(letter)) {
        e.preventDefault();
        e.stopPropagation();
        if (letter === "l") {
          inputRef.current?.focus();
          inputRef.current?.select();
        } else if (mode === "guest") void navigate(address).catch(() => {});
        else if (mode === "web") buttonRun("reload");
      } else if (e.altKey && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        if (
          mode === "web" &&
          (e.key === "ArrowLeft" ? page.canBack : page.canForward)
        )
          buttonRun(e.key === "ArrowLeft" ? "back" : "forward");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [session?.id, mode, address, error, page.canBack, page.canForward]);
  const buttonRun = (action: string) => {
    if (error && action === "reload") {
      clientRef.current?.close();
      clientRef.current = null;
      setClient(null);
      void navigate(address).catch(() => {});
      return;
    }
    void run(action).catch((e) => setError(e.message));
  };
  const go = (to: string) => void navigate(to).catch(() => {});
  const companion = getCompanionConfig();
  /** Where the page can open outside the system: only real addresses, never a typed fragment. */
  const outside = mode === "guest" ? iframe : /^https?:/.test(page.url || address) ? page.url || address : "";
  const sizes = [["desktop", "Largeur ordinateur", Monitor], ["tablet", "Largeur tablette", Tablet], ["mobile", "Largeur téléphone", Smartphone]] as const;

  return (
    <div className="os-browser hz-app" data-os-browser>
      <form
        className="os-browser-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          inputRef.current?.blur();
          go(address);
        }}
      >
        {mode === "web" && (
          <>
            <Tool label="Page précédente" off={!page.canBack} press={() => buttonRun("back")}><ArrowLeft /></Tool>
            <span className="os-browser-wide"><Tool label="Page suivante" off={!page.canForward} press={() => buttonRun("forward")}><ArrowRight /></Tool></span>
          </>
        )}
        {mode === "guest" && <Tool label="Accueil" press={() => go("unkernel:newtab")}><Home /></Tool>}
        {mode !== "home" && (
          <Tool label={loading ? "Arrêter" : "Recharger"} press={() => (mode === "guest" ? go(address) : buttonRun(loading ? "stop" : "reload"))}>
            {loading ? <X /> : <RefreshCw />}
          </Tool>
        )}
        <label className="os-browser-address">
          {loading ? <LoaderCircle size={16} className="animate-spin" /> : <Globe size={16} />}
          <input
            ref={inputRef}
            value={address === "unkernel:newtab" ? "" : address}
            onChange={(e) => setAddress(e.target.value)}
            onFocus={(e) => {
              urlFocused.current = true;
              e.target.select();
            }}
            onBlur={() => (urlFocused.current = false)}
            aria-label="Adresse"
            placeholder="Adresse, ex. localhost:3000"
            inputMode="url"
            enterKeyHint="go"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </label>
        <Tool label="Plus d’actions" press={(e) => setMenu(below(e))}><MoreHorizontal /></Tool>
      </form>
      {popup && (
        <div className="os-browser-notice">
          <span>La page veut ouvrir une autre page.</span>
          <button type="button" className="hz-btn" onClick={() => go(popup)}>Ouvrir ici</button>
          <Tool label="Ignorer" press={() => setPopup("")}><X /></Tool>
        </div>
      )}
      {error && (
        <div className="os-browser-notice" role="alert">
          <span>{companion ? error : "Ce site ne peut pas s’afficher dans cette fenêtre. Il s’ouvre dans un onglet de votre navigateur."}</span>
          {outside && <a className="hz-btn" href={outside} target="_blank" rel="noreferrer">Ouvrir dans un onglet</a>}
          <Tool label="Fermer" press={() => setError("")}><X /></Tool>
        </div>
      )}
      <div className="os-browser-content">
        {mode === "home" ? (
          <div className="os-browser-home">
            <h1>Que voulez-vous ouvrir ?</h1>
            <section>
              <h2>Vos apps en marche</h2>
              {ports.length > 0 ? (
                ports.map((p) => (
                  <button key={p.port} type="button" className="os-browser-link" onClick={() => go("http://guest:" + p.port + "/")}>
                    <Server size={18} />
                    <span>localhost:{p.port}</span>
                  </button>
                ))
              ) : (
                <p>Aucune pour l’instant. Une app lancée dans le terminal ou dans Serveurs apparaît ici toute seule.</p>
              )}
            </section>
            <section>
              <h2>Sur Internet</h2>
              {[["Wikipédia", "https://fr.wikipedia.org"], ["GitHub", "https://github.com"], ["MDN, la doc du Web", "https://developer.mozilla.org/fr/"]].map(([label, url]) =>
                companion ? (
                  <button key={url} type="button" className="os-browser-link" onClick={() => go(url!)}><Globe size={18} /><span>{label}</span></button>
                ) : (
                  <a key={url} className="os-browser-link" href={url} target="_blank" rel="noreferrer"><Globe size={18} /><span>{label}</span><ExternalLink size={15} aria-label="s’ouvre dans un onglet" /></a>
                ),
              )}
              {!companion && <p>Les sites s’ouvrent dans un onglet de votre navigateur.</p>}
            </section>
          </div>
        ) : (
          <div className={"os-browser-page viewport-" + viewport}>
            {mode === "guest" ? (
              iframe && (
                <iframe key={guestRevision} src={iframe} title={page.title} onLoad={() => setLoading(false)} />
              )
            ) : client && !(error && !companion) ? (
              <NativeBrowserView client={client} onError={setError} dialog={dialog} onDialogClose={() => setDialog(null)} />
            ) : (
              <div className="os-browser-placeholder">
                <Globe size={32} />
                {!error && <p>Ouverture de la page…</p>}
              </div>
            )}
          </div>
        )}
      </div>
      {menu && (
        <ActionMenu
          label="Navigateur"
          at={menu}
          close={() => setMenu(null)}
          actions={[
            mode === "web" && page.canForward && { label: "Page suivante", icon: ArrowRight, run: () => buttonRun("forward") },
            mode !== "home" && { label: "Accueil", icon: Home, run: () => go("unkernel:newtab") },
            { label: "Nouvelle fenêtre", icon: AppWindow, run: () => wmStore.openBrowser("unkernel:newtab", true) },
            outside && { label: "Ouvrir dans un onglet", icon: ExternalLink, run: () => window.open(outside, "_blank", "noopener") },
            ...ports.map((p) => ({ label: `localhost:${p.port}`, icon: Server, run: () => go("http://guest:" + p.port + "/") })),
            ...(mode !== "home" && innerWidth >= 640 ? sizes.map(([v, label, icon]) => ({ label, icon, on: viewport === v, run: () => setViewport(v) })) : []),
          ]}
        />
      )}
    </div>
  );
};
