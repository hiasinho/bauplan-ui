# Blender 5: blender -b -t 8 -P site/instrument.py -- 1800 30
import bpy as b, math, sys, os, random
from mathutils import Vector
from math import sin, cos, pi
argv=sys.argv[sys.argv.index('--')+1:]
size=int(argv[0]) if argv else 1400
samples=int(argv[1]) if len(argv)>1 else 28
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=samples
scene.cycles.use_denoising=True
scene.cycles.max_bounces=5
scene.cycles.transparent_max_bounces=4
scene.render.film_transparent=True
scene.render.resolution_x=size
scene.render.resolution_y=int(size*.805)
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.world=b.data.worlds.new('Studio')
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.82,.85,.93,1)
scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.45

def mat(name,c,r=.42,metal=0,emit=0):
    m=b.data.materials.new(name);m.use_nodes=True;p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*c,1);p.inputs['Roughness'].default_value=r;p.inputs['Metallic'].default_value=metal
    if emit:
        p.inputs['Emission Color'].default_value=(*c,1);p.inputs['Emission Strength'].default_value=emit
    return m
body=mat('Porcelain',(.79,.762,.69),.38);cream=mat('Key',(.97,.954,.882));light=mat('Satin',(.64,.62,.56));gray=mat('Silver',(.55,.54,.52),.26,.72);edge=mat('Pewter',(.17,.17,.16));char=mat('Charcoal',(.023,.024,.023));black=mat('Black',(.003,.003,.003),.58);rubber=mat('Ink',(.017,.017,.016),.48);printmat=mat('Label',(.055,.058,.056));led=mat('LED',(1,.075,.002),.34,0,1.0);orange=mat('Tangerine',(1,.049,.001),.34,0,.04);white=mat('Print',(1,1,.97),.33,0,.35);grid=mat('Screen',(.043,.047,.045));rim=mat('Rim',(.36,.34,.30));red=mat('Ember',(.49,.024,.001))

def decorate(o,m,bev=0,segments=4):
    o.data.materials.append(m)
    if bev:
        mod=o.modifiers.new('Soft edge','BEVEL');mod.width=bev;mod.segments=segments;mod.harden_normals=True;mod.limit_method='ANGLE';mod.angle_limit=.4
        for f in o.data.polygons:f.use_smooth=True
        n=o.modifiers.new('Normals','WEIGHTED_NORMAL');n.keep_sharp=True
    return o

def block(x,y,z,w,h,d,m,r=.06,bev=.016,angle=0):
    r=min(r,h/2-.0001,w/2-.0001);pts=[]
    for i,(xx,yy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
        for j in range(13):
            a=(i+j/12)*pi/2
            pts.append(((w/2-r)*xx+r*cos(a),(h/2-r)*yy+r*sin(a)))
    N=len(pts);verts=[(*p,zz) for zz in [-d/2,d/2] for p in pts]
    faces=[tuple(reversed(range(N))),tuple(range(N,2*N))]+[(i,(i+1)%N,(i+1)%N+N,i+N) for i in range(N)]
    mesh=b.data.meshes.new('R');mesh.from_pydata(verts,[],faces);mesh.update();o=b.data.objects.new('Machined',mesh);scene.collection.objects.link(o)
    o.location=(x,y,z);o.rotation_euler.z=angle
    return decorate(o,m,min(bev,d*.46,r*.88))

def disc(x,y,z,r,h,m,bev=.008):
    b.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=h,location=(x,y,z));return decorate(b.context.object,m,min(h*.42,bev))

def line(x,y,z,w,h,m=printmat,angle=0):return block(x,y,z,w,h,.006,m,.02,0,angle)
fonts={}
def text(x,y,z,s,size=.1,m=printmat,center=False,font='LiberationMono-Bold'):
    if font not in fonts: fonts[font]=b.data.fonts.load('/usr/share/fonts/truetype/liberation/'+font+'.ttf')
    curve=b.data.curves.new('Ink','FONT');curve.body=s;curve.font=fonts[font];curve.align_y='CENTER';curve.align_x='CENTER' if center else 'LEFT';curve.size=size
    o=b.data.objects.new('Print',curve);scene.collection.objects.link(o);o.location=(x,y,z);o.data.materials.append(m)

def logo(x,y,z,scale,m):
    for i,h in enumerate([.19,.39,.56,.4,.22]):block(x+(i-2)*.116*scale,y,z,.079*scale,h*scale,.012,m,.04*scale,.003)

def triangle(x,y,z,r,m):
    v=[(x+r,y,z),(x-r*.66,y+r*.92,z),(x-r*.66,y-r*.92,z)]
    mesh=b.data.meshes.new('triangle');mesh.from_pydata(v,[],[(0,1,2)]);mesh.update();o=b.data.objects.new('Play',mesh);scene.collection.objects.link(o);o.data.materials.append(m)

# Three-part enclosure, visible seams, screws and side connectors
block(0,0,-.57,6.42,4.00,.40,light,.41,.13)
block(0,0,-.39,6.39,3.98,.08,edge,.40,.022)
block(0,0,-.17,6.46,4.06,.40,body,.42,.094)
for i in [-1,1]:
    for j in [-1,1]:
        x,y=i*2.965,j*1.745
        disc(x,y,.031,.072,.008,rim);disc(x,y,.037,.056,.01,gray);line(x,y,.044,.08,.012,edge,.52*i)
for i in range(13):
    block(-2.74+i*.094,-2.015,-.175,.038,.045,.147,rubber,.018,.009)
for x in [1.73,2.24]:
    o=disc(x,-2.022,-.18,.13,.033,gray);o.rotation_euler.x=pi/2
    o=disc(x,-2.041,-.18,.097,.012,black);o.rotation_euler.x=pi/2
block(.12,-2.021,-.177,.48,.045,.106,rubber,.018,.01)
# silkscreen
logo(-2.555,1.64,.038,.52,orange);text(-2.335,1.628,.039,'Timbre',.353,char,False,'LiberationSans-Bold')
text(.54,1.645,.038,'TM-01   /   STEREO',.124)
for j in range(4):
    for i in range(8):disc(2.07+i*.087,1.515+j*.081,.034,.023,.006,edge,0)
# sunk instrument display
block(-1.04,.52,.034,3.39,1.59,.043,light,.18,.019)
block(-1.04,.52,.061,3.34,1.54,.063,char,.157,.029)
block(-1.04,.52,.092,3.19,1.391,.014,black,.107,.005)
text(-2.402,1.012,.104,'01   GOLDEN HOUR',.135,cream);text(.18,1.012,.104,'1:24',.139,cream)
for i in range(60):
    x=-2.392+i*.046
    v=.036+(.54+.46*sin(i*1.4)**2)*(.61*math.exp(-((i-12)/4.3)**2)+.32*math.exp(-((i-24)/4)**2)+.70*math.exp(-((i-36)/6)**2)+.41*math.exp(-((i-48)/3.7)**2))
    line(x,.51,.104,.027,v,led)
    line(x,.018,.104,.014,.078 if i%5==0 else .03,gray if i%5==0 else edge)
# scalloped level dial
cx,cy=1.75,.51
for i in range(31):
    a=(225-9*i)*pi/180;d=.934 if i%5==0 else .899
    line(cx+cos(a)*d,cy+sin(a)*d,.036,.14 if i%5==0 else .08,.026 if i%5==0 else .014,char,a)
disc(cx,cy,.052,.795,.039,light);disc(cx,cy,.072,.756,.05,black);disc(cx,cy,.17,.701,.203,char,.03)
disc(cx,cy,.345,.693,.39,char,.045)
for i in range(96):
    a=2*pi*i/96
    block(cx+.693*cos(a),cy+.693*sin(a),.345,.029,.018,.31,rubber,.008,.004,a)
disc(cx,cy,.536,.645,.019,black);disc(cx,cy,.54,.62,.025,char,.012)
a=1.06;line(cx+.481*cos(a),cy+.481*sin(a),.555,.24,.046,white,a)
text(cx,-.242,.042,'LEVEL',.119,char,True)
# bottom transport
for i in range(5):
    x=-2.2+i*1.10;y=-1.118
    block(x,y,.049,1.014,1.006,.067,rim,.181,.019)
    block(x,y,.081,.983,.976,.065,black,.173,.018)
    color=[orange,cream,cream,cream,cream][i];base=red if not i else light
    block(x,y,.196,.907,.902,.273,base,.153,.041)
    block(x,y,.31,.911,.893,.194,color,.156,.068)
    z=.413
    if i==0:logo(x,y,z,.94,white)
    if i==1:
        for delta in [-.127,.127]:
            line(x+delta,y,z,.046,.34,char);disc(x+delta,y+delta*.42,z+.005,.066,.01,char,0)
        line(x,y,z,.046,.34,char);disc(x,y-.10,z+.005,.066,.01,char,0)
    if i==2:triangle(x,y,z,.207,char)
    if i==3:
        for delta in [-.078,.078]:line(x+delta,y,z,.086,.32,char)
    if i==4:disc(x,y,z,.164,.011,orange)
# accent LED
for i in range(3):disc(-2.50+.1*i,-.386,.039,.025,.01,led if not i else rim)
line(.24,-.41,.035,4.97,.012,rim)
for i in range(4):disc(2.35*(-1)**i,1.53*(-1)**(i//2),-.80,.189,.10,rubber,.04)
# transparent floor with contact shadow
b.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.865));floor=b.context.object;floor.hide_render=True

def orient(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def area(loc,power,size,col):
    data=b.data.lights.new('Softbox','AREA');data.energy=power;data.shape='DISK';data.size=size;data.color=col
    o=b.data.objects.new('Softbox',data);scene.collection.objects.link(o);o.location=loc;orient(o,(0,0,0))
area((-4,4,9),920,5,(1,.96,.89));area((5,-1,6),320,5,(.88,.92,1));area((-3,-4,4),140,4,(1,.95,.9))
b.ops.object.camera_add(location=(-5.8,-12,14.4));cam=b.context.object;cam.data.type='ORTHO';cam.data.ortho_scale=8.38;orient(cam,(0,0,-.3));scene.camera=cam
scene.render.filepath=os.path.abspath('build/instrument.png');b.ops.render.render(write_still=True)
