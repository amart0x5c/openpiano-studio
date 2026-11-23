"""Find isolated printed finger numbers in pages of one piece, offline."""
import base64
from contextlib import redirect_stdout
from functools import lru_cache
import json
import sys

import cv2
import numpy as np


def staff_lines(ink):
    """Use five regularly spaced long lines to measure local staff spacing."""
    line = np.ones((1, max(12, ink.shape[1] // 28)), np.uint8)
    horizontal = cv2.morphologyEx(ink, cv2.MORPH_OPEN, line)
    rows = np.flatnonzero(np.count_nonzero(horizontal, axis=1) > ink.shape[1] * .16)
    if not rows.size:
        return []
    runs = np.split(rows, np.flatnonzero(np.diff(rows) > 1) + 1)
    centers = [float((r[0] + r[-1]) / 2) for r in runs]
    staves = []
    i = 0
    while i + 4 < len(centers):
        lines = centers[i:i+5]
        space = (lines[-1] - lines[0]) / 4
        if space >= 4 and max(abs(np.diff(lines) - space)) <= max(1.4, space * .2):
            staves.append((lines[0], space))
            i += 5
        else:
            i += 1
    return staves


@lru_cache(maxsize=1)
def reader():
    from rapidocr import RapidOCR

    return RapidOCR(params={"EngineConfig.onnxruntime.intra_op_num_threads": 2,
                            "EngineConfig.onnxruntime.inter_op_num_threads": 1})


def digits(image):
    # Do not interpret staff symbols as text. Keep coordinates in the same
    # pixel space as homr's imgpos comments, including rotated pages.
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    ink = cv2.threshold(gray, 165, 255, cv2.THRESH_BINARY_INV)[1]
    # Antialiased staff lines can be lighter than the digits in small images.
    staves = staff_lines(cv2.threshold(gray, 210, 255, cv2.THRESH_BINARY_INV)[1])
    if not staves:
        return []
    components = cv2.connectedComponentsWithStats(ink)[2][1:]
    locations = []
    crops = []
    if len(components) > 60000:
        return []
    for x, y, w, h, area in components:
        if h < 5 or w < 2 or not .1 < area / (w * h) < .88:
            continue
        cx, cy = x + w / 2, y + h / 2
        top, space = min(staves, key=lambda s: abs(cy - s[0] - 2 * s[1]))
        margin = abs(cy - top - 2 * space) / space - 2
        if not (.5 <= margin <= 6 and .67 <= h / space <= 1.42 and
                .19 <= w / space <= 1.08 and w <= h):
            continue
        pad = max(1, round(space * .19))
        locations.append((cx, cy, top, space))
        crops.append(image[max(0, y-pad):y+h+pad, max(0, x-pad):x+w+pad])
        if len(crops) > 1800:
            return []  # A very noisy scan cannot give reliable isolated digits.

    found = []
    for i in range(0, len(crops), 64):
        result = reader().recognize_txt(crops[i:i+64])
        for (x, y, top, space), text, confidence in zip(
                locations[i:i+64], result.txts, result.scores, strict=True):
            if confidence < .97 or text not in ("1", "2", "3", "4", "5"):
                continue
            # Reject horizontal strings such as tempo markings and bar numbers.
            if any(.1 < abs(x - u) / space < 1.5 and abs(y - v) < .55 * space
                   for u, v, _, _ in locations):
                continue
            found.append([float(x), float(y), int(text), top, space])
    return found


def main():
    cv2.setNumThreads(1)
    # Read one normalized PNG per line. A blank line denotes a page without an image.
    for line in sys.stdin.buffer:
        data = line.strip()
        result = []
        if data:
            with redirect_stdout(sys.stderr):
                png = base64.b64decode(data, validate=True)
                if (png[:8] != b"\x89PNG\r\n\x1a\n" or
                        max(int.from_bytes(png[i:i+4], 'big') for i in [16, 20]) > 3600):
                    raise ValueError("Invalid page")
                image = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)
                result = digits(image)
        print(json.dumps(result), flush=True)
