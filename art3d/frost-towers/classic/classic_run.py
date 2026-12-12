"""classic_run.py : runs one of the Modern render scripts (game/mortar_game.py, game/lance_game.py,
game/frost_game.py) unchanged, but with the Classic look (`classic3d.apply()`) put on the scene before every render.

    blender -b [model.blend] --python-exit-code 1 -P classic_run.py -- <script> <the script's own args...>
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import classic3d  # noqa: E402

i = sys.argv.index("--")
script = Path(sys.argv[i + 1]).resolve()
sys.argv = sys.argv[: i + 1] + sys.argv[i + 2:]           # the script sees only its own args after "--"
src = script.read_text()
CALL = "bpy.ops.render.render(write_still=True)"
assert CALL in src, f"{script} renders some other way"
src = src.replace(CALL, "__import__('classic3d').apply(); " + CALL)
exec(compile(src, str(script), "exec"), {"__name__": "__main__", "__file__": str(script)})
