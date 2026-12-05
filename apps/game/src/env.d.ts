/** Checksums of the official packs, `id@version` to SHA-256, compiled in at build time (vite.config.ts). */
declare const __OFFICIAL_PACKS__: Record<string, string>;

interface ImportMetaEnv {
  /** Public, write-only OpenObserve RUM token, given by the deploy workflow. Empty: nothing is measured. */
  readonly VITE_RUM_TOKEN?: string;
  /** Version reported with the measure (the commit deployed), if the build sets one. */
  readonly VITE_APP_VERSION?: string;
}
