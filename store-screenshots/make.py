"""Turn phone screenshots into the exact sizes App Store Connect asks for.

Put screenshots in store-screenshots/in/, then run:  python make.py
Writes store-screenshots/out/iphone-6.9/ (1320x2868) and out/ipad-13/ (2064x2752).
Each image is scaled to fit (never stretched or cropped) and centred on a
brand-purple background; no transparency, as Apple requires.
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
BG = (91, 43, 201)
SIZES = {"iphone-6.9": (1320, 2868), "iphone-6.3": (1206, 2622), "ipad-13": (2064, 2752)}

for src in sorted((HERE / "in").glob("*")):
    if src.suffix.lower() not in {".png", ".jpg", ".jpeg"}:
        continue
    img = Image.open(src).convert("RGB")
    for name, (w, h) in SIZES.items():
        scale = min(w / img.width, h / img.height)
        fitted = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
        canvas = Image.new("RGB", (w, h), BG)
        canvas.paste(fitted, ((w - fitted.width) // 2, (h - fitted.height) // 2))
        out = HERE / "out" / name
        out.mkdir(parents=True, exist_ok=True)
        canvas.save(out / f"{src.stem}.png")
        print(f"{src.name} -> out/{name}/{src.stem}.png")
