import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import alerts as AL
cmd = sys.argv[1] if len(sys.argv) > 1 else "list"
if cmd == "add":
    print(json.dumps(AL.add_alert(sys.argv[2], sys.argv[3], float(sys.argv[4]), " ".join(sys.argv[5:])), indent=2))
else:
    print(json.dumps(AL.evaluate_alerts({}), indent=2))
