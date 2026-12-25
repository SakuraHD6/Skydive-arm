"""Table-mounted Sawyer with Rethink Robotics' electric gripper (inner grasp).

Read the fixed arm Xacro and the subset of COLLADA used by the pinned release.
The tool layout expands the standard_narrow / basic_soft_tip Xacro expressions.
No ROS installation, Xacro interpreter or network access is required.
"""
from xml.etree import ElementTree as ET
import json
import numpy as np
from scipy.spatial.transform import Rotation


def fmt(values):
    return ' '.join(f'{n:.10g}' for n in values)


def pose(node):
    origin = node.find('origin')
    xyz = origin.get('xyz')
    q = Rotation.from_euler('xyz', np.fromstring(origin.get('rpy'), sep=' ')).as_quat()
    return dict(pos=xyz, quat=fmt(np.roll(q, 1)))


def read_mesh(file):
    if file.suffix == '.STL':
        facets = np.fromfile(file, offset=84, dtype=[('n','<3f4'),('v','<9f4'),('attr','<u2')])
        vertices, inverse = np.unique(facets['v'].reshape(-1,3), axis=0, return_inverse=True)
        return vertices, inverse.reshape(-1,3)
    doc = ET.parse(file)
    assert doc.find('.//{*}unit').get('meter') == '1' and doc.findtext('.//{*}up_axis') == 'Z_UP'
    mesh, = doc.findall('.//{*}mesh')
    source = mesh.find('{*}vertices/{*}input[@semantic="POSITION"]').get('source')[1:]
    vertices = np.fromstring(mesh.findtext(f'{{*}}source[@id="{source}"]/{{*}}float_array'), sep=' ').reshape(-1,3)
    node, = doc.findall('.//{*}node/{*}matrix')
    transform = np.fromstring(node.text, sep=' ').reshape(4,4)
    faces = []
    for poly in mesh.findall('{*}polylist'):
        assert set(poly.findtext('{*}vcount').split()) == {'3'}
        stride = 1 + max(int(i.get('offset')) for i in poly.findall('{*}input'))
        offset = int(poly.find('{*}input[@semantic="VERTEX"]').get('offset'))
        faces.append(np.fromstring(poly.findtext('{*}p'), sep=' ', dtype=int)[offset::stride].reshape(-1,3))
    return vertices @ transform[:3,:3].T + transform[:3,3], np.vstack(faces)


def add_sawyer(root, world, drives, src, out, slot):
    description = src/'factory/sawyer_robot/sawyer_description'
    tools = src/'factory/intera_common/intera_tools_description'
    model = ET.parse(description/'urdf/sawyer_base.urdf.xacro')
    options = ET.parse(description/'urdf/sawyer_electric_gripper.urdf.xacro').find('{*}rethink_electric_gripper')
    assert options.get('use_connector_plate') == 'true' and slot in (1,2)
    parts, meshes, buf = [], {}, bytearray()

    def visual(body, path, flip=False):
        if slot != 1:  # Both mounting positions share the same local geometry.
            return
        key = path.stem
        if key not in meshes:
            verts, tris = read_mesh(path)
            coords = np.rint(verts * 1e5)
            assert np.max(abs(coords)) < 32767 and len(coords) < 65536 and 0 <= tris.min() <= tris.max() < len(coords)
            meshes[key] = [len(buf), len(verts), len(tris)]
            buf.extend(coords.astype('<i2').tobytes())
            buf.extend(tris.astype('<u2').tobytes())
        parts.append(dict(body=body.get('name'), mesh=key, p=[0,0,0], q=[0,0,0,1] if flip else [1,0,0,0]))

    def solid(body, shape, size, **attrs):
        ET.SubElement(body, 'geom', type=shape, size=size, mass='0', contype='2', conaffinity='1', **attrs)

    bodies = {'base':world}
    speeds = []
    for joint in model.findall('joint'):
        name = joint.find('child').get('link')
        if name == 'torso':
            continue
        parent = bodies[joint.find('parent').get('link')]
        link = model.find(f'link[@name="{name}"]')
        body = bodies[name] = ET.SubElement(parent, 'body', name=name, gravcomp='1', **pose(joint))
        inertial = link.find('inertial')
        if inertial is not None and float(inertial.find('mass').get('value')) > .0001 and name != 'right_hand':
            inertia = inertial.find('inertia')
            ET.SubElement(body,'inertial', mass=inertial.find('mass').get('value'), pos=inertial.find('origin').get('xyz'),
                          fullinertia=' '.join(inertia.get(k) for k in ('ixx','iyy','izz','ixy','ixz','iyz')))
        if joint.get('type') == 'revolute' and name != 'head':
            limit = joint.findall('.//limit')[-1]  # non-Gazebo branch of J6
            speeds.append(float(limit.get('velocity')))
            effort, jid = limit.get('effort'), joint.get('name')
            limits = limit.get('lower')+' '+limit.get('upper')
            ET.SubElement(body,'joint', name=jid, axis=joint.find('axis').get('xyz'), range=limits, armature='.2')
            ET.SubElement(drives,'position',name=jid,joint=jid,kp='2200',kv='110',ctrlrange=limits,forcerange=f'-{effort} {effort}')
        for geom in link.findall('collision'):
            shape, = geom.find('geometry')
            size = shape.get('radius')
            if shape.tag == 'cylinder':
                size += ' '+str(float(shape.get('length'))/2)
            solid(body, shape.tag, size, **pose(geom))
        for geom in link.findall('visual'):
            mesh = geom.find('geometry/mesh')
            if mesh is not None:
                visual(body, description/mesh.get('filename').split('sawyer_description/')[1].replace('.DAE','.STL'))

    # Rethink's 470 g figure is the complete end effector, including both
    # 1 g fingers and both 1 g tips. Do not count those four masses twice.
    base = ET.SubElement(bodies['right_hand'],'body',name='right_gripper_base',pos='0 0 -.005',gravcomp='1')
    ET.SubElement(base,'inertial',mass='.466',pos='.0028 -.0004 .0343',diaginertia='.00065 .00035 .00055')
    plate = ET.SubElement(base,'body',name='right_connector_plate_base',pos='0 0 .0018')
    visual(plate, tools/'meshes/connector_plate/connector_plate.STL')
    solid(plate,'cylinder','.04 .0151',pos='0 0 .0135')
    hand = ET.SubElement(plate,'body',name='right_electric_gripper_base',pos='0 0 .0176')
    folder = tools/'meshes/electric_gripper'
    visual(hand, folder/'electric_gripper_base.DAE')
    solid(hand,'cylinder','.029 .05',pos='.004 0 .025',euler='-1.570796327 3.141592654 0')
    gripper = ET.parse(tools/'urdf/electric_gripper/rethink_electric_gripper.xacro')
    jaws = gripper.findall('.//joint[@type="prismatic"]')
    travel = float(jaws[0].find('limit').get('upper'))
    assert float(jaws[1].find('limit').get('lower')) == -travel and float(jaws[1].find('mimic').get('multiplier')) == -1
    finger_offset = (slot-1)*.0095 - .011
    width = .01725
    length = .075
    stops = []
    for i,(sign,side) in enumerate([(-1,'r'),(1,'l')]):
        assert options.get(side+'_finger') == 'standard_narrow' and options.get(side+'_finger_tip') == 'basic_soft_tip'
        name = 'right_gripper_'+side+'_finger'
        finger = ET.SubElement(hand,'body',name=name,pos=fmt([.003,sign*finger_offset,.04552]),gravcomp='1')
        ET.SubElement(finger,'inertial',mass='.002',pos=fmt([0,sign*.014,.045]),diaginertia='.000001 .000001 .0000002')
        visual(finger, folder/'fingers/standard_narrow.DAE', sign>0)
        stop = sign*travel
        limits = fmt(sorted([0.,stop]))
        stops.append(stop)
        ET.SubElement(finger,'joint',name=name+'_joint',type='slide',axis='0 1 0',range=limits,armature='.008')
        ET.SubElement(drives,'position',name=name+'_joint',joint=name+'_joint',kp='380',kv='4',ctrlrange=limits,forcerange='-20 20')
        solid(finger,'box','.005 .00675 .0375',pos=fmt([0,sign*width,.04]))
        solid(finger,'box','.005 .025 .0085',pos=fmt([-sign*.005,-sign*.003,.0083]))
        tip = ET.SubElement(finger,'body',name=name+'_tip',pos=fmt([0,sign*width,length]))
        visual(tip, folder/'fingers/basic_soft_tip.DAE',sign>0)
        solid(tip,'box','.008 .0035 .0185',name='pad'+str(i),pos=fmt([0,-sign*.0045,-.015]),
              priority='2',condim='6',friction='1.35 .006 .0012',solref='.004 1')
    ET.SubElement(ET.SubElement(root,'equality'),'joint',joint1='right_gripper_r_finger_joint',joint2='right_gripper_l_finger_joint',
                  polycoef='0 -1 0 0 0',solref='.003 1')
    # The TCP for picking is between the contact faces, 15 mm behind the tip links.
    tcp = [.003,0,.04552+length-.015]
    ET.SubElement(hand,'site',name='tcp',pos=fmt(tcp),size='.002')
    if slot == 1:
        (out/'sawyer.bin').write_bytes(buf)
        (out/'sawyer.json').write_text(json.dumps(dict(meshes=meshes,parts=parts),indent=2)+'\n')
    return dict(hand=hand.get('name'),tcp=tcp,approach=[0,0,1],span=[0,1,0],opened=stops,speeds=speeds,
                seed=[-.25,-1.15,.18,1.85,0,.87,1.65])
