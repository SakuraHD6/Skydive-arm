"""Rebuild the four browser scenes. See arms/README.md for inputs and provenance."""
from pathlib import Path
from xml.etree import ElementTree as ET
import argparse
import json
import numpy as np
import mujoco as mj
from sawyer_factory import add_sawyer
from scipy.optimize import brentq, least_squares

OUT = Path(__file__).resolve().parents[1] / 'real2sim_skydive_kit/franka_panda/web_wasm/arms/models'


def source(src, robot, visuals=False):
    path = 'factory/SO-ARM100/Simulation/SO101/so101_new_calib.xml' if robot == 'so101' else 'xle/simulation/mujoco/xlerobot.xml'
    if robot == 'xle' and visuals:
        # The upstream scene uses low-poly collision hulls for both jaw visuals.
        # Swap them for the corresponding full STL files for rendering only.
        doc = ET.parse(src / path).getroot()
        doc.find('compiler').set('meshdir', ((src/path).parent/'assets').resolve().as_posix())
        for key in ['Fixed_Jaw', 'Fixed_Jaw_Motor', 'Moving_Jaw']:
            ET.SubElement(doc.find('asset'), 'mesh', name=key, file=key+'.stl')
        for b in doc.findall('.//worldbody//body'):
            for g in b.findall('geom'):
                if '_Jaw_part' in g.get('mesh',''):
                    b.remove(g)
            if b.get('name','').startswith(('Fixed_Jaw','Moving_Jaw')):
                name = b.get('name').removesuffix('_2')
                ET.SubElement(b, 'geom', type='mesh', mesh=name)
                if name == 'Fixed_Jaw':
                    ET.SubElement(b, 'geom', type='mesh', mesh='Fixed_Jaw_Motor')
        return mj.MjModel.from_xml_string(ET.tostring(doc,encoding='unicode'))
    return mj.MjModel.from_xml_path(str((src / path).resolve()))


def fmt(seq):
    return ' '.join(f'{n:.10g}' for n in seq)


def vec(v):
    return v.round(9).tolist()


def geometry(robot, m):
    # Raw local coordinates in 10 micrometre units and triangle indices. Keep a single
    # copy of each mesh even when a servo occurs repeatedly or a second arm is added.
    buf = bytearray()
    meshes, parts = {}, []
    for i in range(m.ngeom):
        g = m.geom(i)
        k = g.dataid[0]
        if k < 0 or g.group[0] == 3:
            continue
        key = m.mesh(k).name
        if key not in meshes:
            a, n = m.mesh_vertadr[k], m.mesh_vertnum[k]
            b, f = m.mesh_faceadr[k], m.mesh_facenum[k]
            vertices = np.rint(m.mesh_vert[a:a+n]*1e5)
            assert np.max(abs(vertices)) < 32767
            faces = m.mesh_face[b:b+f]
            meshes[key] = [len(buf), int(n), int(f)]
            buf.extend(vertices.astype('<i2').tobytes())
            buf.extend(faces.astype('<u2' if n < 65536 else '<u4').tobytes())
        parts.append(dict(body=m.body(g.bodyid[0]).name, mesh=key, p=vec(g.pos), q=vec(g.quat)))
    (OUT / (robot+'.bin')).write_bytes(buf)
    (OUT / (robot+'.json')).write_text(json.dumps(dict(meshes=meshes, parts=parts), indent=2)+'\n')


def finger_shells(doc, bodies, robot, side, hand, moving):
    # Build compact convex pieces directly from the same indexed CAD data
    # used for rendering. Keep the hinge hub separate from the slim jaw,
    # so the convex hull does not fill the space between the fingers.
    desc = json.loads((OUT/(robot+'.json')).read_bytes())
    data = (OUT/(robot+'.bin')).read_bytes()
    asset = doc.find('asset')
    if asset is None:
        asset = ET.SubElement(doc,'asset')
    xle = robot == 'xle'
    parts = [('Fixed_Jaw' if xle else 'wrist_roll_follower_so101_v1',hand,1 if xle else 2,-.040),
             ('Moving_Jaw' if xle else 'moving_jaw_so101_v1',moving,1,-.030)]
    for key, body, axis, cut in parts:
        for region in ('hub','jaw'):
            name = key+'_'+region
            if asset.find(f'mesh[@name="{name}"]') is None:
                offset, n, _ = desc['meshes'][key]
                v = np.frombuffer(data,dtype='<i2',offset=offset,count=n*3).reshape(-1,3)*1e-5
                part = next(g for g in desc['parts'] if g['mesh']==key)
                rot = np.empty(9)
                mj.mju_quat2Mat(rot,np.asarray(part['q'],dtype=float))
                v = v @ rot.reshape(3,3).T + part['p']
                v = v[v[:,axis] < cut+.001] if region=='jaw' else v[v[:,axis] >= cut-.001]
                # Support points along the principal axes and diagonals.
                directions = np.indices((5,5,5)).reshape(3,-1)-2
                support = np.unique(np.argmax(v @ directions[:,np.any(directions,axis=0)],axis=0))
                ET.SubElement(asset,'mesh',name=name,vertex=fmt(v[support].round(6).ravel()))
            ET.SubElement(bodies[body],'geom',name=side+name,type='mesh',mesh=name,mass='0',contype='2',conaffinity='1')


def build(m, robot, dual, src, slot=1):
    saw, xle = robot == 'sawyer', robot == 'xle'
    key = robot + ('_dual' if dual else '_slot2' if slot == 2 else '')
    doc = ET.Element('mujoco', model=key)
    ET.SubElement(doc, 'compiler', angle='radian', autolimits='true', alignfree='false')
    ET.SubElement(doc, 'option', timestep='.001', integrator='implicitfast', cone='elliptic', impratio='10')
    default = ET.SubElement(doc, 'default')
    ET.SubElement(default, 'geom', friction='1 .006 .0002', solref='.005 1', solimp='.96 .995 .001', condim='4')
    world = ET.SubElement(doc, 'worldbody')
    contact = ET.SubElement(doc, 'contact')
    drives = ET.SubElement(doc, 'actuator')
    # Top surface at z=0 in all consoles. The XLe chassis stands beside the table.
    table = ([.38,0,-.026,1.22,1.16,.052] if saw else [.443,0,-.016,.45,.89,.032] if xle else
             [.173,0,-.016,.62,.95 if dual else .64,.032])
    ET.SubElement(world,'geom',name='bench',type='box',pos=fmt(table[:3]),size=fmt(np.array(table[3:])/2))
    ET.SubElement(world,'geom',type='plane',pos='0 0 -.8',size='3 3 .1')
    bodies, arms = {}, []
    copies = ['L_', 'R_'] if dual and not xle else ['']
    if saw:
        tool = add_sawyer(doc, world, drives, src, OUT, slot)
    for prefix in ([] if saw else copies):
        for i in range(1, m.nbody):
            b = m.body(i)
            pos, quat = b.pos.copy(), b.quat.copy()
            parent = b.parentid[0]
            if not parent and xle:
                pos[2], quat[:] = -.765, [1,0,0,0]
            if not parent and prefix:
                pos[1] = -.172 if prefix == 'L_' else .172
            name = prefix+b.name
            node = ET.SubElement(bodies[prefix + m.body(parent).name] if parent else world,
                                 'body',name=name, pos=fmt(pos), quat=fmt(quat), gravcomp='1')
            bodies[name] = node
            if not b.jntnum[0]:
                continue
            j = m.joint(b.jntadr[0])
            if xle and not j.name.endswith(('_L','_R')):
                continue  # base, wheels and head are fixed
            ET.SubElement(node, 'inertial', pos=fmt(b.ipos),quat=fmt(b.iquat),mass=fmt(b.mass),diaginertia=fmt(b.inertia))
            grip = j.name.startswith(('Jaw_', 'gripper'))
            joint = prefix + j.name
            limits = fmt(j.range)
            # Carry over the actual joint range. The controller only commands
            # the part of this range between fingertip contact and clear opening.
            kp, kv, inertia = (1.2,.07,.001) if grip else (140,3,.012) if xle else (998.22,2.731,.028)
            node_joint = ET.SubElement(node,'joint',name=joint,type='hinge',axis=fmt(j.axis),
                                       pos=fmt(j.pos),range=limits,armature=str(inertia))
            if not xle and not grip:
                node_joint.set('damping', str(m.dof_damping[j.dofadr[0]]))
                node_joint.set('frictionloss', str(m.dof_frictionloss[j.dofadr[0]]))
            drive = ET.SubElement(drives,'position',name=joint,joint=joint,kp=str(kp),kv=str(kv),ctrlrange=limits)
            drive.set('forcerange', '-.4 .4' if grip else '-35 35' if xle else '-3.35 3.35')
            if not grip:
                child = next((m.body(t) for t in np.where(m.body_parentid==i)[0] if m.body_jntnum[t]),None)
                if child is not None and np.linalg.norm(child.pos)>.05:
                    ET.SubElement(node,'geom',type='capsule',fromto='0 0 0 '+fmt(child.pos),size='.016',contype='2',conaffinity='1')
    size = (.016 if slot == 1 else .024) if saw else .019
    for side in (['L','R'] if dual else ['']):
        suffix = '_2' if side=='R' else ''
        pre = side+'_' if dual and not xle else ''
        if saw:
            pads = []  # The factory tool already includes both soft tips.
        elif xle:
            hand, moving = 'Fixed_Jaw'+suffix, 'Moving_Jaw'+suffix
            tcp, approach, span = [-.012,-.1,0],[0,-1,0],[-1,0,0]
            pads = [(hand,[.011,-.1,0],[.004,.008,.007],0),(moving,[-.013,-.077,0],[.004,.008,.007],-.32)]
            seed = [0,1.1,1.7,.97,-np.pi/2]
            opened = [.85]
        else:
            hand, moving = pre+'gripper', pre+'moving_jaw_so101_v1'
            tcp, approach, span = [.0175,-.00015,-.0972],[0,0,-1],[1,0,0]
            pads = [(hand,[-.00675,-.0002,-.0972],[.00525,.008,.0072],0),
                    (moving,[-.01433,-.07625,.0189],[.0045,.0072,.008],-.45)]
            seed = [0,-.6,.1,1.0,1.62]
            opened = [.85]
        for idx,(body,p,s,angle) in enumerate(pads):
            ET.SubElement(bodies[body],'geom',name=side+'pad'+str(idx),type='box',size=fmt(s),pos=fmt(p),
                          euler=fmt([0,0,angle]),priority='2',condim='6',friction='2.3 .035 .001',solref='.004 1',contype='2',conaffinity='1')
        ET.SubElement(contact,'pair',geom1=side+'pad0',geom2=side+'pad1',solref='.004 1')
        if not saw:
            finger_shells(doc,bodies,robot,side,hand,moving)
            ET.SubElement(bodies[hand],'site',name=side+'tcp',pos=fmt(tcp),size='.002')
            tool = dict(hand=hand,tcp=tcp,approach=approach,span=span,seed=seed,opened=opened)
        sign = -1 if side=='L' else 1
        y = sign * (.15 if xle else .172) if dual else 0
        pick = [.56 if saw else .385 if xle else .277, y+(.0 if saw else .0175), size+.0002]
        goal = [.52 if saw else .377 if xle else .25, .216 if saw else y-sign*.098 if dual else -.125,0]
        block = ET.SubElement(world,'body',name=side+'block',pos=fmt(pick))
        ET.SubElement(block, 'freejoint')
        ET.SubElement(block, 'geom',type='box',size=fmt([size]*3),mass='.032',name=side+'cube')
        arms.append(dict(side=side,pick=pick,goal=goal,**tool))
    ET.indent(doc, space='  ')
    xml = ET.tostring(doc, encoding='unicode')
    (OUT / (key+'.xml')).write_text(xml+'\n')
    scene = dict(robot=robot,table=table,size=size,arms=arms)
    if saw:
        scene['slot'] = slot
    calibrate(scene, mj.MjModel.from_xml_string(xml))
    (OUT / (key+'.scene.json')).write_text(json.dumps(scene,indent=2)+'\n')


def closed_pose(m, d, arm):
    # Project the oriented boxes on the closing axis. A hinge reaches its
    # first point of contact at a corner, not at the centre of the pad.
    pads = [m.geom(arm['side']+'pad'+str(i)) for i in range(2)]
    def gap(angle):
        d.joint(arm['pads'][0]).qpos[0] = angle
        mj.mj_forward(m,d)
        axis = d.body(arm['hand']).xmat.reshape(3,3) @ arm['span']
        faces = []
        for sign, pad in zip([1,-1], pads):
            g = d.geom(pad.id)
            faces.append(axis @ g.xpos + sign * (abs(axis @ g.xmat.reshape(3,3)) @ pad.size))
        return faces[1]-faces[0]
    if len(arm['pads']) == 2:
        travel = min(0.,gap(0)/2)
        return [round(travel,9),round(-travel,9)]
    lo = m.joint(arm['pads'][0]).range[0]
    # XLeRobot defines a full turn. Only the first contact on the inward
    # sweep belongs to the usable branch of a hinged gripper.
    hi = arm['opened'][0]
    for angle in np.linspace(hi,lo,128)[1:]:
        if gap(angle) <= 0:
            return [round(brentq(gap,angle,hi),9)]
        hi = angle
    raise ValueError('No jaw contact within joint range')


def calibrate(scene,m):
    d = mj.MjData(m)
    j = 0
    for arm in scene['arms']:
        seed = arm.pop('seed')
        n = len(seed)
        start = j
        j += n + len(arm['opened'])
        assert all(m.actuator_trnid[k,0]==k for k in range(start,j))
        arm['joints'] = [m.joint(k).name for k in range(start,start+n)]
        arm['pads'] = [m.joint(k).name for k in range(start+n,j)]
        arm['closed'] = closed_pose(m,d,arm)
        arm['limits'] = vec(m.jnt_range[start:start+n])
        arm['poses'] = {}
        def error(q):
            d.qpos[start:start+n] = q
            mj.mj_forward(m,d)
            r = d.body(arm['hand']).xmat.reshape(3,3)
            vec3 = r@arm['approach']
            # Tilt in the radial plane at clearance height to leave wrist travel for jogging.
            angle = .25 if n == 5 and name in ('ready','carry') else 0
            radial = np.array([np.cos(q[0]), -np.sin(q[0]), 0.])
            axis = radial*np.sin(angle) - [0, 0, np.cos(angle)]
            e = [*(d.site(arm['side']+'tcp').xpos-target), *((vec3-axis)*.16)]
            if n == 7:
                e.append((r@arm['span'])[0]*.16)
                e.extend((q-seed)*.0002)
            else:
                e.append((q[-1]-seed[-1])*.1)
            return e
        pickup = max(.0205,scene['size']+.002) if n==7 else .030
        clearance = pickup + .14 if n==7 else pickup+.083
        for name,point,z in [('ready',arm['pick'],clearance),('pick',arm['pick'],pickup),
                             ('carry',arm['goal'],clearance), ('place',arm['goal'],pickup+.008)]:
            target = [*point[:2],z]
            result = least_squares(error,seed,bounds=m.jnt_range[start:start+n].T,gtol=1e-11,max_nfev=180)
            print(scene['robot'],arm['side'],name,result.x.round(3),round(np.linalg.norm(result.fun[:6]),6))
            assert np.linalg.norm(result.fun[:6]) < .0001, (name, result.x)
            arm['poses'][name] = vec(result.x)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    args = parser.parse_args()
    OUT.mkdir(parents=True,exist_ok=True)
    for slot in [1,2]:
        build(None,'sawyer',False,args.source,slot)
    for robot in ['so101','xle']:
        model = source(args.source, robot)
        geometry(robot, source(args.source, robot, visuals=True) if robot=='xle' else model)
        if robot != 'xle':
            build(model,robot,False,args.source)
        build(model,robot,True,args.source)
