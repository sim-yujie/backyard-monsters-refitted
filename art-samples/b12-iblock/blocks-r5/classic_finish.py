"""classic_finish.py: round 3/4's Classic finish (a Modern @2x block halved, darker, a little less saturated, lightly
sharpened, as Flash's blocks), copied from blocks-r4/make_game.py so it runs without that script's body."""
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

GAIN, GAMMA, SAT = 0.87, 1.08, 0.85


def classic(im):
    q = im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")
    a = np.asarray(q).astype(np.float32) / 255
    a[..., :3] = np.clip(a[..., :3] ** GAMMA * GAIN, 0, 1)
    out = Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGBA")
    alpha = out.getchannel("A")
    out = ImageEnhance.Color(out.convert("RGB")).enhance(SAT).convert("RGBA"); out.putalpha(alpha)
    return out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=40, threshold=2))
