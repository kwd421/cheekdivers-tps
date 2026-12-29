"""Bake diffuse bounce and surface detail into portable glTF textures."""
import os, tempfile
import bpy
import numpy as np
from math import pi, radians
from mathutils import Vector
from bridge_mesh import QUILT, LOAF, BADGE, CLOCK, reliefs, ICE, BULB, ORANGE, LED, parts

def light_uv(objects, joined):
    """Allocate the flat, metre-scale surfaces. Reserve a blank area for small
    fittings, whose lighting already fits on their vertices. Use a shelf
    layout with padding on every edge, including at the coarsest useful mip.
    """
    patches=[]
    maps={}
    for obj,kinds in objects:
        if obj.name.endswith('Glass'): continue
        me=obj.data
        maps[obj]=np.full((len(me.loops),2),(.535,.94),np.float32)
        marked=set()
        for start,_,coords in reliefs.get(obj.name,()):
            marked.update(range(start,start+len(coords)))
        # Linked faces with a real hole share a plane and one UV island.
        # Send the whole run through the same shelf allocator as single faces.
        spans=dict(joined.get(obj.name,()))
        end=0
        for face in me.polygons:
            if face.index<end: continue
            end=spans.get(face.index,0)
            if (face.area<.23 and not end) or kinds[face.vertices[0]]==6: continue
            if face.vertices[0] in marked: continue
            vertices=[me.vertices[i].co for f in (me.polygons[face.index:end] if end else (face,))
                      for i in f.vertices]
            n=face.normal
            if n.length<.5: continue
            if obj.name=='Plating' and face.index==0:
                u,v=Vector((1,0,0)),Vector((0,1,0))
            else:
                # Discard exterior shell backs. They receive the sun, but
                # are never seen from the deck.
                c=face.center
                if abs(c.x)>10.25 and c.x*n.x>5: continue
                if c.z>8.11 and n.z>.25: continue
                if c.y<-15.3 and n.y<-.4 or c.y>12.47 and n.y>.4: continue
                u=max((p-vertices[i-1] for i,p in enumerate(vertices)),key=lambda a:a.length_squared)
                v=n.cross(u).normalized()
                u=v.cross(n).normalized()
            coords=np.array([(p.dot(u),p.dot(v)) for p in vertices])
            coords-=coords.min(axis=0)
            if end: coords*=3.6
            elif obj.name=='Plating' and face.index==0: coords*=2.82
            elif obj.name.startswith(('Frame','Arch','Dome')): coords*=.66
            if np.min(coords.max(axis=0))<.093: continue
            if np.ptp(coords[:,0])<np.ptp(coords[:,1]): coords=coords[:,::-1]
            w,h=coords.max(axis=0)
            patches.append((w,h,obj,face.loop_start,coords))
    patches.sort(key=lambda t:-t[1])
    # Budget in texels. Decrease scale until the actual shelves all fit.
    width=2048
    scale=23
    while True:
        row_x=row_y=top=0
        charts=[]
        for w,h,obj,i,coords in patches:
            ww,hh=int(w*scale+9),int(h*scale+9)
            # Lamp swatches occupy the upper-right corner.
            if row_x+ww>width or (row_y+hh>width*7/8 and row_x+ww>width/2):
                row_y=top
                row_x=0
            if row_y+hh>width or ww>width or (row_y+hh>width*7/8 and ww>width/2): break
            # Blender UV origin is bottom left. GLB export inverts V.
            maps[obj][i:i+len(coords)]=(coords*scale+(row_x+4,row_y+4))/width
            charts.append((row_x,row_y,ww,hh,obj,i))
            top=max(top,row_y+hh)
            row_x+=ww
        else: break
        scale-=.5
        if scale<1: raise RuntimeError("Cabin atlas full")
    print('Cabin surfaces:',len(patches),scale,'texels per metre, floor',scale*2.82,flush=True)
    for obj,uv in maps.items():
        obj.data.uv_layers['Window'].data.foreach_set('uv',uv.ravel())

    return charts

def relief_tiles(base,bump,n):
    """Bake imprint colours and tangent normals in the upper four tiles."""
    a=((np.arange(n)+.5)/n-.5)/.92
    x,y=np.meshgrid(a,a)
    def tile(slot,height,ink):
        dy,dx=np.gradient(height*n)
        block=np.s_[n:,slot*n:(slot+1)*n]
        bump[block][:,:,:2]=np.clip(.5-.5*np.stack((dx,dy),axis=-1),0,1)
        base[block][:,:,:3]=np.clip(.92+ink[:,:,None]*.86,.03,1.)
    # The diagonal valleys meet in a depressed button, with a gold stud.
    u,v=3*x+.5,2*y
    diamond=np.abs(np.sin(pi*(u+v))*np.sin(pi*(u-v)))
    stud=np.square(u-u.round())+np.square(v-v.round())
    puff=.033*np.sqrt(diamond)-.027*np.exp(-35*stud)
    tile(QUILT,puff,.51*np.exp(-520*stud)-.65*np.exp(-730*diamond**2))
    u,v=.793*x+.609*y,.793*y-.609*x
    cut=np.minimum.reduce([np.hypot(u/.381,v/.046),
                           np.hypot(u/.269,(np.abs(v)-.261)/.038)])
    groove=np.clip((1.-cut)*2.1,0.,1.)
    tile(LOAF,-.035*groove,.86*np.clip((1.-cut)*9.,0.,1.)-.21*np.exp(-90*(cut-1.08)**2))
    def score(u):
        return np.hypot(.85*u-.487*y,np.maximum(0,np.abs(.85*y+.487*u-.03)-.092))
    loaf=np.minimum.reduce([score(x-j*.17) for j in (-1,0,1)])
    rim=np.maximum(np.abs(x)-.345,-y-.436)
    edge=np.where(y>.091,np.hypot(x,(y-.184)*1.58)-.446,rim)
    mask=np.maximum(np.clip((.04-loaf)*186,0,1),np.clip((edge+.01)*70,0,1))
    tile(BADGE,-.014*mask,-.88*mask)
    angle=np.arctan2(y,x)*30/pi
    major=np.mod(np.rint(angle),5)==0
    tick=(np.abs(angle-angle.round())<np.where(major,.329,.126)) & (np.abs(np.hypot(x,y)-.406)<np.where(major,.032,.013))
    tile(CLOCK,-.003*tick,-.97*tick)

def lamp(name,kind,pos,power,color,target=None,radius=1,width=None):
    lamp=bpy.data.lights.new(name,kind)
    lamp.energy=power
    lamp.color=color
    ob=bpy.data.objects.new(name,lamp)
    bpy.context.scene.collection.objects.link(ob)
    def place(x,y,z): return Vector((x,-z,y))
    ob.location=place(*pos)
    if target is not None:
        ob.rotation_euler=(place(*target)-ob.location).to_track_quat('-Z','Y').to_euler()
    if kind=='AREA':
        lamp.size=radius
        lamp.shape='RECTANGLE' if width else 'DISK'
        if width: lamp.size_y=width
    elif kind=='SUN': lamp.angle=radians(radius)
    else: lamp.shadow_soft_size=radius

def rig(scene):
    world=bpy.data.worlds.new('Upper atmosphere')
    scene.world=world
    world.use_nodes=True
    sky=world.node_tree.nodes.get('Background')
    sky.inputs['Color'].default_value=(.414,.674,1,1)
    sky.inputs['Strength'].default_value=.89
    honey=(1.,.606,.284)
    cream=(1.,.767,.484)
    day=(.66,.837,1.)
    lamp('Dawn','SUN',(-1.7,1.23,-10),20.6,(1.,.846,.641),(0,0,0),2.2)
    lamp('Skylight','AREA',(0,10.43,-.84),994,day,(0,0,-.84),10)
    lamp('Bridge','AREA',(0,5.24,-14.75),936,day,(0,1,-6),12,4)
    lamp('Pantry','AREA',(-11.33,4.79,10.311),914,(1.,.866,.675),(-6.,.7,11.5),2.8,4.84)
    for j in range(3):
        lamp('Pastries','AREA',(-4.694-1.889*j,3.431+(j%2)*.393,9.617),71,honey,radius=.679)
    for s in (-1,1):
        for z in (-3.699,4.239):
            lamp('Wall light','POINT',(s*9.726,2.997,z),33,cream,radius=.268)
        lamp('Reading lamp','AREA',(6.557+s*1.416,3.304,10.366),108,honey,radius=.73)
        lamp('Bench','AREA',(6.32*s,4.207,.56),181,sky_tint(s),(s*7.29,1.11,.29),1.21,4.82)
    lamp('Espresso','AREA',(-6.51,3.135,14.206),122,cream,(-6.51,1.38,14.286),7.033,.26)
    lamp('Skirting','AREA',(0,4.48,14.863),64,honey,radius=1.28)
    lamp('Sun deck','AREA',(0,6.68,-10.35),252,cream,(0,1,-9.9),10.98,.46)

def sky_tint(s):
    return (1.,.63,.25) if s<0 else (.66,.86,1.)

def surface(i,image):
    mat=bpy.data.materials.new(('House paint' if i==0 else 'Finish')+' %02d'%i)
    mat.use_nodes=True
    tree=mat.node_tree
    vc=tree.nodes.new('ShaderNodeVertexColor')
    vc.layer_name='Paint'
    bsdf=tree.nodes.get('Principled BSDF')
    tree.links.new(vc.outputs['Color'],bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value={1:.42,2:.33,3:.434,4:.565,5:.341,8:.321,12:.491}.get(i,.546)
    if i in (6,13):
        bsdf.inputs['Emission Strength'].default_value=7.2 if i==6 else 1.21
        tree.links.new(vc.outputs['Color'],bsdf.inputs['Emission Color'])
    tex=tree.nodes.new("ShaderNodeTexImage")
    tex.image=image
    tree.nodes.active=tex
    return mat

def pixels(im):
    w,h=im.size
    values=np.empty((h,w,4),np.float32)
    im.pixels.foreach_get(values.ravel())
    return values

def clean(light):
    # Use Cycles' bundled Open Image Denoise once at build time, in HDR.
    with tempfile.TemporaryDirectory() as folder:
        sc=bpy.data.scenes.new("Irradiance")
        sc.render.engine="CYCLES"
        sc.cycles.samples=1
        sc.camera=bpy.data.objects.new('Bake',bpy.data.cameras.new('Bake'))
        sc.collection.objects.link(sc.camera)
        sc.render.resolution_x,sc.render.resolution_y=light.size
        sc.render.resolution_percentage=100
        sc.render.image_settings.file_format='OPEN_EXR'
        sc.render.image_settings.color_depth='16'
        sc.render.filepath=os.path.join(folder,'irradiance.exr')
        ng=bpy.data.node_groups.new('Lighting','CompositorNodeTree')
        sc.compositing_node_group=ng
        ng.interface.new_socket(name='Image',in_out='OUTPUT',socket_type='NodeSocketColor')
        dest=ng.nodes.new('NodeGroupOutput')
        src=ng.nodes.new('CompositorNodeImage')
        src.image=light
        denoise=ng.nodes.new('CompositorNodeDenoise')
        denoise.inputs['HDR'].default_value=True
        ng.links.new(src.outputs[0],denoise.inputs[0])
        ng.links.new(denoise.outputs[0],dest.inputs[0])
        bpy.ops.render.render(scene=sc.name,write_still=True)
        shot=bpy.data.images.load(sc.render.filepath)
        values=pixels(shot)
        bpy.data.images.remove(shot)
        bpy.data.objects.remove(sc.camera,do_unlink=True)
        bpy.data.scenes.remove(sc)
        bpy.data.node_groups.remove(ng)
        return values

def bake(objects,quick):
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    rig(scene)
    scene.cycles.device='CPU'
    scene.cycles.samples=6 if quick else 52
    scene.cycles.max_bounces=3
    scene.cycles.diffuse_bounces=2
    scene.cycles.sample_clamp_indirect=4.
    scene.cycles.use_denoising=True
    size=1024 if quick else 2048
    image=bpy.data.images.new('Bounce',width=size,height=size,float_buffer=True,is_data=True)
    mats=[surface(i,image) for i in range(15)]
    bpy.ops.object.select_all(action='DESELECT')
    for obj,kinds in objects:
        if obj.name.endswith('Glass'):
            obj.hide_render=True
            continue
        me=obj.data
        me.materials.clear()
        for mat in mats: me.materials.append(mat)
        values=np.fromiter((kinds[p.vertices[0]] for p in me.polygons),dtype=np.int32)
        me.polygons.foreach_set('material_index',values)
        uv=me.uv_layers['Window']
        me.uv_layers.active=uv
        uv.active_render=True
        # Small fittings share a single UV with no baked area.
        obj.select_set(True)
        bpy.context.view_layer.objects.active=obj
    print('Tracing illumination',flush=True)
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},margin=5,margin_type='EXTEND',
                        target='IMAGE_TEXTURES',use_clear=True,uv_layer='Window')
    data=clean(image)
    print('Light range',np.percentile(data[:,:,:3],[5,25,50,80,90,98,100]),flush=True)
    bpy.data.images.remove(image)
    return data


def texture(name,data,normal=False):
    im=bpy.data.images.new(name,width=data.shape[1],height=data.shape[0],alpha=False)
    im.colorspace_settings.name='Non-Color' if normal else 'sRGB'
    im.pixels.foreach_set(data.astype(np.float32).ravel())
    im.pack()
    return im

def details(n=256):
    # Four repeatable stocks below the stitched leather, loaf, badge and dial.
    base=np.ones((n*2,n*4,4),np.float32)
    bump=base.copy()
    bump[:,:,:2]=.5
    relief_tiles(base,bump,n)
    x,y=np.meshgrid(np.arange(n)/n,np.arange(n)/n)
    rng=np.random.default_rng(88)
    fibre=y+.014*np.sin(7*x+5*y)+.009*np.sin(16*y+5*x)
    grain=np.sin(101*fibre)+.53*np.sin(207*fibre+np.sin(7*x))+.29*np.sin(408*fibre)
    tooth=rng.normal(0,1,x.shape)
    for slot,tone in enumerate((0*x,.052*grain+.009*tooth,.019*tooth,.021*tooth)):
        block=np.s_[:n,slot*n:(slot+1)*n]
        base[block][:,:,:3]=np.clip(.96+tone[:,:,None],0,1)
        bump[block][:,:,:2]=.5-.34*np.stack(np.gradient(tone)[::-1],axis=-1)
    return texture('Joinery',base),texture('Stitching',bump,True)

def bounce(data,charts):
    # Multiply diffuse irradiance by the paint of each chart, in linear space.
    # Reserve a black texel for small fittings and a swatch for each lamp.
    out=np.zeros_like(data)
    out[:,:,3]=1
    scale=data.shape[0]/2048
    for x,y,w,h,obj,i in charts:
        me=obj.data
        color=me.color_attributes['Paint'].data[me.loops[i].vertex_index].color[:3]
        area=np.s_[round(y*scale):round((y+h)*scale),round(x*scale):round((x+w)*scale),:3]
        out[area]=np.minimum(.85,data[area]*(.52 if obj.name=='Plating' else .39))*color
    for i,c in enumerate((ICE,BULB,ORANGE,LED)):
        x,y=round((.59+i*.11)*len(out)),round(.939*len(out))
        out[y-24:y+24,x-24:x+24,:3]=[((c[0]>>k&255)/255)**2.2 for k in (16,8,0)]
    out[:,:,:3] **= 1/2.2
    return texture('Bounce',out)

def materials(objects,data,charts):
    light=bounce(data,charts) if data is not None else None
    pattern,normal=details(256 if light else 96)
    cache={}
    for obj,kinds in objects:
        me=obj.data
        label=('Glazing' if obj.name.endswith('Glass') else 'Hardware' if obj.name.startswith('Hardware')
               else obj.name if obj.name in ('Timber','Bakery','Lights','Plating') else 'Matte')
        idx=np.empty(len(me.loops),np.int32)
        me.loops.foreach_get("vertex_index",idx)
        uv=np.empty((len(idx),2),np.float32)
        me.uv_layers['Window'].data.foreach_get('uv',uv.ravel())
        xyz=np.empty((len(me.vertices),3),np.float32)
        me.vertices.foreach_get('co',xyz.ravel())
        x,y,z=xyz[idx].T
        k=kinds[idx]
        slot=np.select([k==1,(k==4)|(k==10),k==11],[1,2,3],0)
        join=np.column_stack(((slot+.5+.44*np.sin(.61*x+.47*y))/4,.25+.21*np.sin(1.85*z+.63*y)))
        if label=='Hardware':
            join[:,0]=np.select([k==2,k==3,k==5],[.125,.375,.625],.875)
            join[:,1]=.875
        if label=='Plating':
            join[:,0]=x/1.796+.5
            join[:,1]=y/2.126+.68
        for first,tile,coords in reliefs.get(obj.name,()):
            stamp=(idx>=first)&(idx<first+len(coords))
            u,v=np.asarray(coords)[idx[stamp]-first].T
            join[stamp,0]=(tile+.04+.92*u)/4
            join[stamp,1]=.5+(.04+.92*v)/2
        if label=='Lights':
            for i,c in enumerate((ICE,BULB,ORANGE,LED)):
                uv[np.array([parts[obj.name][2][j]==c for j in idx])]=(.59+i*.11,.939)
        for name,coords in (('Joinery',join),('Window',uv)):
            me.uv_layers[name].data.foreach_set('uv',coords.astype(np.float32).ravel())
        me.uv_layers.active_index=0
        me.uv_layers[0].active_render=True
        if label not in cache:
            mat=cache[label]=bpy.data.materials.new(label)
            mat.use_nodes=True
            mat.use_backface_culling=True
            tree=mat.node_tree
            inputs=tree.nodes['Principled BSDF'].inputs
            def connect(image,channel,uv_name):
                node=tree.nodes.new('ShaderNodeTexImage')
                node.image=image
                coord=tree.nodes.new('ShaderNodeUVMap')
                coord.uv_map=uv_name
                tree.links.new(coord.outputs[0],node.inputs[0])
                source=node.outputs[0]
                if channel=='Normal':
                    tangent=tree.nodes.new('ShaderNodeNormalMap')
                    tangent.uv_map=uv_name
                    tree.links.new(source,tangent.inputs['Color'])
                    source=tangent.outputs[0]
                tree.links.new(source,inputs[channel])
            inputs['Base Color'].default_value=(1.,1.,1.,1.)
            inputs['Roughness'].default_value=dict(Timber=.74,Bakery=.97,Glazing=.12,Hardware=.39,Plating=.82).get(label,.86)
            if label=='Glazing':
                inputs['Alpha'].default_value=.23
                mat.surface_render_method='BLENDED'
            elif light is None:
                if label=='Lights':
                    inputs['Emission Color'].default_value=(.1,.67,.56,1.)
                    inputs['Emission Strength'].default_value=.86
            else:
                connect(light,'Emission Color','Window')
                inputs['Emission Strength'].default_value=1.
            if label=='Plating':
                u=np.abs(np.arange(256)/256-.5)
                d=np.minimum(u[:,None],u[None,:])
                panel=np.ones((256,256,4),np.float32)
                stud=np.hypot(u[:,None]-.056,u[None,:]-.051)
                panel[:,:,:3]=(.99-.53*np.exp(-np.square(d*148))-.33*np.exp(-np.square(stud*81)))[:,:,None]
                connect(texture('Deck seams',panel),'Base Color','Joinery')
            elif label not in ('Lights','Hardware','Glazing'):
                connect(pattern,'Base Color','Joinery')
                connect(normal,'Normal','Joinery')
        me.materials.clear()
        me.materials.append(cache[label])
        obj.hide_render=False

def save_assembly(path):
    """Keep the source useful for editing without exporting a camera or
    probe rig into the game. The game mounts its own weapons and screens."""
    sc=bpy.context.scene
    sc.view_settings.view_transform='AgX'
    sc.render.resolution_x=1600
    sc.render.resolution_y=900
    sc.render.image_settings.file_format='PNG'
    sc.render.filepath="//cabin"
    sc.cycles.samples=32
    ob=bpy.data.objects.new('Bridge view',bpy.data.cameras.new('Bridge view'))
    sc.collection.objects.link(ob)
    sc.camera=ob
    ob.data.type='PERSP'
    ob.data.lens=19
    ob.location=(0,-6.34,2.22)
    ob.rotation_euler=(pi*.5+.043,0,0)
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            view=area.spaces.active
            view.region_3d.view_perspective='CAMERA'
            view.overlay.show_overlays=False
            view.shading.color_type='VERTEX'
            view.shading.show_cavity=True
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.wm.save_as_mainfile(filepath=path,compress=True)
