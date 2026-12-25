"""Pack browser geometry losslessly from the checked-in model and scene files.

Each gzip stream contains a little-endian JSON length, the UTF-8 descriptor,
then binary geometry. The original arrays are retained for native tests and
rebuilds. All scenes using the same meshes share one versioned URL.
"""
import base64
import gzip
import json
import re
import struct
from pathlib import Path

import numpy as np

KIT = Path(__file__).resolve().parents[1] / 'real2sim_skydive_kit'
WEB = KIT / 'franka_panda/web_wasm'
OUT = WEB / 'assets'
MODELS = WEB / 'arms/models'


def split_mujoco():
    """Keep the classic bundled script available for cached HTML."""
    vendor = WEB / 'vendor'
    script = (vendor / 'mujoco.js').read_text(encoding='utf-8')
    payload = script.split('const compressed = "', 1)[1].split('";', 1)[0]
    wasm = base64.b64decode(payload, validate=True)
    if gzip.decompress(wasm)[:4] != b'\x00asm':
        raise ValueError('Expected a gzipped WebAssembly module')
    source = script[script.index('var loadMujoco ='):script.index('  const compressed =')]
    header = '// @mujoco/mujoco 3.16.0 (Apache 2.0). Unmodified Wasm stored separately in mujoco-wasm.bin (gzip).\n'
    loader = header + '\n'.join(line.rstrip() for line in source.rstrip().splitlines()) + '\n'
    for name, data in [('mujoco-loader.js', loader.encode()), ('mujoco-wasm.bin', wasm)]:
        path = vendor / name
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)


def pack(name, info, payload):
    header = json.dumps(info, separators=(',', ':')).encode()
    raw = struct.pack('<I', len(header)) + header + payload
    data = gzip.compress(raw, compresslevel=6, mtime=0)
    path = OUT / (name + '-pack.bin')
    if not path.exists() or gzip.decompress(path.read_bytes()) != raw:
        path.write_bytes(data)
    print(name, len(raw), '->', path.stat().st_size)


def delta16(raw, stride):
    """Zigzag each signed delta modulo 2^16 and group corresponding byte lanes."""
    words = np.frombuffer(raw, '<u2').copy()
    words[stride:] -= words[:-stride]
    codes = (words << 1) ^ (words.view('<i2') >> 15).view('<u2')
    return codes.view('u1').reshape(-1, stride * 2).T.tobytes()


def pack_arms(name, scenes):
    geometry = json.loads((MODELS / (name+'.json')).read_bytes())
    data = (MODELS / (name+'.bin')).read_bytes()
    packed = bytearray()
    for offset, n, f in geometry['meshes'].values():
        assert offset == len(packed) and n < 65536
        middle = offset + n*6
        packed.extend(delta16(data[offset:middle], 3))
        packed.extend(delta16(data[middle:middle+f*6], 1))
    assert len(packed) == len(data)
    tasks = {key: dict(xml=(MODELS / (key+'.xml')).read_text(encoding='utf-8'),
                       config=json.loads((MODELS / (key+'.scene.json')).read_bytes())) for key in scenes}
    pack(name, dict(library=geometry, scenes=tasks), packed)


def pack_panda():
    # Extract only literal data from the original JS. Never run imported scripts.
    src = (OUT / 'panda-assets.js').read_text(encoding='utf-8').split('window.PandaAssets = unpack(', 1)[1]
    src = src.split(');', 1)[0]
    src = re.sub(r'(?m)^    (\w+):', r'    "\1":', src)
    groups = json.loads(re.sub(r',\s*]', ']', src))
    packed = bytearray()
    for group in groups.values():
        for part in group:
            n = part[1]
            raw = base64.b64decode(part.pop(), validate=True)
            part.extend([len(packed), len(raw)])
            packed.extend(delta16(raw[:6*n], 3))
            packed.extend(delta16(raw[6*n:12*n], 3))
            packed.extend(delta16(raw[12*n:], 1))
    pack('panda', groups, packed)


def pack_piper():
    src = KIT / 'Piper/web_wasm/assets'
    # The V100's float32 normals and coordinates compress better as raw bytes.
    pack('piper', json.loads((src / 'piper-geometry.json').read_bytes()), (src / 'piper-geometry.bin').read_bytes())


if __name__ == '__main__':
    split_mujoco()
    pack_arms('sawyer', ['sawyer', 'sawyer_slot2'])
    pack_arms('so101', ['so101', 'so101_dual'])
    pack_arms('xle', ['xle_dual'])
    pack_panda()
    pack_piper()
