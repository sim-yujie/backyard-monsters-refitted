"""Korath's mouth per level (4-6), look, heading column and attack frame, in world px from his feet.

mouth(c, f) = mark(c) + gain * bodyShift(c, f)
- mark(c): the mouth read by eye on attack frame 0 of level 6 (marks.json), carried to levels 4 and 5 about
  the upper body's centre, scaled by its centre-to-top height (fix.json may override a heading by eye).
- bodyShift: how far the upper body's centroid moved since frame 0 (body.json, body.py).
- gain: the Classic grin moves about 1.6x the centroid in the punch (checked against the grin's own yellow on the
  front headings); the Modern leap lifts the whole body, so 1.0.
Writes anchors.json and check sheets (check-L<level>-<look>-<half>.jpg: every heading at frames 0, 3, 6 or those given, the mouth ringed: cyan seen, magenta hidden).
Run: uv run --no-project --with numpy --with pillow python -I build_table.py"""
import sys, json
D = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors/'
sys.path.insert(0, D)
from PIL import Image, ImageDraw
from sheets import SHEETS, cell, HEADING
marks = json.load(open(D + 'marks.json'))
body = json.load(open(D + 'body.json'))
SCALE = {'4': {'classic': 0.76, 'modern': 0.71}, '5': {'classic': 0.99, 'modern': 0.95}, '6': {'classic': 1.0, 'modern': 1.0}}
GAIN = {'classic': 1.6, 'modern': 1.7}
FIX = json.load(open(D + 'fix.json')) if __import__('os').path.exists(D + 'fix.json') else {}
# Headings whose mouth is behind his body (he faces away): the jet's root is drawn under his sprite there.
HIDDEN = {'classic': [8, 9, 10, 11], 'modern': [7, 8, 9, 10, 11, 12]}
table = {}
for L in ('4', '5', '6'):
    for look in ('classic', 'modern'):
        rows = {}
        for c in range(16):
            mx, my = marks['6'][look][str(c)]
            b = body[L][look][str(c)]
            b6 = body['6'][look][str(c)]
            # levels 4 and 5: the level-6 mark carried over about the upper body's centre (the sheets put the
            # body at different places in the cell: level 5 Classic sits ~10 px further left of its anchor than
            # level 6), scaled by the centre-to-top height of this heading
            sc = min(1.1, max(0.6, (b[0][1] - b[0][2]) / (b6[0][1] - b6[0][2])))
            mx, my = b[0][0] + sc * (mx - b6[0][0]), b[0][1] + sc * (my - b6[0][1])
            mx, my = FIX.get(L, {}).get(look, {}).get(str(c), [mx, my])
            g = GAIN[look]
            rows[str(c)] = {
                'heading': HEADING[c],
                'hidden': c in HIDDEN[look],
                'rest': [round(mx), round(my)],
                'frames': [[round(mx + g * (p[0] - b[0][0])), round(my + g * (p[1] - b[0][1]))] for p in b],
            }
        table.setdefault(L, {})[look] = rows
json.dump(table, open(D + 'anchors.json', 'w'), indent=1)

Z = 1.5
CHECK_FRAMES = tuple(int(v) for v in (sys.argv[1] if len(sys.argv) > 1 else '0,3,6').split(','))
for L in ('4', '5', '6'):
    s = SHEETS[int(L)]
    for look in ('classic', 'modern'):
        tiles = []
        for c in range(16):
            for f in CHECK_FRAMES:
                im, k = cell(int(L), look, c, s['atk'][0] + f)
                t = im.resize((int(im.width * Z / k), int(im.height * Z / k)))
                bg = Image.new('RGBA', t.size, (70, 80, 50, 255)); bg.alpha_composite(t)
                d = ImageDraw.Draw(bg)
                X, Y = [(v + a) * Z for v, a in zip(table[L][look][str(c)]['frames'][f], (s['ax'], s['ay']))]
                col = (255, 0, 255, 255) if table[L][look][str(c)]['hidden'] else (0, 255, 255, 255)
                d.ellipse((X - 4, Y - 4, X + 4, Y + 4), outline=col, width=2)
                d.text((3, 3), f'c{c} f{f}', fill=(255, 255, 255, 255))
                cw, ch = int(s['fw'] * Z), int(s['fh'] * Z)
                tiles.append(bg.crop((int(cw * 0.12), 0, int(cw * 0.88), int(ch * 0.95))))
        w, h = tiles[0].size
        for half in range(2):
            sheet = Image.new("RGBA", (w * 6, h * 4))
            for i in range(24):
                t = tiles[half * 24 + i]
                c8, f3 = divmod(i, 3)
                sheet.paste(t, ((c8 % 2) * 3 * w + f3 * w, (c8 // 2) * h))
            sheet.convert('RGB').save(D + f'check-L{L}-{look}-{half}.jpg', quality=88)
print('ok')
