#!/usr/bin/env python3
"""Write human-verified topic/subtopic/difficulty/kinds for the five new WPH12
sessions (2019-jun, 2019-oct, 2025-jan, 2025-jun, 2025-oct — 93 questions)
into pipeline/engine/topics_verified.json.

Every question was reviewed against its extracted stem + part text (dumped
from bank.json via scripts/dump_new_1925.py) and tagged with:
  topic/subtopic — Unit 2 taxonomy vocabulary, exactly the labels already in
                   use for the 2020-2024 WPH12 sessions
  difficulty     — engine rubric calibrated against the 2023/2024 rounds:
                   mcq easy/medium; written 2-6m easy/medium, 7-11m medium
                   (hard when a 6m+ sustained explain part is present),
                   12m+ hard
  kinds          — calculation | graph | explain | recall | practical
"""
import json

TV = "/home/z/my-project/pipeline/engine/topics_verified.json"

V = {
# ---------------------------------------------------------------- 2019-jun
"wph12-2019-jun": {
    "1":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "easy", "kinds": ["recall"]},
    "2":  {"topic": "Diffraction & polarisation", "subtopic": "Polarisation", "difficulty": "easy", "kinds": ["recall"]},
    "3":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "easy", "kinds": ["recall"], "note": "wave on the plucked string is transverse and stationary"},
    "4":  {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["recall"]},
    "5":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "easy", "kinds": ["graph"]},
    "6":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["recall"]},
    "7":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "easy", "kinds": ["calculation"]},
    "8":  {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["recall"]},
    "9":  {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "easy", "kinds": ["recall"]},
    "10": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["graph"]},
    "11": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["practical", "calculation"]},
    "12": {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["calculation"]},
    "13": {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["calculation", "explain"], "note": "I = P/4pi r^2 with elliptical orbits"},
    "14": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["explain"], "note": "QWC: particle vs wave model for the photoelectric effect"},
    "15": {"topic": "Circuits, emf & internal resistance", "subtopic": "Potential dividers", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "16": {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation", "explain"], "note": "Geissler tube: (a) emission process, (b) photon energy, (c) diffraction grating check"},
    "17": {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "hard", "kinds": ["calculation", "explain", "practical"], "note": "two-loudspeaker interference, speed of sound"},
    "18": {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "medium", "kinds": ["explain", "calculation"]},
    "19": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "hard", "kinds": ["calculation", "graph", "practical"]},
},
# ---------------------------------------------------------------- 2019-oct
"wph12-2019-oct": {
    "1":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "medium", "kinds": ["recall"]},
    "2":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["calculation"]},
    "3":  {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["calculation"]},
    "4":  {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "medium", "kinds": ["graph"]},
    "5":  {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["calculation"]},
    "6":  {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "easy", "kinds": ["recall"], "note": "sound is longitudinal so polarisation cannot be demonstrated"},
    "7":  {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["calculation"]},
    "8":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "medium", "kinds": ["graph"]},
    "9":  {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "medium", "kinds": ["calculation"]},
    "10": {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["recall"]},
    "11": {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation"]},
    "12": {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "13": {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "medium", "kinds": ["calculation"], "note": "battery energy/charge/electron count; (b)(i) is a speed-distance-time step"},
    "14": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "hard", "kinds": ["explain", "calculation"]},
    "15": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["practical"]},
    "16": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["explain", "calculation"]},
    "17": {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "medium", "kinds": ["graph", "explain"]},
    "18": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "hard", "kinds": ["explain", "calculation"], "note": "Brewster angle"},
    "19": {"topic": "Wave properties", "subtopic": "Wave behaviour & graphs", "difficulty": "hard", "kinds": ["graph", "practical", "explain"]},
},
# ---------------------------------------------------------------- 2025-jan
"wph12-2025-jan": {
    "1":  {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "easy", "kinds": ["recall"]},
    "2":  {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "easy", "kinds": ["recall"]},
    "3":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "easy", "kinds": ["calculation"]},
    "4":  {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "medium", "kinds": ["graph"]},
    "5":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["recall"]},
    "6":  {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "medium", "kinds": ["calculation"]},
    "7":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["recall"]},
    "8":  {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["calculation"]},
    "9":  {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation"]},
    "10": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["calculation"]},
    "11": {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["calculation"]},
    "12": {"topic": "Wave properties", "subtopic": "Intensity of radiation", "difficulty": "medium", "kinds": ["calculation"]},
    "13": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["explain", "calculation"]},
    "14": {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "15": {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "medium", "kinds": ["graph", "calculation"]},
    "16": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "hard", "kinds": ["explain"], "note": "LDR + terminal p.d., 6-mark linked explanation"},
    "17": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["calculation", "graph", "practical"]},
    "18": {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "19": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain"]},
},
# ---------------------------------------------------------------- 2025-jun
"wph12-2025-jun": {
    "1":  {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "easy", "kinds": ["calculation"]},
    "2":  {"topic": "Refraction & total internal reflection", "subtopic": "Total internal reflection & fibres", "difficulty": "medium", "kinds": ["recall"]},
    "3":  {"topic": "Current & charge", "subtopic": "Current as charge flow", "difficulty": "medium", "kinds": ["recall"]},
    "4":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["recall"]},
    "5":  {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["recall"]},
    "6":  {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "medium", "kinds": ["recall"]},
    "7":  {"topic": "Superposition & standing waves", "subtopic": "Interference & path difference", "difficulty": "medium", "kinds": ["calculation"]},
    "8":  {"topic": "Circuits, emf & internal resistance", "subtopic": "Electrical power & energy", "difficulty": "medium", "kinds": ["calculation"]},
    "9":  {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "medium", "kinds": ["recall"]},
    "10": {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "medium", "kinds": ["calculation"]},
    "11": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["calculation"]},
    "12": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "13": {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "medium", "kinds": ["graph", "explain"]},
    "14": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "15": {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "16": {"topic": "Circuits, emf & internal resistance", "subtopic": "Series & parallel networks", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "17": {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "18": {"topic": "Photon model & photoelectricity", "subtopic": "Photon energy", "difficulty": "hard", "kinds": ["calculation", "explain"], "note": "UV glue hardening: (a) mercury emission, (b) photon energy/count, (c) frequency, (d) intensity"},
},
# ---------------------------------------------------------------- 2025-oct
"wph12-2025-oct": {
    "1":  {"topic": "Resistance & components", "subtopic": "Ohm's law & I-V characteristics", "difficulty": "easy", "kinds": ["graph"]},
    "2":  {"topic": "Wave properties", "subtopic": "Longitudinal & transverse waves", "difficulty": "easy", "kinds": ["graph"]},
    "3":  {"topic": "Wave properties", "subtopic": "Wave basics & the wave equation", "difficulty": "medium", "kinds": ["calculation"]},
    "4":  {"topic": "Photon model & photoelectricity", "subtopic": "de Broglie wavelength & electron diffraction", "difficulty": "easy", "kinds": ["recall"]},
    "5":  {"topic": "Wave properties", "subtopic": "Wave basics & the wave equation", "difficulty": "easy", "kinds": ["calculation"]},
    "6":  {"topic": "Pulse-echo techniques", "subtopic": "Pulse-echo techniques", "difficulty": "easy", "kinds": ["calculation"]},
    "7":  {"topic": "Superposition & standing waves", "subtopic": "Standing waves & harmonics", "difficulty": "medium", "kinds": ["calculation"]},
    "8":  {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["calculation"]},
    "9":  {"topic": "Atomic spectra & energy levels", "subtopic": "Energy levels & transitions", "difficulty": "medium", "kinds": ["calculation"]},
    "10": {"topic": "Circuits, emf & internal resistance", "subtopic": "emf & internal resistance", "difficulty": "medium", "kinds": ["calculation"]},
    "11": {"topic": "Current & charge", "subtopic": "Drift velocity & number density", "difficulty": "easy", "kinds": ["calculation"]},
    "12": {"topic": "Circuits, emf & internal resistance", "subtopic": "Electrical power & energy", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "13": {"topic": "Resistance & components", "subtopic": "Resistivity & conductivity", "difficulty": "medium", "kinds": ["graph", "calculation"]},
    "14": {"topic": "Refraction & total internal reflection", "subtopic": "Refractive index & Snell's law", "difficulty": "medium", "kinds": ["calculation", "explain"]},
    "15": {"topic": "Photon model & photoelectricity", "subtopic": "Photoelectric equation & work function", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "16": {"topic": "Diffraction & polarisation", "subtopic": "Diffraction & gratings", "difficulty": "hard", "kinds": ["calculation", "explain"]},
    "17": {"topic": "Resistance & components", "subtopic": "Sensors: thermistors & diodes", "difficulty": "hard", "kinds": ["explain", "calculation"]},
    "18": {"topic": "Diffraction & polarisation", "subtopic": "Polarisation", "difficulty": "hard", "kinds": ["explain"]},
},
}


def main():
    tv = json.load(open(TV, encoding="utf-8"))
    for key, labels in V.items():
        assert key not in tv, f"{key} already verified"
        tv[key] = labels
        print(f"[add] {key}: {len(labels)} questions")
    json.dump(tv, open(TV, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    total = sum(len(v) for v in V.values())
    print(f"written: {total} verified labels -> {TV}")


if __name__ == "__main__":
    main()
