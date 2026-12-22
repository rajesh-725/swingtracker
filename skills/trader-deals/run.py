import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from engine import deals as DL
print(json.dumps(DL.fetch_deals(fresh=True), indent=2))
