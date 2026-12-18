from . import request
from .masks import separate, vocals

if __name__ == "__main__":
    source, out, job = request("primary", "vocals")
    dispatch = {"primary": separate, "vocals": vocals}
    dispatch[job["op"]](source, out)
