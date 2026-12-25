"""Build the browser-only PiPER V100 model from the pinned AgileX description."""
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree as ET
import argparse
import json
import numpy as np
from scipy.spatial.transform import Rotation

OUT = Path(__file__).resolve().parents[1] / 'real2sim_skydive_kit/Piper/web_wasm/assets'


def floats(s):
    return np.fromstring(s, sep=' ')


def transform(node):
    origin = node.find('origin')
    return floats(origin.get('xyz')), Rotation.from_euler('xyz', floats(origin.get('rpy')))


def meshes(path, visual):
    """Resolve the material, vertex and normal indices of the V100 COLLADA files."""
    d = ET.parse(path)
    assert d.find('.//{*}unit').get('meter') == '1' and d.findtext('.//{*}up_axis') == 'Z_UP'
    pos, rot = transform(visual)
    ids = {'#'+el.get('id'):el for el in d.iter() if el.get('id')}
    batches = defaultdict(list)
    for node in d.findall('.//{*}visual_scene/{*}node'):
        assert node.find('{*}node') is None
        matrix = floats(node.findtext('{*}matrix')).reshape(4,4)
        inst = node.find('{*}instance_geometry')
        mesh = ids[inst.get('url')].find('{*}mesh')
        for tri in mesh.findall('{*}triangles'):
            mat = inst.find('.//{*}instance_material[@symbol="'+tri.get('material')+'"]')
            effect = ids[ids[mat.get('target')].find('{*}instance_effect').get('url')]
            color = tuple(floats(effect.findtext('.//{*}diffuse/{*}color')))
            streams = {i.get('semantic'):i for i in tri.findall('{*}input')}
            assert set(streams) == {'VERTEX','NORMAL'}
            locations = ids[streams['VERTEX'].get('source')].find('{*}input[@semantic="POSITION"]')
            v = floats(ids[locations.get('source')].findtext('{*}float_array')).reshape(-1,3)
            n = floats(ids[streams['NORMAL'].get('source')].findtext('{*}float_array')).reshape(-1,3)
            indices = np.fromstring(tri.findtext('{*}p'),dtype=int,sep=' ').reshape(-1,2)
            assert len(indices)==3*int(tri.get('count'))
            # These files include isolated single-triangle export artifacts
            # at unrelated world coordinates on otherwise solid links.
            if len(indices)==3:
                continue
            xyz = v[indices[:,int(streams['VERTEX'].get('offset'))]]
            normals = n[indices[:,int(streams['NORMAL'].get('offset'))]]
            xyz = rot.apply(xyz @ matrix[:3,:3].T + matrix[:3,3]) + pos
            normals = rot.apply(normals @ np.linalg.inv(matrix[:3,:3]))
            normals /= np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1e-10)
            batches[color].append(np.hstack((xyz,normals)))
    assert batches
    for color, parts in batches.items():
        verts, indices = np.unique(np.vstack(parts).astype('<f4'),axis=0,return_inverse=True)
        yield list(color), verts[:,:3], verts[:,3:], indices.astype('<u4')


def write_model(src):
    folder = src/'factory/piper_ros/src/piper_description'
    doc = ET.parse(folder/'urdf/piper_description_v100.urdf')
    bodies, geometry, data, drives = {}, {}, bytearray(), []
    for i in range(9):
        name = f'link{i}' if i else 'base_link'
        link = doc.find('link[@name="'+(name if i else 'arm_base')+'"]')
        inertia = link.find('inertial')
        center, rotation = transform(inertia)
        assert rotation.magnitude()<1e-8
        mass = float(inertia.find('mass').get('value'))
        elements = [float(inertia.find('inertia').get(k)) for k in ['ixx','iyy','izz','ixy','ixz','iyz']]
        body = bodies[name] = dict(name=name, parent=None, pos=[0,0,0],quat=[1,0,0,0],geoms=[],joints=[],
                                   inertial=dict(mass=mass,pos=center.tolist(),fullinertia=elements))
        if i:
            j = doc.find(f'joint[@name="joint{i}"]')
            xyz,r = transform(j)
            limits = j.find('limit')
            bounds = [float(limits.get(k)) for k in ('lower','upper')]
            parent = j.find('parent').get('link')
            body.update(parent='base_link' if parent=='arm_base' else parent, pos=xyz.tolist(),quat=np.roll(r.as_quat(),1).tolist())
            body['joints'].append(dict(name=j.get('name'),type='slide' if j.get('type')=='prismatic' else 'hinge',
                                       range=bounds,axis=floats(j.find('axis').get('xyz')).tolist(),velocity=float(limits.get('velocity')),
                                       frictionloss=.03 if i<=6 else 0,armature=.005))
            if i<=7:
                # Browser position servos. One bounded drive and a mimic constraint for the fingers.
                kp,kv = [(160,7),(160,7),(160,7),(80,4),(45,2),(45,2),(300,6)][i-1]
                force = float(limits.get('effort')) if i<=6 else 15
                drives.append(dict(name=j.get('name') if i<=6 else 'gripper',joint=j.get('name'),kp=kp,kv=kv,forcerange=[-force,force]))
        for visual in link.findall('visual'):
            path = folder/visual.find('geometry/mesh').get('filename').split('piper_description/')[1]
            for color, vertices, normals, indices in meshes(path,visual):
                key = 'm'+str(len(geometry))
                item = geometry[key] = dict(vertices=len(vertices),triangles=indices.size//3,name=key)
                for kind, array in [('positions',vertices),('normals',normals),('indices',indices)]:
                    item[kind+'Offset'],item[kind+'Length'] = len(data),array.nbytes
                    data.extend(array.tobytes())
                body['geoms'].append(dict(mesh=key,pos=[0,0,0],quat=[1,0,0,0],color=color,collision=False))
    model = dict(bodies=bodies,actuators=drives,maxGap=100,variant='V100')
    desc = json.dumps(geometry,separators=(',',':')).encode()
    version = sha256(desc+data).hexdigest()[:12]
    js = '''// Generated by tools/build_piper.py from AgileX piper_description_v100.urdf.
window.PiperModel=MODEL;
// Older cached pages still load the original geometry files.
window.PiperGeometryReady=window.armDownloads ? loadPhysicsEngine() : Promise.all(['json','bin'].map(async ext=>{
  const response=await fetch('assets/piper-geometry.'+ext+'?v=VERSION');
  if(!response.ok)throw new Error('Piper 模型加载失败');
  return ext==='json'?response.json():response.arrayBuffer();
})).then(([description,buffer])=>{
  window.PiperGeometry=description;
  window.PiperMeshData=new Uint8Array(buffer);
  return description;
});
'''
    (OUT/'piper-geometry.json').write_bytes(desc)
    (OUT/'piper-geometry.bin').write_bytes(data)
    (OUT/'piper-model.js').write_bytes(js.replace('MODEL',json.dumps(model,separators=(',',':'))).replace('VERSION',version).encode())
    print(len(geometry),'mesh batches,',len(data),'geometry bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    write_model(parser.parse_args().source)
