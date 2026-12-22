"""JSON bridge for npm's transitional real-TypeScript/real-Python parity test."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from parity_support import all_results
import json

if __name__ == "__main__":
    print(json.dumps(all_results(), sort_keys=True))
