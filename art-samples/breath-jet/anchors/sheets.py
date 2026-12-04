"""Korath's sheets (levels 4-6, Classic Flash and Modern 3D) and cell access, in world px (1x)."""
from PIL import Image
A = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/server/public/assets/monsters/'
# level: (classic file, modern file, modern scale, fw, fh, anchorX, anchorY, packed columns for modern or None, attack first row, attack count)
SHEETS = {
    4: dict(classic='korath_4.png', modern='korath_4-3d@3x.png', mscale=3, fw=153, fh=123, mfw=153, mfh=123, ax=62, ay=95, packed=None, atk=(10, 10)),
    5: dict(classic='korath_5.png', modern='korath_5-3d@2x.png', mscale=2, fw=199, fh=162, mfw=200, mfh=162, ax=81, ay=126, packed=20, atk=(10, 10)),
    6: dict(classic='korath_6.png', modern='korath_6-3d@2x.png', mscale=2, fw=202, fh=167, mfw=202, mfh=168, ax=70, ay=130, packed=20, atk=(10, 10)),
}
_cache = {}
def sheet(level, look):
    key = (level, look)
    if key not in _cache:
        s = SHEETS[level]
        _cache[key] = Image.open(A + s[look]).convert('RGBA')
    return _cache[key]

def cell(level, look, col, row):
    """The cell at heading column `col`, frame row `row`, at the sheet's own scale (1 for classic)."""
    s = SHEETS[level]
    im = sheet(level, look)
    if look == 'classic':
        return im.crop((col * s['fw'], row * s['fh'], (col + 1) * s['fw'], (row + 1) * s['fh'])), 1
    k = s['mscale']; fw, fh = s['mfw'] * k, s['mfh'] * k
    if s['packed']:
        c = row * 16 + col
        x, y = (c % s['packed']) * fw, (c // s['packed']) * fh
    else:
        x, y = col * fw, row * fh
    return im.crop((x, y, x + fw, y + fh)), k

HEADING = {c: (56.25 + 22.5 * c) % 360 for c in range(16)}  # screen degrees, y down, 0 = right
