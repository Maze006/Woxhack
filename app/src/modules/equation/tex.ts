/**
 * MathJax 3.2 wrapper: TeX → MathML, MathML clean-up, and MathML → SVG.
 * Uses the lite adaptor (no live DOM needed), so it runs the same in the browser, in the
 * extension side panel and under Vitest. No handler is registered globally.
 */
import './mathjax-env';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { MathML } from 'mathjax-full/js/input/mathml.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { HTMLHandler } from 'mathjax-full/js/handlers/html/HTMLHandler.js';
import { SerializedMmlVisitor } from 'mathjax-full/js/core/MmlTree/SerializedMmlVisitor.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';
import type { MmlNode } from 'mathjax-full/js/core/MmlTree/MmlNode.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import 'mathjax-full/js/input/tex/braket/BraketConfiguration.js';
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js';
import 'mathjax-full/js/input/tex/cases/CasesConfiguration.js';
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js';
import 'mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js';
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js';
import 'mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js';
import 'mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js';
import 'mathjax-full/js/input/tex/upgreek/UpgreekConfiguration.js';
import 'mathjax-full/js/input/tex/bbox/BboxConfiguration.js';
import 'mathjax-full/js/input/tex/enclose/EncloseConfiguration.js';
import 'mathjax-full/js/input/tex/centernot/CenternotConfiguration.js';
import 'mathjax-full/js/input/tex/unicode/UnicodeConfiguration.js';

/**
 * TeX packages. Deliberately NOT included: `noerrors`/`noundefined` (we want real errors),
 * `physics` (redefines standard macros such as \div), `require`/`autoload` (would load code).
 */
const PACKAGES = [
  'base', 'ams', 'newcommand', 'boldsymbol', 'braket', 'cancel', 'cases', 'color', 'gensymb',
  'mathtools', 'mhchem', 'textmacros', 'upgreek', 'bbox', 'enclose', 'centernot', 'unicode',
];

const adaptor = liteAdaptor();
const handler = new HTMLHandler(adaptor);
const visitor = new SerializedMmlVisitor();

/** A TeX error from MathJax, with its machine id (e.g. "MissingCloseBrace"). */
export class TexInputError extends Error {
  readonly id: string;
  constructor(id: string, message: string) {
    super(message);
    this.name = 'TexInputError';
    this.id = id;
  }
}

/** One TeX → MathML converter. Make a new one per input so \newcommand does not leak between inputs. */
export interface TexConverter {
  toMathML(latex: string): string;
}

export function createTexConverter(): TexConverter {
  const tex = new TeX({
    packages: PACKAGES,
    tags: 'none',
    formatError: (_jax: unknown, err: { id?: string; message?: string }) => {
      throw new TexInputError(String(err?.id ?? 'TexError'), String(err?.message ?? 'TeX error'));
    },
  });
  const doc = handler.create('', { InputJax: tex });
  return {
    toMathML(latex: string): string {
      const node = doc.convert(latex, { display: true, end: STATE.CONVERT }) as MmlNode;
      return visitor.visitTree(node);
    },
  };
}

let mmlDoc: ReturnType<typeof handler.create> | null = null;

/** Re-serialise user MathML through MathJax so SRE gets clean, namespaced MathML. */
export function normalizeMathML(mathml: string): string {
  mmlDoc ??= handler.create('', { InputJax: new MathML() });
  // Pages put their own ids and classes inside their MathML (Wikipedia does on every symbol). They
  // would win over the ids we highlight by, so nothing but the maths itself is kept.
  const own = mathml.replace(/\s(?:id|class|style|about|typeof|href|data-(?!mjx-)[\w-]+)=(?:"[^"]*"|'[^']*')/g, '');
  const node = mmlDoc.convert(own, { display: true, end: STATE.CONVERT }) as MmlNode;
  return visitor.visitTree(node);
}

let svgDoc: ReturnType<typeof handler.create> | null = null;

/**
 * Render (enriched) MathML as an SVG string. Every element that carries `data-semantic-id="N"`
 * also gets `id="<idPrefix>-N"`, so a NavNode's `highlight` is a real element id.
 * Other `data-semantic-*` attributes are dropped to keep the markup small.
 */
export function renderSvg(mathml: string, idPrefix: string): string {
  svgDoc ??= handler.create('', {
    InputJax: new MathML(),
    OutputJax: new SVG({ fontCache: 'none' }),
  });
  const slim = mathml.replace(/\sdata-semantic-(?!id=)[a-z-]+="[^"]*"/g, '');
  const container = svgDoc.convert(slim, { display: true });
  const svgNode = adaptor.firstChild(container) ?? container;
  let svg = adaptor.outerHTML(svgNode as never);
  svg = svg.replace(/data-semantic-id="([^"]+)"/g, (_m, id: string) => `id="${idPrefix}-${id}" data-semantic-id="${id}"`);
  // Visual aid only: the navigator is the accessible interface.
  svg = svg.replace(/^<svg /, '<svg aria-hidden="true" ').replace(/\srole="img"/, '');
  return svg;
}
