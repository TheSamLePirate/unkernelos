import React, { useEffect, useState } from "react";
import { skyAt } from "./sky.ts";

/** A date that moves on every `ms`; the page's clock and sky need no more. */
export function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const STARS = [
  [8, 14], [17, 32], [24, 9], [33, 21], [41, 38], [48, 12], [55, 27], [63, 8],
  [72, 33], [79, 15], [88, 25], [94, 10], [12, 46], [37, 6], [68, 44], [91, 41],
] as const;

/**
 * The Horizon wallpaper: still images only, so it costs nothing once painted.
 * With `rise` (0 to 1) the sun climbs from behind the ridge to its place: the
 * boot screen passes the machine's real progress.
 */
export const HorizonLandscape = React.memo(function HorizonLandscape({ rise = 1 }: { rise?: number }) {
  const sky = skyAt(useNow(120_000));
  const below = (1 - Math.max(0, Math.min(1, rise))) * (86 - sky.y);
  return (
    <div className="horizon-background" data-sky={sky.phase} aria-hidden="true">
      <div className="horizon-sky" />
      {sky.phase === "night" && (
        <svg className="horizon-stars" viewBox="0 0 100 100" preserveAspectRatio="none">
          {STARS.map(([x, y], i) => (
            <path key={x} d={`M${x} ${y}h0`} strokeWidth={i % 3 ? 1.4 : 2.2} />
          ))}
        </svg>
      )}
      <div
        className="horizon-sun"
        data-body={sky.body}
        style={{ "--sun-x": `${sky.x}%`, top: `${sky.y}%`, transform: `translate(-50%, -50%) translateY(${below.toFixed(2)}vh)` } as React.CSSProperties}
      />
      <svg className="horizon-landscape" viewBox="0 0 1800 1000" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="hz-far" x1="0" y1="0" x2="0" y2="1">
            <stop className="hz-far-a" />
            <stop offset=".7" className="hz-far-b" />
          </linearGradient>
          <linearGradient id="hz-near" x1="0" y1="0" x2="0" y2="1">
            <stop className="hz-near-a" />
            <stop offset=".8" className="hz-near-b" />
          </linearGradient>
        </defs>
        <path d="M0 690Q180 680 370 560T650 540Q800 450 1000 580T1320 600Q1540 450 1800 500V1000H0Z" fill="url(#hz-far)" />
        <path d="M0 840Q200 660 400 760T820 780Q1080 610 1340 710T1800 700V1000H0Z" fill="url(#hz-near)" />
        <path className="hz-front" d="M0 940Q220 880 470 905T900 850Q1200 790 1450 890T1800 895V1000H0Z" />
      </svg>
    </div>
  );
});
