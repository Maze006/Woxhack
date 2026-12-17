/**
 * Equation module: LaTeX, MathML, Markdown/Jupyter text with $…$ equations.
 * Kept light: MathJax and the Speech Rule Engine load on the first parse (pipeline.ts).
 */
import type { ModuleInput, ModuleResult, StemModule } from '../../core/module';
import { detectScore } from './extract';
import { samples } from './samples';
import { brailleAction, glossaryAction } from './actions';
import { EquationView } from './EquationView';

export { setSreBasePath, getSreBasePath } from './config';

async function parse(input: ModuleInput): Promise<ModuleResult> {
  const { parseEquationInput } = await import('./pipeline');
  return parseEquationInput(input);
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
  actions: [glossaryAction, brailleAction],
  samples,
};

export default equationModule;
