from . import request
from .transcribe import basic_pitch

if __name__ == "__main__":
    source, out, _ = request("basic_pitch")
    basic_pitch(source, out / "result.mid")
