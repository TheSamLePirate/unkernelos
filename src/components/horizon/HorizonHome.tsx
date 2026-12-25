import { isWebPort } from "../../core/ports.ts";
import { ArrowRight, Bell, Code2, ExternalLink, SlidersHorizontal, Terminal } from "lucide-react";
import React, { useRef, useState } from "react";
import { useVm } from "../../core/runtime.ts";
import { useViewport } from "../../core/use-viewport.ts";
import { useWm, wmStore, type AppId } from "../../wm/wm-store.ts";
import { openProject, startIdea, useForgeProjects } from "../apps/forge/launch.ts";
import { AppIcon, appMeta } from "./app-meta.tsx";
import { useNow } from "./HorizonLandscape.tsx";
import { greeting } from "./sky.ts";

const IDEAS = ["Une liste de courses à partager", "Un minuteur pour réviser", "Le site de mon association"];

/** Shortcuts under the prompt on a computer; the phone shows a full grid. */
const DESK_APPS: readonly AppId[] = ["terminal", "explorer", "ide", "preview"];
const PHONE_APPS: readonly AppId[] = [
  "explorer", "terminal", "ide", "preview", "notes", "music", "git", "settings",
];

function CreateForm({ ideas }: { ideas: boolean }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const create = () => {
    const prompt = text.trim();
    if (prompt) void startIdea(prompt);
    else wmStore.openApp("forge");
    setText("");
  };
  return (
    <form
      className="hz-create"
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
    >
      <textarea
        ref={field}
        rows={2}
        value={text}
        aria-label="Décrivez l’application à créer"
        placeholder="Décrivez l’application que vous voulez…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            create();
          }
        }}
      />
      <button type="submit" className="hz-btn hz-btn-primary">
        Créer <ArrowRight size={16} aria-hidden="true" />
      </button>
      {ideas && !text && (
        <div className="hz-ideas" role="group" aria-label="Idées pour commencer">
          {IDEAS.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => {
                setText(idea);
                field.current?.focus();
              }}
            >
              {idea}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

export function HorizonHome({ visible }: { visible: boolean }) {
  const phone = useViewport().isPhone;
  const unread = useWm().unreadNotifications;
  const now = useNow(30_000);
  const projects = useForgeProjects(visible);
  const ports = useVm((s) => s.detectedPorts).filter((p) => isWebPort(p.port));
  if (!visible) return null;
  return (
    <section className="hz-home" aria-label="Accueil">
      <div className="hz-home-inner">
        <header className="hz-home-head">
          <div>
            <h1>{phone ? greeting(now) : `${greeting(now)}. Qu’allez-vous créer ?`}</h1>
            <p>{now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</p>
          </div>
          {phone && (
            <div className="hz-home-tools">
              <button
                className="hz-icon-btn"
                aria-label={unread ? `Notifications, ${unread} non lues` : "Notifications"}
                onClick={() => wmStore.toggleNotificationCenter()}
              >
                <Bell size={20} />
                {unread > 0 && <i className="hz-unread" />}
              </button>
              <button className="hz-icon-btn" aria-label="Réglages rapides" onClick={() => wmStore.toggleControlCenter()}>
                <SlidersHorizontal size={20} />
              </button>
            </div>
          )}
        </header>

        {/* On a phone the examples give way to the person's own projects. */}
        <CreateForm ideas={!phone || projects?.length === 0} />

        {projects && projects.length > 0 && (
          <div className="hz-home-block">
            <h2>Reprendre un projet</h2>
            <ul className="hz-projects">
              {projects.slice(0, phone ? 3 : 4).map((p) => (
                <li key={p.slug}>
                  <button className="hz-project" onClick={() => void openProject(p.slug)} title={p.dir}>
                    <AppIcon id="forge" size={36} />
                    <span>
                      <strong>{p.title}</strong>
                      <small>{p.busy ? "L’agent travaille" : p.siteUrl ? "En ligne" : "Sur cet appareil"}</small>
                    </span>
                  </button>
                  <button
                    className="hz-icon-btn"
                    aria-label={`Modifier le code de ${p.title}`}
                    title="Éditeur"
                    onClick={() => wmStore.openDirInIde(p.dir)}
                  >
                    <Code2 size={17} />
                  </button>
                  <button
                    className="hz-icon-btn"
                    aria-label={`Ouvrir un terminal dans ${p.title}`}
                    title="Terminal"
                    onClick={() => wmStore.openTerminalInDir(p.dir)}
                  >
                    <Terminal size={17} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {ports.length > 0 && (
          <div className="hz-home-block">
            <h2>En cours d’exécution</h2>
            <div className="hz-ports">
              {ports.slice(0, 6).map((p) => (
                <button key={p.port} className="hz-btn" onClick={() => wmStore.openPreview(p.port)} title={`http://localhost:${p.port}`}>
                  <i className="horizon-dot" />
                  {p.process ?? "Serveur"} <span>:{p.port}</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="hz-home-block">
          <h2>Applications</h2>
          <div className="hz-home-apps">
            {(phone ? PHONE_APPS : DESK_APPS).map((id) => (
              <button key={id} onClick={() => wmStore.openApp(id)}>
                <AppIcon id={id} size={phone ? 54 : 36} />
                <span>{appMeta(id).name}</span>
              </button>
            ))}
          </div>
          <button className="hz-btn hz-all-apps" onClick={() => wmStore.setLauncher(true)}>
            Toutes les applications
          </button>
        </div>
      </div>
    </section>
  );
}
