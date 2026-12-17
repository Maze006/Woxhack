/** Built-in demo circuits (plan.md §7). */
import type { Sample } from '../../core/module';

export const samples: Sample[] = [
  {
    id: 'rc-lowpass',
    title: 'RC low-pass filter',
    description: 'A resistor and a capacitor that let slow signals through and weaken fast ones.',
    input: {
      filename: 'rc-lowpass.cir',
      text: ['RC low-pass filter', 'V1 in 0 DC 5', 'R1 in out 10k', 'C1 out 0 100n', '.end'].join('\n'),
    },
  },
  {
    id: 'voltage-divider',
    title: 'Voltage divider',
    description: 'Two resistors that turn 9 volts into 6 volts.',
    input: {
      filename: 'divider.cir',
      text: ['Voltage divider', 'V1 in 0 DC 9', 'R1 in out 10k', 'R2 out 0 20k', '.end'].join('\n'),
    },
  },
  {
    id: 'series-parallel',
    title: 'Series-parallel resistors',
    description: 'Four resistors, two of them side by side, that act like one resistor.',
    input: {
      filename: 'series-parallel.cir',
      text: [
        'Series-parallel resistor network',
        'V1 in 0 DC 12',
        'R1 in a 100',
        'R2 a b 200',
        'R3 a b 300',
        'R4 b 0 180',
        '.end',
      ].join('\n'),
    },
  },
  {
    id: 'led-resistor',
    title: 'LED with resistor',
    description: 'A battery lighting an LED through a current-limiting resistor.',
    input: {
      filename: 'led.cir',
      text: [
        'LED with resistor',
        'V1 in 0 DC 9',
        'R1 in a 330',
        'D1 a 0 LED',
        '.model LED D(IS=1e-20 N=1.8)',
        '.end',
      ].join('\n'),
    },
  },
];
