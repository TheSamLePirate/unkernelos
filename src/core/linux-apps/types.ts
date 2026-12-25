/** The Store's Linux apps: what a catalog entry says, and what is known of it in the running machine. */

export type AppCategory = "web" | "code" | "ai" | "terminal" | "server" | "media" | "office" | "games";

/** What an app asks of the machine or of this browser. */
export interface AppNeeds {
  /** Accelerated OpenGL (Graphismes → GL). */
  readonly gl?: boolean;
  readonly vulkan?: boolean;
  /** An X11 program: needs the image's xwayland-satellite. */
  readonly x11?: boolean;
  readonly cpus?: number;
  readonly memoryMiB?: number;
}

/** A file fetched over several connections, then checked. */
export interface AppDownload {
  readonly url: string;
  /** Relative to the home directory. */
  readonly path: string;
  readonly size: number;
  /** SHA-256, or SHA-512 when that is what the publisher gives. */
  readonly sha256: string;
}

export type AppLaunch =
  /** A program with its own window (Wayland). */
  | { readonly kind: "window"; readonly command: string }
  /** A program that lives in a terminal. */
  | { readonly kind: "terminal"; readonly command: string }
  /** A server: started and stopped here; `web` when the port shows a page, `client` for a terminal. */
  | {
      readonly kind: "service";
      readonly start: string;
      readonly stop: string;
      readonly port: number;
      readonly web?: boolean;
      readonly client?: string;
    };

export interface LinuxApp {
  readonly id: string;
  readonly name: string;
  /** One line, in French. */
  readonly tagline: string;
  readonly category: AppCategory;
  /** Free disk space the app takes once installed, about. */
  readonly sizeMiB: number;
  /** What is downloaded, about. */
  readonly downloadMiB: number;
  readonly needs?: AppNeeds;
  /** Debian packages; removed on uninstall. */
  readonly packages?: readonly string[];
  /** Libraries it needs besides, which other apps share: kept on uninstall. */
  readonly libs?: readonly string[];
  readonly downloads?: readonly AppDownload[];
  /** Shell run in the home directory after packages and downloads (sudo -n works). */
  readonly setup?: string;
  /** Paths (absolute, or relative to home) that must exist besides the packages. */
  readonly files?: readonly string[];
  /** Paths removed on uninstall, relative to home. Settings and documents stay. */
  readonly remove?: readonly string[];
  readonly launch: AppLaunch;
  /** Not installed and launched by us: shown with a label. */
  readonly experimental?: string;
  /** What to know before the first start. */
  readonly hint?: string;
  readonly keywords?: string;
  /** Where the setup script downloads from, when nothing else in the entry says it. */
  readonly source?: string;
}

export type JobKind = "install" | "uninstall";
export type JobPhase = "running" | "done" | "failed" | "cancelled" | "interrupted";

export interface JobState {
  readonly kind: JobKind;
  readonly phase: JobPhase;
  /** The process while running, else the exit status. */
  readonly code: number;
}

/** What the machine says about one app. */
export interface AppProbe {
  readonly installed: boolean;
  /** Part of the system image: cannot be removed. */
  readonly included: boolean;
  readonly version: string | null;
  readonly running: boolean;
  readonly job: JobState | null;
}
