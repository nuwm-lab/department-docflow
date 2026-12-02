# Генерує PNG-іконки розширення з icons/logo.jpg у public/icons/.
# Запуск: npm run icons (потрібен Python з Pillow; лише після зміни логотипа — PNG зберігаються в репозиторії).
#
# Логотип обрізається по вмісту й вписується в квадрат з білим тлом і заокругленими кутами.
# Для малих розмірів лінії потовщуються, інакше на 16–32 px вони зливаються з тлом.
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'icons' / 'logo.jpg'
OUT = ROOT / 'public' / 'icons'

# Розмір → наскільки потовщити темні лінії (MinFilter, непарне число; 1 — без змін).
THICKEN = {16: 7, 32: 9, 48: 5, 128: 1}


def square_logo() -> Image.Image:
    src = Image.open(SRC).convert('RGB')
    ink = ImageOps.invert(src.convert('L')).point(lambda v: 255 if v > 40 else 0)
    logo = src.crop(ink.getbbox())
    w, h = logo.size
    side = int(max(w, h) * 1.06)
    canvas = Image.new('RGB', (side, side), 'white')
    canvas.paste(logo, ((side - w) // 2, (side - h) // 2))
    return canvas


def rounded_mask(size: int) -> Image.Image:
    big = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(big).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=size * 4 // 6, fill=255)
    return big.resize((size, size), Image.LANCZOS)


def main() -> None:
    canvas = square_logo()
    OUT.mkdir(parents=True, exist_ok=True)
    for size, t in THICKEN.items():
        img = canvas.filter(ImageFilter.MinFilter(t)) if t > 1 else canvas
        img = img.resize((size, size), Image.LANCZOS)
        if size <= 32:
            img = ImageOps.autocontrast(img, cutoff=1)
        img = img.convert('RGBA')
        img.putalpha(rounded_mask(size))
        img.save(OUT / f'icon-{size}.png')
        print(f'public/icons/icon-{size}.png')


if __name__ == '__main__':
    main()
