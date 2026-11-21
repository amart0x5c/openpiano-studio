"""Offline fingering suggestions using Lumikey 0.3.0 ONNX exports.

The 26-token encoding follows @lumikey/piano-fingering-model (MIT,
see licenses/lumikey.txt). Resolve a chord as a unit before committing it
to the next prediction's history. All times are in milliseconds.
"""
from itertools import combinations, groupby
import json
from typing import NamedTuple
import sys


class Key(NamedTuple):
    index: int
    pitch: int
    staff: int
    start: int
    duration: int
    fixed: int


def black(midi):
    return int(midi % 12 in (1, 3, 6, 8, 10))


def predict(session, notes, i, history):
    import numpy as np

    note = notes[i]
    tokens = np.full((26, 5), -1, dtype=np.float32)
    for f, previous in enumerate(history):
        if previous is None:
            tokens[f] = (-1, 1, -1, 0, -1)
        else:
            gap = note.start - previous.start - previous.duration
            tokens[f] = ((previous.pitch - note.pitch) / 87,
                         min(1, max(0, gap / 10000)), black(previous.pitch), 0, -1)
    tokens[5] = ((note.pitch - 21) % 12 / 11, 0, black(note.pitch), 0.5, -1)
    for j, future in enumerate(notes[i+1:i+21], 6):
        tokens[j] = ((future.pitch - note.pitch) / 87,
                     min(1, (future.start - note.start) / 10000),
                     black(future.pitch), 1, (future.fixed - 1) / 4 if future.fixed else -1)
    return session.run(["logits"], {"tokens": tokens[None]})[0].reshape(5).tolist()


def choose(chord, logits, held, left):
    """Pick the best ordered assignment including keys still held by this hand."""
    keys = sorted([*chord, *held.values()], key=lambda n: n.pitch, reverse=left)
    fixed = {n: f for f, n in held.items()}
    best_score, result = float("-inf"), {}
    for fingers in combinations(range(1, 6), len(keys)):
        candidate = dict(zip(keys, fingers))
        if any(f != (n.fixed or fixed.get(n, f)) for n, f in candidate.items()):
            continue
        # For a major seventh or wider, prefer thumb and little finger
        # over stretching an inner finger. Written hints take precedence.
        wide = abs(keys[-1].pitch - keys[0].pitch) >= 11
        stretch = wide and (fingers[0] != 1 or fingers[-1] != 5)
        score = sum(logits[n][candidate[n] - 1] for n in chord) - (100 if stretch else 0)
        if score > best_score:
            best_score, result = score, candidate
    # Never invent a sixth finger, cross held keys or overwrite a written number.
    return [result.get(n, n.fixed) for n in chord]


def suggest(rows):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    output = [0] * len(rows)
    for staff, side in ((1, "right"), (2, "left")):
        notes = sorted((Key(i, *row) for i, row in enumerate(rows) if row[1] == staff),
                       key=lambda n: (n.start, n.pitch))
        if not notes:
            continue
        session = ort.InferenceSession(f"fingering_transformer_{side}.onnx", options,
                                       providers=["CPUExecutionProvider"])
        history = [None] * 5
        offset = 0
        for start, group in groupby(notes, key=lambda n: n.start):
            chord = list(group)
            pitches = {n.pitch for n in chord}
            held = {f: n for f, n in enumerate(history, 1) if n and
                    n.start + n.duration > start and n.pitch not in pitches}
            trial = history.copy()
            logits = {}
            for j, note in enumerate(chord, offset):
                scores = predict(session, notes, j, trial)
                logits[note] = scores
                trial[note.fixed - 1 if note.fixed else scores.index(max(scores))] = note
            for note, finger in zip(chord, choose(chord, logits, held, staff == 2)):
                output[note.index] = finger
                if finger:
                    history[finger - 1] = note
            offset += len(chord)
    return output


def main():
    json.dump(suggest(json.load(sys.stdin)), sys.stdout)
