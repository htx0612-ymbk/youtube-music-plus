"""Pack only the tracked release inputs. Run with Python 3.12 from a source checkout."""
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
MOD = ROOT / "mod"
FILES = (
    "LICENSE", "README.md", "THIRD-PARTY-NOTICES.txt", "client.mjs", "index.cjs", "mod.json",
    "locales/en.json", "locales/in.json", "locales/vi.json",
    "locales/zh-CN.json", "locales/zh-TW.json",
    "source/changes.patch", "source/upstream.md", "source/verify.mjs",
    "vendor.4d280a5523fc51ee.mjs",
)


def pack():
    manifest = json.loads((MOD / "mod.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    if manifest["id"] != "youtube-music-plus" or not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Expected youtube-music-plus and an x.y.z version")
    output = ROOT / "dist" / f"youtube-music-plus-{version}.zip"
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, "w") as archive:
        for name in sorted(FILES, key=str.lower):
            source = MOD / name
            if source.resolve() != source or not source.is_file():
                raise ValueError(f"Missing or linked release input: {name}")
            info = ZipInfo(name, (2026, 12, 20, 0, 0, 0))
            info.create_system = 0
            archive.writestr(info, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=8)
    print(output.name, hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == "__main__":
    pack()
