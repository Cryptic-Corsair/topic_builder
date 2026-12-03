/**
 * formulae-data.ts — the "List of data, formulae and relationships" sheet.
 *
 * Data copied verbatim from src/lib/pdf.ts (physics Unit 1). The PDF engine
 * keeps its own copy (it cannot import client code); changes to the sheet
 * must be made in BOTH files. Row heights follow pdf.ts fRowHeight.
 */

export type FPart = { t?: string; sup?: string; sub?: string; frac?: [string, string]; big?: boolean; it?: boolean; subIt?: boolean };
export interface FRow { name?: string; group?: string; subgroup?: string; parts?: FPart[]; note?: string; indent?: number; h?: number }

export const D = (s: string): FPart => ({ t: s });
export const I = (s: string): FPart => ({ t: s, it: true });
export const SUP = (s: string): FPart => ({ sup: s });
export const SUB = (s: string): FPart => ({ sub: s });
export const SUBI = (s: string): FPart => ({ sub: s, subIt: true });
export const FR = (a: string, b: string, it = false): FPart => ({ frac: [a, b], it });
export const FBIG = (a: string, b: string): FPart => ({ frac: [a, b], big: true, it: false });

export const DATA_ROWS: FRow[] = [
  { name: "Acceleration of free fall", parts: [I("g"), D(" = 9.81 m s"), SUP("-2")], note: "(close to Earth's surface)" },
  { name: "Boltzmann constant", parts: [I("k"), D(" = 1.38 \u00d7 10"), SUP("-23"), D(" J K"), SUP("-1")] },
  { name: "Coulomb's law constant", parts: [I("k"), D(" = "), FR("1", "4\u03c0\u03b5"), SUB("0")] },
  { name: "Electron charge", parts: [I("e"), D(" = -1.60 \u00d7 10"), SUP("-19"), D(" C")] },
  { name: "Electron mass", parts: [I("m"), SUBI("e"), D(" = 9.11 \u00d7 10"), SUP("-31"), D(" kg")] },
  { name: "Electronvolt", parts: [D("1 eV = 1.60 \u00d7 10"), SUP("-19"), D(" J")] },
  { name: "Gravitational constant", parts: [I("G"), D(" = 6.67 \u00d7 10"), SUP("-11"), D(" N m"), SUP("2"), D(" kg"), SUP("-2")] },
  { name: "Gravitational field strength", parts: [I("g"), D(" = 9.81 N kg"), SUP("-1")], note: "(close to Earth's surface)" },
  { name: "Permittivity of free space", parts: [I("\u03b5"), SUB("0"), D(" = 8.85 \u00d7 10"), SUP("-12"), D(" F m"), SUP("-1")] },
  { name: "Planck constant", parts: [I("h"), D(" = 6.63 \u00d7 10"), SUP("-34"), D(" J s")] },
  { name: "Proton mass", parts: [I("m"), SUBI("p"), D(" = 1.67 \u00d7 10"), SUP("-27"), D(" kg")] },
  { name: "Speed of light in a vacuum", parts: [I("c"), D(" = 3.00 \u00d7 10"), SUP("8"), D(" m s"), SUP("-1")] },
  { name: "Stefan-Boltzmann constant", parts: [I("\u03c3"), D(" = 5.67 \u00d7 10"), SUP("-8"), D(" W m"), SUP("-2"), D(" K"), SUP("-4")] },
  { name: "Unified atomic mass unit", parts: [I("u"), D(" = 1.66 \u00d7 10"), SUP("-27"), D(" kg")] },
  { group: "Unit 1" },
  { subgroup: "Mechanics" },
  { name: "Kinematic equations of motion", indent: 1, parts: [I("s"), D(" = "), FR("(u + v)t", "2", true)] },
  { indent: 1, parts: [I("v"), D(" = "), I("u"), D(" + "), I("at")] },
  { indent: 1, parts: [I("s"), D(" = "), I("ut"), D(" + "), FR("1", "2"), I("at"), SUP("2")] },
  { indent: 1, parts: [I("v"), SUP("2"), D(" = "), I("u"), SUP("2"), D(" + 2"), I("as")] },
  { name: "Forces", indent: 1, parts: [D("\u03a3"), I("F"), D(" = "), I("ma")] },
  { indent: 1, parts: [I("g"), D(" = "), FR("F", "m", true)] },
  { indent: 1, parts: [I("W"), D(" = "), I("mg")] },
  { name: "Momentum", indent: 1, parts: [I("p"), D(" = "), I("mv")] },
  { name: "Moment of force", indent: 1, parts: [D("moment = "), I("Fx")] },
  { name: "Work and energy", indent: 1, parts: [D("\u0394"), I("W"), D(" = "), I("F"), D("\u0394"), I("s")] },
  { indent: 1, parts: [I("E"), SUBI("k"), D(" = "), FR("1", "2"), I("mv"), SUP("2")] },
  { indent: 1, parts: [D("\u0394"), I("E"), SUB("grav"), D(" = "), I("mg"), D("\u0394"), I("h")] },
  { name: "Power", indent: 1, parts: [I("P"), D(" = "), FR("E", "t", true)] },
  { indent: 1, parts: [I("P"), D(" = "), FR("W", "t", true)] },
  { name: "Efficiency", indent: 1, h: 32, parts: [D("efficiency = "), FBIG("useful energy output", "total energy input")] },
  { indent: 1, h: 32, parts: [D("efficiency = "), FBIG("useful power output", "total power input")] },
  { subgroup: "Materials" },
  { name: "Density", indent: 1, parts: [I("\u03c1"), D(" = "), FR("m", "V", true)] },
  { name: "Stokes' law", indent: 1, parts: [I("F"), D(" = 6\u03c0"), I("\u03b7rv")] },
  { name: "Hooke's law", indent: 1, parts: [D("\u0394"), I("F"), D(" = "), I("k"), D("\u0394"), I("x")] },
  { name: "Elastic strain energy", indent: 1, parts: [D("\u0394"), I("E"), SUB("el"), D(" = "), FR("1", "2"), I("F"), D("\u0394"), I("x")] },
  { indent: 1, parts: [D("\u0394"), I("E"), SUB("el"), D(" = "), FR("1", "2"), I("k"), D("\u0394"), I("x"), SUP("2")] },
  { name: "Young modulus", indent: 1, parts: [I("E"), D(" = "), FR("\u03c3", "\u03b5", true), D("  where")] },
  { indent: 1, parts: [D("Stress "), I("\u03c3"), D(" = "), FR("F", "A", true)] },
  { indent: 1, parts: [D("Strain "), I("\u03b5"), D(" = "), FR("\u0394x", "x", true)] },
];

export const FORMULA_SHEETS: Record<string, FRow[]> = {
  "physics-unit1": DATA_ROWS,
};

/** row height by content (pdf.ts fRowHeight) — fraction rows 30: the
 *  math-axis stack rises ~13.5pt above the baseline and sits ~8pt below */
export function fRowHeight(row: FRow): number {
  if (row.h) return row.h;
  if (row.group) return 34;
  if (row.subgroup) return 28;
  return (row.parts ?? []).some((p) => p.frac) ? 30 : 22;
}
