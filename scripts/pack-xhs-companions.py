#!/usr/bin/env python3
"""Stage one independently loadable, WebView-safe skin, rig and texture set per pet."""
import base64
import io
import json
from pathlib import Path
import struct
import sys
import zlib

import numpy as np
from PIL import Image

LENGTHS={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
SHARD_BYTES=88*1024


def pack(file,where):
    raw=file.read_bytes()
    old_end=20+struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:old_end]); old_bin=memoryview(raw)[old_end+8:]
    old_views=doc['bufferViews']
    where.mkdir(parents=True,exist_ok=True)
    image_views=set()
    normal_textures={m['normalTexture']['index'] for m in doc['materials'] if 'normalTexture' in m}
    normals={doc['textures'][i]['source'] for i in normal_textures}
    for i,img in enumerate(doc['images']):
        view=old_views[img['bufferView']]
        off=view.get('byteOffset',0)
        source=Image.open(io.BytesIO(old_bin[off:off+view['byteLength']])).convert('RGBA')
        # At mobile gameplay size the main color/alpha still keeps a crisp coat edge.
        limit=448 if i in normals else 640
        source.thumbnail((limit,limit),Image.Resampling.LANCZOS)
        if source.getchannel('A').getextrema()[0]==255:source=source.convert('RGB')
        source.save(where/f'map-{i}.webp',quality=83 if i in normals else 85,method=6,exact=True)
        image_views.add(img.pop('bufferView'));img.pop('mimeType',None)
        img['uri']=f'map-{i}.webp'
    # All source GLBs were built by pack-companions.py with dedicated views.
    mapped={a['bufferView']:a for a in doc['accessors'] if 'bufferView' in a}
    attributes={a:kind for m in doc['meshes'] for p in m['primitives'] for kind,a in p['attributes'].items()}
    kind_by_view={a['bufferView']:attributes.get(i) for i,a in enumerate(doc['accessors'])}
    groups=bytearray(); table=[]; new_views=[]; remap={}
    binary_size=0
    for i,view in enumerate(old_views):
        if i in image_views:continue
        off=view.get('byteOffset',0);size=view['byteLength']
        incoming=old_bin[off:off+size]
        old= mapped.get(i)
        kind=kind_by_view.get(i)
        codec=0; meta=[]
        if old and old['componentType']==5126 and 'byteStride' not in view and 'byteOffset' not in old:
            cols=LENGTHS[old['type']]
            if len(incoming)==old['count']*cols*4 and cols<=4 and old['count']>=4:
                values=np.frombuffer(incoming,dtype='<f4').reshape(-1,cols)
                lo=values.min(axis=0).astype('f8')
                span=values.max(axis=0).astype('f8')-lo
                # Attribute decoding restores the original FLOAT accessor layout.
                # Key time and inverse bind matrices remain bit exact.
                if kind or old['type']!='SCALAR':
                    levels=255 if kind in ('NORMAL','TANGENT') else 65535
                    if kind in ('NORMAL','TANGENT'):
                        lo=np.full(cols,-1.0);span=np.full(cols,2.0)
                    least=span/levels
                    q=np.rint((values-lo)/np.where(least==0,1,least)).clip(0,levels)
                    encoded=q.astype('u1' if levels==255 else '<u2')
                    # Put like bytes next to one another before DEFLATE.
                    incoming=encoded.reshape(-1).view('u1').reshape(-1,encoded.dtype.itemsize).T.copy().tobytes()
                    codec=1 if levels==255 else 2
                    meta=[cols,*lo.tolist(),*least.tolist()]
        binary_size+=(-binary_size)%4
        table.append([binary_size,len(incoming),codec,*meta])
        groups.extend(incoming)
        remap[i]=len(new_views)
        new_views.append(dict(view,byteOffset=binary_size))
        binary_size+=size
    binary_size+=(-binary_size)%4
    doc['bufferViews']=new_views
    for a in doc['accessors']:a['bufferView']=remap[a['bufferView']]
    doc['buffers']=[{'byteLength':binary_size}]
    metadata=json.dumps([doc,table,binary_size],ensure_ascii=True,separators=(',',':')).encode('ascii')
    enc=zlib.compressobj(9,wbits=-15)
    data=enc.compress(struct.pack('<I',len(metadata))+metadata)+enc.compress(groups)+enc.flush()
    parts=[base64.b64encode(data[off:off+SHARD_BYTES]).decode('ascii') for off in range(0,len(data),SHARD_BYTES)]
    packet=[4+len(metadata)+len(groups),len(data),parts]
    (where/'rig.js').write_text('window.ridgelinePetAsset('+json.dumps(file.stem)+','+
        json.dumps(packet,ensure_ascii=True,separators=(',',':'))+');\n',encoding='ascii')
    print(file.stem, 'geometry/rig',len(data),'textures',sum(p.stat().st_size for p in where.glob('*.webp')),
          'unpacked rig JS',(where/'rig.js').stat().st_size,flush=True)


if __name__=='__main__':
    source=Path(sys.argv[1]); target=Path(sys.argv[2])
    models=[source/(name+'.glb') for name in sys.argv[3:]]
    if not models or any(not p.is_file() for p in models):raise SystemExit('Missing one or more companion assets')
    for f in models:pack(f,target/f.stem)
