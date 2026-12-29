"""The glazed bow, transverse ribs, planked saloon and the two workbenches."""
from bridge_mesh import *

def stringer(z,lit):
    # Sweep a single open cross section along the two uprights, both
    # shoulders and the keel. No nested rings or closed ends in the wall.
    def rib(u,step):
        r=4.147-step
        side=[(6.273+r,0,z+u)]+[(6.273+r*cos(k*H/6),4+r*sin(k*H/6),z+u) for k in range(7)]
        return side+[(-x,y,w) for x,y,w in reversed(side)]
    for side in S:
        def strip(mat,*profile):
            skin([rib(side*u,h) for u,h in profile],mat,loop=False,flip=side<0)
        strip(NAVY,(.35,-.104),(.35,.178))
        strip(GOLD,(.35,.178),(.289,.23))
        strip(PETROL,(.289,.23),(.179,.263))
        strip(BRASS,(.179,.263),(.146,.36))
    skin([rib(.146,.36),rib(-.146,.36)],NAVY,False)
    if lit: skin([rib(.054,.366),rib(-.054,.366)],BULB,False)

def roof():
    zone("Dome")
    with at(z=-.86):
        r=5.83
        n=48
        u=[i*tau/n for i in range(n)]
        def ring(r,y): return [(sin(t)*r,y,cos(t)*r) for t in u]
        # Fill the ceiling between the cutout and the surrounding coaming.
        skin([ring(r,8.216),[(6.41*sin(t)/max(abs(sin(t)),abs(cos(t))),8.216,
                              6.41*cos(t)/max(abs(sin(t)),abs(cos(t)))) for t in u]],IVORY)
        # Only the lower and inner faces of the skylight reveal are
        # exposed. Connect the steps directly so their lips meet exactly.
        def cove(mat,*path):
            skin([ring(*p) for p in path],mat,flip=True)
        cove(BRONZE,(6.16,8.216),(6.08,8.002))
        cove(IVORY,(6.08,8.002),(6.026,7.717))
        cove(GOLD,(6.026,7.717),(5.92,7.646))
        cove(BULB,(5.92,7.646),(5.833,7.601))
        cove(BRASS,(5.833,7.601),(5.63,7.718))
        cove(NAVY,(5.63,7.718),(5.489,7.688))
        cove(EDGE,(5.489,7.688),(5.377,7.724))
        cove(BRONZE,(5.377,7.724),(5.377,8.243))
        for i in range(32):
            with at(ry=tau*i/32):
                with at(0,7.638,5.986,rx=H): stud(0,0,0,.055,BRONZE,6)
                if i%2: continue
                pipe([(0,7.944,5.422),(0,8.337,5.262),(0,8.903,4.245),
                      (0,9.592,2.338),(0,9.851,.44)],.085,BRONZE,3)
                with at(0,7.604,5.765,rx=H): print_face(0,0,0,.124,.724,GOLD)
        # Only the underside and inner return face the cabin.
        cove(GOLD,(4.456,8.741),(4.358,8.741),(4.358,8.891))
        cove(BRASS,(2.36,9.555),(2.278,9.555),(2.278,9.686))
        disk(0,9.828,0,.478,.204,BRASS,16,caps="back")
    for a,b in ((-14,-7.26),(5.54,15.69)):
        with at(0,8.1775,(a+b)/2,rx=H): print_face(0,0,0,13,b-a,IVORY)
    for j,(a,b) in enumerate(((-13.7,-4.94),(-4.94,4.67),(4.67,9.585),(9.585,15.54))):
        zone("Dome" if j==1 else "ArchFore" if j==0 else "ArchAft")
        for s in S:
            def side(t):
                x=6.273+4.214*cos(t)
                # End every plank at the bow's real radius, *before* the glass.
                z0=a if j>0 else -.28-sqrt(13.18**2-x**2)
                return s*x,4+4.214*sin(t),z0
            roof_edge=[]
            for i in range(11):
                x,y,z0=side(i*H/10)
                roof_edge.append([(x,y,z0),(x,y,b)])
            skin(roof_edge,IVORY,False,flip=s<0)
            for k in range(1,10):
                t=k*H/10
                x,y,z0=side(t)
                skin([[(x-s*.017*cos(t)-s*w*sin(t),y-.017*sin(t)+w*cos(t),z)
                       for z in (z0,b)] for w in (-.013,.013)],BRONZE,False,flip=s<0)
        if j==1: continue
        for k in range(-7,8):
            with at(k*.766,8.153,(a+b)*.5,rx=H): print_face(0,0,0,.027,b-a,BRONZE)
    for i,z in enumerate((-7.29,-4.94,5.54,9.54,15.31)):
        zone("ArchFore" if i<=1 else "ArchAft")
        stringer(z,i==0)
        if i not in (1,4):
            for s in S:
                for y in (.42,1.25,3.59):
                    with at(s*9.937,y,z,ry=-s*H): print_face(0,0,0,.694,.129,BRASS)
                for t in (.338,.826,1.258):
                    with at(s*6.273,4,z,rz=t*s):
                        with at(s*3.741,0,0,ry=-s*H): print_face(0,0,0,.613,.168,GOLD)

def bow():
    zone("Bow")
    # The 116-degree panoramic window sits behind the seats. The brass
    # mullions follow the curved glazing into the overhead sun visor.
    # A shared folded section from lower sill through upper brow.
    def cap(mat,*profile):
        revolve(0,0,-.28,profile[::-1],mat,20,start=pi-1.01,angle=2.02)
    cap(NAVY,(-.041,12.979),(1.149,12.979))
    cap(BRASS,(1.149,12.979),(1.343,12.764),(1.343,13.51))
    cap(BRASS,(6.518,13.42),(6.518,12.833),(6.635,12.833))
    cap(NAVY,(6.635,12.833),(6.635,12.669),(6.935,12.669))
    cap(IVORY,(6.935,12.669),(8.452,12.669))
    cap(GOLD,(7.064,12.682),(7.064,12.448),(7.18,12.448))
    # Clear panoramic windscreen. The diagonal ribs land just outside the
    # sun's path between the entry and the pilot seats.
    for s in S:
        with at(0,0,-.28,ry=s*.51):
            with at(0,4.186,-12.772,rz=-.199*s,rx=.093):
                panel(0,0,0,.804,5.313,.521,HULL,.268,.066,2)
                panel(0,.137,.212,.664,4.929,.256,IVORY,.207,.066,5)
                panel(0,.431,.334,.426,3.71,.107,TOAST,.146,.036,6)
                for j in S:
                    for k in range(3):
                        print_face(0,.398+j*(1.206+.138*k),.401,.265,.076,HULL,.025)
                print_face(0,.427,.419,.211,1.989,DARK,.095)
                print_face(0,.428,.435,.102,1.794,BULB,.05)
        for j in (.731,.953):
            with at(0,0,-.28,ry=s*j):
                panel(0,3.711,-13.057,.234,5.929,.29,NAVY,0)
                print_face(0,3.777,-12.9,.088,5.288,BRASS)
    # Paired rangefinders on a common yoke, looking down on the crew.
    with at(0,5.934,-12.648,rx=.182):
        panel(0,.285,-.181,3.383,.981,.853,NAVY,.432,.061,2)
        panel(0,.264,.231,3.012,.706,.321,IVORY,.316,.083,6)
        for s in S:
            with at(.475*s,-.026,.309):
                with at(rx=H):
                    disk(0,0,0,.453,.387,HULL,16,caps="front")
                    revolve(0,0,0,[(.187,.41),(.251,.407),(.251,.31)],BRASS,16,caps=False)
                    revolve(0,0,0,[(.212,.34),(.337,.261),(.408,.126)],MILK,14,caps="front")
                    revolve(-s*.069,0,.078,[(.319,.167),(.406,.175),(.458,.098)],INK,12,caps="front")
                stud(-s*.062-.041,.008,.46,.046,ICE,8)
            for k in range(3):
                print_face(s*(1.003+.137*k),.279,.4,.063,.198,ENAMEL,.029)
    cap(NAVY,(5.924,13.136),(5.924,12.816),(6.056,12.816),(6.056,13.136))
    cap(GOLD,(5.968,12.813),(6.014,12.813))
    for side in S:
        # Fill the return between the curved windshield and the side rail.
        # The brow comes down to meet the lower window at each end.
        rows=[]
        for k in range(10):
            u=k/9
            a=pi+side*(.574+u*.407)
            top=6.41-2.84*u*u*(3-2*u)
            rows.append([(r*sin(a),h,-.28+r*cos(a)) for r,h in
                        ((13.561,7.591),(13.561,top-.06),(12.914,top-.06),(12.914,7.591))])
        skin(rows,NAVY,loop=False,caps=True,flip=side<0)
        # A rolled lower lip and two inlaid stripes follow the same
        # bends as the brow. Don't run three whole tubes through the wall.
        def trim(mat,*section):
            profile=[]
            for _,_,(x,y,z),_ in rows:
                profile.append([(x*(1-d/12.914),y+h,(z+.28)*(1-d/12.914)-.28)
                                for h,d in section])
            skin(profile,mat,False,flip=side<0)
        trim(GOLD,(-.046,0),(-.025,.064),(.067,.074),(.112,0))
        trim(BRONZE,(.122,.012),(.202,.012))
        trim(BULB,(.39,.011),(.444,.011))
        with at(10.358*side,0,-8.157,ry=-side*1.198):
            panel(0,2.277,0,.654,4.738,.64,NAVY,.033)
            panel(0,2.447,.296,.499,3.52,.176,BRASS,.122,.019)
            print_face(0,2.449,.405,.365,3.26,PETROL,.136)
            for t in (1.055,1.31,3.59,3.89):
                stud(0,t,.436,.057,GOLD)
    # Paired channel lights follow the overhead planking.
    for s in S:
        for a,b in [(-11.814,-7.29),(5.714,15.432)]:
            x=s*4.771
            box(x,8.108,(a+b)/2,.303,.146,b-a,BRONZE)
            with at(x,8.012,(a+b)/2,rx=H): print_face(0,0,0,.14,b-a,BULB)

def sidelights():
    for s in S:
        zone('Side'+str(s))
        with at(s*10.535,0,.27,ry=-s*H):
            for a,b in [(-8.449,-4.97),(4.97,9.123),(9.123,15.51)]:
                u=(a+b)*.5*s
                w=b-a
                print_face(u,.589,.272,w,1.382,NAVY)
                print_face(u,.707,.31,w-.133,.92,OAK)
                for k in range(8):
                    print_face(u+w*(k-3.5)/8,.669,.321,.042,.897,BRASS)
                box(u,1.283,.133,w,.177,.976,WALNUT)
                print_face(u,1.284,.629,w-.066,.056,GOLD)
                box(u,4.211,-.012,w,1.402,.379,IVORY)
                panel(u,3.87,.146,w,.263,.24,NAVY,.022)
                # The sill and the transverse ribs cover three edges.
                # Fold the remaining head trim down over the glazing.
                p=[(-w/2+t,y) for t,y in ((.047,3.181),(.069,3.329),(.135,3.424),(.281,3.471))]
                path=p+[(-x,y) for x,y in reversed(p)]
                def lip(h,z): return [(u+x,y+h,z) for x,y in path]
                skin([lip(0,.037),lip(0,.231),lip(.074,.241)],NAVY,False)
                skin([lip(.074,.241),lip(.106,.218)],GOLD,False)
                for k in S:
                    panel(u+k*.197*w,2.39,.115,.075,2.18,.171,BRONZE,0)
            panel(0,2.455,0,10.08,5.042,.487,NAVY,.053)
            for i in range(-11,12):
                print_face(i*.431,2.461,.322,.428,4.951,OAK if not i%3 else WALNUT)
            for y in (.221,4.34): panel(0,y,.413,10.134,.266,.277,BRASS,.041)
            # A pair of brass caged sconces on the return walls. The air
            # grilles and the conduit sit inside the sill's footprint.
            for end in S:
                with at(3.969*end,0,.351):
                    panel(0,1.05,0,1.052,1.139,.107,BRONZE,.131)
                    panel(0,1.05,.061,.958,1.037,.038,DARK,.078)
                    for i in range(7):
                        with at(y=.719+i*.115,z=.085,rx=.61):
                            print_face(0,0,.043,.851,.085,BRASS)
                    panel(0,2.987,.03,.566,1.541,.182,NAVY,.22,.034,4,back=True)
                    frame(0,2.987,.124,.488,1.451,.21,.043,.04,GOLD)
                    for k in S:
                        stud(0,2.987+k*.597,.135,.044,BRASS)
                        disk(0,2.987+k*.397,.202,.198,.127,BRASS,10,caps="front" if k>0 else "back")
                    disk(0,2.987,.202,.131,.729,BULB,16,caps=False)
                    for i in (-1,0,1):
                        print_face(i*.131,2.987,.222+.159*cos(i*.972),.028,.797,BRONZE)

def boards():
    # The floor uses the same separate irradiance atlas as the bulkheads.
    # No grid of tiny triangles for the sun bands or the seat shadows.
    zone("Plating")
    skin([[(x,.004,z) for x in (-10.76,10.76)] for z in (-13.55,16.05)],FLOOR,False,flip=True)
    for s in S:
        approach=[(1.809,15.1),(1.809,.162),(1.856,-.229),(1.973,-.541),
                  (2.261,-.985),(2.532,-1.267),(2.905,-1.678),(3.089,-2.07),
                  (3.136,-2.427),(3.136,-4.619),(3.036,-4.849),(2.773,-4.991)]
        for w,y,d,mat in ((.227,.013,0,NAVY),(.069,.015,-.053,BRASS)):
            skin([[(s*(x+d+v*w),y,z) for v in (-.5,.5)] for x,z in approach],mat,False,flip=s<0)
        for k in range(7):
            inlay(1.808*s,.0275,k*2.126+.386,.157,.491,IRON,.041)
            inlay(1.808*s,.037,k*2.126+.386,.081,.319,BULB,.034)
        for k in range(3):
            with at(s*2.134,0,-1.958+k*.256,ry=-s*.58):
                inlay(0,.03,0,.663,.159,IVORY if k==1 else GLAZE,.027)
        path=[(4.668,-9.974),(4.668,-5.791),(4.606,-5.03),(4.114,-3.37),(3.995,-2.774),
              (4.047,-2.2),(5.152,1.784),(5.401,3.009),(5.417,4.134),(5.206,5.328),
              (4.347,6.467),(3.094,7.833),(2.687,8.91),(2.675,11.331),(2.63,14.982)]
        for d,w,mat in ((0,.022,GOLD),(.127,.647,BAND),(.207,.054,BRASS),(.649,.021,GOLD)):
            h=.019 if mat==BAND else .021
            skin([[(s*(x+d),h,z),(s*(x+d+w),h,z)] for x,z in path],mat,False,flip=s>0)

def airlock():
    # An oval seal recessed behind the pressure lip, a six-spoke wheel
    # with rotating dogs and an actual inspection glass.
    # The concentric frame is one folded reveal, with no nested backs.
    def rim(w,h,r,y,z):
        return [(u,y+v,z) for u,v in rounded(w,h,r,4)]
    last=rim(4.177,4.858,1.17,2.382,-.094)
    for mat,w,h,r,y,z in (
        (BRONZE,4.177,4.858,1.17,2.382,.138),
        (IVORY,4.005,4.602,1.11,2.393,.247),
        (IVORY,3.877,4.554,1.12,2.365,.247),
        (GOLD,3.699,4.376,1.03,2.365,.277),
        (NAVY,3.574,4.294,.99,2.398,.308),
        (NAVY,3.285,4.041,.853,2.382,.308),
        (BRASS,3.157,3.913,.789,2.382,.328),
        (BRASS,3.009,3.869,.708,2.379,.209)):
        edge=rim(w,h,r,y,z)
        skin([last,edge],mat)
        last=edge
    with at(0,2.379,.237): drilled_panel(3.041,3.891,.719,.271,IVORY,.736,.51)
    frame(0,2.377,.383,2.83,3.654,.618,.055,0,GOLD)
    with at(0,3.115,.431):
        # The bore runs from the glass, through the cut door, to its
        # inner lip. Two almost concentric tubes exposed stripes of paint.
        with at(rx=H):
            revolve(0,0,0,[(.149,.466),(-.374,.466),(-.374,.553)],BRONZE,20,caps=False,exact=True)
            revolve(0,0,0,[(-.073,.646),(.172,.646),(.212,.602),(.212,.503),
                             (.183,.466),(.149,.466)],GOLD,20,caps=False,exact=True)
        stud(0,0,.149,.466,GLASS,20)
        # Inspection port looks down a short, lit passage.
        for r in range(3):
            frame(0,-.494,-1.83-r*1.27,3.228,4.02,.875,.134,0,BRASS,n=3)
            panel(0,1.331,-1.83-r*1.27,1.342,.087,.173,BULB,.027)
        for s in S: box(s*1.667,-.447,-2.97,.138,4.302,5.602,PETROL)
        for v in (-2.54,1.661): box(0,v,-3.228,3.342,.119,5.022,IVORY)
        print_face(0,-.443,-5.50,3.613,4.522,NAVY)
        frame(0,-.388,-5.316,2.595,3.774,.737,.142,0,BRASS,n=3)
        print_face(0,-.356,-5.251,2.278,3.528,ENAMEL,.696,3)
        for j in range(12):
            with at(rz=tau*j/12): stud(0,.573,.229,.036,BRONZE,6)
    with at(0,1.603,.425):
        for j in range(6):
            with at(rz=tau*j/6):
                pipe([(0,.083,.264),(0,.721,.264)],.043,GOLD)
                ell(0,.714,.264,.136,.141,.136,WALNUT,6,3)
        pipe(arc(0,0,.264,.548,0,tau,32)[:-1],.067,WALNUT,8,True)
        for r,d,mat in ((.237,0,BRONZE),(.164,.121,STEEL),(.209,.227,BRASS),
                        (.136,.314,GOLD),(.068,.375,BRONZE)):
            button(0,0,d,r,.162,mat,20,.022)
    for i in S:
        for j in (.906,2.46,3.527):
            panel(i*1.571,j,.435,.411,.165,.15,BRASS,.033)
            disk(i*1.68,j,.474,.114,.289,GOLD,14,.021)
            stud(i*1.431,j,.531,.048,BRONZE,6)
        for j in range(5): stud(i*1.679,j*.585+1.116,.348,.04,EDGE)
    with at(-1.244,1.489,.439):
        panel(0,0,0,.257,.456,.116,NAVY,.061)
        button(0,.082,.071,.072,.052,LED,14)
        button(0,-.081,.071,.072,.052,COPPER,14)
    panel(0,4.628,.361,1.437,.235,.231,GOLD,.104,.032,back=True)
    panel(0,4.63,.477,1.209,.104,.102,BULB,.047)

def cabin():
    bow()
    roof()
    sidelights()
    boards()
    stations()

def armoire():
    # The twin barrels and the bayonet span the full width of the hand-off
    # pad. Keep hard hardware outside the longest issued rifle (2.61 m).
    with at(0,0,1.891):
        slab(0,.892,0,2.949,.072,.942,BRONZE,.164,.024,5)
        slab(0,.934,0,2.902,.06,.891,VELVET,.153,.026,5,back=False)
        for s in S:
            slab(s*1.392,.981,0,.136,.156,.568,SEAM,.06,.034,4,back=False)
            for t in S:
                inlay(s*.703,.972,t*.407,1.16,.014,BONE)
                inlay(s*1.392,1.066,t*.163,.072,.072,GOLD,.036)
        socket("Issue",0,.962,0,rx=-H)
    panel(0,.774,2.387,.996,.113,.029,HULL,.056)
    panel(0,.774,2.41,.826,.054,.025,LED,.026)
    panel(0,2.866,.328,6.706,3.277,.838,IVORY,.49,.106,7)
    panel(0,2.88,.662,6.44,3.064,.41,BRONZE,.447,.047,5)
    frame(0,2.883,.9,6.475,3.081,.451,.091,.201,GOLD,.027,6)
    frame(0,2.881,.922,6.255,2.903,.384,.042,.141,BULB,.011,6)
    # (offset, distance below mount) at the stock and barrel. Measured
    # across each mounted mesh, in the same order as the six primary slots.
    catches = (
        ((-.55,.165),(.61,.077)), ((-.68,.1),(.55,.167)),
        ((-.64,.225),(.65,.225)), ((-.81,.355),(.61,.13)),
        ((-.944,.151),(.74,.048)), ((-.78,.13),(.399,.059)),
    )
    for a in S:
        panel(a*1.505,2.865,.873,2.958,2.729,.111,FELT,.243,.038,6)
        frame(a*1.505,2.865,.95,2.932,2.715,.237,.04,.018,BRASS)
        for j in range(-1,2):
            u=a*1.52
            y=2.862+j*.853
            if j<1: print_face(u,y+.427,.958,2.85,.027,BRASS)
            slot=(1-j)*2+int(a==1)
            for dx,drop in catches[slot]:
                x=u+dx
                bottom=y+.043-drop-.045
                panel(x,bottom+.11,1.013,.158,.208,.174,BRONZE,.047)
                print_face(x,bottom+.11,1.106,.134,.169,SEAM,.041)
                pipe([(x,bottom,1.083),(x,bottom,1.337)],.048,SEAM,4)
                pipe([(x,bottom,1.324),(x,bottom+.093,1.406)],.038,BRASS,4,caps=True)
            socket('Rack'+str(slot),u,y+.043,1.225)
            print_face(u+.93,y-.328,.958,.451,.111,BRASS,.026)
            for i in range(4): print_face(u+.793+.062*i,y-.328,.968,.046,.018,GOLD)
        with at(a*1.523,4.384,.886):
            pipe([(0,0,.031),(0,.116,.361),(0,.116,.511),(0,-.031,.61)],.049,BRASS)
            slab(0,.003,.614,1.872,.121,.307,GOLD,.107,.051)
            with at(0,-.062,.616,rx=H): print_face(0,0,0,1.731,.235,BULB,.085)
    panel(0,2.876,.983,.117,2.883,.174,BRASS,.051,.041,back=True)
    for s in S:
        pipe([(s*3.243,.961,1.341),(s*3.235,1.469,1.32),(s*3.204,1.547,1.258),
             (s*3.196,1.673,.714)],.052,GOLD,10)

def desk(bay):
    """The screen rests on the backboard. Only two drawer blocks run to
    the floor. Fingers can reach the cantilevered controls above the gap."""
    slab(0,.617,.237,6.56,1.229,1.052,HULL,.15,.06,back=False)
    slab(0,1.207,.327,6.701,.182,1.323,IVORY,.133,.038,4)
    for s in S:
        # The lever occupies the inner .6 m of the chart's right-hand cabinet.
        lever = not bay and s > 0
        with at(2.755 if lever else 2.455*s,0,.881,scale=(.676 if lever else 1,1,1)):
            # A stack of open drawer sleeves. Don't close their top and
            # bottom planes where the next piece already covers them.
            for mat,y,h,z,w,d,r in ((RUBBER,.011,.172,0,1.833,2.057,.229),
                                     (BONE,.183,.071,0,1.782,2.027,.196),
                                     (HULL,.254,.855,-.082,1.732,1.816,.163)):
                skin([[(x,t,z-v) for x,v in rounded(w,d,r,2)] for t in (y,y+h)],
                     mat,caps="front" if mat!=HULL else False)
            for k in range(2):
                panel(0,.444+k*.427,.836,1.53,.396,.179,CHERRY if k else WALNUT,.089,.031,4)
                print_face(0,.448+k*.427,.966,.585,.188,SEAM,.087,2)
                pull(0,.454+k*.427,.946,.42,.065)
            slab(0,1.149,0,1.852,.169,2.129,IVORY,.26,.052,5)
            inlay(0,1.238,.011,1.771,2.017,NAVY,.232)
        # A short strut carries each side of the projecting tray.
        with at(s*1.331,0,0):
            slab(0,.096,1.142,.366,.178,.831,RUBBER,.11,.024,back=False)
            pipe([(0,.152,.979),(0,.202,1.37),(0,.684,2.094)],.086,BRONZE,8)
            for y,z in ((.195,1.36),(.654,2.039)):
                with at(0,y,z,ry=-s*H):
                    button(0,0,0,.134,.233,HULL,8)
                    stud(0,0,.135,.081,BRASS,8)
                    stud(0,0,.159,.037,IRON,6)
        box(s*1.342,.691,1.562,.198,.161,1.385,HULL)
    slab(0,.746,1.475,3.136,.174,1.821,IVORY,.221,.064,5)
    slab(0,.832,1.572,3.009,.067,1.583,RUBBER if bay else NAVY,.159,.024,5,back=False)

def navigation():
    # Keep the live course map and leave a little headroom below it.
    with at(.296,2.817,.532,rx=-.215):
        panel(0,.034,0,5.904,3.106,.741,HULL,.538,.143,8,back=True)
        frame(0,.034,.336,5.863,3.069,.502,.181,.197,IVORY,.049,7)
        panel(0,.032,.399,5.532,2.736,.178,NAVY,.318,.061,6)
        frame(0,.032,.479,5.36,2.616,.217,.035,.034,BRASS,.014,5)
        socket('Route',0,.032,.493)
        for i in S:
            with at(i*2.787,.341,.418):
                for j in range(-1,2):
                    panel(0,j*.215,.054,.125,.161,.061,HULL,.026)
                    print_face(0,j*.215,.092,.079,.112,LED if j==1 else IVORY,.039)
        slice_key(0,1.481,.426,.76,.597,.171)
    # Short-throw keys on an inlaid typewriter bed. Their front edges
    # overhang the foot collision by .32 m.
    with at(0,.852,1.958,rx=.098):
        slab(0,.027,0,2.847,.104,.861,PETROL,.193,.034,5,back=False)
        for j in range(3):
            for i in range(9):
                x=(i-4)*.221-.333+(j%2)*.039
                z=(j-1)*.227
                revolve(x,0,z,[(.074,.083),(.189,.094)],IVORY if j or i%4 else BONE,6,caps="front")
        # Thick brass guide, soft ivory centre, not a picture on a key.
        with at(1.016,.084,0,rx=-H):
            slice_key(0,0,0,.659,.584,.113)
    with at(1.809,.821,1.982,scale=(.83,)*3):
        slab(-.197,-.057,0,1.118,.186,.719,IVORY,.169,.048,5)
        slab(0,.046,0,.758,.136,.705,BRONZE,.129,.041,5,back=False)
        slab(0,.123,0,.576,.04,.563,RUBBER,.117,.012,back=False)
        for s in S:
            with at(.206*s,.158,.051,ry=H):
                button(0,0,0,.174,.123,GOLD,16,.024)
                button(0,0,s*.073,.086,.051,HULL,12,.014)
        with at(0,.16,.04,rx=.796,scale=(1,.81,1)):
            disk(0,.189,0,.052,.395,BRASS,14,caps=False)
            revolve(0,0,0,[(.287,.079),(.332,.128),(.448,.134),(.513,.119),(.571,.065)],RED,18)
    with at(-2.587,1.26,1.364):
        revolve(0,0,0,[(0,.466),(.091,.479),(.177,.312),(.241,.152),(.314,.141)],BRASS,14,caps="front")
        disk(0,.183,0,.319,.034,ICE,24)
        with at(0,1.073,0,rz=.286):
            socket("Orrery")
            dial(0,0,0,.758,.062,.077,BRASS,48,.015)
            band(0,0,0,.759,.082,.094,GOLD,56,.014)
            for s in S:
                disk(0,.748*s,0,.073,.172,GOLD,14)
                button(s*.732,0,.03,.094,.095,BRONZE,16,.018)
                button(s*.732,0,.08,.061,.029,EDGE,14)

def stations():
    for s in S:
        zone('Arms' if s<0 else 'Navigation')
        with at(s*7.984,0,-.229,ry=-s*1.044):
            # Timber walls and a reading light extending over the bench.
            box(0,2.453,-.492,7.186,4.964,.616,NAVY)
            for j in range(-8,9):
                print_face(j*.408,2.592,-.019,.401,5.23,[WALNUT,CHERRY,OAK][j%3])
            for t in S:
                panel(t*3.536,2.298,.15,.351,4.596,.619,IVORY,.134,.066,5,back=True)
                panel(t*3.535,2.556,.419,.183,4.062,.137,GOLD,.059,.032)
                hanging(t*2.606,4.698,.723,.822,34+s+t)
            slab(0,4.632,.323,7.456,.293,1.657,NAVY,.328,.092,5)
            slab(0,4.649,.351,7.454,.094,1.658,GOLD,.339,.026,5)
            slab(0,4.475,.54,6.756,.066,1.064,BULB,.21,.018)
            desk(s<0)
            if s<0: armoire()
            else: navigation()
