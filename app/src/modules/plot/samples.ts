/** Demo samples (plan.md §7), one click each. */
import type { Sample } from '../../core/module';
import cityTemperatures from './samples/city-temperatures.csv?raw';
import dampedSine from './samples/damped-sine.csv?raw';
import freeFall from './samples/free-fall.vl.json?raw';
import rcCharging from './samples/rc-charging.plotly.json?raw';

export const SAMPLES: Sample[] = [
  {
    id: 'damped-sine',
    title: 'Damped sine wave',
    description: 'A voltage that swings up and down and slowly dies away (CSV, 201 points).',
    input: { text: dampedSine, filename: 'damped-sine.csv' },
  },
  {
    id: 'city-temperatures',
    title: 'Two cities’ temperatures',
    description: 'Monthly average temperatures for London and Sydney, which cross twice a year (CSV).',
    input: { text: cityTemperatures, filename: 'city-temperatures.csv' },
  },
  {
    id: 'free-fall',
    title: 'Free fall: Earth and Moon',
    description: 'Distance fallen against time on the Earth and on the Moon (Vega-Lite JSON).',
    input: { text: freeFall, filename: 'free-fall.vl.json' },
  },
  {
    id: 'rc-charging',
    title: 'RC circuit charging',
    description: 'Capacitor and resistor voltages while a capacitor charges (Plotly JSON).',
    input: { text: rcCharging, filename: 'rc-charging.plotly.json' },
  },
];
