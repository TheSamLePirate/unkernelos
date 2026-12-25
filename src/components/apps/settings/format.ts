/** Numbers and secrets as the settings show them. */

/** Only the end of a secret, and nothing of a short one. */
export const maskSecret = (s: string): string => (s.length > 12 ? `••••${s.slice(-4)}` : "••••••••");

export const formatBytes = (n: number): string => {
  if (n < 1000) return `${Math.round(n)} o`;
  const units = ["ko", "Mo", "Go", "To"];
  let v = n;
  let u = -1;
  while (v >= 999.5 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return `${v >= 100 || u === 0 ? Math.round(v) : v.toFixed(1).replace(".", ",").replace(",0", "")} ${units[u]}`;
};
export const formatMiB = (n: number): string => (n >= 1024 ? `${(n / 1024).toFixed(1).replace(".", ",").replace(",0", "")} Go` : `${Math.round(n)} Mo`);
