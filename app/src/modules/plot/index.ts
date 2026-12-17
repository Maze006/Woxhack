/** The plot module (plan.md §6.3): CSV / Vega-Lite / Plotly → description tree, sound and chart. */
import type { StemModule } from '../../core/module';
import { plotActions } from './actions';
import { describePlot } from './describe';
import { detectPlot, parsePlot } from './parse';
import { SAMPLES } from './samples';
import { PlotView } from './View';

const plotModule: StemModule = {
  id: 'plot',
  name: 'Plot',
  extensions: ['.csv', '.tsv', '.json', '.vl.json'],
  placeholder: 'Paste CSV with a header row, or Vega-Lite / Plotly JSON, e.g.\ntime (s),voltage (V)\n0,0\n0.5,4.2\n1,0.1',
  detect: detectPlot,
  async parse(input) {
    const { model, warnings } = parsePlot(input);
    return { tree: describePlot(model), warnings };
  },
  View: PlotView,
  actions: plotActions,
  samples: SAMPLES,
};

export default plotModule;
