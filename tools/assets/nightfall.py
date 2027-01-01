"""Build original faceted Blackwick figures on the existing Rig_Medium bind pose."""
from math import sin, cos, tau, dist
from pathlib import Path
import struct
from build_assets import read_glb, write_glb

CLOTH = dict(Knight='235bc2', Mage='267bdd', Ranger='328859', Rogue='93395f',
             Skeleton_Minion='74638a', Skeleton_Warrior='b23432',
             Skeleton_Mage='723ad2', Skeleton_Rogue='8743a9')


def sculpt(name, joints):
    dead = name.startswith('Skeleton')
    mage = name.endswith('Mage')
    helm = name.endswith(('Knight','Warrior'))
    rogue = name.endswith('Rogue')
    cloth = CLOTH.get(name, '733d8a' if dead else '234ea5')
    gold, iron, dark, leather = 'e5aa50','657598','141731','693226'
    skin = 'e4cf9e' if dead else 'cd8453'
    hair = 'ba4a20' if name == 'Ranger' else 'e4dbc5'
    gem = '47fff6' if dead or mage else 'ffad32'
    vertices = []

    # Loft sections are (height, half width, half depth, x, z), in bind space.
    def loft(bone, color, rows, sides=8):
        joint = joints.index(bone)
        rgb = [(v/255)**2.2 for v in bytes.fromhex(color)]
        rings = []
        for y,w,d,x,z in rows:
            rings.append([(x+w*sin(tau*i/sides), y, z+d*cos(tau*i/sides)) for i in range(sides)])
        def face(a,b,c):
            u,v = [[p[i]-a[i] for i in range(3)] for p in (b,c)]
            n = [u[i-2]*v[i-1]-v[i-2]*u[i-1] for i in range(3)]
            length = dist(n,(0,0,0))
            if length < 1e-8:
                return
            n = [x/length for x in n]
            shade = .74+.23*n[1]-.14*n[0]+.08*n[2]
            for p in (a,b,c):
                vertices.append((*p,*n,*[min(255,round(x*shade*255)) for x in rgb],255,joint,0,0,0,255,0,0,0))
        for a,b in zip(rings,rings[1:]):
            for i in range(sides):
                face(a[i-1],a[i],b[i])
                face(a[i-1],b[i],b[i-1])
        for i in range(2,sides):
            face(rings[0][0],rings[0][i],rings[0][i-1])
            face(rings[-1][0],rings[-1][i-1],rings[-1][i])
    def cut(b,c,x,y,z,w,h,d,n=8):
        loft(b,c,[(y-h,w*.64,d*.7,x,z),(y-.22*h,w,d,x,z),
                  (y+.52*h,.95*w,.93*d,x,z),(y+h,.55*w,.55*d,x,z)],n)
    H = 'head'
    if name not in CLOTH:
        # The local origin is the grip. Shield faces point along +Z.
        kind = name.lower()
        steel = '9fb9d6' if not dead else '827c98'
        trim = 'd6aa67' if not dead else 'bdb48e'
        if 'shield' in kind:
            h = .57 if 'large' in kind else .43
            for z,r,col in [(0,1,trim),(.04,.88,dark),(.069,.78,cloth),(.114,.33,trim),(.148,.21,gem)]:
                points = [(z-.049,.425*r,h*r,0,0),(z+.02,.425*r,h*r,0,0),
                          (z+.044,.39*r,h*r*.92,0,0)]
                start = len(vertices)
                loft(H,col,points,8)
                for i in range(start,len(vertices)):
                    x,y,d,nx,ny,nz,*rest = vertices[i]
                    vertices[i] = (x,-d,y,nx,-nz,ny,*rest)
        else:
            staff = 'staff' in kind
            axe = 'axe' in kind
            top = 1.04 if axe else .88 if staff else .27
            end = -.87 if staff else -.32
            cut(H,leather,0,(top+end)/2,0,.06,(top-end)/2,.06)
            cut(H,trim,0,end,0,.087,.088,.087)
            cut(H,trim,0,top,0,.102,.102,.094)
            if staff:
                cut(H,gem,0,1.098,0,.134,.218,.13,5)
                for s in (-1,1):
                    loft(H,trim,[(.8,.07,.07,0,0),(1,.062,.061,s*.19,0),(1.28,0,0,s*.236,0)],5)
            elif axe:
                for s in (-1,1):
                    loft(H,steel,[(.57,0,0,s*.5,0),(.83,.19,.076,s*.332,0),
                                  (1.06,.271,.109,s*.245,0),(1.29,0,0,s*.443,0)],5)
                cut(H,gem,0,1,.1,.073,.13,.044,4)
            else:
                tip = .96 if name=='dagger' else 1.16 if dead else 1.41
                loft(H,steel,[(.25,.098,.058,0,0),(.43,.151,.073,0,0),
                              (tip-.25,.103,.048,0,0),(tip,0,0,.108 if dead else 0,0)],4)
                cut(H,trim,0,.24,0,.256,.065,.071)
                cut(H,gem,0,.287,.069,.07,.094,.03,4)
        return vertices
    loft('chest',cloth,[(.19,.43,.07,0,-.39),(.8,.34,.09,0,-.3),(1.2,.29,.07,0,-.17)])
    loft('hips',cloth,[(.08 if mage else .35,.405 if mage else .36,.27,0,0),(.61,.24,.2,0,0)])
    cut('spine',leather,0,.77,0,.245,.24,.2)
    cut('chest',iron if helm else cloth,0,1.02,0,.34,.27,.25)
    cut('spine',dark,0,.67,0,.292,.083,.238)
    cut('spine',gold,0,.67,.235,.084,.084,.04,4)
    # A high mantle and a brass-edged tabard frame the clasp.
    loft('hips',gold,[(.08 if mage else .35,.41 if mage else .365,.278,0,0),
                       (.12 if mage else .39,.403 if mage else .354,.266,0,0)])
    loft('hips',dark,[(.075 if mage else .225,.012,.02,0,.272),
                      (.35,.126,.025,0,.273),(.6,.119,.028,0,.222)],4)
    loft('hips',cloth,[(.118 if mage else .275,.012,.015,0,.299),
                       (.38,.083,.02,0,.296),(.58,.086,.02,0,.252)],4)
    cut('chest',dark,0,1.14,0,.347,.123,.249)
    cut('chest',gold,0,1.04,.247,.102,.15,.045,4)
    cut('chest',gem,0,1.05,.284,.055,.085,.025,4)
    for sign,side in [(1,'.l'),(-1,'.r')]:
        x = sign*.17
        cut('upperleg'+side,dark,x,.423,0,.128,.19,.137)
        cut('lowerleg'+side,leather,x,.235,0,.133,.14,.142)
        cut('lowerleg'+side,iron if helm else gold,x,.316,.02,.143,.043,.15)
        cut('foot'+side,dark,x,.11,.065,.149,.105,.219)
        cut('upperarm'+side,leather,sign*.35,1.11,0,.193,.119,.12)
        cut('lowerarm'+side,iron if helm else leather,sign*.57,1.11,0,.166,.138,.132)
        cut('lowerarm'+side,gold,sign*.66,1.11,0,.048,.147,.14)
        cut('hand'+side,dark,sign*.835,1.09,0,.146,.13,.131)
        shoulder = 'upperarm'+side
        size = .264 if helm else .211 if mage else .177
        cut(shoulder,gold,sign*.354,1.1,0,size,.092,size)
        cut(shoulder,cloth if helm else iron,sign*.35,1.19,0,size,.147,size)
        cut(shoulder,dark,sign*.36,1.159,size*.895,.066,.078,.026,4)
        cut(shoulder,gold,sign*.36,1.159,size*.97,.038,.053,.024,4)
        if mage:
            loft(shoulder,cloth,[(1.11,.175,.17,sign*.36,0),(1.31,.14,.14,sign*.414,0),
                                 (1.49,0,0,sign*.59,-.075)],6)
        if helm or dead:
            loft(shoulder,skin if dead else gold,[(1.25,.085,.082,sign*.43,0),(1.46,0,0,sign*.56,0)],5)
    if name == 'Ranger':
        for i in range(3):
            x = .22+i*.064
            loft('chest',leather,[(.74,.024,.024,0,-.28),(1.55+i*.08,.024,.024,x,-.37)],5)
            loft('chest',gold,[(1.43+i*.08,.023,.02,x-.04,-.37),(1.63+i*.08,.051,.025,x+.02,-.37)],4)
    if name != 'Skeleton_Minion':
        loft(H,cloth,[(1.23,.356,.266,0,-.069),(1.69,.371,.34,0,-.065),
                      (1.91,.29,.28,0,-.06),(2.12 if mage else 2,.056,.055,0,-.16)])
    cut(H,skin,0,1.565,.071,.286,.321,.259,10)
    cut(H,skin,0,1.385,.205,.181,.128,.117)
    if not dead and not rogue and name!='Ranger':
        loft(H,hair,[(.87 if mage else 1.04,.014,.018,0,.395),
                     (1.26,.157,.109,0,.327),(1.43,.19,.083,0,.28)],7)
        for i in (-1,0,1):
            loft(H,hair,[(1.09+.12*abs(i),.008,.008,i*.125,.334),
                         (1.39,.105,.077,i*.11,.284),(1.48,.075,.043,i*.105,.266)],6)
    if rogue:
        cut(H,dark,0,1.394,.206,.277,.137,.154)
        loft(H,cloth,[(1.05,.02,.018,.037,.307),(1.38,.238,.05,0,.326),
                      (1.475,.226,.036,0,.318)],6)
        loft(H,cloth,[(1.78,.315,.28,0,-.055),(2.013,.157,.166,.058,-.123),
                      (2.156,.025,.025,.207,-.213)],7)
    for s in [-1,1]:
        cut(H,dark,s*.119,1.586,.3,.103,.081 if dead else .052,.038,6)
        cut(H,gem if dead or mage else 'fff3ce',s*.119,1.586,.339,.057,.024,.011,4)
        loft(H,dark,[(1.61,.021,.014,s*.035,.335),(1.671,.102,.035,s*.123,.3),
                     (1.699,.028,.012,s*.197,.274)],5)
        if name=='Ranger':
            loft(H,hair,[(1.11,.01,.01,s*.292,.251),(1.49,.075,.084,s*.247,.195),(1.81,.09,.1,s*.201,.139)])
        if dead:
            for i in (1,2,3):
                cut(H,dark,s*i*.044,1.38,.319-.003*i*i,.009,.039,.012,4)
        if dead and (mage or helm):
            loft(H,'ceb47c',[(1.72,.095,.095,s*.269,0),(1.9,.084,.078,s*.44,0),(2.16,0,0,s*.493,-.08)],6)
    cut(H,dark if dead else skin,0,1.499,.329,.045,.067,.053,5)
    if not dead and not helm and not mage:
        for sign in [-1,1]:
            loft(H,cloth,[(1.675,.051,.053,sign*.28,.216),
                          (1.787,.137,.125,sign*.171,.224),(1.925,.104,.09,sign*.06,.155)],6)
    if helm or mage:
        cut(H,gold,0,1.754,0,.383,.074,.372)
        cut(H,cloth,0,1.837,0,.37,.203,.357)
        cut(H,gold,0,1.808,.36,.086,.159,.044,4)
        cut(H,gem,0,1.818,.401,.05,.085,.017,4)
        if mage:
            loft(H,cloth,[(1.854,.36,.31,0,0),(2.082,.22,.22,0,-.105),
                          (2.311,.085,.09,-.093,-.212),(2.271,.006,.006,-.266,-.262)],8)
            for i in range(-2,3):
                loft(H,gold,[(1.794,.059,.065,i*.135,.24-.033*i*i),
                             (2.16-.055*abs(i),0,0,i*.17,.18-.03*i*i)],5)
        else:
            for sign in [-1,1]:
                loft(H,iron,[(1.297,.039,.058,sign*.245,.169),
                             (1.62,.089,.091,sign*.271,.178),(1.77,.09,.115,sign*.261,.155)],6)
                loft(H,gold,[(1.51,.026,.033,sign*.265,.24),(1.74,.058,.052,sign*.27,.26)],5)
            loft(H,'ae2638' if not dead else dark,[(1.95,.069,.158,0,0),(2.17,.074,.194,0,-.075),(2.345,.027,.138,0,-.36)],6)
    # The isometric camera sees the back most often. A forked gold border,
    # enamel crest and raised spine catch the light even on a small screen.
    plate = '394c68' if not dead else '453752'
    edge = 'fff0af' if not dead else 'f5dfb3'
    jewel = '90fff6' if mage or dead else 'ff6229'
    cape = 'chest'
    loft(cape,dark,[(.14,.44,.051,0,-.412),(.76,.37,.057,0,-.353),(1.13,.33,.05,0,-.249)],10)
    loft(cape,cloth,[(.19,.426,.05,0,-.429),(.79,.35,.057,0,-.365),(1.1,.31,.05,0,-.266)],10)
    for s in (-1,1):
        loft(cape,gold,[(.16,.031,.023,s*.391,-.45),(.82,.024,.02,s*.316,-.39),
                        (1.12,.027,.022,s*.272,-.287)],5)
        loft(cape,gold,[(.18,.025,.02,s*.379,-.455),(.324,.025,.016,s*.061,-.502)],5)
        loft(cape,plate,[(.45,0,0,s*.04,-.475),(.74,.102,.024,s*.16,-.448),
                         (.98,0,0,s*.31,-.355)],5)
        loft(cape,gold,[(.54,.006,.01,s*.057,-.49),(.75,.053,.021,s*.146,-.466),
                        (.93,0,0,s*.28,-.386)],5)
        for k in range(2):
            loft(cape,edge,[(.64+.09*k,.01,.015,s*.079,-.48),
                            (.76+.09*k,.013,.009,s*.234,-.421)],4)
    for col,w,h,z in [(dark,.129,.258,-.45),(gold,.105,.234,-.47),(jewel,.062,.16,-.49),(edge,.029,.095,-.507)]:
        loft(cape,col,[(.7-h,0,0,0,z-.046),(.7,w,.025,0,z),(.7+h,0,0,0,z+.063)],4)
    # Layered shoulder lames, gem bosses and bracers.
    for s,side in [(1,'.l'),(-1,'.r')]:
        b = 'upperarm'+side
        w = .259 if helm else .216
        for i in range(2):
            x = s*(.406-i*.039)
            y = 1.12+i*.103
            r = w*(1.04-i*.062)
            loft(b,plate,[(y,r,r,x,0),(y+.07,r*.95,r*.97,x,0),
                          (y+.143,r*.59,r*.64,x,0)],10)
            loft(b,gold,[(y-.018,r*1.016,r*1.017,x,0),(y+.016,r*1.035,r*1.037,x,0),
                         (y+.036,r*.99,r,x,0)],10)
        cut(b,gold,s*.369,1.355,0,.114,.044,.127,8)
        cut(b,jewel,s*.369,1.39,0,.078,.048,.084,6)
        for j in [-1,1]:
            cut(b,edge,s*.48,1.27,j*w*.72,.034,.038,.034,5)
        for i in range(2):
            cut('lowerarm'+side,plate if i else gold,s*(.53+i*.044),1.11,0,.039,.151,.146,8)
        cut('lowerleg'+side,plate,s*.17,.235,.121,.114,.116,.051,6)
        cut('lowerleg'+side,gold,s*.17,.253,.174,.049,.068,.021,4)
        cut('spine',leather,s*.254,.678,.119,.086,.108,.08,6)
        cut('spine',gold,s*.254,.683,.199,.039,.041,.018,4)
        # Crest at the back of the hood, raised above the silhouette.
        if name!='Skeleton_Minion':
            loft(H,gold,[(1.35,.023,.017,s*.105,-.352),(1.701,.03,.024,s*.214,-.365),
                         (1.877,.026,.019,s*.177,-.31),(1.956,.014,.014,s*.065,-.247)],5)
        if name == 'Ranger' or rogue:
            for i in range(2):
                loft(H,edge if i else gold,[(1.546,.02,.02,s*.298,-.131),
                     (1.744,.06,.065,s*(.33+i*.048),-.14),(1.973-i*.112,0,0,s*(.43+i*.045),-.29)],5)
        if dead:
            loft(b,skin,[(1.18,.063,.072,s*.5,-.113),(1.35,.042,.048,s*.61,-.145),
                         (1.44,0,0,s*.677,-.21)],6)
    if helm:
        for k in range(3):
            loft(H,'ea4a28' if not dead else '8652bf',[(1.91,.029,.04,0,-.19),
                 (2.18,.048,.066,0,-.28-k*.075),(2.35-.093*k,0,0,0,-.51-.098*k)],6)
    if mage:
        for s in [-1,1]:
            loft(H,gold,[(1.86,.05,.05,s*.32,-.028),(2.023,.038,.045,s*.26,-.15),
                         (2.22,0,0,s*.282,-.249)],6)
    return vertices


def build(src,dest):
    name = Path(dest).stem
    old,buf = read_glb(src)
    skin = old['skins'][0]
    ids = skin['joints']
    nodes = [old['nodes'][i].copy() for i in ids]
    for n in nodes:
        children = [ids.index(i) for i in n.pop('children',[]) if i in ids]
        if children:
            n['children'] = children
    vertices = sculpt(name,[n['name'] for n in nodes])
    acc = old['accessors'][skin['inverseBindMatrices']]
    view = old['bufferViews'][acc['bufferView']]
    off = view.get('byteOffset',0)+acc.get('byteOffset',0)
    data = buf[off:off+64*len(ids)]
    views = [dict(buffer=0,byteLength=len(data))]
    access = [dict(bufferView=0,componentType=5126,count=len(ids),type='MAT4')]
    attrs = {}
    for key,start,count in [('POSITION',0,3),('NORMAL',3,3),('COLOR_0',6,4),('JOINTS_0',10,4),('WEIGHTS_0',14,4)]:
        block = b''.join(struct.pack('<3f' if count==3 else '4B',*v[start:start+count]) for v in vertices)
        attrs[key] = len(access)
        a = dict(bufferView=len(views),componentType=5126 if count==3 else 5121,count=len(vertices),type='VEC'+str(count))
        if key in ('COLOR_0','WEIGHTS_0'):
            a['normalized'] = True
        if key=='POSITION':
            for f in (min,max):
                a[f.__name__] = [f(v[i] for v in vertices) for i in range(3)]
        access.append(a)
        views.append(dict(buffer=0,byteOffset=len(data),byteLength=len(block),target=34962))
        data += block
    root = next(i for i,n in enumerate(nodes) if n['name']=='root')
    model = dict(asset=dict(version='2.0',generator='Blackwick Ember Crown'),scene=0,
        scenes=[dict(nodes=[root,len(nodes)])],nodes=nodes+[dict(name=name,mesh=0,skin=0)],
        skins=[dict(joints=list(range(len(ids))),inverseBindMatrices=0,skeleton=root)],
        meshes=[dict(primitives=[dict(attributes=attrs,material=0)])],
        materials=[dict(name=name,pbrMetallicRoughness=dict(metallicFactor=0,roughnessFactor=.85))],
        accessors=access,bufferViews=views)
    write_glb(dest,model,data)


def add_armament(name, doc, builder):
    vertices = sculpt(name,['head'])
    attrs = {}
    for k,start,width in [('POSITION',0,3),('NORMAL',3,3),('COLOR_0',6,4)]:
        packed = b''.join(struct.pack('<3f' if width==3 else '4B',*v[start:start+width]) for v in vertices)
        attrs[k] = len(builder.accessors)
        a = dict(bufferView=builder.add_view(packed,34962),count=len(vertices),type='VEC'+str(width),
                 componentType=5126 if width==3 else 5121)
        if width==4:
            a['normalized'] = True
        if k=='POSITION':
            for f in (min,max):
                a[f.__name__] = [f(v[i] for v in vertices) for i in range(3)]
        builder.accessors.append(a)
    if not doc['materials']:
        doc['materials'].append(dict(name='Enamel',pbrMetallicRoughness=dict(metallicFactor=0)))
    doc['scenes'][0]['nodes'].append(len(doc['nodes']))
    doc['nodes'].append(dict(name='prop_'+name,mesh=len(doc['meshes'])))
    doc['meshes'].append(dict(primitives=[dict(attributes=attrs,material=0)]))
