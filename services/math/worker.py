"""One bounded request on stdin. The Node host owns the 8 s timeout and cancellation."""

import json
from pathlib import Path
import re
import sys

if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "reuse" / "classic_math"))

from _math_engine import MathError, compute


def calculate(operation: str, expression: str, variable: str = "x") -> dict:
    if operation not in ("calculate", "simplify", "expand", "factor", "solve", "differentiate", "integrate"):
        raise ValueError
    if not re.fullmatch(r"[a-zA-Z0-9+*/.() =^-]{1,180}", expression):
        raise ValueError
    if not re.fullmatch(r"[a-df-z]", variable):
        raise ValueError
    return compute(operation, expression, variable)


if __name__ == "__main__":
    try:
        request = json.loads(sys.stdin.buffer.read(2048))
        answer = calculate(**request)
    except MathError as error:
        answer = {"ok": False, "error": str(error)}
    except Exception:
        answer = {"ok": False, "error": "无法核验这个表达式，请检查参数或分步计算。"}
    sys.stdout.buffer.write(json.dumps(answer, ensure_ascii=False).encode("utf-8"))
