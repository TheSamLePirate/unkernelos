/** Settings: sections on the left, one at a time, a search over all of them. On a phone, the list is the first page. */
import { ArrowLeft, Cable, Gauge, HardDrive, MonitorCog, Palette, RotateCcw, UserRound, Wifi, Wrench, type LucideIcon } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { AccountsSection } from "./settings/Accounts.tsx";
import { AdvancedSection } from "./settings/Advanced.tsx";
import { APPEARANCE_PARTS, AppearanceSection, type AppearancePart } from "./settings/Appearance.tsx";
import { DevicesSection } from "./settings/Devices.tsx";
import { GraphicsSection } from "./settings/Graphics.tsx";
import { Button, SearchField } from "./settings/kit.tsx";
import { NetworkSection } from "./settings/Network.tsx";
import { PerformanceSection } from "./settings/Performance.tsx";
import { placeOf, SECTIONS, searchSettings, type Hit, type SectionId, type SettingsTab } from "./settings/sections.ts";
import "./settings/settings.css";
import { StorageSection } from "./settings/Storage.tsx";
import { reboot, usePendingReboot } from "./settings/use-boot.ts";

export type { SettingsTab };

const ICONS: Readonly<Record<SectionId, LucideIcon>> = {
  performance: Gauge,
  accounts: UserRound,
  network: Wifi,
  storage: HardDrive,
  devices: Cable,
  graphics: MonitorCog,
  appearance: Palette,
  advanced: Wrench,
};

const PAGES: Readonly<Record<Exclude<SectionId, "appearance">, React.FC>> = {
  performance: PerformanceSection,
  accounts: AccountsSection,
  network: NetworkSection,
  storage: StorageSection,
  devices: DevicesSection,
  graphics: GraphicsSection,
  advanced: AdvancedSection,
};

const RebootBar: React.FC = () => {
  const pending = usePendingReboot();
  const [busy, setBusy] = useState(false);
  if (!pending.length && !busy) return null;
  return (
    <div className="set-reboot" role="status">
      <p>
        {pending.length > 1 ? `${pending.length} changements attendent` : "Un changement attend"} le redémarrage de la machine.{" "}
        <span className="uk-muted">Les programmes ouverts se fermeront.</span>
      </p>
      <div className="uk-actions">
        <Button
          kind="primary"
          icon={RotateCcw}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            await reboot();
            setBusy(false);
          }}
        >
          Redémarrer
        </Button>
      </div>
    </div>
  );
};

/** Bring a setting found by the search into view, by its name on the page. */
function reveal(root: HTMLElement, label: string): void {
  const el = [...root.querySelectorAll<HTMLElement>("h2, .uk-row-text > strong, .uk-row-text > label")].find((e) => e.textContent?.trim() === label);
  const target = el?.closest<HTMLElement>(".uk-row") ?? el;
  if (!target) return;
  // Not scrollIntoView: it would also move the desktop around the window.
  let box = target.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (box) {
    const top = target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTop = el?.tagName === "H2" ? top - 12 : top - (box.clientHeight - target.clientHeight) / 2;
  }
  target.classList.remove("set-found");
  // Restart the animation when the same one is found twice.
  void target.offsetWidth;
  target.classList.add("set-found");
}

export const SettingsApp: React.FC<{ initialTab?: SettingsTab }> = ({ initialTab }) => {
  const first = placeOf(initialTab);
  const [section, setSection] = useState<SectionId>(first.section);
  const [part, setPart] = useState<AppearancePart>(first.part ?? "theme");
  /** In a narrow window: a section is open, rather than the list. */
  const [open, setOpen] = useState(initialTab !== undefined);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialTab) return;
    const place = placeOf(initialTab);
    setSection(place.section);
    if (place.part) setPart(place.part);
    setOpen(true);
    setQuery("");
  }, [initialTab]);

  useEffect(() => {
    if (found === null || !body.current) return;
    reveal(body.current, found);
    setFound(null);
  }, [found]);

  const go = (id: SectionId) => {
    setSection(id);
    setOpen(true);
    setQuery("");
    body.current?.scrollTo(0, 0);
  };
  const goTo = (hit: Hit) => {
    go(hit.place.section);
    if (hit.place.part) setPart(hit.place.part);
    setFound(hit.label);
  };

  const hits = searchSettings(query);
  const searching = query.trim() !== "";
  const meta = SECTIONS.find((s) => s.id === section)!;
  const Page = section === "appearance" ? null : PAGES[section];
  const where = (h: Hit) => {
    const s = SECTIONS.find((x) => x.id === h.place.section)!.label;
    return h.place.part ? `${s}, ${APPEARANCE_PARTS.find((p) => p.value === h.place.part)!.label.toLowerCase()}` : s;
  };

  return (
    <div className="uk">
      <div className="set-layout" data-open={open ? "" : undefined}>
        <nav className="set-nav" aria-label="Sections des réglages">
          <SearchField value={query} onChange={setQuery} label="Chercher un réglage" />
          {searching ? (
            <div className="set-results" role="list">
              {hits.slice(0, 20).map((h) => (
                <button key={`${where(h)}/${h.label}`} type="button" role="listitem" onClick={() => goTo(h)}>
                  {h.label}
                  <span>{where(h)}</span>
                </button>
              ))}
              {hits.length === 0 ? <p className="uk-muted uk-small" style={{ padding: 10 }}>Rien pour « {query.trim()} ».</p> : null}
            </div>
          ) : (
            SECTIONS.map((s) => {
              const Icon = ICONS[s.id];
              return (
                <button key={s.id} type="button" className="set-tab" aria-current={section === s.id ? "page" : undefined} onClick={() => go(s.id)}>
                  <Icon aria-hidden />
                  {s.label}
                  <span className="set-about" aria-hidden>
                    {s.about}
                  </span>
                </button>
              );
            })
          )}
        </nav>
        <main className="set-main">
          <div className="uk-scroll set-body" ref={body}>
            <div className="set-inner">
              <Button className="set-back" kind="quiet" icon={ArrowLeft} onClick={() => setOpen(false)}>
                Réglages
              </Button>
              <h1>{meta.label}</h1>
              {Page ? <Page key={section} /> : <AppearanceSection part={part} onPart={setPart} />}
            </div>
          </div>
        </main>
      </div>
      <RebootBar />
    </div>
  );
};
