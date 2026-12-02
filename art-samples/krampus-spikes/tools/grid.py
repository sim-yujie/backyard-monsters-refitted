"""A labelled grid video of arena films (wire/arena.mjs): Today and the four trials side by side, each cropped round
Krampus and the flyer (from the logged screen points at its first filmed shot), enlarged 2x, the same 4 s of
sustained fire (from just before shot N).

  python3 tools/grid.py <out.mp4> NAME:LABEL [NAME:LABEL ...] [--shot 2] [--secs 4] [--box 420,300]
"""
import json, os, subprocess, sys

WT = os.path.normpath(os.path.dirname(os.path.abspath(__file__)) + '/../../..')
DIR = os.environ.get('KS_OUT', WT + '/.scratch/krampus-spikes')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def opt(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


out = sys.argv[1]
tiles = [a for a in sys.argv[2:] if ':' in a and not a.startswith('--')]
shot_n, secs = int(opt('--shot', '2')), float(opt('--secs', '4'))
bw, bh = (int(v) for v in opt('--box', '480,380').split(','))
inputs, parts = [], []
for i, tile in enumerate(tiles):
    name, text = tile.split(':', 1)
    meta = json.load(open(f'{DIR}/{name}.json'))
    shots = [s for s in meta['shots'] if s[1] == 'iceShards']
    s = shots[min(shot_n, len(shots) - 1)]
    k, f = s[5], s[6]
    cx, cy = (k[0] + f[0]) / 2, (k[1] + f[1]) / 2 + 40
    x, y = max(0, int(cx - bw / 2)), max(0, int(cy - bh / 2))
    t0 = s[0] / 1000 - 0.3
    inputs += ['-ss', f'{t0:.3f}', '-t', f'{secs}', '-i', f'{DIR}/{name}.webm']
    text = text.replace("'", "")
    parts.append(f'[{i}:v]fps=30,crop={bw}:{bh}:{x}:{y},scale={2 * bw}:{2 * bh}:flags=lanczos,'
                 f"drawtext=fontfile={FONT}:text='{text}':x=12:y=12:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=8,"
                 f'setpts=PTS-STARTPTS[t{i}]')
n = len(tiles)
cols = 3 if n > 4 else 2
layout = '|'.join(f'{(i % cols) * 2 * bw}_{(i // cols) * 2 * bh}' for i in range(n))
flt = ';'.join(parts) + ';' + ''.join(f'[t{i}]' for i in range(n)) + f'xstack=inputs={n}:layout={layout}:fill=black[v]'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *inputs, '-filter_complex', flt, '-map', '[v]', '-t', f'{secs}',
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-preset', 'medium', out], check=True)
print(out)
