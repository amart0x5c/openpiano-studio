"""Brand a build copy of the pinned Windows Electron binary before hashing it."""

from ctypes import WinDLL, WinError, c_uint, c_void_p, c_wchar_p
from pathlib import Path
from shutil import copyfile
from struct import pack, unpack_from
import sys


def embed(exe, icon):
    # Electron 45.8.2 x64 uses icon group 1 with language ID 1033.
    kernel = WinDLL("kernel32", use_last_error=True)
    begin = kernel.BeginUpdateResourceW
    begin.argtypes = [c_wchar_p, c_uint]
    begin.restype = c_void_p
    update = kernel.UpdateResourceW
    update.argtypes = [c_void_p, c_void_p, c_void_p, c_uint, c_void_p, c_uint]
    finish = kernel.EndUpdateResourceW
    finish.argtypes = [c_void_p, c_uint]

    header = icon[:6]
    reserved, kind, count = unpack_from("<HHH", header)
    if reserved or kind != 1 or count < 4:
        raise ValueError("Expected a multi-size ICO")
    handle = begin(str(exe), False)
    if not handle:
        raise WinError()
    try:
        group = header
        for index in range(count):
            entry = 6 + index * 16
            size, offset = unpack_from("<II", icon, entry + 8)
            image = icon[offset:offset + size]
            if len(image) != size or not image.startswith(b"\x89PNG"):
                raise ValueError("Invalid icon image")
            if not update(handle, 3, index + 1, 1033, image, size):
                raise WinError()
            # The group uses resource identifiers instead of ICO file offsets.
            group += icon[entry:entry + 12] + pack("<H", index + 1)
        if not update(handle, 14, 1, 1033, group, len(group)):
            raise WinError()
    except BaseException:
        finish(handle, True)
        raise
    if not finish(handle, False):
        raise WinError()


if __name__ == "__main__":
    source, target, icon = map(Path, sys.argv[1:])
    copyfile(source, target)
    embed(target, icon.read_bytes())
