"""Takes in pictures from people. A file is never kept as it came: it is decoded and written again,
which removes anything hidden in it, such as where a photo was taken."""

import warnings
from io import BytesIO

from PIL import Image, ImageOps

FORMATS = ("JPEG", "PNG", "WEBP")
MOST_PIXELS = 50_000_000
LONGEST = 1600


def take_in(data: bytes) -> tuple[bytes, int, int]:
    """A clean WebP of a sensible size. Raises ValueError with words for the person."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            picture = Image.open(BytesIO(data), formats=FORMATS)
            if picture.width * picture.height > MOST_PIXELS:
                raise ValueError("This picture has too many pixels. Make it smaller first.")
            if min(picture.size) < 64:
                raise ValueError("This picture is too small to see anything in it.")
            picture.draft("RGB", (LONGEST, LONGEST))
            picture = ImageOps.exif_transpose(picture)
            if picture.mode in ("RGBA", "LA", "P"):
                picture = picture.convert("RGBA")
                white = Image.new("RGBA", picture.size, "white")
                picture = Image.alpha_composite(white, picture)
            picture = picture.convert("RGB")
    except ValueError as e:
        if type(e) is ValueError and str(e).startswith("This picture"):
            raise
        raise ValueError("This file is not a picture that can be read.") from e
    except (
        OSError,
        SyntaxError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as e:
        raise ValueError("This file is not a JPEG, PNG or WebP picture.") from e
    picture.thumbnail((LONGEST, LONGEST), Image.Resampling.LANCZOS)
    out = BytesIO()
    picture.save(out, "WEBP", quality=86, method=4)
    return out.getvalue(), picture.width, picture.height
