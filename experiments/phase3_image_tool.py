#!/usr/bin/env python3
"""Image decoding and MediaPipe landmarks for the Phase 3 runner (phase3_run_pipeline.ts).

Node has no image decoder and the app's MediaPipe build only runs in a browser, so the
TypeScript runner calls this script for those two steps. Everything else (masking,
resizing, landmark preprocessing, colour correction, the pipeline itself) runs in the
app's own TypeScript code.

  decode     Read each source image, apply its EXIF orientation, convert its embedded ICC
             profile to sRGB (what a browser canvas does), and write raw 8-bit RGBA.
  landmarks  Run the app's face_landmarker.task model with the app's options on raw RGBA
             frames and write normalised landmarks per frame.

Both commands take a JSON job file and write a JSON result file, so one Python process
serves a whole batch. Run with `python3 -I`.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path

# The app's FaceLandmarker options (src/lib/beauty/neuralLandmarks.ts).
NUM_FACES = 2
MIN_FACE_DETECTION_CONFIDENCE = 0.35
MIN_FACE_PRESENCE_CONFIDENCE = 0.35


def decode(jobs: list[dict]) -> list[dict]:
    from PIL import Image, ImageCms, ImageOps

    srgb = ImageCms.createProfile("sRGB")
    results = []
    for job in jobs:
        with Image.open(job["src"]) as opened:
            img = ImageOps.exif_transpose(opened)
            icc = img.info.get("icc_profile")
            converted_icc = False
            if icc:
                rgb = img.convert("RGB")
                img = ImageCms.profileToProfile(
                    rgb,
                    ImageCms.ImageCmsProfile(io.BytesIO(icc)),
                    srgb,
                    renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC,
                    outputMode="RGB",
                )
                converted_icc = True
            rgba = img.convert("RGBA")
            Path(job["out"]).write_bytes(rgba.tobytes())
            results.append({"width": rgba.width, "height": rgba.height, "icc_converted": converted_icc})
    return results


def landmarks(jobs: list[dict], model: Path) -> list[dict]:
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions, vision

    options = vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(model)),
        running_mode=vision.RunningMode.IMAGE,
        num_faces=NUM_FACES,
        min_face_detection_confidence=MIN_FACE_DETECTION_CONFIDENCE,
        min_face_presence_confidence=MIN_FACE_PRESENCE_CONFIDENCE,
    )
    results = []
    with vision.FaceLandmarker.create_from_options(options) as landmarker:
        for job in jobs:
            w, h = job["width"], job["height"]
            pixels = np.frombuffer(Path(job["raw"]).read_bytes(), dtype=np.uint8)
            if pixels.size != w * h * 4:
                raise ValueError(f"{job['raw']}: expected {w * h * 4} bytes, got {pixels.size}")
            rgb = np.ascontiguousarray(pixels.reshape(h, w, 4)[:, :, :3])
            detected = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
            faces = detected.face_landmarks or []
            points = [[p.x, p.y, p.z] for p in faces[0]] if len(faces) == 1 else None
            results.append({"face_count": len(faces), "landmarks": points})
    return results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=("decode", "landmarks"))
    parser.add_argument("--jobs", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--model", type=Path, help="face_landmarker.task (landmarks only)")
    args = parser.parse_args(argv)

    jobs = json.loads(args.jobs.read_text())
    if args.command == "decode":
        result = decode(jobs)
    else:
        if args.model is None:
            parser.error("landmarks needs --model")
        result = landmarks(jobs, args.model)
    args.out.write_text(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
