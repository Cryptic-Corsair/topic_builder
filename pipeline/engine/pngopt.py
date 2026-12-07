"""Lossless PNG optimization for extracted figure assets.

Called from figures.py / ms.py right after a crop is saved and BEFORE its
sha256 is recorded (build.py), so bank.json hashes always describe the exact
bytes that ship in pipeline/bank + public/figures.

Guarantee: accepted output is pixel-identical when composited over RGBA —
either a re-encode with zlib max (exact by construction) or a palette
quantization that is accepted ONLY if converting back to the source mode and
then to RGBA reproduces the source bytes exactly. No dithering, no visual
change, ever.

Falls back silently to the unoptimized file on any problem, so a build can
never fail because of this pass.
"""
import io
import os

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    Image = None

Image.MAX_IMAGE_PIXELS = None


def optimize(path: str) -> bool:
    """Rewrite `path` with the smallest pixel-identical encoding.

    Returns True if the file was rewritten, False if kept as-is.
    Single pass: never encodes more than one candidate.
    """
    if Image is None:
        return False
    try:
        orig_size = os.path.getsize(path)
        with open(path, "rb") as f:
            raw = f.read()
        im = Image.open(io.BytesIO(raw))
        im.load()

        buf = io.BytesIO()
        if im.mode in ("L", "RGB"):
            # no alpha: exactness is provable in the source mode itself
            distinct = im.getcolors(maxcolors=1 << 24)
            if distinct and len(distinct) <= 256:
                q = im.quantize(colors=len(distinct),
                                method=Image.Quantize.FASTOCTREE,
                                dither=Image.Dither.NONE)
                if q.convert(im.mode).tobytes() == im.tobytes():
                    q.save(buf, format="PNG", compress_level=9)
                    return _maybe_replace(path, buf.getvalue(), orig_size)
        elif im.mode in ("RGBA", "LA", "P", "PA"):
            rgba = im.convert("RGBA")
            distinct = rgba.getcolors(maxcolors=1 << 24)
            if distinct and len(distinct) <= 256:
                # FASTOCTREE with <=256 distinct colors is exact AND fast;
                # the round-trip below still proves byte-exactness before use.
                q = im.quantize(colors=len(distinct),
                                method=Image.Quantize.FASTOCTREE,
                                dither=Image.Dither.NONE)
                if q.convert(im.mode).convert("RGBA").tobytes() == rgba.tobytes():
                    q.save(buf, format="PNG", compress_level=9)
                    return _maybe_replace(path, buf.getvalue(), orig_size)

        # >256 colors (or palette round-trip failed): re-encode only if it helps
        im.save(buf, format="PNG", compress_level=9)
        return _maybe_replace(path, buf.getvalue(), orig_size)
    except Exception:
        return False


def _maybe_replace(path: str, data: bytes, orig_size: int) -> bool:
    if len(data) >= orig_size:
        return False
    tmp = path + ".opttmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)
    return True
