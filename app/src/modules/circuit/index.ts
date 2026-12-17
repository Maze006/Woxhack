/**
 * Circuit module: SPICE netlist → graph → series/parallel reduction and known patterns →
 * navigable description with wire-following links and a Graphviz schematic.
 */
import type { ModuleInput, ModuleResult, StemModule } from '../../core/module';
import CircuitView from './CircuitView';
import { describeCircuit } from './describe';
import { detect, EXTENSIONS } from './detect';
import { samples } from './samples';

const circuit: StemModule = {
  id: 'circuit',
  name: 'Circuit',
  extensions: EXTENSIONS,
  placeholder:
    'RC low-pass filter\nV1 in 0 DC 5\nR1 in out 10k\nC1 out 0 100n\n\n(a SPICE netlist: name, two nodes, value; node 0 is ground)',
  detect,
  async parse(input: ModuleInput): Promise<ModuleResult> {
    return describeCircuit(input.text);
  },
  View: CircuitView,
  samples,
};

export default circuit;
