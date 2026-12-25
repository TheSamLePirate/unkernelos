declare module "*?raw" {
  const content: string;
  export default content;
}

/** The bundled unkernel release (vite.config.ts). */
declare const __UNKERNEL_VERSION__: string;
