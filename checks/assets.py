"""Check the imported Classic teaching corpus, golden cases and isolated math worker."""
import json
from pathlib import Path
import subprocess
import sys

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from reuse.classic_math._math_process import run_calculation


def check_teaching_assets():
    subprocess.run([sys.executable, str(ROOT / "tools/validate_kb.py")], check=True)
    library = ROOT / "knowledge-base"
    index = yaml.safe_load((library / "MANIFEST.yaml").read_text(encoding="utf-8"))
    entries = index["cards"]
    assert len({entry["card_id"] for entry in entries}) == len(entries) == index["total_cards"] == 250
    assert {library / entry["path"] for entry in entries} == set(library.glob("0*/*.md"))
    for entry in entries:
        path = library / entry["path"]
        assert path.name.startswith(entry["card_id"] + "_"), path

    source = ROOT / "eval-sets/golden_tutor_dialogues.jsonl"
    cases = [json.loads(line) for line in source.read_text(encoding="utf-8").splitlines()]
    assert len({case["id"] for case in cases}) == len(cases) == 20
    for case in cases:
        assert case["dialogue"] and case["source_ref"] and case["expert_annotation"], case["id"]
        if case["source"] == "MRBench":
            assert len(case["scores"]) == 8, case["id"]
    print("Manifest: 250 linked cards; golden set: 20 annotated dialogues (8 scores for MRBench).")


def check_worker():
    # Reuse the equation and expected answer from Classic's test_tools_math.py.
    answer = run_calculation({"operation": "solve", "expression": "x^2-5*x+6=0", "variable": "x"})
    assert answer["ok"] and answer["result"] == "{2, 3}", answer
    print("Math worker: verified roots 2 and 3.")


if __name__ == "__main__":
    check_teaching_assets()
    check_worker()
