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

/** Unit 2 rows, from the real WPH12 data page (e.g. 2022-jan QP p26): the
 *  Unit 2 booklet reprints the constants + Unit 1 block above these. Must
 *  stay in sync with UNIT2_ROWS in src/lib/pdf.ts (see the approximations
 *  note there). */
export const UNIT2_ROWS: FRow[] = [
  { group: "Unit 2" },
  { subgroup: "Waves" },
  { name: "Wave speed", indent: 1, parts: [I("v"), D(" = "), I("f"), I("\u03bb")] },
  { name: "Speed of a transverse wave", indent: 1, parts: [I("v"), D(" = \u221a"), FR("T", "\u03bc", true)], note: "on a string" },
  { name: "Intensity of radiation", indent: 1, parts: [I("I"), D(" = "), FR("P", "A", true)] },
  { name: "Refractive index", indent: 1, parts: [I("n"), SUB("1"), D(" sin "), I("\u03b8"), SUB("1"), D(" = "), I("n"), SUB("2"), D(" sin "), I("\u03b8"), SUB("2")] },
  { indent: 1, parts: [I("n"), D(" = "), FR("c", "v", true)] },
  { name: "Critical angle", indent: 1, parts: [D("sin "), I("C"), D(" = "), FR("1", "n", true)] },
  { name: "Diffraction grating", indent: 1, parts: [I("n"), I("\u03bb"), D(" = "), I("d"), D(" sin "), I("\u03b8")] },
  { subgroup: "Electricity" },
  { name: "Potential difference", indent: 1, parts: [I("V"), D(" = "), FR("W", "Q", true)] },
  { name: "Resistance", indent: 1, parts: [I("R"), D(" = "), FR("V", "I", true)] },
  { name: "Electrical power, energy", indent: 1, parts: [I("P"), D(" = "), I("VI")] },
  { indent: 1, parts: [I("P"), D(" = "), I("I"), SUP("2"), I("R")] },
  { indent: 1, parts: [I("P"), D(" = "), I("V"), SUP("2"), D("/"), I("R")] },
  { indent: 1, parts: [I("W"), D(" = "), I("VIt")] },
  { name: "Resistivity", indent: 1, parts: [I("R"), D(" = "), FR("\u03c1l", "A", true)] },
  { name: "Current", indent: 1, parts: [I("I"), D(" = "), FR("\u0394Q", "\u0394t", true)] },
  { indent: 1, parts: [I("I"), D(" = "), I("nqvA")] },
  { name: "Resistors in series", indent: 1, parts: [I("R"), D(" = "), I("R"), SUB("1"), D(" + "), I("R"), SUB("2"), D(" + "), I("R"), SUB("3")] },
  { name: "Resistors in parallel", indent: 1, parts: [FR("1", "R"), D(" = "), FR("1", "R"), SUB("1"), D(" + "), FR("1", "R"), SUB("2"), D(" + "), FR("1", "R"), SUB("3")] },
  { subgroup: "Particle nature of light" },
  { name: "Photon model", indent: 1, parts: [I("E"), D(" = "), I("hf")] },
  { name: "Einstein's photoelectric equation", indent: 1, h: 34, parts: [I("hf"), D(" = \u00f8 + "), FR("1", "2"), I("mv"), SUP("2"), SUB("max")] },
  { name: "de Broglie wavelength", indent: 1, parts: [I("\u03bb"), D(" = "), FR("h", "p", true)] },
];

/** Legacy IAL (2013-spec WPH01) sheet — verbatim mirror of LEGACY_U1_ROWS
 *  in src/lib/pdf.ts (transcribed from the real January 2018 booklet
 *  P51629A p24): seven constants + the legacy Unit 1 block (no momentum /
 *  moment / power / efficiency; a Pressure row; inline-solidus ratios). */
export const LEGACY_U1_ROWS: FRow[] = [
  { name: "Acceleration of free fall", parts: [I("g"), D(" = 9.81 m s"), SUP("-2")], note: "(close to Earth's surface)" },
  { name: "Electron charge", parts: [I("e"), D(" = -1.60 \u00d7 10"), SUP("-19"), D(" C")] },
  { name: "Electron mass", parts: [I("m"), SUBI("e"), D(" = 9.11 \u00d7 10"), SUP("-31"), D(" kg")] },
  { name: "Electronvolt", parts: [D("1 eV = 1.60 \u00d7 10"), SUP("-19"), D(" J")] },
  { name: "Gravitational field strength", parts: [I("g"), D(" = 9.81 N kg"), SUP("-1")], note: "(close to Earth's surface)" },
  { name: "Planck constant", parts: [I("h"), D(" = 6.63 \u00d7 10"), SUP("-34"), D(" J s")] },
  { name: "Speed of light in a vacuum", parts: [I("c"), D(" = 3.00 \u00d7 10"), SUP("8"), D(" m s"), SUP("-1")] },
  { group: "Unit 1" },
  { subgroup: "Mechanics" },
  { name: "Kinematic equations of motion", indent: 1, parts: [I("v"), D(" = "), I("u"), D(" + "), I("at")] },
  { indent: 1, parts: [I("s"), D(" = "), I("ut"), D(" + "), FR("1", "2"), I("at"), SUP("2")] },
  { indent: 1, parts: [I("v"), SUP("2"), D(" = "), I("u"), SUP("2"), D(" + 2"), I("as")] },
  { name: "Forces", indent: 1, parts: [D("\u03a3"), I("F"), D(" = "), I("ma")] },
  { indent: 1, parts: [I("g"), D(" = "), I("F"), D("/"), I("m")] },
  { indent: 1, parts: [I("W"), D(" = "), I("mg")] },
  { name: "Work and energy", indent: 1, parts: [D("\u0394"), I("W"), D(" = "), I("F"), D("\u0394"), I("s")] },
  { indent: 1, parts: [I("E"), SUBI("k"), D(" = "), FR("1", "2"), I("mv"), SUP("2")] },
  { indent: 1, parts: [D("\u0394"), I("E"), SUB("grav"), D(" = "), I("mg"), D("\u0394"), I("h")] },
  { subgroup: "Materials" },
  { name: "Stokes' law", indent: 1, parts: [I("F"), D(" = 6\u03c0"), I("\u03b7rv")] },
  { name: "Hooke's law", indent: 1, parts: [I("F"), D(" = "), I("k"), D("\u0394"), I("x")] },
  { name: "Density", indent: 1, parts: [I("\u03c1"), D(" = "), I("m"), D("/"), I("V")] },
  { name: "Pressure", indent: 1, parts: [I("p"), D(" = "), I("F"), D("/"), I("A")] },
  { name: "Young modulus", indent: 1, parts: [I("E"), D(" = "), I("\u03c3"), D("/"), I("\u03b5"), D("  where")] },
  { indent: 1, parts: [D("Stress "), I("\u03c3"), D(" = "), I("F"), D("/"), I("A")] },
  { indent: 1, parts: [D("Strain "), I("\u03b5"), D(" = "), D("\u0394"), I("x"), D("/"), I("x")] },
  { name: "Elastic strain energy", indent: 1, parts: [I("E"), SUB("el"), D(" = "), FR("1", "2"), I("F"), D("\u0394"), I("x")] },
];

export const FORMULA_SHEETS: Record<string, FRow[]> = {
  "physics-unit1": DATA_ROWS,
  "physics-unit2": [...DATA_ROWS, ...UNIT2_ROWS],
  "physics-unit1-legacy": LEGACY_U1_ROWS,
};

/** row height by content (pdf.ts fRowHeight) — fraction rows 30: the
 *  math-axis stack rises ~13.5pt above the baseline and sits ~8pt below */
export function fRowHeight(row: FRow): number {
  if (row.h) return row.h;
  if (row.group) return 34;
  if (row.subgroup) return 28;
  return (row.parts ?? []).some((p) => p.frac) ? 30 : 22;
}
