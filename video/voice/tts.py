# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["kokoro-onnx", "soundfile", "numpy"]
# ///
"""Render the demo narration with Kokoro (local ONNX model, no cloud TTS).

Run from the project root:  uv run video/voice/tts.py
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf

VIDEO = Path(__file__).resolve().parents[1]
MODELS = VIDEO / "voice" / "models"
OUT = VIDEO / "public" / "voice"
BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
FILES = ["kokoro-v1.0.onnx", "voices-v1.0.bin"]

SR = 24000
GAP, LEAD, TAIL = 0.28, 0.15, 0.40


def download() -> None:
    MODELS.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        dest = MODELS / name
        if dest.exists() and dest.stat().st_size > 1000:
            continue
        print(f"downloading {name} ...", flush=True)
        tmp = dest.with_suffix(dest.suffix + ".part")
        urllib.request.urlretrieve(BASE + name, tmp)
        tmp.replace(dest)


def sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [p.strip() for p in parts if p.strip()]


def main() -> int:
    download()
    from kokoro_onnx import Kokoro

    cfg = json.loads((VIDEO / "narration.json").read_text(encoding="utf-8"))
    voice, speed = cfg.get("voice", "af_heart"), float(cfg.get("speed", 1.0))
    tts = Kokoro(str(MODELS / FILES[0]), str(MODELS / FILES[1]))
    OUT.mkdir(parents=True, exist_ok=True)

    only = set(sys.argv[1:])
    manifest_path = OUT / "manifest.json"
    old = {}
    if manifest_path.exists():
        old = {s["id"]: s for s in json.loads(manifest_path.read_text(encoding="utf-8"))["scenes"]}

    scenes = []
    for sc in cfg["scenes"]:
        if only and sc["id"] not in only and sc["id"] in old:
            scenes.append(old[sc["id"]])
            continue
        chunks = [np.zeros(int(LEAD * SR), dtype=np.float32)]
        t = LEAD
        marks = []
        for i, sent in enumerate(sentences(sc["text"])):
            audio, sr = tts.create(sent, voice=voice, speed=speed, lang="en-us")
            assert sr == SR, sr
            audio = np.asarray(audio, dtype=np.float32)
            if i:
                chunks.append(np.zeros(int(GAP * SR), dtype=np.float32))
                t += GAP
            start = t
            chunks.append(audio)
            t += len(audio) / SR
            marks.append({"text": sent, "start": round(start, 3), "end": round(t, 3)})
        chunks.append(np.zeros(int(TAIL * SR), dtype=np.float32))
        wav = np.concatenate(chunks)
        sf.write(OUT / f"{sc['id']}.wav", wav, SR, subtype="PCM_16")
        seconds = round(len(wav) / SR, 3)
        scenes.append({"id": sc["id"], "file": f"voice/{sc['id']}.wav", "seconds": seconds, "sentences": marks})
        print(f"{sc['id']:16s} {seconds:6.2f}s", flush=True)

    manifest_path.write_text(json.dumps({"fps_hint": 30, "voice": voice, "scenes": scenes}, indent=2),
                             encoding="utf-8")
    total = sum(s["seconds"] for s in scenes)
    print(f"total {total:.1f}s ({total / 60:.2f} min)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
