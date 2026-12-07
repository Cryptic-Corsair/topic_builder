#!/usr/bin/env python3
"""Write human-verified topic/subtopic/difficulty/kinds for every WPH12
question (2020-2022, 8 sessions, 146 questions) into topics_verified.json.

Each question was reviewed against its extracted stem + part text (dumped
from bank.json) and tagged with:
  topic/subtopic — from the Unit 2 taxonomy (waves, photon model, DC
                   electricity) added for this expansion
  difficulty     — engine rubric: easy = recall/1-step, medium = 2-3 step,
                   hard = multi-step synthesis / QWC / 6+ marks
  kinds          - calculation | graph | explain | recall | practical
"""
import json

TV = "/home/z/my-project/pipeline/engine/topics_verified.json"

V = {
# ---------------------------------------------------------------- 2020-jan
"wph12-2020-jan": {
    "Q1":  {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "easy", "kinds": ["recall"]},
    "Q2":  {"topic": "Diffraction & polarisation", "subtopic": "Polarisation", "difficulty": "easy", "kinds": ["recall"]},
    "Q3":  {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "easy", "kinds": ["calculation"]},
    "Q4":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["graph"]},
    "Q5":  {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["calculation"], "note": "copper wire, I = nqvA"},
    "Q6":  {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "medium", "kinds": ["recall"]},
    "Q7":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["graph"]},
    "Q8":  {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "easy", "kinds": ["recall"]},
    "Q9":  {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["recall"]},
    "Q10": {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["recall"]},
    "Q11": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["calculation", "explain"], "note": "v = sqrt(T/mu) on a string"},
    "Q12": {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["calculation", "explain"], "note": "solar intensity I = P/A"},
    "Q13": {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "Q14": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain", "graph"], "note": "photocell circuit"},
    "Q15": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "deep/shallow water refraction"},
    "Q16": {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["explain"], "note": "Huygens' construction, circular aperture"},
    "Q17": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "hard", "kinds": ["calculation", "graph", "explain"]},
    "Q18": {"topic": "Circuits, emf & internal resistance", "subtopic": "Electrical power & energy", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "lightning: sound speed, charge, power, resistivity, spectra"},
},
# ---------------------------------------------------------------- 2020-oct
"wph12-2020-oct": {
    "Q1":  {"topic": "Wave properties", "subtopic": "Wave behaviour & graphs", "difficulty": "easy", "kinds": ["graph"]},
    "Q2":  {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "medium", "kinds": ["calculation"], "note": "path difference 3lambda -> phase"},
    "Q3":  {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["calculation"]},
    "Q4":  {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "easy", "kinds": ["recall"], "note": "derived vs base units"},
    "Q5":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "easy", "kinds": ["recall"], "note": "coupling gel"},
    "Q6":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "easy", "kinds": ["graph"]},
    "Q7":  {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["calculation", "graph"], "note": "metal cube R = rho x / x^2"},
    "Q8":  {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "easy", "kinds": ["recall"]},
    "Q9":  {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["recall"], "note": "wires in series: same current/drift velocity"},
    "Q10": {"topic": "Circuits, emf & internal resistance", "subtopic": "Potential dividers", "difficulty": "medium", "kinds": ["graph"]},
    "Q11": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["calculation"], "note": "glass in water + critical angle"},
    "Q12": {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "medium", "kinds": ["calculation", "explain"], "note": "voltmeter resistance loading"},
    "Q13": {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "active noise reduction"},
    "Q14": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "work functions table + classical estimate"},
    "Q15": {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "hard", "kinds": ["calculation"], "note": "Bohr model energy + radius"},
    "Q16": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "sound speed varies with depth"},
    "Q17": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["explain", "calculation", "practical"], "note": "string frequency vs tension"},
    "Q18": {"topic": "Circuits, emf & internal resistance", "subtopic": "Electrical power & energy", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "four resistors, then filament lamps"},
},
# ---------------------------------------------------------------- 2021-jan
"wph12-2021-jan": {
    "Q1":  {"topic": "Work, energy & power", "subtopic": "Power & efficiency", "difficulty": "easy", "kinds": ["recall"], "note": "watt in base units"},
    "Q2":  {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "medium", "kinds": ["calculation"]},
    "Q3":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "easy", "kinds": ["recall"]},
    "Q4":  {"topic": "Photon model & photoelectricity", "subtopic": "Photon energy", "difficulty": "easy", "kinds": ["recall"]},
    "Q5":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["graph"], "note": "V-I graph intercept/gradient"},
    "Q6":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["calculation"]},
    "Q7":  {"topic": "Wave properties", "subtopic": "Wave behaviour & graphs", "difficulty": "easy", "kinds": ["graph"]},
    "Q8":  {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "medium", "kinds": ["graph"]},
    "Q9":  {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["recall"]},
    "Q10": {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "medium", "kinds": ["calculation"], "note": "electrons per second"},
    "Q11": {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["calculation"]},
    "Q12": {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "medium", "kinds": ["explain", "calculation"], "note": "ripple tank superposition"},
    "Q13": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["calculation", "explain", "graph"], "note": "LDR"},
    "Q14": {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation"], "note": "hydrogen levels"},
    "Q15": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["explain", "calculation"], "note": "coin in cup"},
    "Q16": {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "hard", "kinds": ["explain"], "note": "QWC filament lamp vs thermistor"},
    "Q17": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "Q18": {"topic": "Diffraction & polarisation", "subtopic": "Polarisation", "difficulty": "hard", "kinds": ["practical", "calculation", "explain"], "note": "laser pointer: polarisation + grating"},
    "Q19": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "hard", "kinds": ["practical", "calculation", "graph"], "note": "nichrome resistivity experiment"},
    "Q20": {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "hard", "kinds": ["calculation"], "note": "smart meter: intensity, photon energy, totals"},
    "Q21": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "recorder + violin string"},
},
# ---------------------------------------------------------------- 2021-jun
"wph12-2021-jun": {
    "Q1":  {"topic": "Work, energy & power", "subtopic": "Power & efficiency", "difficulty": "easy", "kinds": ["recall"], "note": "kg m^2 s^-3 = watt"},
    "Q2":  {"topic": "Wave properties", "subtopic": "Wave basics & the wave equation", "difficulty": "easy", "kinds": ["calculation"]},
    "Q3":  {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["calculation"], "note": "bulb efficiency + intensity"},
    "Q4":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["recall"], "note": "string wave speed variables"},
    "Q5":  {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["recall"]},
    "Q6":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "easy", "kinds": ["graph"]},
    "Q7":  {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "medium", "kinds": ["recall"]},
    "Q8":  {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation"]},
    "Q9":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "medium", "kinds": ["calculation"], "note": "sea depth from pulse time"},
    "Q10": {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "easy", "kinds": ["recall"]},
    "Q11": {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["calculation", "recall"], "note": "wires W and Z, I = nqvA"},
    "Q12": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "hard", "kinds": ["explain", "calculation"]},
    "Q13": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "refractive index vs colour"},
    "Q14": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "hard", "kinds": ["calculation", "graph", "explain"], "note": "thermistor + doubled emf"},
    "Q15": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "two sources A and B"},
    "Q16": {"topic": "Diffraction & polarisation", "subtopic": "Polarisation", "difficulty": "hard", "kinds": ["explain", "calculation", "practical"], "note": "polarising filters + stress"},
    "Q17": {"topic": "Wave properties", "subtopic": "Wave basics & the wave equation", "difficulty": "medium", "kinds": ["practical", "explain"], "note": "speed of sound with oscilloscope"},
    "Q18": {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "switches X and Y, conduction electrons"},
},
# ---------------------------------------------------------------- 2021-oct
"wph12-2021-oct": {
    "Q1":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "easy", "kinds": ["graph"]},
    "Q2":  {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["practical"]},
    "Q3":  {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "easy", "kinds": ["recall"]},
    "Q4":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "easy", "kinds": ["recall"]},
    "Q5":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "easy", "kinds": ["recall"], "note": "ohm in base units"},
    "Q6":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["calculation"], "note": "v = f lambda on string"},
    "Q7":  {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["graph"], "note": "microwave oven source"},
    "Q8":  {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["graph"], "note": "wire AB resistance/length"},
    "Q9":  {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "easy", "kinds": ["recall"], "note": "wavefronts at gaps"},
    "Q10": {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "easy", "kinds": ["recall"], "note": "compression displacement diagram"},
    "Q11": {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "gemstones sparkle"},
    "Q12": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "resonance tube + antinode end correction"},
    "Q13": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "hard", "kinds": ["calculation"], "note": "filament length from rating"},
    "Q14": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "gold-leaf electroscope"},
    "Q15": {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "hard", "kinds": ["calculation"], "note": "derive parallel formula + 5-resistor network"},
    "Q16": {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "hard", "kinds": ["explain"], "note": "QWC hydrogen emission"},
    "Q17": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "hard", "kinds": ["calculation", "explain", "practical"], "note": "terminal pd + meter resistance"},
    "Q18": {"topic": "Photon model & photoelectricity", "subtopic": "Photon energy", "difficulty": "hard", "kinds": ["calculation"], "note": "ICESat-2: intensity, photon energy, laser ranging"},
},
# ---------------------------------------------------------------- 2022-jan
"wph12-2022-jan": {
    "Q1":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "easy", "kinds": ["recall"], "note": "volt in base units"},
    "Q2":  {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "medium", "kinds": ["calculation"]},
    "Q3":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["graph"]},
    "Q4":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "easy", "kinds": ["recall"]},
    "Q5":  {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["graph"]},
    "Q6":  {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "easy", "kinds": ["recall"]},
    "Q7":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["graph"]},
    "Q8":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "easy", "kinds": ["graph"]},
    "Q9":  {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "medium", "kinds": ["calculation"]},
    "Q10": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["graph"], "note": "LDR + fixed resistor"},
    "Q11": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "nichrome resistivity + drift velocity"},
    "Q12": {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "RSJ flaw detection"},
    "Q13": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["explain"], "note": "QWC photoelectric observations"},
    "Q14": {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "grating + white light"},
    "Q15": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["calculation", "graph", "practical"], "note": "d against 1/f"},
    "Q16": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "two prisms + polarising filter"},
    "Q17": {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "electrons per second + added resistor"},
    "Q18": {"topic": "Atomic spectra & energy levels", "subtopic": "Line spectra", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "Sirius A hydrogen lines"},
},
# ---------------------------------------------------------------- 2022-jun
"wph12-2022-jun": {
    "Q1":  {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "easy", "kinds": ["recall"]},
    "Q2":  {"topic": "Wave properties", "subtopic": "Wave behaviour & graphs", "difficulty": "easy", "kinds": ["calculation", "graph"]},
    "Q3":  {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["calculation"], "note": "Sun-Mercury intensity"},
    "Q4":  {"topic": "Diffraction & polarisation", "subtopic": "Polarisation", "difficulty": "easy", "kinds": ["recall"]},
    "Q5":  {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["graph"]},
    "Q6":  {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "easy", "kinds": ["recall"]},
    "Q7":  {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation"], "note": "photon wavelength from transition"},
    "Q8":  {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "medium", "kinds": ["graph"]},
    "Q9":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["recall"], "note": "LDR conduction electrons"},
    "Q10": {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["recall"], "note": "G P Thomson"},
    "Q11": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["calculation", "practical"], "note": "ray path through block"},
    "Q12": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "thermistor milliammeter"},
    "Q13": {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "hard", "kinds": ["graph", "calculation", "explain"], "note": "tungsten filament: I-V + drift velocity"},
    "Q14": {"topic": "Wave properties", "subtopic": "Wave basics & the wave equation", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "earthquake P/S waves, coherence"},
    "Q15": {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "three resistors + cell"},
    "Q16": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "string stationary waves + phase"},
    "Q17": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain", "graph"], "note": "UVA/UVB/UVC deduce"},
},
# ---------------------------------------------------------------- 2022-oct
"wph12-2022-oct": {
    "Q1":  {"topic": "Wave properties", "subtopic": "Wave basics & the wave equation", "difficulty": "easy", "kinds": ["recall"]},
    "Q2":  {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "easy", "kinds": ["recall"]},
    "Q3":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["graph"]},
    "Q4":  {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "medium", "kinds": ["recall"]},
    "Q5":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "medium", "kinds": ["graph"]},
    "Q6":  {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["recall"], "note": "temperature -> resistance mechanism"},
    "Q7":  {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "easy", "kinds": ["calculation"]},
    "Q8":  {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["recall"]},
    "Q9":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "medium", "kinds": ["calculation"], "note": "kidney scan pulse timing"},
    "Q10": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "easy", "kinds": ["recall"], "note": "volt in base units"},
    "Q11": {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "medium", "kinds": ["explain"], "note": "electron diffraction rings"},
    "Q12": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "hard", "kinds": ["practical", "graph"], "note": "V-I graph method"},
    "Q13": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "hard", "kinds": ["calculation"], "note": "copper wire resistor + drift velocity"},
    "Q14": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "magnesium plate + three sources"},
    "Q15": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "880/882 Hz beats + wire"},
    "Q16": {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "optical fibre"},
    "Q17": {"topic": "Photon model & photoelectricity", "subtopic": "Photon energy", "difficulty": "hard", "kinds": ["calculation"], "note": "LED photon emission + intensity"},
    "Q18": {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "hard", "kinds": ["calculation", "practical"], "note": "grating angles + graph method"},
},
}


def main():
    tv = json.load(open(TV, encoding="utf-8"))
    added = 0
    for sess, qs in V.items():
        slot = tv.setdefault(sess, {})
        for qn, entry in qs.items():
            slot[qn] = entry
            added += 1
    json.dump(tv, open(TV, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print("added", added, "verified entries;",
          sum(len(v) for k, v in tv.items() if k != "_meta"), "total")


if __name__ == "__main__":
    main()
