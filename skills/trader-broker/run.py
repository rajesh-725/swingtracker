import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import pipeline as PL
sym, e, s, t, reply = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), sys.argv[5]
print(json.dumps(PL.approve_order({"symbol": sym, "entry": e, "stop": s, "target": t, "reply": reply, "direction": "LONG", "horizon": "SWING"}), indent=2))
