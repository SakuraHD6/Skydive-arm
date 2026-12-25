"""Run with python tests/check_grasp.py. Only the initial scenes vary between cases."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json
import mujoco as mj
import numpy as np


def check(path, width):
    cfg = json.loads(path.with_suffix('.scene.json').read_text())
    root = ET.parse(path).getroot()
    arms = cfg['arms']
    half = width/2000
    for arm in arms:
        block = root.find(f".//body[@name='{arm['side']}block']")
        # Line up one face with the stationary finger on a hinged gripper.
        x, y, _ = arm['pick']
        if len(arm['pads']) == 1:
            y += half - cfg['size']
        block.set('pos',f'{x} {y} {half+.0002}')
        block.find('geom').set('size',f'{half} {half} {half}')
    m = mj.MjModel.from_xml_string(ET.tostring(root,encoding='unicode'))
    d = mj.MjData(m)

    def target(pose, state):
        return np.array([v for arm in arms for v in arm['poses'][pose]+arm[state]])

    def move(pose, state, duration, wait=250):
        start = d.ctrl.copy()
        change = target(pose,state) - start
        for step in range(1,duration+1):
            t = step/duration
            d.ctrl[:] = start + change*t*t*(3-2*t)
            mj.mj_step(m,d)
        mj.mj_step(m,d,nstep=wait)

    def height(arm):
        return d.body(arm['side']+'block').xpos[2]

    def grasped(arm):
        side = arm['side']
        cube = m.geom(side+'cube').id
        contacts = {frozenset(c.geom) for c in d.contact if c.efc_address >= 0 and d.efc_force[c.efc_address] > 0}
        return all({cube, m.geom(side+'pad'+str(i)).id} in contacts for i in [0,1])

    d.qpos[:m.nu] = d.ctrl[:] = target('ready','opened')
    mj.mj_forward(m,d)
    move('pick','opened',840)
    move('pick','closed',350)
    assert all(map(grasped,arms)), (path.name,width,'missing contact')
    move('ready','closed',740)
    z = np.array(list(map(height,arms)))
    mj.mj_step(m,d,nstep=2000)
    assert all(map(grasped,arms)) and min(z) > .075, (path.name,width,'lift',z)
    assert max(abs(z-list(map(height,arms)))) < .002, (path.name,width,'slip')
    move('ready','opened',350,700)
    assert all(abs(height(a)-half)<.001 and not grasped(a) for a in arms), (path.name,width,'release')
    assert not d.warning.number.any()
    print(path.stem,width,'mm',len(arms),'grippers OK')


if __name__ == '__main__':
    for path in sorted((Path(__file__).resolve().parents[1]/'models').glob('*.xml')):
        for width in ([24,32,36] if path.stem=='sawyer' else [28,40,48] if path.stem=='sawyer_slot2' else [30,38,44]):
            check(path,width)
