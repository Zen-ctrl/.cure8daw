from . import request
from .transcribe import muscriptor

if __name__ == "__main__":
    source, out, _ = request("muscriptor")
    muscriptor(source, out / "result.mid")
