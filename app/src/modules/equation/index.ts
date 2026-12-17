/**
 * Equation module: LaTeX, MathML, Markdown/Jupyter text with $…$ equations.
 * Kept light: MathJax and the Speech Rule Engine load on the first parse (pipeline.ts).
 */
import { ParseError, type ModuleInput, type ModuleResult, type StemModule } from '../../core/module';
import type { NavNode } from '../../core/navnode';
import { listJoin } from '../../core/format';
import { addDefinitions } from './context';
import { detectScore } from './extract';
import { isPlainMath, PlainMathError, plainToLatex } from './plain';
import { samples } from './samples';
import { glossaryAction } from './actions';
import { EquationView } from './EquationView';

export { setSreBasePath, getSreBasePath } from './config';

/** Whether the rules could name it. If not, the app may offer a clearly labelled AI guess. */
export function isKnownEquation(tree: NavNode): boolean {
  return tree.kind === 'equation' && tree.label !== 'Equation';
}

async function read(input: ModuleInput): Promise<ModuleResult> {
  const { parseEquationInput } = await import('./pipeline');
  if (!input.options?.plainText || input.filename || !input.text.trim() || !isPlainMath(input.text)) return parseEquationInput(input);
  try {
    const { latex, notes } = plainToLatex(input.text);
    const result = await parseEquationInput({ ...input, text: latex });
    return { ...result, warnings: [...notes, ...result.warnings] };
  } catch (e) {
    if (e instanceof PlainMathError) throw new ParseError(`${e.message}.`);
    throw e;
  }
}

async function parse(input: ModuleInput): Promise<ModuleResult> {
  const result = await read(input);
  if (!input.options?.nearby) return result;
  const { tree, found } = addDefinitions(result.tree, input.options.nearby);
  if (found.length === 0) return result;
  const letters = listJoin(found.map((d) => d.symbol));
  return { tree, warnings: [...result.warnings, `The page says what ${letters} ${found.length > 1 ? 'mean' : 'means'}. Look under Variables.`] };
}

const equationModule: StemModule = {
  id: 'equation',
  name: 'Equation',
  extensions: ['.tex', '.latex', '.mml', '.mathml', '.md', '.markdown', '.ipynb'],
  placeholder: 'x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}   or MathML, or Markdown text with $…$ equations',
  detect(input) {
    try {
      return detectScore(input);
    } catch {
      return 0;
    }
  },
  parse,
  View: EquationView,
  actions: [glossaryAction],
  samples,
};

export default equationModule;
