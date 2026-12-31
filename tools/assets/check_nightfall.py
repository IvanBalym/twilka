"""Smoke-test the packed Nightfall assets without third-party dependencies."""
from pathlib import Path
import struct
from build_assets import CHARACTERS, read_glb
from nightfall import CLOTH

root = Path(__file__).resolve().parents[2] / 'apps/client/public/assets/models'
assert set(CLOTH) == set(CHARACTERS)
for name in CLOTH:
    doc, buf = read_glb(root / 'characters' / (name + '.glb'))
    joints = doc['skins'][0]['joints']
    assert {'head', 'handslot.l', 'handslot.r'} <= {doc['nodes'][i]['name'] for i in joints}
    attrs = doc['meshes'][0]['primitives'][0]['attributes']
    count = doc['accessors'][attrs['POSITION']]['count']
    assert count % 3 == 0 and 0 < count <= 15000
    for key in ('POSITION', 'NORMAL', 'COLOR_0', 'WEIGHTS_0', 'JOINTS_0'):
        acc = doc['accessors'][attrs[key]]
        assert acc['count'] == count
        view = doc['bufferViews'][acc['bufferView']]
        start = view['byteOffset']
        data = buf[start:start + view['byteLength']]
        assert len(data) == view['byteLength']
        if key == 'JOINTS_0':
            assert max(data) < len(joints)
        if key == 'WEIGHTS_0':
            assert all(sum(row)==255 for row in struct.iter_unpack('4B',data))
    assert (root/'ui/portraits'/f'portrait_{name}.png').exists()
props, _ = read_glb(root/'props/props.glb')
assert sum('COLOR_0' in mesh['primitives'][0]['attributes'] for mesh in props['meshes']) == 10
for folder, count in [('ground',36),('modeltex',11)]:
    maps = list((root/folder).glob('*.png'))
    assert len(maps) == count
    for path in maps:
        assert struct.unpack('>II',path.read_bytes()[16:24]) == (256,256), path
print('Nightfall pack checks passed')
