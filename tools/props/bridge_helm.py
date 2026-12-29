"""Pressed hull, seat upholstery, the wraparound helm and launch iris."""
from bridge_mesh import *

def cushion(w,h,d,mat,curve=.19,tufts=0):
    # Keep the welt and the cushion silhouette. A shared height field
    # carries the stitching across the front, including the seam valleys.
    profile=rounded(w,h,min(w,h)*.225,3 if tufts else 2)
    def point(x,y,z): return (x,y,z-curve*(2*x/w)**2)
    def edge(t,f): return [point(x*f,y*f,t*d) for x,y in profile]
    skin([edge(-.5,.928),edge(.09,1.),edge(.407,.958)],mat)
    skin([edge(.407,.958),edge(.456,.923)],CREAM)
    if not tufts:
        skin([edge(.456,.923),edge(.49,.794)],mat,caps="front")
        return
    pts=edge(.456,.923)+edge(.55,.71)
    n=len(profile)
    faces=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    faces.append(tuple(range(n,n*2)))
    add(pts,faces,mat,relief=(QUILT,[(x/(.923*w)+.5,y/(.923*h)+.5) for x,y,z in pts]))

def chair(side):
    # A deep upholstered pilot seat, not a tall dining chair. The bridge
    # looks at the solid aft side, so the shell and vents work in silhouette.
    mount = at(side*3.53,0,-7.62,1.202 if side<0 else pi+1.032) if side else at()
    with mount:
        if not side:
            # The launch version trades the deck turntable for two bell nozzles.
            slab(0,.246,0,1.39,.2,.96,IRON,.202,.042,4)
            for a in S:
                with at(a*.49,0,-.095):
                    revolve(0,0,0,[(.08,.23),(.183,.281),(.24,.281)],BRASS,12)
                    revolve(0,0,0,[(.022,.158),(.053,.222),(.09,.222)],STEEL,12)
                    revolve(0,0,0,[(-.255,.248),(-.21,.24),(-.084,.174),(.046,.157)],HULL,12,caps=False)
                    revolve(0,0,0,[(-.288,.23),(-.26,.263),(-.198,.254)],GOLD,12,caps=False)
                    revolve(0,0,0,[(-.131,.12),(-.288,.23)],INK,12,caps=False)
                    disk(0,-.149,0,.134,.017,LED,12)
                    socket('Jet'+str(a),0,-.288,0)
        else:
            revolve(0,0,0,[(.012,.692),(.082,.689)],NAVY,16,caps=False)
            revolve(0,0,0,[(.082,.689),(.171,.633)],IVORY,16,caps=False)
            revolve(0,0,0,[(.171,.633),(.239,.333),(.306,.333)],IRON,16,caps=False)
            revolve(0,0,0,[(.306,.333),(.342,.427)],BRASS,16,caps=False)
        slab(0,.448,-.047,1.548,.231,1.307,HULL,.274,.069,6)
        slab(0,.525,.128,1.394,.127,1.142,NAVY,.218,.025,3,back=False)
        with at(0,.66,.105,rx=-H):
            cushion(1.278,1.167,.309,APRICOT,.023)
        # The scored foam overlaps the upper rim of the recliner.
        with at(0,1.295,-.473,rx=-.198):
            # Sweep the rolled back, piping and bun surround in section.
            # Only the first and last profiles need end caps.
            def shell(y,z,w,h,r): return [(u,v+y,z) for u,v in rounded(w,h,r,3)]
            rear=shell(0,-.332,1.368,1.435,.354)
            edge=shell(0,.03,1.572,1.623,.444)
            roll=shell(.046,.169,1.456,1.52,.546)
            skin([rear,shell(0,-.217,1.572,1.623,.444),edge],HULL,caps="back")
            skin([edge,roll],IVORY)
            skin([roll,shell(.116,.268,1.325,1.459,.65)],TAN,caps="front")
            with at(0,.126,.267): brioche(1.312,1.432,.235,APRICOT)
            with at(0,0,-.337,ry=pi):
                panel(0,-.431,.038,1.289,.699,.125,NAVY,.181,.05,6)
                for j in (-1,0,1):
                    with at(j*.207,-.556,.098,rz=-.219):
                        print_face(0,0,.012,.156,.272,RUBBER,.066)
                        print_face(0,0,.014,.076,.189,LED)
                panel(0,.175,-.019,1.325,.984,.152,NAVY,.256,.053,6)
                print_face(0,.175,.069,1.268,.932,HULL,.221)
                slice_key(0,.206,.075,.614,.499,.112)
                for a in S:
                    for b in S: stud(a*.518,.169+b*.319,.087,.037,IRON,6)
        # Molded cheeks rise from each armrest to meet the rear shell.
        profile=[(-.493,.417),(.424,.417),(.527,.447),(.601,.583),(.642,.852),
                 (.527,.926),(.217,.97),(-.124,1.097),(-.206,1.293),
                 (-.387,1.781),(-.482,1.898),(-.578,1.923),(-.729,1.898),
                 (-.861,1.718),(-.686,.642)]
        for a in S:
            with at(a*.699,0,0,ry=-H):
                skin([[(u*f,1+(v-1)*f,d*a) for u,v in profile]
                    for d,f in ((-.12,.937),(-.068,1),(.115,1))],NAVY,caps=True,flip=a<0)
                pipe([(u,v,0) for u,v in profile[6:14]],.091,IVORY,5)
            with at(a*.786,.816,-.199,ry=a*H):
                with at(rx=H):
                    revolve(0,0,0,[(-.041,.361),(.078,.361),(.078,.306)],HULL,12,caps=False)
                    revolve(0,0,0,[(.078,.306),(.14,.306),(.14,.238)],BRASS,12,caps=False)
                    revolve(0,0,0,[(.14,.238),(.186,.238)],WALNUT,12,caps="front",exact=True)
                slice_key(0,.009,.183,.398,.357,.071)
            with at(.689*a,.981,.349):
                slab(0,-.016,0,.394,.132,.723,IVORY,.106,.04,5)
                inlay(0,.053,.017,.307,.536,NAVY,.094)
                if a==1:
                    for u in S:
                        for v in S: slab(.063*u,.068,.026+.094*v,.094,.039,.136,LED if u==v else MINT,.029,back=False)
                else:
                    disk(0,.079,.042,.114,.074,BRASS,20,.011,caps="front")
                    with at(0,.104,.037,rx=-.205):
                        revolve(0,0,0,[(0,.095),(.054,.061),(.074,.077),(.122,.03)],RUBBER,8,caps=False)
                        disk(0,.129,0,.034,.169,BRASS,8,caps=False)
                        ell(0,.237,0,.211,.218,.209,RED,20,12)
        # Pedal frame is carried by the turntable. The two pedals have a
        # hinge pin, shorter heel stop, and a strip of tread across each toe.
        slab(0,.088,.971,1.089,.143,.532,HULL,.146,.039,4)
        slab(0,.151,1.181,.986,.113,.132,BONE,.046,.021,3,back=False)
        for a in S:
            with at(.233*a,0,0):
                pipe([(0,.183,.474),(0,.106,.693),(0,.106,.994)],.059,BRONZE)
                with at(0,.232,.849,ry=H): button(0,0,0,.091,.321,BRASS,14,.013)
                with at(0,.306,.96,rx=-.843):
                    panel(0,0,0,.353,.472,.134,BONE,.071,.035,4,back=True)
                    print_face(0,0,.069,.308,.396,RUBBER,.052)
                    for j in range(-2,3): print_face(0,.066*j,.075,.231,.024,IRON)

def helm():
    for side in S:
        zone('FlightSeat'+str(side))
        chair(side)
    # A single curved fascia instead of eleven overlapping rectangular
    # desk tops. The two wells under the controls carry the signal looms.
    zone("Helm")
    for mat,path in (
        (HULL,[(2.353,12.891),(2.353,11.732),(.993,11.732)]),
        (NAVY,[(.993,11.732),(.993,10.775),(.942,10.775)]),
        (IVORY,[(.942,10.775),(.942,10.693),(.826,10.693)]),
        (BRASS,[(.826,10.693),(.826,10.665),(.780,10.665),(.780,10.81)]),
        (HULL,[(.780,10.81),(.687,10.81),(.687,11.787)]),
        (NAVY,[(.687,11.787),(.003,11.787)])):
        revolve(0,0,-.28,path,mat,28,caps=False,start=pi-.942,angle=1.884)
    for j in range(-5,6):
        a=j*.169
        with at(-11.705*sin(a),0,-11.705*cos(a)-.28,ry=a):
            if abs(j) in (0,3,5):
                panel(0,.368,.37,1.692,.734,1.113,HULL,.091,.031)
                panel(0,.386,.945,1.532,.574,.072,PETROL,.099,.017)
                for k in range(-2,3): print_face(0,.391+k*.085,.984,1.164,.042,RUBBER)
                for s in S: print_face(s*.621,.39,.988,.041,.438,BRONZE)
            else:
                for s in S:
                    with at(.801*s,.387,.49,rx=.412):
                        panel(0,0,0,.134,.876,.481,IRON,.031,back=True)
                        print_face(0,0,.245,.124,.721,BONE)
                for k in (-1,0,1):
                    pipe([(-.663,.73,.22+.091*k),(-.51,.397,.24+.079*k),
                          (-.189,.171+.074*k,.17),(.163,.216+.067*k,.095),
                          (.434,.379,.044),(.591,.721,.06)],.032,(WALNUT,RUBBER,PETROL)[k+1],3)
                slab(0,.042,.353,1.729,.086,1.183,RUBBER,.073,.014,back=False)
            with at(0,1.607,-.111,rx=-.224):
                ht=1.316 if j else 1.618
                panel(0,0,0,1.976,ht,.439,HULL,.208,.039,5,back=False)
                frame(0,.021,.224,1.948,ht-.038,.162,.071,0,IVORY if abs(j) in (0,3) else IRON)
                if j==5:
                    # A dry-wipe flight sketch, clipped to the end of the pod.
                    panel(0,0,.256,1.767,1.058,.097,WALNUT,.059,.019)
                    socket('Slate',0,0,.31)
                    for s in S:
                        with at(s*.726,.43,.314,rz=-s*.454): panel(0,0,0,.117,.251,.029,BONE,.011)
                    slab(0,-.491,.364,1.551,.084,.24,CHERRY,.039,.013)
                    for u,m in [(-.253,MILK),(.043,MINT)]:
                        pipe([(u,-.415,.417),(u+.256,-.415,.414)],.032,m,caps=True)
                elif not j%3 or j%2==0:
                    w=1.67 if not j else 1.419
                    frame(0,0,.245,w+.112,w*.5+.099,.091,.064,.091,IRON,.017)
                    socket('Scope'+str(j+5),0,0,.282)
                    for k in (-1,0,1):
                        print_face(k*.207,-.503 if j else -.606,.226,.162,.056,LED if k==0 else MINT,.025)
                else:
                    gauge(-.361,.051,.234,.369,.941*j)
                    gauge(.304,.108,.239,.209,-.536*j)
                    for k in (-1,0,1):
                        button(.309+.178*k,-.265,.247,.067,.083,BULB if k==0 else TAN,12)
            # Group the coarse controls under the two pilots. The centre
            # bay gets a broad row of keys and a guarded push button.
            if abs(j) in (0,2,4):
                with at(0,.994,.579,rx=.10):
                    slab(0,0,0,1.738,.087,.65,INK,.063,.016,3,back=False)
                    for i in range(5):
                        for k in S:
                            # Sloped keycaps are open at the socket.
                            with at(-.674+.187*i,.04,.118*k,rx=-H):
                                skin([[(u,v,h) for u,v in rounded(w,w+.019,0)]
                                      for w,h in ((.161,0),(.134,.085))],
                                     IVORY if i else (MINT if k<0 else ORANGE),caps="front")
                    if not j:
                        disk(.522,.082,0,.229,.137,BRONZE,20,.017)
                        disk(.522,.156,0,.175,.13,RED,24,.049)
                    else:
                        for k in S:
                            slab(.53+.153*k,.048,0,.132,.055,.459,IRON,.028,back=False)
                            pipe([(.53+.153*k,.063,-.121),(.53+.153*k,.329,.031)],.038,BRASS)
                        with at(.53,.329,.026,rz=H): disk(0,0,0,.086,.49,RED,16,.029)
            elif j in (-1,1,3):
                for k in (-1,0,1):
                    disk(.468*k,1.019,.623,.154,.117,STEEL,8,caps="front")
                    disk(.468*k,1.092,.623,.111,.088,PETROL,10,caps="front")
                    with at(.468*k,1.139,.623,ry=j*.51+k): inlay(0,.006,.059,.028,.085,IVORY)
            else:
                for k in (-1,0,1): inlay(0,1.005,.571+.113*k,1.124,.061,RUBBER,.023)

def hatch():
    zone("Iris")
    with at(0,0,-4.65):
        # One stepped coaming. The luminous lip and the seals share
        # a 48-sided rim instead of intersecting full-depth cylinders.
        def ring(mat,*profile,cap=False):
            skin([[(r*sin(i*tau/48),y,r*cos(i*tau/48)) for i in range(48)]
                  for r,y in profile],mat,caps="front" if cap else False)
        ring(HULL,(2.824,.003),(2.787,.05))
        ring(BRASS,(2.787,.05),(2.731,.073))
        ring(HULL,(2.731,.073),(2.471,.091))
        ring(LED,(2.471,.091),(2.428,.098),(2.409,.054))
        ring(RUBBER,(2.409,.054),(2.31,.054),cap=True)
        for j in range(8):
            with at(ry=j*tau/8):
                # The whole blade is flat. Only the machined edges turn
                # down. Run the last edge along the iris, not a chord.
                left,right=[],[]
                for k in range(11):
                    v=k/10
                    r=.184+2.243*v
                    a=pi*.243*v-.165*sin(v*pi)
                    b=a+pi/4-.019/r
                    left.append([(r*sin(t),y,r*cos(t)) for t,y in ((a+.033/r,.088),(a,.054))])
                    right.append([(r*sin(t),y,r*cos(t)) for t,y in ((b,.054),(b-.033/r,.088))])
                metal=paint("559199" if j%2 else "6aa6a6")
                skin(left,metal,False)
                skin(right,metal,False)
                top=[p for p,_ in left]
                for i in range(1,9):
                    t=a+.033/r+(b-a-.066/r)*i/9
                    top.append((r*sin(t),.088,r*cos(t)))
                top.extend(p for _,p in reversed(right))
                add(top,[tuple(range(len(top)))],metal)
                # Four hinge plates alternating with four approach lights.
                revolve(0,.106,0,[(0,2.729),(0,2.487)],BONE if j%2 else GLAZE,16,start=-.326,angle=.652)
                for s in S:
                    with at(ry=.276*s):
                        inlay(0,.114,2.604,.134,.134,IRON,.067)
                        inlay(0,.122,2.604,.072,.072,STEEL,.036)
                    for k in range(3):
                        with at(ry=(.151+.03*k)*s):
                            inlay(0,.117,2.604,.046,.142,NAVY)
                inlay(0,.126,2.611,.619,.228,RUBBER,.073)
                inlay(0,.141,2.611,.419,.085,BULB if j%2 else LED,.039)
                if j%4==0:
                    for p in (-.244,0,.244):
                        with at(ry=p): inlay(0,.096,2.216,.126,.219,HULL,.033)
            with at(ry=j*tau/8+.358):
                slab(0,.101,2.595,.176,.058,.313,BRONZE,.036,back=False)
        disk(0,.074,0,.233,.04,BRASS,32,.014)
        disk(0,.093,0,.154,.018,NAVY,26)
        disk(0,.101,0,.068,.009,ICE,18)
        # Flush non-slip marks follow the staggered four-person line-up.
        for s in S:
            for i in range(2):
                x=s*(.68+1.36*i)
                with at(x,0,-.56*i,ry=.84-.18*x):
                    for a in S:
                        r=.278 if i else .353
                        revolve(0,.095,0,[(0,r),(0,r-.039)],MILK,16,start=a*H-1.027,angle=2.054)
                        with at(a*.127,.094,0,ry=.142*a):
                            inlay(0,.004,.073,.163,.209,NAVY,.081)
                            inlay(0,.004,-.106,.147,.103,NAVY,.047)
                    inlay(0,.098,-.227,.204,.055,ORANGE,.026)
