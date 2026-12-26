"""Encode the Blender output from site/models.py. Run from the project root."""
from pathlib import Path
from PIL import Image

for name in ("model", "plan", "elevation", "studio", "pavilion", "court"):
    hero = name in ("model", "plan", "elevation")
    folder = Path("site" if hero else "studio/art")
    with Image.open(f"build/models/{name}.png") as source:
        image = source.convert("RGB")
        image.thumbnail((1440, 1040) if hero else (960, 694))
        image.save(folder / (name + ".webp"), quality=92 if hero else 88, method=6)
