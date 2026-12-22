import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import pipeline as PL
print(json.dumps(PL.check_risk({"symbol": sys.argv[1], "entry": float(sys.argv[2]), "stop": float(sys.argv[3]), "target": float(sys.argv[4]), "direction": sys.argv[5] if len(sys.argv) > 5 else "LONG", "horizon": sys.argv[6] if len(sys.argv) > 6 else "SWING"}), indent=2))
