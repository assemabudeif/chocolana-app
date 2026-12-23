"""Generate icon sizes and share card from the unchanged official logo."""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
root = Path(__file__).resolve().parent.parent / 'public' / 'img'
im = Image.open(root / 'logo-official.webp').convert('RGB')
assert im.width == im.height
for size in (192, 512):
    im.resize((size, size), Image.Resampling.LANCZOS).save(root / f'icon-{size}.png', optimize=True)
card = Image.new('RGB', (1200, 630), '#FFF8F6')
d = ImageDraw.Draw(card)
d.rounded_rectangle((24, 24, 1176, 606), radius=30, outline='#C8A96A', width=2)
card.paste(im.resize((470, 470), Image.Resampling.LANCZOS), (65, 80))
arab = '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf'
english = '/usr/share/fonts/truetype/artifacts/playfair-display/PlayfairDisplay_700Bold.ttf'
sans = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
d.text((1115, 168), 'شيكولانا قصر السعادة', font=ImageFont.truetype(arab, 38), fill='#3A0F14', anchor='ra', direction='rtl')
d.text((1115, 245), 'Chocolana', font=ImageFont.truetype(english, 70), fill='#3A0F14', anchor='ra')
d.line((590, 362, 1115, 362), fill='#C8A96A', width=2)
d.text((1115, 400), 'شوكولاتة وهدايا في ملوي', font=ImageFont.truetype(arab, 32), fill='#B33A54', anchor='ra', direction='rtl')
d.text((1115, 485), 'Mallawi · Minya · Egypt', font=ImageFont.truetype(sans, 26), fill='#3A0F14', anchor='ra')
card.save(root / 'social-preview.jpg', quality=92, optimize=True)
