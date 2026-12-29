"""Profile modelling for the pressurised cabin. Coordinates are in game metres.
+Y is up, +Z points aft. One Blender mesh per visible section, not per screw.
The paint channel is unlit albedo. The GLB uses the same finish palette as the other props.
"""
import bpy
import numpy as np
from math import sin, cos, sqrt, pi, tau, atan2, radians, ceil, exp
from contextlib import contextmanager
from mathutils import Matrix, Vector
from random import Random

H = pi / 2
S = (-1, 1)
# Swatches from the two design sheets, grouped by finish. Material ID is
# separate from albedo (varnished wood, for instance, has several stains).
def paint(rgb, kind=0):
    return (int(rgb, 16), kind)

IVORY = paint("f2e0c6")
BONE = paint("f9d6ae")
MILK = paint("ffefd9")
MINT = paint("98c5b1")
NAVY = paint("1c3541")
PETROL = paint("0d4845")
ENAMEL = paint("146260",14)
DARK = paint("172030")
INK = paint("150f18")
WALNUT = paint("844020",1)
CHERRY = paint("b4622b",1)
MAPLE = paint("bf7e50",1)
OAK = paint("774022",1)
BIRCH = paint("d99b63",1)
GOLD = paint("e6af5d",2)
BRASS = paint("bd7735",2)
EDGE = paint("fedc84",2)
COPPER = paint("b4622b",3)
BRONZE = paint("81542e",3)
HIDE = paint("a94321",4)
TAN = paint("d56326",4)
APRICOT = paint("ef8034",4)
GLAZE = paint("fbb653",4)
HULL = paint("243e50")
RUBBER = paint("28313e",10)
PINK = paint("ff7368")
RED = paint("c23b26")
TOAST = paint("ffb743",11)
SEAM = paint("62301e",4)
CREAM = paint("f4ce99",11)
BERRY = paint("922f29",11)
STEEL = paint("98aaae",5)
IRON = paint("32434b",5)
ICE = paint("defafe",6)
BULB = paint("ffedb7",6)
ORANGE = paint("ff993d",6)
LED = paint("58f0da",6)
GLASS = paint("afede9",7)
STONE = paint("ffefd9",8)
LEAVES = [paint(s,9) for s in ("386036","718533","8f9708","35604c","899c21","57914e")]
VELVET = paint("395760",10)
FELT = paint("d8a572",10)
TREAD = paint("352c2e",10)
FLOUR = paint("e3965b",11)
CRUST = paint("b4622b",11)
FLOOR = paint("b1b0a7",12)
BAND = paint("365965",12)
SCREEN = paint("103a41",13)

parts, sockets, light_patches, reliefs = {}, [], {}, {}
QUILT, LOAF, BADGE, CLOCK = range(4)
transform = Matrix.Identity(4)
name = 'Hull'
def zone(s):
    global name
    name = {"ArchFore":"Dome","ArchAft":"Dome","Side1":"Navigation","Side-1":"Arms"}.get(s,s)

@contextmanager
def at(x=0, y=0, z=0, ry=0, rx=0, rz=0, scale=None):
    global transform
    base = transform
    transform = base @ Matrix.Translation((x,y,z))
    for t,axis in ((ry,'Y'),(rx,'X'),(rz,'Z')):
        if t: transform @= Matrix.Rotation(t,4,axis)
    if scale: transform @= Matrix.Diagonal((*scale,1))
    try: yield
    finally: transform = base

def socket(key,x=0,y=0,z=0,ry=0,rx=0,rz=0):
    with at(x,y,z,ry,rx,rz):
        sockets.append((key,transform.copy()))

def add(pts, polys, mat, *, relief=None):
    # Split by physical finish at authoring time. Small hardware shares the
    # field equipment palette, leaving wood, textiles and food off that pass.
    kind = mat[1]
    if kind in (2,3,5,14):
        key = 'HardwareAft' if name in ('Patisserie','Scullery','Library','Companionway') else 'HardwareFore'
    elif kind == 7: key = name+'Glass'
    elif kind == 6: key = 'Lights'
    elif kind == 1: key = 'Timber'
    elif kind == 11: key = 'Bakery'
    else: key = name
    vs, fs, cs = parts.setdefault(key, ([],[],[]))
    offset = len(vs)
    if relief:
        tile,uv=relief
        reliefs.setdefault(key,[]).append((offset,tile,uv))
    for v in pts:
        x,y,z = transform @ Vector(v)
        vs.append((x,-z,y))
    for f in polys:
        fs.append(tuple(offset+i for i in f))
    cs.extend([mat]*len(pts))

def skin(rows,mat,loop=True,caps=False,flip=False,close=False,relief=None):
    # The profile progresses along V. Tangent U cross V faces outward.
    n,m=len(rows[0]),len(rows)
    pts=[p for row in rows for p in row]
    faces=[]
    for j in range(m if close else m-1):
        a,b=j*n,((j+1)%m)*n
        for i in range(n if loop else n-1):
            u=(i+1)%n
            faces.append((a+i,a+u,b+u,b+i))
    if caps:
        if caps!='front': faces.append(tuple(reversed(range(n))))
        if caps!='back': faces.append(tuple(range(n*(m-1),n*m)))
    if flip: faces=[f[::-1] for f in faces]
    add(pts,faces,mat,relief=relief)

def rounded(w,h,r,n=3):
    if r<=0 or n<1: return [(x*w/2,y*h/2) for x,y in [(1,1),(-1,1),(-1,-1),(1,-1)]]
    r=min(r,w*.498,h*.498)
    return [(x*(w*.5-r)+r*cos((i+k/n)*H), y*(h*.5-r)+r*sin((i+k/n)*H))
        for i,(x,y) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))) for k in range(n+1)]

def arc_steps(r,limit,angle=tau):
    # Keep the outer arc smooth at seating distance. Small fittings share
    # the same six/eight sided profile all the way to the end of the shaft.
    r*=max(transform.col[i].to_3d().length for i in range(3))
    full=max(6,2*round((10 if r>2 else 11.8)*sqrt(r)))
    return min(limit,max(1,round(full*abs(angle)/tau)))

def corners(r,n):
    return 0 if r<.048 else min(n,max(1,round(4.6*sqrt(r))))

def print_face(x,y,z,w,h,mat,r=0,n=2):
    pts=[(x+u,y+v,z) for u,v in rounded(w,h,r,corners(r,n))]
    add(pts,[tuple(range(len(pts)))],mat)

def inlay(x,y,z,w,d,mat,r=0,n=2):
    with at(x,y,z,rx=-H): print_face(0,0,0,w,d,mat,r,n)

def panel(x,y,z,w,h,d,mat,r=.04,b=.015,n=2,*,back=False):
    """Front (+Z) panel. Only free-standing pieces need a finished back."""
    # Preserve the ends of pill-shaped controls, even on small keycaps.
    tip=2 if r>.4*min(w,h) and r>=.07 else int(r>.39*min(w,h) and r>=.03)
    n=min(n,max(tip,corners(r,n)))
    b=min(b,.46*d,.8*r,.245*min(w,h))
    if not n or b<.041: b=0
    path=[(-d/2,0),(d/2,0)]
    if b:
        path[-1:]=[(d/2-b,0),(d/2,b)]
        if back and b>=.07: path[:1]=[(-d/2,b),(-d/2+b,0)]
    skin([[(x+u,y+v,z+t) for u,v in rounded(w-2*e,h-2*e,r-e,n)] for t,e in path],
         mat,caps=True if back else 'front')

def slab(x,y,z,w,h,d,mat,r=.04,b=.015,n=2,*,back=True):
    with at(x,y,z,rx=-H): panel(0,0,0,w,d,h,mat,r,b,n,back=back)

def box(x,y,z,w,h,d,mat):
    panel(x,y,z,w,h,d,mat,0,0,0,back=True)

def frame(x,y,z,w,h,r,l,d,mat,b=0,n=4):
    n=corners(r,n)
    b=min(b,l*.485,d*.475)
    profile=[(-d*.5,0),(d*.5,0),(d*.5,l),(-d*.5,l)]
    if b>=.065: profile[1:3]=[(d*.5-b,0),(d*.5,b),(d*.5,l-b),(d*.5-b,l)]
    elif d<=.046: profile=profile[1:3]
    skin([[(x+u,y+v,z+t) for u,v in rounded(w-2*e,h-2*e,max(.001,r-e),n)]
        for t,e in profile],mat)

def revolve(x,y,z,rings,mat,n=24,close=False,caps=True,start=0,angle=tau,*,exact=False):
    # A multi-material lathe needs identical samples at every shared lip.
    if not exact: n=arc_steps(max(r for h,r in rings),n,angle)
    angles=[start+i*angle/n for i in range(n if angle==tau else n+1)]
    rows=[[(x+r*sin(t),y+h,z+r*cos(t)) for t in angles] for h,r in rings]
    skin(rows,mat,caps=caps if not close and angle==tau else False,close=close,loop=angle==tau)

def drilled_panel(w,h,r,d,mat,pivot,radius):
    # The brass frame hides the perimeter, the porthole liner fills the
    # bore and the corridor sees only the liner. Only the front is exposed.
    path=rounded(w,h,r,4)
    outer=[]
    for i,(x,y) in enumerate(path):
        xx,yy=path[(i+1)%len(path)]
        steps=5 if i%5==4 else 1
        outer.extend((x+(xx-x)*t/steps,y+(yy-y)*t/steps,d*.5) for t in range(steps))
    first=len(parts.get(name,([],[]))[1])
    light_patches.setdefault(name,[]).append((first,first+len(outer)))
    bore=[(radius*cos(t),pivot+radius*sin(t),d*.5)
          for t in (atan2(y-pivot,x) for x,y,_ in outer)]
    skin([outer,bore],mat)

def disk(x,y,z,r,h,mat,n=18,b=0,*,caps=True):
    b=min(b,r*.49,h*.49)
    profile=[(-h/2,r),(h/2,r)]
    if b>=.038:
        profile[-1:]=[(h/2-b,r),(h/2,r-b)]
        if caps is True and b>=.056: profile[:1]=[(-h/2,r-b),(-h/2+b,r)]
    revolve(x,y,z,profile,mat,n,caps=caps)

def stud(x,y,z,r,mat,n=8):
    pts=[(x+r*cos(i*tau/n),y+r*sin(i*tau/n),z) for i in range(n)]
    add(pts,[tuple(range(n))],mat)

def button(x,y,z,r,d,mat,n=18,b=0):
    with at(x,y,z,rx=H): disk(0,0,0,r,d,mat,n,b,caps='front')

def band(x,y,z,r,t,h,mat,n=32,b=0,start=0,angle=tau,*,mounted=False):
    b=min(b,h*.49,t*.49)
    profile=[(-h/2,r),(h/2,r),(h/2,r-t),(-h/2,r-t)]
    if b>=.043: profile[1:3]=[(h/2-b,r),(h/2,r-b),(h/2,r-t+b),(h/2-b,r-t)]
    revolve(x,y,z,profile,mat,n,not mounted,False,start,angle)

def dial(x,y,z,r,t,h,mat,n=32,b=0):
    with at(x,y,z,rx=H): band(0,0,0,r,t,h,mat,n,b,mounted=True)

def ell(x,y,z,w,h,d,mat,n=12,m=7):
    # Triangular fans end on a single vertex at each pole.
    n=arc_steps(max(w,d)*.5,n)
    m=max(3,min(m,arc_steps(max(w,d,h)*.5,m,pi)))
    pts=[(x,y-h*.5,z)]
    faces=[]
    for j in range(1,m):
        t=(j/m-.5)*pi
        pts.extend((x+w*.5*cos(t)*sin(i*tau/n),y+h*.5*sin(t),z+d*.5*cos(t)*cos(i*tau/n)) for i in range(n))
        for i in range(n):
            a=1+(j-1)*n+i
            b=1+(j-1)*n+(i+1)%n
            faces.append((a,0,b) if j==1 else (a-n,b-n,b,a))
            if j==m-1: faces.append((a,b,1+(m-1)*n))
    pts.append((x,y+h*.5,z))
    add(pts,faces,mat)

def pipe(pts,r,mat,n=8,closed=False,*,caps=False):
    # A swept circular trim, with rotation-minimising frames along the path.
    radius=r if isinstance(r,(float,int)) else max(r)
    n=min(n,max(3 if radius<.026 else 4,round(19*sqrt(radius))))
    vs=list(map(Vector,pts)); rows=[]; axis=None
    for i,v in enumerate(vs):
        a=vs[i-1] if closed or i else v
        b=vs[(i+1)%len(vs)] if closed or i+1<len(vs) else v
        k=((v-a).normalized()+(b-v).normalized()).normalized()
        if axis is None: axis=k.orthogonal()
        u=k.cross(axis).normalized()
        axis=u.cross(k).normalized()
        rows.append([v+(axis*cos(tau*j/n)+u*sin(tau*j/n))*(r if isinstance(r,(float,int)) else r[i]) for j in range(n)])
    skin(rows,mat,caps=caps and not closed,close=closed)

def arc(x,y,z,r,a,b,n=16):
    n=min(n,max(6,arc_steps(r,n,b-a)))
    return [(x+r*cos(t), y+r*sin(t),z) for t in (a+(b-a)*i/n for i in range(n+1))]

def pull(x,y,z,w,h,mat=GOLD):
    for side in S:
        stud(x+side*w*.5,y,z+.045,h,BRONZE,6)
    pipe([(x-w*.5,y,z+.035),(x-w*.47,y,z+.132),(x+w*.47,y,z+.132),(x+w*.5,y,z+.035)],h*.59,mat,5)

def cabinet(x,y,z,w,h,mat,knob=0):
    panel(x,y,z,w,h,.105,mat,0)
    frame(x,y,z+.052,w-.097,h-.09,.046,.014,.022,BRASS,0,2)
    if not knob: pull(x,y,z+.047,min(w*.334,.49),min(.046,h*.16))
    else:
        stud(x+knob*w*.32,y,z+.057,.071,BRONZE,8)
        button(x+knob*w*.32,y,z+.117,.058,.126,GOLD,12,.018)

def gauge(x,y,z,r,needle=0):
    with at(x,y,z,scale=(r,r,r)):
        with at(rx=H):
            n=12 if r>.25 else 10
            revolve(0,0,0,[(-.12,1),(.14,1)],BRONZE,n,caps=False,exact=True)
            revolve(0,0,0,[(.14,1),(.226,.81)],GOLD,n,caps=False,exact=True)
        with at(rz=H): stud(0,0,.225,.822,IVORY,n)
        for i in range(-6,7):
            with at(rz=i*.349):
                print_face(0,.649,.23,.055,.252 if i%2==0 else .151,INK)
        with at(rz=needle):
            print_face(0,.192,.242,.08,.929,HIDE)
        stud(0,0,.257,.141,IRON)

def brioche(w,h,d,crust):
    # One shallow dome. Creases come from the shared relief, leaving
    # only the perimeter and the actual rise of the bread in the mesh.
    n=16 if w>.7 else 12
    pts=[(0,0,d)]
    faces=[]
    for j,a in enumerate((.49,.96,H)):
        for i in range(n):
            t=tau*i/n
            pts.append((w*.5*sin(a)*cos(t),h*.5*sin(a)*sin(t),d*cos(a)))
            k,l=j*n+1+i,j*n+1+(i+1)%n
            faces.append((0,k,l) if not j else (k-n,k,l,l-n))
    add(pts,faces,crust,relief=(LOAF,[(x/w+.5,y/h+.5) for x,y,z in pts]))

def slice_key(x,y,z,w,h,d):
    """A raised bread-shaped badge. A single inset carries all three cuts."""
    with at(x,y,z,scale=(w,h,d)):
        p=[(.402,.091)]
        p.extend((.5*cos(i*pi/6),.184+.316*sin(i*pi/6)) for i in range(7))
        p.extend([(-.402,.091),(-.38,-.429),(-.31,-.5),(.31,-.5),(.38,-.429)])
        skin([[(u,v,z) for u,v in p] for z in (0,1)],CRUST)
        top=[(u,v,1) for u,v in p]
        add(top,[tuple(range(len(top)))],TOAST,relief=(BADGE,[(u+.5,v+.5) for u,v in p]))

def petal(path,width,mat):
    # The midrib is the diagonal. Preserve both shoulders and a tapered tip.
    a,(x,y,z),(u,v,t),b=path
    w,d=width
    add([a,(x-w,y,z),(x+w,y,z),(u-d,v,t),(u+d,v,t),b],
        [(0,1,3,5),(5,4,2,0)],mat)

def hanging(x,y,z,size,seed):
    rng=Random(seed)
    with at(x,y,z,scale=(size,)*3):
        revolve(0,0,0,[(0,.317),(.067,.356)],IVORY,14,caps="back")
        revolve(0,0,0,[(.067,.356),(.129,.373)],GOLD,14,caps=False)
        revolve(0,0,0,[(.129,.373),(.44,.459)],IVORY,14,caps=False)
        revolve(0,0,0,[(.44,.459),(.51,.464),(.512,.38)],BRASS,14,caps=False)
        with at(y=.49,rx=-H): stud(0,0,0,.387,SEAM,14)
        for i in range(8):
            with at(ry=i*2.4):
                length=rng.uniform(.35,1.27)
                path=[(0,.49,.13),(0,.713,.334),(0,.755,.513),(.04,.63,.626),(.08,.44,.713)]
                for j in range(1,int(length*5)+1):
                    path.append((.09*sin(j*1.8),.44-.19*j,.696+.05*cos(j*1.7)))
                # Open the stem to the outer face too. The leaves can be
                # seen from underneath and through the gaps beside a pot.
                pipe([path[0],path[2],*path[4::2]],.012,LEAVES[2],3)
                for j,(u,v,w) in enumerate(path[1:]):
                    d=1 if j%2 else -1
                    with at(u,v,w,ry=rng.uniform(-.5,.5),rx=-.93 if j<2 else .23,rz=d*rng.uniform(.29,1.1)):
                        petal([(0,.068,.041),(0,-.043,.108),(0,-.174,.112),(0,-.312,.088)],
                              (.138,.111),rng.choice(LEAVES))

def mesh_objects():
    objects=[]
    for key,(vs,fs,cs) in parts.items():
        me=bpy.data.meshes.new(key)
        me.from_pydata(vs,[],fs,shade_flat=False)
        me.update()
        obj=bpy.data.objects.new(key,me)
        bpy.context.scene.collection.objects.link(obj)
        me.shade_smooth()
        for first,stop in light_patches.get(key,()):
            for face in me.polygons[first:stop]: face.use_smooth=False
        me.set_sharp_from_angle(angle=radians(66))
        # Keep broad panels flat. A rail's narrow bevel should affect the
        # highlight at the lip, never the shading across the entire drawer.
        bpy.context.view_layer.objects.active=obj
        norm=obj.modifiers.new("Polished edges","WEIGHTED_NORMAL")
        norm.keep_sharp=True
        norm.mode='FACE_AREA_WITH_ANGLE'
        norm.weight=39
        bpy.ops.object.modifier_apply(modifier=norm.name)
        col=np.array([c[0] for c in cs],np.uint32)
        rgb=((col[:,None]>>np.array([16,8,0]))&255).astype(np.float32)/255
        # Store the actual unlit paint in COLOR_0, distinct from irradiance.
        color=me.color_attributes.new(name="Paint",type='BYTE_COLOR',domain='POINT')
        color.data.foreach_set('color_srgb',np.column_stack((rgb,np.ones(len(vs),np.float32))).ravel())
        kind=np.array([c[1] for c in cs],np.float32)
        objects.append((obj,kind))
    axis=Matrix.Rotation(H,4,'X')
    for key,m in sockets:
        o=bpy.data.objects.new(key,None)
        bpy.context.scene.collection.objects.link(o)
        o.matrix_world=axis @ m @ axis.inverted()
    return objects
