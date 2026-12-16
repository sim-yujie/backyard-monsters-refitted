"""Brightness / saturation of posters: python3 stats.py file..."""
import sys
from PIL import Image, ImageStat
for f in sys.argv[1:]:
    im = Image.open(f).convert('RGB').resize((360, 480)); h, s, v = im.convert('HSV').split()
    vs = sorted(v.tobytes()); N = len(vs)
    print('%-45s bright %2.0f%% sat %2.0f%% dark5 %2.0f%% p95 %2.0f%%' % (f[-45:], ImageStat.Stat(v).mean[0] / 2.55, ImageStat.Stat(s).mean[0] / 2.55, vs[N // 20] / 2.55, vs[N * 19 // 20] / 2.55))
