"""Build the ship at the repository root:
blender -b --factory-startup -t 3 --python-exit-code 1 --python tools/props/bridge_build.py
Use -- quick to check proportions without the full occlusion pass.
Use -- launch for the detached pilot seat with suborbital thrusters.
Add save=/path/to/cabin.blend after -- to keep the editable assembly.
"""
import os, sys, time
from mathutils.bvhtree import BVHTree
sys.dont_write_bytecode=True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bridge_mesh import *
from bridge_helm import chair, hatch, helm
from bridge_cabin import cabin
from bridge_pantry import pantry
import bridge_bake

def bvh(objects):
    vertices,triangles=[],[]
    for obj,*_ in objects:
        if obj.name.endswith("Glass"): continue
        me=obj.data
        n=len(vertices)
        vertices.extend(v.co.copy() for v in me.vertices)
        triangles.extend(tuple(i+n for i in t.vertices) for t in me.loop_triangles)
    print('baking',len(triangles),'triangles',len(vertices),'points',flush=True)
    return BVHTree.FromPolygons(vertices,triangles,all_triangles=True)

def exposure(tree,me,samples):
    """Cosine-weighted cavity and direct light visibility through real openings."""
    result=np.ones((len(me.vertices),2),np.float32)
    sun=Vector((-.17,1,.123)).normalized()
    if not samples: return result
    sphere=[]
    for i in range(samples):
        z=2*(i+.5)/samples-1
        r=sqrt(1-z*z)
        sphere.append(Vector((cos(i*2.39996)*r,sin(i*2.39996)*r,z)))
    beam=[(sun+d*.076).normalized() for d in sphere[:max(1,samples//6)]]
    for i,v in enumerate(me.vertices):
        n=v.normal
        p=v.co+n*.006
        energy=weight=0
        for a in sphere:
            c=a.dot(n)
            if c<=0: continue
            weight+=c
            t=tree.ray_cast(p,a,2.55)[3]
            if t is not None: energy+=c/(1+2.9*t)
        ao=1-energy/max(weight,.001)
        transmitted=0
        if n.dot(sun) > -.35:
            for a in beam:
                if tree.ray_cast(p,a,40)[0] is None: transmitted+=1
        result[i]=(ao,transmitted/len(beam))
    return result

def main():
    start=time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    launch='launch' in sys.argv
    if launch:
        chair(0)
    else:
        cabin()
        helm()
        hatch()
        pantry()
    objects=mesh_objects()
    tree=bvh(objects)
    shades={}
    for obj,kind in objects:
        me=obj.data
        ao,light=exposure(tree,me,0 if 'draft' in sys.argv else 10 if 'quick' in sys.argv else 54).T
        # The continuous patch already has contact shadow at every texel.
        # Don't stretch the rim's vertex occlusion all the way to the hub.
        for first,stop in light_patches.get(obj.name,()):
            for face in me.polygons[first:stop]:
                ao[list(face.vertices)]=1
        shades[obj]=(.33+.67*ao)*(.88+.10*light)
        if obj.name=='Plating': shades[obj]*=.45
        me.uv_layers.new(name='Joinery',do_init=False)
        me.uv_layers.new(name='Window',do_init=False)
        print(obj.name,len(me.loop_triangles),round(time.time()-start,2),flush=True)
    charts=None if launch else bridge_bake.light_uv(objects,light_patches)
    data=None if launch else bridge_bake.bake(objects,'quick' in sys.argv)
    bridge_bake.materials(objects,data,charts)
    for obj,factor in shades.items():
        paint=obj.data.color_attributes['Paint'].data
        rgb=np.empty((len(paint),4),np.float32)
        paint.foreach_get('color',rgb.ravel())
        rgb[:,:3]*=factor[:,None]
        paint.foreach_set('color',rgb.ravel())
    prop='launch-seat' if launch else 'bread'
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(f'dist/assets/props/{prop}.glb'),
        export_format='GLB',export_image_format='WEBP',export_image_quality=84,export_yup=True,export_animations=False,export_vertex_color='ACTIVE',
        export_draco_mesh_compression_enable=True,export_draco_mesh_compression_level=6,
        export_draco_position_quantization=16,export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=14,export_draco_color_quantization=10,
        export_draco_generic_quantization=10)
    for option in sys.argv:
        if option.startswith("save="):
            bridge_bake.save_assembly(os.path.abspath(option[5:]))

if __name__=="__main__":
    main()
