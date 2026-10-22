"""Offline one-page entry point. Only the separate setup step fetches weights."""
from functools import partial
from pathlib import Path
import os
import sys


def offline(event, _args):
    if event in {"socket.connect", "socket.getaddrinfo", "socket.sendto"}:
        raise RuntimeError("Network access is disabled during recognition")


def missing_weight(*_args, **_kwargs):
    raise RuntimeError("Incomplete OMR installation. Reinstall the offline component.")


def main():
    sys.addaudithook(offline)
    import onnxruntime as ort

    # homr 1.0 exposes neither the CPU thread count nor the segmentation batch
    # size via its CLI. Limit both inside this short-lived worker.
    class Session(ort.InferenceSession):
        def __init__(self, path_or_bytes, sess_options=None, **kwargs):
            options = sess_options or ort.SessionOptions()
            options.intra_op_num_threads = min(4, os.cpu_count() or 1)
            options.add_session_config_entry("session.intra_op.allow_spinning", "0")
            super().__init__(path_or_bytes, options, **kwargs)

    ort.InferenceSession = Session
    import homr.main as recognizer
    recognizer.download_utils.download_file = missing_weight
    recognizer.extract = partial(recognizer.extract, batch_size=1)
    # Relative ASCII paths also work when the workspace name contains Unicode.
    sys.argv = ["homr", "--no-title", "page.png"]
    recognizer.main()
    if not Path("page.musicxml").is_file():
        raise RuntimeError("No score found")


if __name__ == "__main__":
    main()
