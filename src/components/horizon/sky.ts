/** The landscape follows the real hour: which light, and where the sun or moon stands. */
export type SkyPhase = "dawn" | "day" | "dusk" | "night";

export interface Sky {
  readonly phase: SkyPhase;
  readonly body: "sun" | "moon";
  /** Position in percent of the scene; the arc keeps to the right, clear of the texts. */
  readonly x: number;
  readonly y: number;
}

const SUNRISE = 6.5;
const SUNSET = 20.5;

export function skyAt(date: Date): Sky {
  const h = date.getHours() + date.getMinutes() / 60;
  const day = h >= SUNRISE && h < SUNSET;
  const night = 24 - (SUNSET - SUNRISE);
  const t = day ? (h - SUNRISE) / (SUNSET - SUNRISE) : ((h - SUNSET + 24) % 24) / night;
  const phase: SkyPhase = !day ? "night" : h < 9 ? "dawn" : h < 17.5 ? "day" : "dusk";
  return {
    phase,
    body: day ? "sun" : "moon",
    x: 60 + 26 * t,
    y: 50 - 34 * Math.sin(Math.PI * t),
  };
}

export function greeting(date: Date): string {
  const h = date.getHours();
  return h >= 5 && h < 18 ? "Bonjour" : "Bonsoir";
}
