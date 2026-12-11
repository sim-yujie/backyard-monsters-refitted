"""sheet.py video out.jpg step [start end cols width] : contact sheet, one frame every `step` s from start to end, timestamped."""
import subprocess, sys, math
v, out, step = sys.argv[1], sys.argv[2], float(sys.argv[3])
a = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0
b = float(sys.argv[5]) if len(sys.argv) > 5 else 45.0
cols = int(sys.argv[6]) if len(sys.argv) > 6 else 6
w = int(sys.argv[7]) if len(sys.argv) > 7 else 480
n = int(math.floor((b - a) / step + 1e-6)) + 1
rows = math.ceil(n / cols)
font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
# one frame per step: the first frame of the window, then each frame at least `step` after the last one taken
vf = (f"select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,{step - 0.004:.4f})',scale={w}:-1,"
      f"drawtext=fontfile={font}:text='%{{pts\\:flt\\:{a}}}':x=4:y=4:fontsize={max(14, w // 22)}:"
      f"fontcolor=white:box=1:boxcolor=black@0.7,tile={cols}x{rows}")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.3f}", "-t", f"{b - a + 0.01:.3f}", "-i", v, "-vf", vf, "-vsync", "0", "-frames:v", "1", "-q:v", "3", out], check=True)
print(out, n, "frames")
