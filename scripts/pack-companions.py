#!/usr/bin/env python3
"""Make mobile GLBs from the locally imported, texture-resolved source exports."""
import argparse
import base64
import copy
import io
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image,ImageFilter

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT.parent / 'reports'
LIBRARY = ROOT.parent.parent / '3D_model'
SPECS = {
    'husky': (REPORTS / 'husky-cheek-fix-20261128/puppy-husky-neck-fixed.glb',
              {'Idle_1': 'idle', 'Walk_F_IP': 'walk', 'Trot_F_IP': 'trot', 'Run_F_IP': 'run'}),
    'collie': (Path('dog_border-collie/scene.gltf'), {'1195_': 'idle', '1190_': 'run'}),
    'aussie': (Path('australian_shepherd_dog/scene.gltf'), {'1195_': 'idle', '1190_': 'run'}),
    'labrador': (Path('dog_labrador/scene.gltf'), {'1195_': 'idle', '1190_': 'run'}),
    'shepherd': (Path('police_dog/scene.gltf'), {'Dog  idle': 'idle', 'Dog Walk': 'walk', 'Dog Fast walk': 'trot', 'Dog run': 'run'}),
    'shiba': (Path('animated_dog_shiba_inu/scene.gltf'), {'0|standing': 'idle'}),
    'bengal': (Path('bengal-cat/source/bengal_cat/scene.gltf'), {}),
}
DTYPE = {5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}
WIDTH = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}


def retriever_cream(image, face):
    """Lift and neutralize the baked orange coat without painting the nose/eyes."""
    rgba=np.array(image)
    rgb=rgba[:,:,:3].astype('f4')
    luma=rgb@np.array([.2126,.7152,.0722],dtype='f4')
    base=np.array(Image.fromarray(np.rint(luma).astype('u1')).filter(ImageFilter.GaussianBlur(2.5)),
                  dtype='f4')
    # Dark nostrils, lips and pads retain their source texture. The separate
    # eye/mouth atlas is never adjusted.
    a=np.clip((luma-(45 if face else 38))/(66 if face else 67),0,1)
    a=(a*a*(3-2*a))[:,:,None]
    value=(222 if face else 227)+(base-169)*(.29 if face else .19)+(luma-base)*.73
    cream=np.clip(value[:,:,None]+np.array([8,5,-1],dtype='f4'),0,249)
    rgba[:,:,:3]=np.rint(rgb+(cream-rgb)*a).astype('u1')
    return Image.fromarray(rgba)

def pack(key, source, clips, out):
    def read_uri(uri):
        if uri.startswith('data:'):return base64.b64decode(uri.split(',',1)[1])
        return (source.parent/uri).read_bytes()
    raw=source.read_bytes()
    if source.suffix=='.glb':
        end=20+struct.unpack_from('<I',raw,12)[0]
        src=json.loads(raw[20:end])
        payloads=[memoryview(raw)[end+8:]]
    else:
        src=json.loads(raw)
        payloads=[memoryview(read_uri(buffer['uri'])) for buffer in src['buffers']]
    source_bytes=len(raw)+(sum(len(b) for b in payloads) if source.suffix!='.glb' else 0)
    res={k:copy.deepcopy(src[k]) for k in
         ('asset','scene','scenes','nodes','meshes','skins','materials','textures','samplers','images',
          'extensions','extensionsUsed','extensionsRequired') if k in src}
    res['asset']['generator']='Wanlong · mobile companion repack'
    res.update(bufferViews=[],accessors=[],animations=[])
    data=bytearray()
    def add(data_bytes,target=None):
        data.extend(b'\0'*(-len(data)%4))
        row={'buffer':0,'byteOffset':len(data),'byteLength':len(data_bytes)}
        if target:row['target']=target
        res['bufferViews'].append(row)
        data.extend(data_bytes)
        return len(res['bufferViews'])-1
    def image(i):
        v=src['bufferViews'][i]
        return payloads[v.get('buffer',0)][v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']]
    def read(i):
        a=src['accessors'][i]
        v=src['bufferViews'][a['bufferView']]
        dtype=np.dtype(DTYPE[a['componentType']]); w=WIDTH[a['type']]
        return np.ndarray((a['count'],w),dtype,buffer=payloads[v.get('buffer',0)],
            offset=v.get('byteOffset',0)+a.get('byteOffset',0),
            strides=(v.get('byteStride',dtype.itemsize*w),dtype.itemsize))
    cursor={}; canonical={}
    def accessor(i,values=None,target=None,format=None):
        a=src['accessors'][i]
        if values is None and i in cursor:return cursor[i]
        v=np.ascontiguousarray(read(i) if values is None else values)
        row={k:a[k] for k in ('componentType','type','normalized') if k in a}
        if format:
            row['componentType'],norm=format
            if norm:row['normalized']=True
            else:row.pop('normalized',None)
        row['count']=len(v)
        if 'min' in a or a['type']=='SCALAR' and a['componentType']==5126:
            row['min']=v.min(axis=0).tolist()
            row['max']=v.max(axis=0).tolist()
        b=v.tobytes()
        sig=(tuple(row.items()) if 'min' not in row else (str(row),),target,b)
        index=canonical.get(sig)
        if index is None:
            row['bufferView']=add(b,target)
            index=len(res['accessors'])
            res['accessors'].append(row)
            canonical[sig]=index
        if values is None:cursor[i]=index
        return index

    if key=='shepherd':
        # One plain dog, without the optional police-vendor equipment layer.
        for node in res['nodes']:
            if 'mesh' in node and all(res['materials'][p['material']].get('name')=='armor'
                                     for p in res['meshes'][node['mesh']]['primitives']):
                node.pop('mesh')
        for material in res['materials'][:2]:
            material.pop('extensions',None)
        res['materials'][0].update(alphaMode='MASK',alphaCutoff=.38)
        res['materials'][1].update(alphaMode='MASK',alphaCutoff=.22)
    by_mesh={node['mesh']:node['skin'] for node in res['nodes'] if 'mesh' in node and 'skin' in node}
    active_mats=set()
    for node in res['nodes']:
        if 'mesh' in node and 'skin' not in node:node.pop('mesh')
    active_skins={}
    for mesh,sk in by_mesh.items():
        for p in res['meshes'][mesh]['primitives']:
            a=p['attributes']
            if 'JOINTS_0' in a:
                joints=read(a['JOINTS_0']); weights=read(a['WEIGHTS_0'])
                active_skins.setdefault(sk,set()).update(int(x) for x in joints[weights>0])
    active_nodes=set()
    maps={}
    for i,skin in enumerate(res.get('skins',[])):
        keep=sorted(active_skins.get(i,set(range(len(skin['joints'])))))
        maps[i]=np.zeros(len(skin['joints']),dtype=np.int64);maps[i][keep]=np.arange(len(keep))
        skin['joints']=[skin['joints'][j] for j in keep]
        active_nodes.update(skin['joints'])
        if 'inverseBindMatrices' in skin:
            a=skin['inverseBindMatrices'];skin['inverseBindMatrices']=accessor(a,read(a)[keep])
    parents={c:i for i,n in enumerate(res['nodes']) for c in n.get('children',[])}
    for i in list(active_nodes):
        p=parents.get(i)
        while p is not None and p not in active_nodes:
            active_nodes.add(p);p=parents.get(p)
    meshes=[]
    for i,sk in sorted(by_mesh.items()):
        mesh=res['meshes'][i]
        for p in mesh['primitives']:
            if 'material' in p:active_mats.add(p['material'])
            for a,v in list(p['attributes'].items()):
                if a.startswith('COLOR_') and a!='COLOR_0' or key=='shepherd' and a.startswith('TEXCOORD_') and a!='TEXCOORD_0':
                    del p['attributes'][a];continue
                new=fmt=None
                if a=='JOINTS_0':
                    ids=maps[sk][read(v)]
                    if len(res['skins'][sk]['joints'])<=256:new,fmt=ids.astype('u1'),(5121,False)
                    else:new=ids.astype(read(v).dtype)
                if key=='shepherd' and a=='WEIGHTS_0':
                    normalized=read(v)/np.maximum(1.e-8,read(v).sum(axis=1,keepdims=True))
                    q=np.rint(normalized*255).astype('i2')
                    q[np.arange(len(q)),np.argmax(q,axis=1)]+=255-q.sum(axis=1)
                    new,fmt=q.astype('u1'),(5121,True)
                if key=='shepherd' and a=='TEXCOORD_0':
                    new,fmt=np.rint(np.clip(read(v),0,1)*65535).astype('<u2'),(5123,True)
                p['attributes'][a]=accessor(v,new,34962,fmt)
            if 'indices' in p:p['indices']=accessor(p['indices'],target=34963)
            for target in p.get('targets',[]):
                for a,v in target.items():target[a]=accessor(v,target=34962)
        meshes.append(mesh)
    # Mesh indices are compacted once using the original mapping.
    old_mesh={i:n for n,i in enumerate(sorted(by_mesh))}
    for index,node in enumerate(res['nodes']):
        if 'mesh' in node:node['mesh']=old_mesh[src['nodes'][index]['mesh']]
    res['meshes']=meshes

    materials={m:i for i,m in enumerate(sorted(active_mats))}
    res['materials']=[res['materials'][i] for i in sorted(active_mats)]
    for mesh in meshes:
        for p in mesh['primitives']:
            if 'material' in p:p['material']=materials[p['material']]
    def textures_in(obj):
        if isinstance(obj,dict):
            for field,val in obj.items():
                if isinstance(val,dict) and 'index' in val and field.endswith('Texture'):
                    yield val
                else:yield from textures_in(val)
        elif isinstance(obj,list):
            for val in obj:yield from textures_in(val)
    refs=list(textures_in(res['materials']))
    tex_indices=sorted({t['index'] for t in refs})
    tex_mapping={t:i for i,t in enumerate(tex_indices)}
    for t in refs:t['index']=tex_mapping[t['index']]
    res['textures']=[res['textures'][i] for i in tex_indices]
    image_ids=sorted({t['source'] for t in res['textures']})
    img_map={t:i for i,t in enumerate(image_ids)}
    for t in res['textures']:t['source']=img_map[t['source']]
    res['images']=[res['images'][i] for i in image_ids]
    teximg=lambda t:res['textures'][t['index']]['source']
    colors={teximg(p['baseColorTexture']) for m in res['materials'] if 'baseColorTexture' in (p:=m.get('pbrMetallicRoughness',{}))}
    normalimgs={teximg(m['normalTexture']) for m in res['materials'] if 'normalTexture' in m}
    for i,img in enumerate(res.get('images',[])):
        tex_bytes=read_uri(img['uri']) if 'uri' in img else image(img['bufferView'])
        source_bytes+=len(tex_bytes) if 'uri' in img else 0
        im=Image.open(io.BytesIO(tex_bytes)).convert('RGBA')
        has_alpha=(key!='shepherd' or i in colors) and im.getchannel('A').getextrema()[0]<254
        limit=(640 if key=='shepherd' else 1024) if i in colors else (384 if key=='shepherd' else 512)
        im.thumbnail((limit,limit),Image.Resampling.LANCZOS)
        if key=='labrador' and i in colors:
            fname=img.get('uri','').rsplit('/',1)[-1]
            if fname in ('body_baseColor.jpeg','head_baseColor.jpeg'):
                im=retriever_cream(im,fname.startswith('head'))
        b=io.BytesIO()
        if has_alpha:
            im.save(b,'PNG',optimize=True)
            mime='image/png'
        else:
            im.convert('RGB').save(b,'JPEG',quality=85 if i in colors else 87,subsampling=0 if i in normalimgs else 2,optimize=True)
            mime='image/jpeg'
        img.update(bufferView=add(b.getvalue()),mimeType=mime)
        img.pop('uri',None)

    for clip in src.get('animations',[]):
        name=next((v for k,v in clips.items() if clip.get('name','').startswith(k)),None)
        if not name:continue
        chans=[];samplers=[]
        for ch in clip['channels']:
            node=ch['target'].get('node')
            if node not in active_nodes:continue
            s=clip['samplers'][ch['sampler']]
            t,v=read(s['input']),read(s['output'])
            it,iv=s['input'],s['output']
            if s.get('interpolation','LINEAR')=='LINEAR' and len(t)==len(v) and len(t)>2:
                equal=np.max(np.abs(v-v[0]),axis=1)
                if np.max(equal)<1e-5:
                    t,v=t[[0,-1]],v[[0,-1]]
                elif np.median(np.diff(t[:,0]))<.024:
                    select=np.r_[np.arange(0,len(t)-1,2),len(t)-1]
                    t,v=t[select],v[select]
            chans.append(dict(target=ch['target'],sampler=len(samplers)))
            samplers.append(dict(interpolation=s.get('interpolation','LINEAR'),input=accessor(it,t),output=accessor(iv,v)))
        res['animations'].append(dict(name=name,channels=chans,samplers=samplers))
    if not res['animations']:res.pop('animations')
    data.extend(b'\0'*(-len(data)%4))
    res['buffers']=[{'byteLength':len(data)}]
    js=json.dumps(res,separators=(',',':')).encode();js+=b' '*(-len(js)%4)
    target=out/(key+'.glb')
    target.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(js)+len(data))+
                       struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(data),b'BIN\0')+data)
    return {'id':key,'sourceBytes':source_bytes,'bytes':target.stat().st_size,
            'triangles':sum(res['accessors'][p['indices']]['count']//3 for m in meshes for p in m['primitives']),
            'skins':[len(s['joints']) for s in res['skins']],
            'clips':{a['name']:len(a['channels']) for a in res.get('animations',[])}}

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--library',type=Path,default=LIBRARY)
    ap.add_argument('--output',type=Path,default=ROOT/'public/assets/pets')
    ap.add_argument('--id',choices=SPECS,action='append',help='Rebuild the chosen model(s), including archived rig types')
    args=ap.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    active=args.id or ('husky','collie','shiba','bengal')
    for key,(source,clips) in SPECS.items():
        if key not in active:continue
        if not source.is_absolute():source=args.library/source
        print(json.dumps(pack(key,source,clips,args.output)),flush=True)
