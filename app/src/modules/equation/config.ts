/**
 * Where the Speech Rule Engine's locale files (mathmaps JSON) are served from.
 * Kept in its own tiny module so a host (the web app, the MV3 extension) can set it without
 * pulling in SRE or MathJax. The files ship in `public/sre/mathmaps/` (copied from
 * `node_modules/speech-rule-engine/lib/mathmaps/`). Nothing is ever fetched from a CDN.
 */

let basePath: string | null = null;

/**
 * Set the URL folder that holds `base.json`, `en.json`, `nemeth.json`, …
 * The extension calls this with `chrome.runtime.getURL('sre/mathmaps')`.
 * Call it before the first equation is parsed: SRE loads each locale once.
 */
export function setSreBasePath(path: string): void {
  basePath = path.replace(/\/+$/, '');
}

/** Current base path. Default: `import.meta.env.BASE_URL + 'sre/mathmaps'`. */
export function getSreBasePath(): string {
  if (basePath !== null) return basePath;
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');
  return `${base}/sre/mathmaps`;
}
