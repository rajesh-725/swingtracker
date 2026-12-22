import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app import _get_scan
data = _get_scan(fresh=False)
print(json.dumps({
    "as_of": data["as_of"], "regime": data["regime"]["regime"], "scanned": data["scanned"],
    "swing_longs": data["swing_longs"][:5], "swing_shorts": data["swing_shorts"][:3], "intraday": data["intraday"][:5]
}, indent=2, default=float))
