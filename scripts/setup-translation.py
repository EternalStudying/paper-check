"""Install optional local English-to-Chinese translation. Run from the project root."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

HOME = Path(os.environ.get("PAPER_TRANSLATOR_DIR", ".paper-data/translator")).resolve()
URL = "https://argos-net.com/v1/translate-en_zh-1_9.argosmodel"
DIGEST = "433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab"
PACKAGES = ["ctranslate2==4.9.3", "sentencepiece==0.2.3"]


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
    subprocess.run([*pip, "--only-binary", ":all:", *PACKAGES], check=True)
    with tempfile.TemporaryDirectory(dir=HOME) as tmp:
        if len(sys.argv) == 2:
            archive = Path(sys.argv[1])
        else:
            archive = Path(tmp) / "model.zip"
            request = urllib.request.Request(URL, headers={
                "User-Agent": "paper-check/1.0 (+https://github.com/EternalStudying/paper-check)"
            })
            with urllib.request.urlopen(request, timeout=120) as src, archive.open("wb") as dst:
                shutil.copyfileobj(src, dst)
        with archive.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != DIGEST:
                raise ValueError("Model checksum mismatch")
        with zipfile.ZipFile(archive) as package:
            for name in ["sentencepiece.model", "model/model.bin", "model/config.json",
                         "model/shared_vocabulary.json", "metadata.json", "README.md"]:
                target = HOME / "en_zh" / name
                target.parent.mkdir(parents=True, exist_ok=True)
                local = Path(tmp) / target.name
                with package.open("translate-en_zh-1_9/" + name) as src, local.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                local.replace(target)
    print("Installed English to Chinese translation:", HOME)


if __name__ == "__main__":
    setup()
