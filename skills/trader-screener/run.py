import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import _load_context
from engine import screener as SCR
ctx = _load_context(False)
print(json.dumps(SCR.screen_universe(ctx["stocks"], ctx["macro"].get("nifty"), {"min_rs63": 5, "uptrend_only": True}), indent=2))
