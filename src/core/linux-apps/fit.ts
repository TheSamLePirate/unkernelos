/**
 * The size to ask of a program for a frame of w × h, and how to show it there. One
 * that cannot be that small (or, for many games, any other size than its own) is
 * drawn scaled and centred, rather than cut off. Limits: 0 is none.
 */
export function fitSurface(
  w: number,
  h: number,
  limits: { readonly minW: number; readonly minH: number; readonly maxW: number; readonly maxH: number },
): { readonly width: number; readonly height: number; readonly scale: number; readonly x: number; readonly y: number } {
  const fixed = limits.maxW > 0 && limits.maxH > 0 && limits.minW === limits.maxW && limits.minH === limits.maxH;
  let scale = 1;
  if (fixed) scale = Math.min(w / limits.maxW, h / limits.maxH);
  else if (limits.minW > w || limits.minH > h) scale = Math.min(w / Math.max(limits.minW, 1), h / Math.max(limits.minH, 1), 1);
  const width = fixed ? limits.maxW : Math.round(w / scale);
  const height = fixed ? limits.maxH : Math.round(h / scale);
  return {
    width,
    height,
    scale,
    x: fixed ? Math.round((w - width * scale) / 2) : 0,
    y: fixed ? Math.round((h - height * scale) / 2) : 0,
  };
}
