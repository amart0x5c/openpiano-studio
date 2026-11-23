"""Offline entry point for a single page or a multi-page import. Only the separate setup step fetches weights."""
from contextlib import redirect_stdout
from functools import partial
import gc
from pathlib import Path
import os
import sys


def offline(event, _args):
    if event in {"socket.connect", "socket.getaddrinfo", "socket.sendto"}:
        raise RuntimeError("Network access is disabled during recognition")


def missing_weight(*_args, **_kwargs):
    raise RuntimeError("Incomplete OMR installation. Reinstall the offline component.")


def main():
    worker = "--worker" in sys.argv
    sys.addaudithook(offline)
    if "--printed" in sys.argv:
        from printed import main as scan
        scan()
        return
    if "--fingering" in sys.argv:
        from fingering import main as suggest
        suggest()
        return

    import onnxruntime as ort

    # homr 1.0 exposes neither the CPU thread count nor the segmentation batch
    # size via its CLI. Limit both inside this short-lived worker.
    sessions = {}

    class Session(ort.InferenceSession):
        # Only share identical CPU configurations within this one import.
        def __new__(cls, path_or_bytes, sess_options=None, **kwargs):
            if not isinstance(path_or_bytes, (str, os.PathLike)) or sess_options is not None:
                return super().__new__(cls)
            key = (os.fspath(path_or_bytes), repr(kwargs))
            if key not in sessions:
                sessions[key] = super().__new__(cls)
            return sessions[key]

        def __init__(self, path_or_bytes, sess_options=None, **kwargs):
            if getattr(self, "_studio_initialized", False):
                return
            options = sess_options or ort.SessionOptions()
            options.intra_op_num_threads = min(4, os.cpu_count() or 1)
            options.add_session_config_entry("session.intra_op.allow_spinning", "0")
            super().__init__(path_or_bytes, options, **kwargs)
            self._studio_initialized = True

    ort.InferenceSession = Session
    import homr.main as recognizer
    recognizer.download_utils.download_file = missing_weight
    recognizer.extract = partial(recognizer.extract, batch_size=1)
    # Relative ASCII paths also work when the workspace name contains Unicode.
    sys.argv = ["homr", "--no-title", "page.png"]
    def recognize_page():
        output = Path("page.musicxml")
        output.unlink(missing_ok=True)
        with redirect_stdout(sys.stderr):
            recognizer.main()
        if not output.is_file():
            raise RuntimeError("No score found")

    if not worker:
        recognize_page()
        return

    # The parent owns the directory. No filenames or commands arrive over IPC.
    for line in sys.stdin:
        if line.strip() != "page":
            break
        recognize_page()
        gc.collect()
        print("ready", flush=True)


if __name__ == "__main__":
    main()
