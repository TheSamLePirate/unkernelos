/**
 * Extra kernel options typed in the settings. The ones that choose the first
 * program of the machine are refused: they would replace unkernel's own start.
 */
const STARTS_SOMETHING = /(?:^|[\s"])(?:rd)?init\s*=|(?:^|[\s"])kw[._-]root\s*=|(?:^|\s)--(?:\s|$)/i;

export const kernelOptionsProblem = (text: string): string | null =>
  STARTS_SOMETHING.test(text) ? "init=, rdinit=, kw.root= et -- ne sont pas acceptés : ils remplaceraient le démarrage de Linux." : null;

export const safeKernelOptions = (text: string): string => (kernelOptionsProblem(text) ? "" : text.trim());
