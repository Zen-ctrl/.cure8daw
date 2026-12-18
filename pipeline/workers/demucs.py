from . import request
from .masks import demucs

if __name__ == "__main__":
    source, out, _ = request("demucs")
    demucs(source, out)
