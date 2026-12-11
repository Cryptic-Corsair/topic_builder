#!/usr/bin/env python3
"""Counter wrapper for the six wph12-2019/2021 sessions (D19 verification
of the full-rebuild answerRows propagation; not part of the commission,
run for caution). Same canonical counter, session list swapped."""
import importlib.util
import sys

spec = importlib.util.spec_from_file_location(
    "c2425", "/home/z/my-project/scripts/count_dotted_lines_2425.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

m.SESSIONS = ["wph12-2019-jun", "wph12-2020-jan", "wph12-2020-oct",
              "wph12-2021-jan", "wph12-2021-jun", "wph12-2021-oct"]

if __name__ == "__main__":
    sys.exit(m.main())
