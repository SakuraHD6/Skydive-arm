"""Generate Panda/Piper dual pages from the reference dual index (MIT, 619lyz).

Only the title, stylesheet list and simulator scripts change; the feeds, bar and
panels markup is kept verbatim so the layout matches skydive-in-robotics.
"""
import pathlib
import re
import sys

ref = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
body = ref[ref.index("<svg class=\"symbols\""):ref.index("<aside id=\"busy\"")]
body = re.sub(r'<option value="lift_pot">.*?</option>\s*<option value="stack_blocks_two">.*?</option>', "", body, flags=re.S)
body = body.replace("选择 RoboTwin 任务", "选择场景")
license = ref[ref.index("<!--"):ref.index("-->") + 3]

pages = {
    "panda": ("Skydive · Panda 双臂仿真", ["/studio.css"], [
        "vendor/three.min.js", "/wrist-depth.js", "assets/wood.js", "assets/panda-assets.js", "engine/kinematics.js",
        "vendor/mujoco.js", "engine/robot-shapes.js", "engine/physics.js", "engine/tasks.js",
        "engine/view.js", "engine/simulation.js", "/studio.js", "/dual-reference.js", "shell.js"]),
    "piper": ("Skydive · Piper 双臂仿真", ["/studio.css"], [
        "vendor/three.min.js", "/wrist-depth.js", "assets/wood.js", "engine/tasks.js", "assets/piper-model.js", "engine/kinematics.js",
        "vendor/mujoco.js", "engine/physics.js", "engine/scene.js", "engine/simulation.js",
        "/studio.js", "/dual-reference.js", "dual.js"]),
}
for name, out in zip(pages, sys.argv[2:]):
    title, css, scripts = pages[name]
    html = ("<!doctype html>\n" + license + '\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8" />\n'
            '<meta name="viewport" content="width=device-width,initial-scale=1" />\n'
            f"<title>{title}</title>\n" + "".join(f'<link rel="stylesheet" href="{c}" />\n' for c in css) +
            "</head>\n<body>\n" + body +
            '<aside id="busy" role="status">正在加载双臂仿真…</aside>\n<div id="message" role="alert" hidden></div>\n' +
            "".join(f'<script src="{s}"></script>\n' for s in scripts) + "</body>\n</html>\n")
    pathlib.Path(out).write_text(html, encoding="utf-8")
    print("wrote", out)
