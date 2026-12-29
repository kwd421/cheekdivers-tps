"""Service counter and bakehouse. Leave the run from the sink to the mill clear."""
from bridge_mesh import *
from bridge_cabin import airlock

def cup(x,y,z,s=1.,mat=MILK,spin=0,full=True):
    with at(x,y,z,ry=spin,scale=(s,)*3):
        # Share a rim between the cup, its gilt lip and either the
        # beverage or the inside wall. Don't hide a second cup in coffee.
        n=16 if full else 12
        revolve(0,0,0,[(0,.085),(.055,.127),(.199,.169)],mat,n,caps=False,exact=True)
        revolve(0,0,0,[(.199,.169),(.217,.171),(.217,.149)],GOLD,n,caps=False,exact=True)
        pipe([(.147,.154,0),(.217,.17,0),(.247,.14,0),(.219,.091,0),(.113,.051,0)],.021,mat,4)
        if full:
            with at(y=.21,rx=-H): stud(0,0,0,.157,paint("542b1e"),n)
            with at(0,.211,0,ry=-.6):
                # A single cut-out, with a notch and point in the foam.
                foam=[(0,.085),(-.063,.009),(-.068,-.036),(-.046,-.054),(-.023,-.057),
                      (0,-.037),(.023,-.057),(.046,-.054),(.068,-.036),(.063,.009)]
                add([(x,.005,z) for x,z in foam],[tuple(reversed(range(len(foam))))],IVORY)
        else:
            revolve(0,0,0,[(.217,.149),(.046,.087)],mat,n,caps="front",exact=True)

def saucer(x,y,z,s=1.,top=True):
    with at(x,y,z,scale=(s,)*3):
        revolve(0,0,0,[(0,.127),(.071,.28)],IVORY,12,caps=False)
        revolve(0,0,0,[(.071,.28),(.081,.26)],GOLD,12,caps=False)
        if top: revolve(0,0,0,[(.081,.26),(.031,.131)],IVORY,12,caps='front')

def flowers(x,y,z,size,seed):
    rng=Random(seed)
    with at(x,y,z,scale=(size,)*3):
        revolve(0,0,0,[(0,.133),(.284,.211),(.477,.128)],MILK,12,caps=False)
        revolve(0,0,0,[(.477,.128),(.525,.151),(.515,.119)],GOLD,12,caps="front")
        for j in range(11):
            a=j*2.4
            with at(ry=a):
                h=rng.uniform(.709,1.121)
                k=rng.uniform(.15,.414)
                skin([[(x,y,z) for x in (-.009,.009)] for y,z in ((.443,.153*k),(h,k))],LEAVES[j%4],False)
                with at(0,.572,.316*k,rx=-1.44,rz=.58):
                    petal([(0,.073,.012),(0,-.021,.092),(0,-.12,.194),(0,-.158,.29)],
                          (.063,.061),LEAVES[j%5])
                with at(0,h,k,rx=-.786):
                    for n in range(6):
                        with at(rz=n*tau/6):
                            add([(0,.016,0),(.033,.082,.011),(0,.108,.023),(-.033,.082,.011)],
                                [(0,1,2,3)],IVORY if j%3 else paint("ffb299"))
                    stud(0,0,.031,.039,ORANGE,6)

def keg(x,y,z,mat,rng):
    n=8
    h=rng.uniform(.438,.715)
    # Crushed tea, sugar or beans in a sealed glass canister.
    disk(x,y+h*.511,z,.195,h,mat,n,caps=False)
    for i in range(9):
        with at(x,y,z,ry=i*2.401):
            print_face(0,.121+rng.random()*(h-.179),.198,.074,.064,rng.choice((BIRCH,OAK,IVORY,mat)),.032)
    disk(x,y+h*.536,z,.217,h*1.09,GLASS,n, caps=False)
    disk(x,y+h*1.106,z,.219,.085,GOLD,n,caps="front")
    disk(x,y+h*1.106+.068,z,.052,.068,BRONZE,n,caps="front")
    print_face(x,y+h*.489,z+.221,.201,.123,IVORY,.026)
    for j in range(2): print_face(x,y+h*.479+j*.027,z+.229,.111+j*.025,.012,OAK)

def kettle(x,y,z):
    # The old wire bail made the rice pot read as a teapot. Short insulated
    # handles hinge on either side of the belly, clear of the lid clips.
    with at(x,y,z,ry=-.411):
        for s in S:
            for k in S: disk(.424*s,.074,.348*k,.094,.148,BONE,6,caps=False)
        revolve(0,0,0,[(.036,.509),(.084,.614),(.177,.619),(.225,.529)],PETROL,20,caps=False)
        panel(0,.134,.601,.246,.109,.047,BRONZE,.054,.01,4)
        panel(0,.134,.631,.175,.066,.028,ORANGE,.031,.006,4)
        revolve(0,0,0,[(.225,.529),(.405,.604),(.619,.604),(.755,.559)],IVORY,20,caps=False)
        disk(0,.761,0,.584,.049,SEAM,20,caps=False)
        revolve(0,0,0,[(.779,.582),(.843,.606),(.942,.477),(.99,.238)],MILK,20,caps="front")
        disk(0,1.004,0,.275,.065,CRUST,14,caps=False)
        with at(0,1.026,0,rx=-H,rz=.49): brioche(.548,.523,.213,TOAST)
        disk(.374,.959,.014,.064,.049,BRASS,12,.009)
        disk(.374,.986,.014,.042,.016,INK,12)
        for s in S:
            with at(ry=s*H):
                panel(0,.536,.6,.367,.152,.177,PETROL,.061,.028,4)
                pipe([(-.157,.526,.596),(-.154,.547,.697),(-.127,.565,.772),(-.076,.577,.805),
                      (.084,.577,.805),(.139,.565,.766),(.154,.547,.697),(.157,.526,.596)],
                     [.059,.067,.074,.078,.078,.074,.067,.059],ENAMEL,10)
            with at(ry=s*.897):
                panel(0,.695,.571,.141,.174,.073,BRONZE,.045,.019,4,back=True)
                pipe([(0,.689,.592),(0,.837,.645),(0,.879,.606),(0,.892,.529)],.053,BRASS,8)
                button(0,.674,.613,.033,.043,GOLD,10)
        # Fired-in pigment follows the belly. Keep the print thin enough
        # that the pot's own decal doesn't cast a shadow across its face.
        def smile(y,a,b):
            path=arc(0,y,0,.062,a,b,12)
            skin([[(x+(x/.062)*w,h+((h-y)/.062)*w,
                    sqrt(.606**2-(x+(x/.062)*w)**2)) for x,h,_ in path]
                  for w in (-.02,.02)],SEAM,False,flip=True)
            for x,h,_ in (path[0],path[-1]): stud(x,h,.605,.021,SEAM,6)
        for s in S:
            with at(ry=s*.367): smile(.532,.072,pi-.072)
            with at(ry=s*.583,scale=(1,.67,1)): stud(0,.696,.609,.079,PINK,10)
        smile(.521,pi+.181,tau-.181)

def pastry(x,y,z,a,kind):
    with at(x,y,z,ry=a):
        if kind:
            n=12
            for icing in (False,True):
                rows=[]
                for h,r in ([(.12,.209),(.197,.18),(.21,.092),(.158,.056)]
                      if icing else [(0,.182),(.046,.211),(.12,.209)]):
                    row=[]
                    for i in range(n):
                        t=tau*i/n
                        b=r*(1.+.047*cos(6*t))
                        row.append((b*sin(t),h+(.027*cos(4*t)+.013*sin(5*t) if h==.12 else .006*cos(t*6)),b*cos(t)))
                    rows.append(row)
                skin(rows,MILK if icing else CRUST)
            with at(y=.164): revolve(0,0,0,[(0,.059),(.072,.069),(.119,.036)],BERRY,8,caps="front")
            return
        # Lamination follows the curved roll, with raised overlaps and toast bands.
        # Alternate the inside of each fold with its crown. The crease
        # belongs to the pastry instead of a wire wound round the roll.
        rows=[]
        for i in range(13):
            t=i/12
            a=2.877*(t-.5)
            r=(.024+.132*sin(pi*t)**1.21)*(.788 if i%2==0 else 1.)
            row=[]
            for k in range(7):
                v=k*tau/7
                row.append((sin(a)*(.237+cos(v)*r),.069+.055*sin(pi*t)+r*.893*sin(v),.197-cos(a)*(.237+cos(v)*r)))
            rows.append(row)
        for i in range(12):
            skin(rows[i:i+2],paint("eb9335",11) if i%2 else paint("df852c",11),
                 caps='back' if i==0 else 'front' if i==11 else False)

def display(x,y,z):
    # Open on both sides. A loop handle carries both tier trays.
    with at(x,y,z,ry=.154):
        pipe([(-.792,.082,0)]+arc(0,.63,0,.792,pi,0,26)+[(.792,.082,0)],.035,GOLD,8)
        slice_key(0,1.38,-.061,.473,.384,.137)
        for s in S:
            disk(s*.773,.062,0,.112,.124,WALNUT,8,caps=False)
            disk(s*.781,.169,0,.092,.082,BRASS,8,caps="front")
            disk(s*.781,.621,0,.076,.143,BRASS,8,caps="front")
        for i,h in enumerate((.138,.637)):
            with at(scale=(1,1,.61)):
                revolve(0,h,0,[(-.092,.615),(-.019,.885)],IVORY,20,caps="back")
                revolve(0,h,0,[(-.019,.885),(.046,.881)],BRASS,20,caps=False)
                revolve(0,h,0,[(.046,.881),(.031,.765)],IVORY,20,caps="front")
            if i:
                for s in S:
                    with at(.35*s,h+.039,.018,scale=(1.19,)*3): pastry(0,0,0,-.22*s,0)
            else:
                for k in (-1,0,1): pastry(.477*k,h+.041,.073+.157*(1-abs(k)),.46*k,1)

def stool(x,z):
    with at(x,0,z):
        revolve(0,0,0,[(.01,.374),(.136,.119),(.383,.094),(.481,.348)],NAVY,12,caps=False)
        revolve(0,.105,0,[(-.019,.328),(.023,.219)],BRASS,14,caps=False)
        revolve(0,.216,0,[(-.018,.336),(.018,.336),(.018,.292)],BRASS,14,caps=False)
        for j in range(3):
            with at(ry=j*tau/3): inlay(0,.231,.193,.036,.22,BRASS)
        revolve(0,0,0,[(.461,.343),(.596,.415)],TAN,16,caps=False)
        revolve(0,0,0,[(.596,.415),(.619,.399)],CREAM,16,caps=False)
        revolve(0,0,0,[(.619,.399),(.676,.254),(.645,.126)],TAN,16,caps="front")

def island():
    zone("Patisserie")
    with at(-6.565,0,9.672,ry=pi):
        slab(0,.435,0,6.331,.818,1.139,WALNUT,.339,.043,6,back=False)
        slab(0,.084,0,6.23,.137,1.066,NAVY,.332,.028,6,back=False)
        for i in range(-16,17):
            print_face(i*.169,.465,.584,.142,.693,CHERRY if i%3 else MAPLE)
        pipe([(-3.122,.21,.136),(-3.115,.21,.482),(-2.93,.21,.713),
          (-2.648,.21,.748),(2.639,.21,.748),(2.894,.21,.691),(3.091,.21,.49),(3.12,.21,.191)],.035,BRASS,8)
        for j in (-2,-1,0,1,2): pipe([(j*1.212,.21,.571),(j*1.212,.21,.741)],.029,BRASS,6)
        slab(0,.836,0,6.42,.086,1.329,BRASS,.394,.023,6,back=False)
        slab(0,.939,0,6.601,.141,1.628,STONE,.525,.049,6)
        kettle(-2.312,1.01,.016)
        display(1.991,1.01,.015)
        # Keep the middle clear so a cup can slide across to the customer.
        slab(-.88,1.022,.259,.928,.025,.729,VELVET,.106,.008,4,back=False)
        saucer(-.891,1.034,.338,1.052)
        cup(-.891,1.067,.338,1.015,spin=-.52)
        flowers(.632,1.01,-.371,.81,24)
        with at(0,0,-.579,ry=pi):
            for j in range(-2,3): cabinet(j*1.118,.475,0,1.09,.651,WALNUT,-1 if j<1 else 1)
    for x in (-5.17,-6.699,-8.309): stool(x,8.343)

def pantry():
    island()
    workbench()
    aft()

def coffee():
    # Pastry hood, a single brass group, milk wand and removable drip tray.
    # Keep controls on the leading edge at wrist height, out of the hot bay.
    slab(0,.102,0,1.461,.198,.972,PETROL,.177,.038,5,back=False)
    slab(0,.204,.093,1.286,.056,.722,STEEL,.089,.016,3,back=False)
    for i in range(-7,8): inlay(i*.071,.236,.213,.037,.385,IRON)
    panel(0,.613,-.29,1.321,1.051,.391,PETROL,.044,back=True)
    for s in S:
        panel(.614*s,.632,-.111,.185,.998,.623,IVORY,.045,back=True)
        print_face(.609*s,.366,.235,.148,.422,BRASS,.052)
        with at(.412*s,.11,.469,rx=-.344):
            button(0,0,0,.076,.073,BRONZE,16,.015)
            stud(0,0,.041,.054,LED if s>0 else ORANGE)
    panel(0,1.047,-.021,1.478,.584,.924,ENAMEL,.285,.067,7,back=True)
    panel(0,1.066,.395,1.533,.561,.211,IVORY,.274,.051,7)
    panel(0,.844,.49,1.289,.089,.097,BONE,.044,.016,5)
    gauge(.427,1.079,.513,.16,-.445)
    for i in (-1,0,1):
        with at(-.187+i*.192,1.071,.499,rz=-.507):
            panel(0,0,0,.094,.221,.043,CRUST,.029)
            print_face(0,0,.028,.058,.175,BONE,.025,2)
    with at(-.186,0,.202):
        revolve(0,0,0,[(.589,.062),(.636,.069),(.666,.149),(.802,.183)],STEEL,10,caps="back")
        disk(0,.768,0,.207,.073,BRASS,10,.013,caps="back")
        with at(0,.699,.127,ry=-.812,rx=.284):
            pipe([(0,0,0),(0,0,.367)],.031,STEEL)
            pipe([(0,0,.128),(0,0,.432)],.051,WALNUT,10,caps=True)
            button(0,0,.439,.053,.031,BRASS,12)
        cup(0,.236,0,1.23)
        slice_key(0,.406,.185,.168,.144,.042)
    pipe([(.427,.81,.174),(.427,.596,.174),(.362,.469,.341),(.362,.382,.352)],.029,STEEL,caps=True)
    ell(.393,.526,.264,.081,.198,.104,RUBBER)
    with at(-1.271,0,.026):
        slab(0,.052,0,.684,.104,.797,IRON,.106,.027,back=False)
        disk(0,.437,-.128,.204,.754,ENAMEL,10,caps=False)
        disk(0,.79,-.128,.25,.11,BRONZE,10,.021,caps="front")
        panel(0,.61,.098,.277,.16,.311,STEEL,.073,.014,back=True)
        pipe([(0,.615,.211),(0,.458,.29)],.067,BRASS,10)
        revolve(0,.824,-.122,[(0,.112),(.318,.286),(.552,.292)],GLASS,12,caps=False)
        revolve(0,.824,-.122,[(0,.1),(.328,.267),(.396,.268)],OAK,12,caps="front")
        for i in range(13):
            with at(0,1.218+(i%4)*.009,-.125,ry=i*2.39996):
                with at(.213,.013,0,rx=-1.388): stud(0,0,0,.048,SEAM if i%3 else MAPLE,6)
        disk(0,1.39,-.122,.309,.069,BRASS,22,.017)
        disk(0,1.465,-.122,.078,.081,BRONZE,12,.013)

def sink():
    # Bowl recessed between the two runs of stone, mixer at the near corner.
    slab(0,.592,0,1.188,.084,.881,STEEL,.152)
    with at(y=.816,rx=-H):
        frame(0,0,-.083,1.179,.909,.18,.09,.273,STEEL,.037)
        frame(0,0,.014,1.207,.951,.162,.044,.085,STEEL,.011)
        button(0,0,-.177,.114,.031,IRON)
        dial(0,0,-.159,.094,.027,.021,STEEL)
    with at(.668,.831,.336,ry=-1.896):
        disk(0,.102,0,.093,.228,BRASS,14,.017)
        pipe([(0,.189,0),(0,.42,0),(0,.529,.059),(0,.559,.18),(0,.556,.319),
          (0,.517,.412),(0,.443,.462),(0,.376,.462)],.037,BRASS,10)
        disk(0,.353,.463,.059,.089,STEEL,14,.011)
        pipe([(-.023,.113,0),(.142,.102,0),(.209,.211,0)],.029,GOLD)
        ell(.209,.206,0,.081,.099,.085,ENAMEL)

def workbench():
    zone("Scullery")
    with at(-6.049,0,14.469,ry=pi):
        # Local +X is ship port. The airlock is to the left of the tap.
        slab(0,.322,0,7.579,.615,1.347,PETROL,.173,.046,5,back=False)
        slab(0,.075,0,7.566,.145,1.309,NAVY,.185,.019,5,back=False)
        for j in range(-3,4):
            if j in (0,1):
                for k in range(2): cabinet(j*1.039,.264+k*.283,.664,1.017,.269,ENAMEL)
            else: cabinet(j*1.039,.402,.664,1.017,.549,ENAMEL,1 if j<0 else -1)
        for x0,x1 in [(-3.875,-2.741),(-1.591,3.875)]:
            slab((x0+x1)/2,.747,0,x1-x0,.17,1.567,STONE,.079,.039,4)
        for z,d in ((-.543,.482),(.658,.253)):
            slab(-2.166,.747,z,1.171,.17,d,STONE,.025,.018)
        with at(-2.166,0,.102): sink()
        flowers(-3.295,.834,-.109,.883,914)
        # Ribbed tea towel folds continuously over the bar, both ends hanging.
        pipe([(-3.513,.606,.717),(-3.513,.606,.848),(-2.765,.606,.848),(-2.765,.606,.717)],.024,BRASS)
        hem=[]
        for h,z in ((.251,.806),(.635,.814),(.657,.849),(.641,.876),
                    (.29,.904),(.244,.907),(.221,.904),(.181,.899),(.146,.875)):
            hem.append([(-3.414+.025*k,h+.009*sin(.53*k),z+.018*sin(1.2*k)+.011*cos(.36*k)) for k in range(0,22,2)])
        for i,row in enumerate(hem[1:]):
            skin([row,hem[i]],MINT if i in (4,6) else MILK,False)
        with at(-1.242,.836,.447):
            revolve(0,0,0,[(0,.112),(.194,.117),(.248,.091),(.282,.041)],MILK,16)
            disk(0,.31,0,.047,.116,BRASS,12)
            pipe([(0,.361,0),(-.167,.361,.046)],.019,BRONZE)
        for i in range(4): print_face(3.06,.27+.075*i,.74,.512,.038,IRON)
        with at(1.496,.832,.269): coffee()
        # Cup rail on the working surface. The ledge above stores provisions.
        slab(3.047,.864,.264,1.197,.064,.745,CHERRY,.073,.017,back=False)
        for j in range(4): saucer(3.281,.896+j*.057,.189,.905,top=j==3)
        for j in range(2):
            with at(2.785,.896+j*.348,.324):
                if j: cup(0,0,0,spin=.194,full=False)
                else: cup(0,0,0,spin=2.294,mat=MINT,full=False)
        for s in S: disk(2.785+s*.269,1.119,.335,.031,.47,BRASS,12)
        disk(2.785,1.234,.332,.246,.04,MAPLE,20,.008)
        box(0,2.131,-.824,7.849,2.857,.233,ENAMEL)
        rng=Random(71)
        for row in range(8):
            for i in range(12):
                print_face((i-5.5)*.623+(row%2-.5)*.306,1.002+.308*row,-.688,.612,.297,
                      rng.choice((MINT,paint("9ac7bb"),paint("94bcb2"))))
        for s in S:
            panel(3.815*s,2.691,-.579,.195,3.904,.354,CHERRY,.034,.02)
            for t in (1.051,2.878):
                pipe([(t*s,2.748,-.67),(t*s,2.982,-.282),(t*s,3.217,.121)],.043,BRASS)
        slab(0,3.281,-.265,8.039,.144,.983,CHERRY,.099,.037,4)
        slab(0,3.312,-.252,8.043,.043,.985,MAPLE,.097,back=False)
        slab(0,3.205,-.226,7.551,.034,.645,BULB,.065)
        for x in (-2.227,-1.728,-1.199,.211,.795,1.988,2.543):
            keg(x,3.355,-.142,rng.choice((OAK,BERRY,SEAM,IVORY,CRUST,LEAVES[1])),rng)
        for s in S: hanging(s*3.283,3.357,-.137,.942,int(34+s))
        # Magnet, curled recipe and two little buns on the first step.
        with at(-1.845,2.226,-.593,rz=-.092):
            panel(0,0,0,.934,1.144,.054,IVORY,.013,.003,back=True)
            button(.018,.496,.047,.089,.082,RED,14,.024)
            for k in S: slice_key(.189*k,.208,.028,.277,.211,.014)
            for j,w in enumerate((.631,.694,.522,.649)):
                print_face((w-.68)/2,-.017-.102*j,.039,w,.029,OAK)

def lantern(x,y,z,height,s=1.):
    # A scalloped milk-glass diffuser nests inside a rolled shade.
    with at(x,y,z,scale=(s,)*3):
        pipe([(0,.4,0),(0,(height-y)/s,0)],.022,BRONZE,4)
        disk(0,(height-y)/s,0,.218,.127,BRASS,8,caps="back")
        revolve(0,0,0,[(.305,.179),(.408,.082),(.592,.061)],BRASS,8,caps="front")
        revolve(0,0,0,[(-.105,.569),(.147,.479),(.26,.322),(.341,.13)],
                ENAMEL if x<0 else paint("e78929"),20,caps=False,exact=True)
        revolve(0,0,0,[(-.161,.427),(-.161,.573),(-.105,.569)],BRASS,20,caps=False,exact=True)
        rows=[]
        for y0,r in ((-.37,.158),(-.259,.34),(-.117,.493)):
            rows.append([((r+.013*cos(10*t))*sin(t),y0+.018*cos(10*t),(r+.013*cos(10*t))*cos(t))
                         for t in (j*tau/20 for j in range(20))])
        skin(rows,BULB,caps="back")
        disk(0,-.381,0,.117,.062,BRASS,8,caps="back")
        for j in range(6):
            with at(ry=j*tau/6):
                skin([[(u,h,d) for u in (-.014,.014)] for h,d in
                      ((-.097,.575),(.142,.504),(.259,.34),(.296,.244))],BONE,False)

def journal():
    # Curled signatures bound to a cloth spine. The bookmark hangs over
    # the fore-edge. Both the notes and the orbit follow the page relief.
    def point(u,v,dy=.005):
        return (.527*u,.115+.068*sin(pi*abs(u))**.68-.033*abs(u)+dy,v)
    for s in S:
        slab(.286*s,.017,0,.573,.034,.83,BERRY,.024,.009,3,back=False)
        rows=[]
        for k in range(9):
            u=s*k/8
            x,y,_=point(u,0,0)
            rows.append([(x,.029,-.391),(x,y,-.391),(x,y,.391),(x,.029,.391)])
        skin(rows,IVORY,False,caps="front",flip=s<0)
        pipe([point(s*.022,-.398),point(s*.022,.398)],.006,BONE,4)
    for j,m in enumerate((.887,.799,.872,.375,.873,.854,.667)):
        skin([[point(-.138-(m-.138)*i/4,-.252+.076*j+k) for i in range(5)]
             for k in (-.007,.007)],ENAMEL if j==0 else OAK,False)
    for u,v,a,b,mat in ((.51,.035,.269,.141,CHERRY),(.516,.035,.426,.046,ENAMEL)):
        skin([[point(u+(a+k)*sin(t),v+(b+k)*cos(t)+.24*a*sin(t),.009)
              for t in (tau*j/16 for j in range(16))] for k in (.007,-.007)],mat)
    skin([[(x,y,z) for x in (-.021,.041)] for y,z in ((.118,.155),(.117,.386),(.085,.447),(.011,.508))],ENAMEL,False)
    with at(-.827,.022,.029,ry=-.257):
        pipe([(0,0,-.32),(0,0,.255),(0,0,.321)],[.024,.024,.004],TAN,caps=True)
        pipe([(0,0,-.336),(0,0,-.279)],.025,BRASS,caps=True)

def window_seat():
    from bridge_helm import cushion
    with at(6.54,0,13.62,ry=pi):
        slab(0,.186,0,6.049,.354,1.731,WALNUT,.199,.043,back=False)
        slab(0,.116,0,6.087,.128,1.762,NAVY,.218,.032,back=False)
        panel(0,1.197,-.671,6.027,1.924,.558,NAVY,.381,.087,6,back=True)
        frame(0,1.223,-.376,5.873,1.602,.321,.071,.044,IVORY)
        for s in S:
            panel(2.801*s,.559,.037,.463,.823,1.693,IVORY,.21,.126,6,back=True)
            panel(2.801*s,.916,-.062,.479,.173,1.357,TAN,.076,.047,back=False)
        for j in (-1,0,1):
            with at(j*1.693,1.28,-.192,rx=-.143):
                cushion(1.719,1.428,.488,VELVET,.04,3)
            with at(j*1.693,.45,.219,rx=-H):
                cushion(1.722,1.394,.421,VELVET,.029)
        # The bun-shaped bolster has two little ears and a stitched nap face.
        with at(-2.003,1.103,.339,ry=.476,rx=-.227,rz=.184):
            ell(0,0,0,1.214,.976,.656,CREAM,26,14)
            for s in S:
                ell(.398*s,.343,-.062,.306,.354,.273,TAN,16,7)
                ell(.298*s,-.079,.281,.183,.083,.039,PINK)
                pipe(arc(.202*s,.063,.307,.068,pi+.16,tau-.16,9),.017,SEAM,caps=True)
                ell(.342*s,-.317,.177,.263,.239,.216,TAN)
            pipe([(-.039,-.078,.322),(0,-.124,.316),(.039,-.078,.322)],.014,SEAM,caps=True)
        # Cantilevered tea tray pivots at the front of the armrest.
        disk(2.762,.912,.69,.073,.317,BRASS,16,.017)
        slab(2.558,.993,.672,.542,.092,.132,BRASS,.058,.019)
        disk(2.282,1.028,.523,.374,.104,MAPLE,32,.026)
        band(2.282,1.089,.523,.367,.021,.062,BRASS,28,.006)
        saucer(2.282,1.084,.523)
        cup(2.282,1.114,.523,1.035,spin=2.682)
        with at(0,0,3.254):
            for s in S:
                revolve(1.177*s,.013,0,[(0,.493),(.153,.191),(.229,.113),
                        (.576,.103),(.691,.316)],NAVY,12,caps=False)
                disk(1.177*s,.169,0,.199,.071,BRASS,12,.013,caps=False)
            slab(0,.764,0,4.514,.161,1.726,WALNUT,.643,.051,7)
            slab(0,.786,0,4.522,.036,1.734,BRASS,.656,.012,6)
            slab(0,.865,0,4.281,.061,1.538,MAPLE,.554,.022,6,back=False)
            flowers(-1.293,.897,-.192,.963,12)
            saucer(1.452,.897,-.229)
            cup(1.452,.928,-.229,spin=.614)
            with at(.229,.897,.115,ry=.224): journal()
        # A sunburst porthole clock between a pair of shallow book cases.
        with at(0,3.536,-1.36):
            button(0,0,0,.954,.219,BRONZE,52)
            face=[(.886*cos(i*tau/24),.886*sin(i*tau/24),.14) for i in range(24)]
            add(face,[tuple(range(24))],IVORY,relief=(CLOCK,[(u/1.772+.5,v/1.772+.5) for u,v,_ in face]))
            dial(0,0,.122,.94,.11,.204,GOLD,56,.039)
            for i,(length,t) in enumerate(((.416,1.15),(.65,-1.04),(.721,2.71))):
                with at(rz=t):
                    print_face(0,length*.349,.194+.033*i,.071-.025*i,length*1.31,INK if i<2 else BERRY)
            button(0,0,.265,.072,.1,BRASS,16,.021)
        rng=Random(98)
        for s in S:
            u=2.001*s
            panel(u,3.493,-1.476,1.884,1.931,.293,OAK,.161,.021,back=True)
            frame(u,3.5,-1.241,1.891,1.916,.112,.097,.541,CHERRY,n=1)
            for j in range(2):
                shelf=2.672+j*.86
                slab(u,shelf,-1.259,1.733,.084,.624,CHERRY)
                for k in range(-4,5):
                    h=rng.uniform(.478,.779)
                    x=u+k*.176
                    # One folded cover and spine. The back and foot are
                    # against the bookcase. The gilt lines are printed.
                    cover=rng.choice((PETROL,IVORY,BERRY,TAN,VELVET,NAVY))
                    with at(x,shelf+.042,-1.218):
                        path=[(-.085,-.206),(-.085,.206),(.085,.206),(.085,-.206)]
                        skin([[(u,y,v) for u,v in path] for y in (0,h)],cover,False,caps="front")
                        for t in (.124,h-.065): print_face(0,t,.208,.129,.024,BRASS)

def aft():
    zone("Companionway")
    with at(0,0,15.592,ry=pi):
        # Leave a physical opening for the hatch and three upper windows.
        for j in range(-21,22):
            a=abs(j)
            if a<=2: continue
            h=5.382 if a<=15 else 8.164
            print_face(j*.487,h/2,-.021,.476,h,WALNUT if j%3 else CHERRY)
        for s in S:
            box(s*6.067,2.563,-.273,9.333,5.711,.316,NAVY)
        box(0,4.98,-.27,3.106,.941,.316,NAVY)
        box(0,.077,-.27,3.33,.155,.316,NAVY)
        box(0,7.946,-.27,17.59,.951,.358,NAVY)
        for y in (.267,4.826,5.351,7.496):
            panel(0,y,.116,20.645,.194,.448,BRASS,.062,.029)
        airlock()
        for s in S:
            panel(2.18*s,2.509,.143,.196,5.001,.437,PETROL,.069,.039,back=True)
            for y in (.357,2.939,4.514):
                panel(2.18*s,y,.164,.333,.134,.537,BRASS,.048)
        for x,w in ((-6.181,3.034),(0,9.526),(6.181,3.034)):
            with at(x,6.396,0):
                # Square outer coaming, softer curved inner lip.
                def lip(l,r,d):
                    return [(u,v,d) for u,v in rounded(w+.253-2*l,2.294-2*l,r,3)]
                skin([lip(-.135,.017,.063),lip(.047,.721,.063)],NAVY)
                skin([lip(.047,.721,.063),lip(.18,.607,.163)],BRASS)
                skin([lip(.18,.607,.163),lip(.238,.548,.19)],PETROL)
                skin([lip(.238,.548,.19),lip(.362,.425,.207),lip(.362,.425,-.053)],GOLD)
                if not x:
                    for k in (-2,-1,1,2):
                        panel(1.532*k,0,.121,.088,1.939,.182,BRONZE,.033,back=True)
                        print_face(1.532*k,0,.221,.029,1.93,GOLD)
    zone("Library")
    window_seat()
    for j in S:
        lantern(6.557+j*1.416,3.747,10.366,8.176,1.164)
    zone("Patisserie")
    for j in range(3):
        lantern(-4.694-1.889*j,3.853+(j%2)*.393,9.617,8.172)
