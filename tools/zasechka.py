#!/usr/bin/env python3
"""Opens Zasechka recordings without the website.

Needs only Python 3 and the age tool (https://age-encryption.org).

    python3 zasechka.py key > key.txt          # type the 13 words, then Enter
    age -d -i key.txt zasechka-2027-03-12-1402.age | python3 zasechka.py split
    ots verify zasechka-2027-03-12-1402.mp4.ots

Delete key.txt afterwards: it opens every recording made with these words.
"""
import hashlib
import json
import struct
import sys
from datetime import datetime
from pathlib import Path

CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


def bech32(hrp: str, data: bytes) -> str:
    words, acc, bits = [], 0, 0
    for b in data:
        acc = (acc << 8) | b
        bits += 8
        while bits >= 5:
            bits -= 5
            words.append((acc >> bits) & 31)
    if bits:
        words.append((acc << (5 - bits)) & 31)
    gen = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
    chk = 1
    for v in [ord(c) >> 5 for c in hrp] + [0] + [ord(c) & 31 for c in hrp] + words + [0] * 6:
        top = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ v
        for i in range(5):
            if (top >> i) & 1:
                chk ^= gen[i]
    chk ^= 1
    return hrp + "1" + "".join(CHARSET[w] for w in words + [(chk >> 5 * (5 - i)) & 31 for i in range(6)])


def key() -> None:
    words = sys.stdin.read().lower().replace("ё", "е").split()
    if len(words) != 13:
        sys.exit(f"need 13 words, got {len(words)}")
    secret = hashlib.sha256(("zasechka/v1/x25519\n" + " ".join(words[:12])).encode()).digest()
    print(bech32("age-secret-key-", secret).upper())


def split() -> None:
    data = sys.stdin.buffer.read()
    if data[:4] != b"ZSK1" or data[-4:] != b"ZSKE":
        sys.exit("not a Zasechka recording (wrong key or file?)")
    head_len = struct.unpack(">I", data[4:8])[0]
    tail_len = struct.unpack(">I", data[-8:-4])[0]
    header = json.loads(data[8 : 8 + head_len])
    trailer = json.loads(data[len(data) - 8 - tail_len : -8])
    video = data[8 + head_len : len(data) - 8 - tail_len]
    if hashlib.sha256(video).hexdigest() != trailer["sha256"]:
        sys.exit("video does not match its fingerprint")
    created = datetime.fromisoformat(header["created"].replace("Z", "+00:00")).astimezone()
    base = created.strftime("zasechka-%Y-%m-%d-%H%M")
    ext = "mp4" if "mp4" in header["mime"] else "webm"
    Path(f"{base}.{ext}").write_bytes(video)
    if trailer.get("ots"):
        import base64

        Path(f"{base}.{ext}.ots").write_bytes(base64.b64decode(trailer["ots"]))
    info = {k: header[k] for k in ("created", "block", "words", "format")} | {"sha256": trailer["sha256"]}
    Path(f"{base}.json").write_text(json.dumps(info, ensure_ascii=False, indent=2))
    print(f"{base}.{ext}" + (f"\n{base}.{ext}.ots" if trailer.get("ots") else "") + f"\n{base}.json")


if __name__ == "__main__":
    {"key": key, "split": split}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: sys.exit(__doc__))()
