/** The plot module's own data model, produced by parse.ts and described by describe.ts. */
import type { UnitInfo } from './units';

export type PlotKind = 'line' | 'scatter' | 'bar' | 'area';

export interface AxisModel {
  /** Spoken name: "time", "voltage", "month". */
  name: string;
  unit?: UnitInfo;
  /**
   * Category labels when x is categorical (months, names, dates); x values are then the
   * indices 0, 1, 2 ... into this array.
   */
  categories?: string[];
  /** For categories: true if their order means something (months, dates), false for names. */
  ordered?: boolean;
}

export interface SeriesModel {
  name: string;
  /** Unit of this series' y values (may differ between series). */
  unit?: UnitInfo;
  /** Finite values only, sorted by x ascending. */
  points: Array<[number, number]>;
}

export interface PlotModel {
  kind: PlotKind;
  title?: string;
  x: AxisModel;
  y: AxisModel;
  series: SeriesModel[];
  source: 'csv' | 'vega-lite' | 'plotly' | 'json-table';
}

export const KIND_NAMES: Record<PlotKind, string> = {
  line: 'Line plot',
  scatter: 'Scatter plot',
  bar: 'Bar chart',
  area: 'Area chart',
};
