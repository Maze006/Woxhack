/**
 * MathJax 3's `components/version.js` runs `eval('require')` when it is loaded, unless a
 * global `PACKAGE_VERSION` exists (its own webpack builds define one). Every TeX/MathML import
 * reaches that file, so without this the import throws in a browser and is blocked outright by
 * the MV3 extension's content security policy. This must be imported before any
 * `mathjax-full` module (see tex.ts). It only defines the version string, nothing else.
 */
const g = globalThis as { PACKAGE_VERSION?: string };
if (g.PACKAGE_VERSION === undefined) g.PACKAGE_VERSION = '3.2.1';

export const MATHJAX_VERSION = g.PACKAGE_VERSION;
