/**
 * State-machine module: DOT, JFLAP and a simple text format → finite automaton → analysis →
 * navigable description, with graph links, a Graphviz view and step-by-step simulation.
 */
import type { ModuleInput, ModuleResult, StemModule } from '../../core/module';
import { analyse } from './analyse';
import Controls from './Controls';
import { describe, warningsFor } from './describe';
import { detect, parseAutomatonInput } from './parse';
import { samples } from './samples';
import { requestInputFocus } from './store';
import View from './View';

export async function parseStateMachine(input: ModuleInput): Promise<ModuleResult> {
  const { automaton, warnings } = parseAutomatonInput(input);
  const analysis = analyse(automaton);
  const tree = describe(automaton, analysis);
  return { tree, warnings: [...warnings, ...warningsFor(analysis)] };
}

const statemachine: StemModule = {
  id: 'statemachine',
  name: 'State machine',
  extensions: ['.dot', '.gv', '.jff', '.fsm'],
  placeholder: 'start: q0\naccept: q2\nq0 --0--> q1\nq1 --1--> q2\nq2 --0,1--> q2\n\n(or paste a Graphviz DOT digraph or a JFLAP .jff file)',
  detect,
  parse: parseStateMachine,
  View,
  Controls,
  actions: [
    {
      key: 't',
      label: 'Simulate an input string: move to the simulate box',
      run(_node, _tree, ctx) {
        if (requestInputFocus()) ctx.speak('Simulate input string. Type the symbols, then press Enter.');
        else ctx.speak('The simulate box is not shown here.');
      },
    },
  ],
  samples,
};

export default statemachine;
export { runSimulation, stopSimulation } from './runner';
