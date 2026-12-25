import { Effect } from "effect";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Code2,
  DownloadCloud,
  Ellipsis,
  ExternalLink,
  FolderOpen,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  Github,
  Globe,
  Link2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Terminal,
  UploadCloud,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import type { GitRepoState } from "../../core/git-service.ts";
import { INITIAL_GITHUB_AUTH } from "../../core/github-auth-service.ts";
import { appRuntime, GithubAuthService, GitService, SettingsService, useSubscriptionRef } from "../../core/runtime.ts";
import { DEFAULT_CREDENTIALS } from "../../core/schema.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm, askText } from "../horizon/ask.ts";
import { Tool } from "../horizon/Tool.tsx";

const FIELD = "h-9 pointer-coarse:h-11 min-w-0 w-full rounded-lg bg-white/8 px-3 text-[13px] text-zinc-100";

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2.5">
    <h3 className="text-[13px] font-semibold text-zinc-100">{title}</h3>
    {children}
  </section>
);

/** Git's two status letters, in words. */
const change = (code: string): string =>
  /[?A]/.test(code) ? "nouveau" : code.includes("D") ? "supprimé" : code.includes("R") ? "renommé" : "modifié";

export const GitApp: React.FC = () => {
  const wm = useWm();
  const creds = useSubscriptionRef(
    Effect.map(SettingsService, (s) => s.credsRef),
    DEFAULT_CREDENTIALS
  );
  const ghAuth = useSubscriptionRef(
    Effect.map(GithubAuthService, (g) => g.stateRef),
    INITIAL_GITHUB_AUTH
  );

  const [repoDir, setRepoDir] = useState(wm.activeWorkspaceDir || "/home/user/workspace");
  const [state, setState] = useState<GitRepoState | null>(null);
  const [diff, setDiff] = useState("");
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | undefined>(undefined);
  const [commitMsg, setCommitMsg] = useState("");
  const [repoName, setRepoName] = useState(() => repoDir.split("/").filter(Boolean).pop() || "unkernelos-app");
  const [isPrivate, setIsPrivate] = useState(false);
  const [remoteInput, setRemoteInput] = useState("");
  const [cloneUrl, setCloneUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; file?: GitRepoState["files"][number] } | null>(null);
  const [output, setOutput] = useState<string | null>(null);
  const [pagesUrl, setPagesUrl] = useState<string | null>(null);
  const [actionsUrl, setActionsUrl] = useState<string | null>(null);

  const refresh = useCallback(async (dir = repoDir, diffFile = selectedDiffFile) => {
    setBusy(true);
    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(GitService, (g) => g.getStatus(dir)))
    );
    setBusy(false);
    if (res._tag === "Right") {
      setState(res.right);
      if (res.right.pagesUrl) setPagesUrl(res.right.pagesUrl);
      if (res.right.actionsUrl) setActionsUrl(res.right.actionsUrl);
      if (res.right.isRepo) {
        const d = await appRuntime.runPromise(
          Effect.either(Effect.flatMap(GitService, (g) => g.getDiff(dir, diffFile)))
        );
        if (d._tag === "Right") setDiff(d.right);
      } else {
        setDiff("");
      }
    } else {
      setOutput(res.left.message);
    }
  }, [repoDir, selectedDiffFile]);

  // Sync directory when user switches project in Agent Studio or File Explorer
  useEffect(() => {
    if (wm.activeWorkspaceDir && wm.activeWorkspaceDir !== repoDir) {
      setRepoDir(wm.activeWorkspaceDir);
      const name = wm.activeWorkspaceDir.split("/").filter(Boolean).pop();
      if (name) setRepoName(name);
      setSelectedDiffFile(undefined);
      void refresh(wm.activeWorkspaceDir, undefined);
    }
  }, [wm.activeWorkspaceDir]);

  useEffect(() => {
    void refresh(repoDir, selectedDiffFile);
  }, []);

  // Refresh diff whenever user selects a specific changed file
  useEffect(() => {
    if (!state?.isRepo) return;
    void appRuntime
      .runPromise(
        Effect.either(Effect.flatMap(GitService, (g) => g.getDiff(repoDir, selectedDiffFile)))
      )
      .then((d) => {
        if (d._tag === "Right") setDiff(d.right);
      });
  }, [selectedDiffFile, repoDir, state?.isRepo]);

  const runAction = async (label: string, eff: Effect.Effect<unknown, { message: string }, GitService>): Promise<boolean> => {
    setBusy(true);
    setOutput(null);
    const res = await appRuntime.runPromise(Effect.either(eff));
    setBusy(false);
    if (res._tag === "Left") {
      setOutput(res.left.message);
      wmStore.pushToast(`${label} : échec`, res.left.message, "error");
      return false;
    }
    if (typeof res.right === "string" && res.right) setOutput(res.right);
    wmStore.pushToast(label, "Terminé", "success");
    await refresh(repoDir, selectedDiffFile);
    return true;
  };

  const git = (f: (g: Effect.Effect.Success<typeof GitService>) => Effect.Effect<unknown, { message: string }, GitService>) =>
    Effect.flatMap(GitService, f);

  const commit = async () => {
    if (!commitMsg.trim() || busy) return;
    if (await runAction("Version enregistrée", git((g) => g.commit(repoDir, commitMsg)))) setCommitMsg("");
  };

  const openRepo = (dir: string) => {
    setRepoDir(dir);
    setRepoName(dir.split("/").filter(Boolean).pop() || "app");
    setSelectedDiffFile(undefined);
    wmStore.setWorkspaceDir(dir);
    void refresh(dir, undefined);
  };

  const handleDeployPages = async () => {
    setBusy(true);
    setOutput("Envoi du projet sur GitHub…");
    const res = await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(GitService, (g) =>
          g.deployToGitHubPages(repoDir, repoName, commitMsg.trim() || "Mise en ligne", isPrivate)
        )
      )
    );
    setBusy(false);
    if (res._tag === "Left") {
      setOutput(res.left.message);
      wmStore.pushToast("Mise en ligne impossible", res.left.message, "error");
    } else {
      setPagesUrl(res.right.pagesUrl);
      setActionsUrl(res.right.actionsUrl);
      setOutput(
        `Dépôt : ${res.right.repoUrl}\nAdresse : ${res.right.pagesUrl}\n\n${res.right.output}`
      );
      await refresh(repoDir, selectedDiffFile);
    }
  };

  const isGithubConnected = ghAuth.status === "authenticated" || Boolean(creds.githubToken);

  const connected = (run: () => void) => () => (isGithubConnected ? run() : wmStore.setGithubModal(true));
  const file = menu?.file;

  return (
    <div className="@container flex h-full w-full flex-col hz-app">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-white/10 px-2 pointer-coarse:h-14">
        <strong className="min-w-0 truncate px-1.5 text-[13px] font-semibold" title={repoDir}>
          {repoDir.split("/").pop() || "/"}
        </strong>
        {state?.isRepo && (
          <label className="flex min-w-0 items-center gap-1 text-zinc-400" title="Branche">
            <GitBranch className="h-4 w-4 shrink-0" />
            <select
              aria-label="Branche"
              value={state.branch}
              disabled={busy}
              onChange={(e) => void runAction("Changement de branche", git((g) => g.checkoutBranch(repoDir, e.target.value, false)))}
              className="h-8 min-w-0 max-w-36 truncate rounded-lg bg-transparent text-[13px] text-zinc-200 pointer-coarse:h-11"
            >
              {state.branches.map((b) => (
                <option key={b} value={b} className="bg-(--hz-app-pop)">{b}</option>
              ))}
            </select>
          </label>
        )}
        <span className="flex-1" />
        {!isGithubConnected && (
          <button type="button" className="hz-btn" onClick={() => wmStore.setGithubModal(true)}>
            <Github size={16} />
            <span className="@max-md:sr-only">Connecter GitHub</span>
          </button>
        )}
        <Tool label="Actualiser" off={busy} press={() => void refresh()}><RefreshCw className={busy ? "animate-spin" : ""} /></Tool>
        <Tool label="Plus d’actions" press={(e) => setMenu(below(e))}><Ellipsis /></Tool>
      </div>

      {menu && (
        <ActionMenu
          label={file?.path ?? "Projet"}
          at={menu}
          close={() => setMenu(null)}
          actions={
            file
              ? [
                  { icon: Code2, label: "Ouvrir dans l’éditeur", run: () => wmStore.openFileInIde(`${repoDir}/${file.path}`.replace(/\/+/g, "/")) },
                  file.index !== " " && file.index !== "?"
                    ? { icon: Minus, label: "Retirer de la sélection (unstage)", run: () => void runAction("Fichier retiré", git((g) => g.unstageFile(repoDir, file.path))) }
                    : { icon: Plus, label: "Ajouter à la sélection (stage)", run: () => void runAction("Fichier ajouté", git((g) => g.stageFile(repoDir, file.path))) },
                  {
                    icon: RotateCcw,
                    label: "Annuler les modifications",
                    danger: true,
                    run: () =>
                      void askConfirm({
                        title: `Annuler les modifications de ${file.path} ?`,
                        text: "Le fichier revient à la dernière version enregistrée.",
                        action: "Annuler les modifications",
                        danger: true,
                      }).then((ok) => ok && runAction("Modifications annulées", git((g) => g.discardFile(repoDir, file.path)))),
                  },
                ]
              : [
                  {
                    icon: FolderOpen,
                    label: "Changer de dossier",
                    run: () => void askText({ title: "Dossier du projet", value: repoDir, action: "Ouvrir" }).then((d) => d && openRepo(d)),
                  },
                  state?.isRepo && {
                    icon: GitBranchPlus,
                    label: "Nouvelle branche",
                    run: () =>
                      void askText({ title: "Nom de la branche", action: "Créer" }).then(
                        (b) => (b ? runAction("Branche créée", git((g) => g.checkoutBranch(repoDir, b, true))) : null),
                      ),
                  },
                  state?.isRepo && state.files.length > 0 && { icon: Archive, label: "Mettre de côté (stash)", run: () => void runAction("Modifications mises de côté", git((g) => g.stash(repoDir, false))) },
                  state?.isRepo && state.stashCount > 0 && { icon: ArchiveRestore, label: "Reprendre ce qui est de côté", run: () => void runAction("Modifications reprises", git((g) => g.stash(repoDir, true))) },
                  { icon: Code2, label: "Ouvrir dans l’éditeur", run: () => wmStore.openDirInIde(repoDir) },
                  { icon: FolderOpen, label: "Voir les fichiers", run: () => wmStore.openDirInExplorer(repoDir) },
                  { icon: Terminal, label: "Ouvrir un terminal ici", run: () => wmStore.openTerminalInDir(repoDir) },
                  isGithubConnected && { icon: Github, label: ghAuth.user ? `Compte ${ghAuth.user.login}` : "Compte GitHub", run: () => wmStore.setGithubModal(true) },
                ]
          }
        />
      )}

      <div className="flex min-h-0 flex-1">
        <div className={`min-h-0 w-full space-y-7 overflow-y-auto p-4 @3xl:block @3xl:w-[380px] @3xl:shrink-0 @3xl:border-r @3xl:border-white/10 ${selectedDiffFile ? "hidden" : ""}`}>
          {!state ? (
            <p className="text-[13px] text-zinc-400">{busy ? "Lecture du projet…" : "Projet illisible."}</p>
          ) : !state.isRepo ? (
            <>
              <Section title="Garder l’historique de ce projet">
                <p className="text-[13px] leading-relaxed text-zinc-300">Git retient chaque version de vos fichiers. Vous pourrez revenir en arrière et publier.</p>
                <button type="button" disabled={busy} className="hz-btn hz-btn-primary" onClick={() => void runAction("Historique activé", git((g) => g.initRepo(repoDir)))}>
                  Activer l’historique
                </button>
              </Section>
              <Section title="Ou partir d’un projet GitHub">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction("Projet copié", git((g) => g.cloneRepo(cloneUrl.trim(), repoDir)));
                  }}
                >
                  <input aria-label="Adresse du projet GitHub" value={cloneUrl} onChange={(e) => setCloneUrl(e.target.value)} placeholder="https://github.com/compte/projet" className={FIELD} />
                  <button type="submit" disabled={!cloneUrl.trim() || busy} className="hz-btn">Copier</button>
                </form>
              </Section>
            </>
          ) : (
            <>
              <Section title={state.files.length ? `${state.files.length} fichier${state.files.length > 1 ? "s" : ""} à enregistrer` : "Tout est enregistré"}>
                {state.files.length > 0 && (
                  <ul className="-mx-2">
                    {state.files.map((f) => (
                      <li key={f.path} className={`flex items-center rounded-lg ${selectedDiffFile === f.path ? "bg-white/12" : "hover:bg-white/6"}`}>
                        <button type="button" title="Voir les modifications" onClick={() => setSelectedDiffFile(f.path)} className="flex min-h-9 min-w-0 flex-1 items-center gap-3 pl-2 text-left text-[13px] pointer-coarse:min-h-11">
                          <span className="min-w-0 flex-1 truncate">{f.path}</span>
                          <span className="shrink-0 text-xs text-zinc-400">{change(f.index + f.worktree)}</span>
                        </button>
                        <Tool label={`Actions pour ${f.path}`} press={(e) => setMenu({ ...below(e), file: f })}><Ellipsis /></Tool>
                      </li>
                    ))}
                  </ul>
                )}
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void commit();
                  }}
                >
                  {state.files.length > 0 && (
                    <input aria-label="Ce qui a changé" value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} placeholder="Ce qui a changé" className={FIELD} />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {state.files.length > 0 && (
                      <button type="submit" title="git commit" disabled={busy || !commitMsg.trim()} className="hz-btn hz-btn-primary">
                        <GitCommitHorizontal size={16} /> Enregistrer la version
                      </button>
                    )}
                    {state.remoteUrl && (
                      <>
                        <button type="button" title="git push" disabled={busy} className="hz-btn" onClick={() => void runAction("Envoyé sur GitHub", git((g) => g.push(repoDir)))}>
                          <UploadCloud size={16} /> Envoyer
                        </button>
                        <button type="button" title="git pull" disabled={busy} className="hz-btn" onClick={() => void runAction("Dernière version reçue", git((g) => g.pull(repoDir)))}>
                          <DownloadCloud size={16} /> Recevoir
                        </button>
                      </>
                    )}
                  </div>
                </form>
              </Section>

              {!state.remoteUrl && (
                <Section title="Relier à GitHub">
                  <button type="button" disabled={busy} className="hz-btn" onClick={connected(() => void runAction("Dépôt créé", git((g) => g.createGithubRepo(repoDir, repoName, isPrivate))))}>
                    <Github size={16} /> Créer le dépôt {repoName}
                  </button>
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runAction("Dépôt relié", git((g) => g.setRemote(repoDir, remoteInput)));
                    }}
                  >
                    <input aria-label="Adresse d’un dépôt existant" value={remoteInput} onChange={(e) => setRemoteInput(e.target.value)} placeholder="Adresse d’un dépôt existant" className={FIELD} />
                    <button type="submit" disabled={!remoteInput.trim() || busy} className="hz-btn"><Link2 size={16} /> Relier</button>
                  </form>
                </Section>
              )}
            </>
          )}

          <Section title="Mettre en ligne">
            <p className="text-[13px] leading-relaxed text-zinc-300">Publie ce projet sur GitHub Pages, à une adresse que vous pouvez partager.</p>
            <input aria-label="Nom du dépôt GitHub" value={repoName} onChange={(e) => setRepoName(e.target.value)} placeholder="Nom du projet" className={FIELD} />
            <label className="flex min-h-9 items-center gap-2.5 text-[13px] text-zinc-200 pointer-coarse:min-h-11" title="GitHub Pages demande un abonnement payant pour un dépôt privé">
              <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} className="h-4 w-4 accent-(--hz-accent)" />
              Garder le code privé
            </label>
            <button type="button" disabled={busy || !repoName.trim()} className="hz-btn hz-btn-primary" onClick={connected(() => void handleDeployPages())}>
              <Globe size={16} /> {busy ? "En cours…" : "Mettre en ligne"}
            </button>
            {pagesUrl && (
              <a href={pagesUrl} target="_blank" rel="noreferrer" className="flex min-h-9 items-center gap-2 text-[13px] text-(--hz-accent) underline underline-offset-4 pointer-coarse:min-h-11">
                <span className="truncate">{pagesUrl.replace("https://", "")}</span>
                <ExternalLink className="h-4 w-4 shrink-0" />
              </a>
            )}
            {actionsUrl && (
              <a href={actionsUrl} target="_blank" rel="noreferrer" className="flex min-h-9 items-center text-[13px] text-zinc-300 underline underline-offset-4 pointer-coarse:min-h-11">
                Suivre la publication
              </a>
            )}
          </Section>

          {state && state.commits.length > 0 && (
            <Section title="Dernières versions">
              <ol className="space-y-2.5">
                {state.commits.slice(0, 8).map((c) => (
                  <li key={c.hash} title={c.hash} className="text-[13px]">
                    <p className="truncate text-zinc-200">{c.subject}</p>
                    <p className="text-xs text-zinc-400">{c.date}</p>
                  </li>
                ))}
              </ol>
            </Section>
          )}
          {output && <pre className="max-h-48 overflow-y-auto rounded-lg bg-(--hz-app-well) p-3 font-mono text-xs whitespace-pre-wrap text-zinc-300 select-text">{output}</pre>}
        </div>

        <div className={`min-h-0 min-w-0 flex-1 flex-col bg-(--hz-app-well) @3xl:flex ${selectedDiffFile ? "flex" : "hidden"}`}>
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-white/10 px-2 text-[13px] pointer-coarse:h-14">
            {selectedDiffFile && <Tool label="Toutes les modifications" press={() => setSelectedDiffFile(undefined)}><ArrowLeft /></Tool>}
            <span className="truncate px-1.5">{selectedDiffFile ?? "Toutes les modifications"}</span>
          </div>
          <pre className="flex-1 overflow-auto py-2 font-mono text-xs leading-relaxed select-text">
            {diff ? (
              diff.split("\n").map((line, i) => (
                <div
                  key={i}
                  className={`min-w-fit px-3 ${
                    line.startsWith("+") && !line.startsWith("+++")
                      ? "bg-[#4d7a6833] text-(--hz-code-green)"
                      : line.startsWith("-") && !line.startsWith("---")
                        ? "bg-[#99614f33] text-(--hz-code-red)"
                        : line.startsWith("@@") || line.startsWith("=== ")
                          ? "text-(--hz-code-blue)"
                          : "text-zinc-300"
                  }`}
                >
                  {line || " "}
                </div>
              ))
            ) : (
              <span className="px-3 font-sans text-[13px] text-zinc-400">Rien n’a changé depuis la dernière version.</span>
            )}
          </pre>
        </div>
      </div>
    </div>
  );
};
