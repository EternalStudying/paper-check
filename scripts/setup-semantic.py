"""Install the optional E5 model into the project's private data directory."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request

HOME = Path(os.environ.get("PAPER_SEMANTIC_DIR", ".paper-data/semantic")).resolve()
URL = "https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/"
FILES = [["onnx/model_quantized.onnx",118308185,"f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193"],["tokenizer.json",17082730,"0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39"]]


def verify(path, size, sha):
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == sha


def setup():
    HOME.mkdir(parents=True, exist_ok=True)
    env = HOME / "env"
    python = env / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    uv = shutil.which("uv")
    if not python.is_file():
        if uv:
            subprocess.run([uv, "venv", "--python", sys.executable, str(env)], check=True)
        else:
            subprocess.run([sys.executable, "-m", "venv", str(env)], check=True)
    pip = [uv, "pip", "install", "--python", str(python)] if uv else [str(python), "-m", "pip", "install"]
    subprocess.run([*pip, "--only-binary", ":all:", "onnxruntime==1.32.0", "tokenizers==0.21.4"], check=True)
    with tempfile.TemporaryDirectory(dir=HOME) as tmp:
        for src, size, sha in FILES:
            target = HOME / Path(src).name
            if verify(target, size, sha):
                continue
            file = Path(tmp) / target.name
            with urllib.request.urlopen(URL + src, timeout=180) as remote, file.open("wb") as out:
                shutil.copyfileobj(remote, out)
            if not verify(file, size, sha):
                raise ValueError("Checksum mismatch: " + src)
            file.replace(target)
    print("Installed multilingual semantic search:", HOME)


if __name__ == "__main__":
    setup()
