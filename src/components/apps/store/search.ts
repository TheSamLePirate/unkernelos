const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Every word of `query` is in one of `texts`; accents and case do not count. */
export const matches = (query: string, ...texts: (string | undefined)[]): boolean => {
  const all = plain(texts.join(" "));
  return plain(query).split(/\s+/).every((w) => all.includes(w));
};
