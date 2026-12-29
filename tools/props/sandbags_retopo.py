# Retopologise Sol's v1 sandbag wall: each sack becomes a structured ring grid
# ray-cast onto the original surface, texture baked from the original.
import bpy, bmesh, math, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
# Run: blender -b --factory-startup --python tools/props/sandbags_retopo.py -- <out.glb>
OUT=sys.argv[sys.argv.index("--")+1]
bpy.ops.wm.read_factory_settings(use_empty=True)
from pathlib import Path
bpy.ops.import_scene.gltf(filepath=str(Path(__file__).resolve().parents[2]/"dist/assets/props/sandbags.glb"))
src=bpy.data.objects['sandbags_LOD0']
bpy.data.objects.remove(bpy.data.objects['sandbags_LOD1'])
bm=bmesh.new(); bm.from_mesh(src.data)
bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-4)
bm.verts.ensure_lookup_table()
seen=set(); parts=[]
for v in bm.verts:
    if v.index in seen: continue
    stack=[v]; ids=[]
    while stack:
        x=stack.pop()
        if x.index in seen: continue
        seen.add(x.index); ids.append(x.index); stack+=[e.other_vert(x) for e in x.link_edges]
    parts.append([bm.verts[i].co.copy() for i in ids])
bodies=[p for p in parts if len(p)>50]; ties=[p for p in parts if len(p)<=50]
bvh=BVHTree.FromBMesh(bm)
def bbox(p): return [min(c[k] for c in p) for k in range(3)],[max(c[k] for c in p) for k in range(3)]
def build(R,S,name,cols=4):
    verts=[];faces=[];uvs=[]
    rows=math.ceil(len(bodies)/cols)
    for b,body in enumerate(bodies):
        mn,mx=bbox(body)
        cy=(mn[1]+mx[1])/2; cz=(mn[2]+mx[2])/2
        # tie tufts that belong to this bag extend its tips
        tx0,tx1=mn[0],mx[0]
        for t in ties:
            tm,tM=bbox(t); tc=(tm[0]+tM[0])/2
            if mn[2]-.05<(tm[2]+tM[2])/2<mx[2]+.05 and mn[0]-.1<tc<mx[0]+.1:
                if tc<(mn[0]+mx[0])/2: tx0=min(tx0,tm[0])
                else: tx1=max(tx1,tM[0])
        base=len(verts)
        ring=[]
        for i in range(R):
            s=(i+1)/(R+1)
            t=.5-.5*math.cos(math.pi*s)          # denser near the gathered ends
            x=mn[0]+(mx[0]-mn[0])*t
            for k in range(S):
                a=-math.pi/2+k*2*math.pi/S        # seam on the underside
                d=Vector((0,math.cos(a),math.sin(a)))
                o=Vector((x,cy,cz))
                hit=bvh.ray_cast(o,d,1.0)
                p=hit[0] if hit[0] else o+d*.05
                verts.append(p.copy())
        tip0=len(verts); verts.append(Vector((tx0,cy,cz)))
        tip1=len(verts); verts.append(Vector((tx1,cy,cz)))
        cu,cv=b%cols,b//cols
        def uv(i,k):  # i ring 0..R+1 incl tips, k 0..S
            return ((cu+.04+.92*i/(R+1))/cols,(cv+.04+.92*k/S)/rows)
        for i in range(R-1):
            for k in range(S):
                kn=(k+1)%S
                faces.append((base+i*S+k,base+(i+1)*S+k,base+(i+1)*S+kn,base+i*S+kn))
                uvs.append([uv(i+1,k),uv(i+2,k),uv(i+2,k+1),uv(i+1,k+1)])
        for k in range(S):
            kn=(k+1)%S
            faces.append((tip0,base+k,base+kn)); uvs.append([uv(0,k+.5),uv(1,k),uv(1,k+1)])
            faces.append((tip1,base+(R-1)*S+kn,base+(R-1)*S+k)); uvs.append([uv(R+1,k+.5),uv(R,k+1),uv(R,k)])
    me=bpy.data.meshes.new(name); me.from_pydata([v[:] for v in verts],[],faces); me.update()
    lay=me.uv_layers.new(name='UVMap')
    for poly,co in zip(me.polygons,uvs):
        poly.use_smooth=True
        for li,c in zip(poly.loop_indices,co): lay.data[li].uv=c
    ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob)
    # outward normals
    bpy.context.view_layer.objects.active=ob; ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    ob.select_set(False)
    return ob
lod0=build(9,10,'sandbags_LOD0_new'); lod1=build(5,8,'sandbags_LOD1_new')
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=4; sc.cycles.device='CPU'
img=bpy.data.images.new('SandbagsLow_BaseColor',1024,1024)
mat=bpy.data.materials.new('SandbagsLow_Cloth'); mat.use_nodes=True
nt=mat.node_tree; p=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
p.inputs['Roughness'].default_value=.9
tex=nt.nodes.new('ShaderNodeTexImage'); tex.image=img; nt.links.new(tex.outputs['Color'],p.inputs['Base Color'])
for ob in (lod0,lod1): ob.data.materials.append(mat)
# bake each LOD into its own half of the atlas: LOD1 islands scaled into the top half
for ob,half in ((lod0,0),(lod1,1)):
    for l in ob.data.uv_layers.active.data:
        l.uv=(l.uv[0], (l.uv[1]+half)/2)
for ob in (lod0,lod1):
    bpy.ops.object.select_all(action='DESELECT')
    src.select_set(True); ob.select_set(True); bpy.context.view_layer.objects.active=ob
    nt.nodes.active=tex
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'COLOR'},use_selected_to_active=True,cage_extrusion=.08,max_ray_distance=.45,margin=8,use_clear=(ob==lod0))
img.filepath_raw=OUT.replace('.glb','_basecolor.png'); img.file_format='PNG'; img.save(); img.pack()
bpy.data.objects.remove(src)
lod0.name='sandbagsLow_LOD0'; lod1.name='sandbagsLow_LOD1'
for ob in (lod0,lod1):
    ob.data.calc_loop_triangles(); print("TRIS",ob.name,len(ob.data.loop_triangles))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_yup=True,export_normals=True,export_materials='EXPORT')
