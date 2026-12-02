"""Stills from an arena film (wire/arena.mjs): frames at set ms after one shot's swing, cropped round Krampus and
the flyer, enlarged, labelled, side by side.

  python3 tools/strip.py NAME [--shot 3] [--at 0,90,170,260,360,480] [--zoom 2] [--label TEXT] [--out FILE]
      [--box 380,270] [--rows 1]

Reads .scratch/krampus-spikes/NAME.webm + NAME.json; the shot's video time is loggedAt + its logged ms.
"""
import argparse, json, os, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont

WT = os.path.normpath(os.path.dirname(os.path.abspath(__file__)) + '/../../..')
DIR = os.environ.get('KS_OUT', WT + '/.scratch/krampus-spikes')

ap = argparse.ArgumentParser()
ap.add_argument('name')
ap.add_argument('--shot', type=int, default=3)
ap.add_argument('--at', default='0,90,170,260,360,480')
ap.add_argument('--zoom', type=float, default=2)
ap.add_argument('--label', default='')
ap.add_argument('--out', default='')
ap.add_argument('--box', default='420,330')
ap.add_argument('--rows', type=int, default=1)
ap.add_argument('--shift', type=int, default=0, help='ms added to every frame (video start offset)')
a = ap.parse_args()

meta = json.load(open(f'{DIR}/{a.name}.json'))
shots = [s for s in meta['shots'] if s[1] == 'iceShards']
shot = shots[min(a.shot, len(shots) - 1)]
t0 = (0 if meta.get('abs') else meta['loggedAt']) + shot[0] + a.shift
k, f = shot[5] or [640, 400], shot[6] or [640, 300]
bw, bh = map(int, a.box.split(','))
cx, cy = (k[0] + f[0]) / 2, (k[1] + f[1]) / 2 + 15
box = (int(cx - bw / 2), int(cy - bh / 2), int(cx + bw / 2), int(cy + bh / 2))
offs = [int(x) for x in a.at.split(',')]
font = ImageFont.load_default(size=int(13 * a.zoom))
frames = []
FPS = 50
with tempfile.TemporaryDirectory() as tmp:
    start = max(0, t0 - 600)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-ss', f'{start / 1000:.3f}', '-i', f'{DIR}/{a.name}.webm',
                    '-t', '1.9', '-vf', f'fps={FPS}', f'{tmp}/f%03d.png'], check=True)
    files = sorted(os.listdir(tmp))
    onset = None
    marks = []
    for i, fn in enumerate(files):  # the sync mark: magenta in the corner from each swing; its rising edges
        r, g, b = Image.open(f'{tmp}/{fn}').convert('RGB').getpixel((3, 3))
        marks.append(r > 180 and b > 180 and g < 90)
    edges = [i for i in range(len(marks)) if marks[i] and (i == 0 or not marks[i - 1]) and i > 0]
    if edges:
        logged = (t0 - start) / (1000 / FPS)
        onset = min(edges, key=lambda i: abs(i - logged))
    if onset is None:
        print('no sync mark found; using the logged time')
        onset = int((t0 - start) / (1000 / FPS))
    for ms in offs:
        i = min(len(files) - 1, onset + round(ms / (1000 / FPS)))
        im = Image.open(f'{tmp}/{files[i]}').convert('RGB').crop(box)
        im = im.resize((int(im.width * a.zoom), int(im.height * a.zoom)), Image.LANCZOS)
        d = ImageDraw.Draw(im)
        text = f'{a.label}  +{ms} ms' if a.label else f'+{ms} ms'
        d.rectangle((0, 0, d.textlength(text, font=font) + 12, 20 * a.zoom), fill=(0, 0, 0))
        d.text((6, 3), text, fill=(255, 255, 255), font=font)
        frames.append(im)
cols = -(-len(frames) // a.rows)
W, H = frames[0].size
sheet = Image.new('RGB', (cols * W + (cols - 1) * 4, a.rows * H + (a.rows - 1) * 4), (0, 0, 0))
for i, im in enumerate(frames):
    sheet.paste(im, ((i % cols) * (W + 4), (i // cols) * (H + 4)))
out = a.out or f'{DIR}/{a.name}-strip.png'
sheet.save(out)
print(out, sheet.size, 'shot at', t0, 'ms; krampus', k, 'flyer', f)
