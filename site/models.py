"""Rebuild the four-color workshop miniatures with Blender 5 on the CPU.
Run: blender -b -P site/models.py
Then: uv run --with pillow python studio/art/make_art.py
"""
import bpy as b, os, math as m
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES';s.cycles.samples=6 if os.getenv('FAST') else 40;s.cycles.use_denoising=True;s.cycles.max_bounces=4
s.render.resolution_x=1536;s.render.resolution_y=1110;s.render.resolution_percentage=40 if os.getenv('FAST') else 100
s.view_settings.view_transform='Khronos PBR Neutral'
s.world=b.data.worlds.new('studio');s.world.use_nodes=True;s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.85,.89,1,1);s.world.node_tree.nodes.get('Background').inputs[1].default_value=.51

def material(name,color,rough=.52,metal=0,grain=0):
 a=b.data.materials.new(name);a.use_nodes=True;t=a.node_tree;n=t.nodes;p=n.get('Principled BSDF');p.inputs[0].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
 if grain:
  noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=grain;noise.inputs['Detail'].default_value=2
  bump=n.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.26;bump.inputs['Distance'].default_value=.009;t.links.new(noise.outputs[0],bump.inputs['Height']);t.links.new(bump.outputs[0],p.inputs['Normal']);t.links.new(n.new('ShaderNodeTexCoord').outputs['Object'],noise.inputs['Vector'])
 return a
paper=material('stock',(.85,.805,.711),.8,0,20);graph=material('graph',(.57,.59,.56));ink=material('ink',(.058,.059,.054));red=material('vermilion',(.88,.054,.009),.39,0,27);blue=material('ultramarine',(.013,.065,.51),.4,0,27);black=material('carbon',(.014,.017,.018),.44,0,24);steel=material('ruler',(.61,.62,.62),.44,.78,40)
def part(obj,mat,bevel):
 obj.data.materials.append(mat)
 if bevel:
  q=obj.modifiers.new('edge','BEVEL');q.width=bevel;q.segments=6;q.harden_normals=True;obj.modifiers.new('normal','WEIGHTED_NORMAL')
 return obj

def rect(x,y,z,w,h,d,mat,bevel=0):
 b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z+d/2));o=b.context.object;o.scale=(w,h,d);b.ops.object.transform_apply(location=False,rotation=False,scale=True);return part(o,mat,bevel)

def bowl(x,y,w,h,d,mat):
 r=h/2;c=x+w-r;pts=[(x,y-r)]+[(c+r*m.cos(i*m.pi/96),y+r*m.sin(i*m.pi/96)) for i in range(-48,49)]+[(x,y+r)];n=len(pts);mesh=b.data.meshes.new('D');mesh.from_pydata([(a,b,z) for z in [.003,d] for a,b in pts],[],[list(reversed(range(n))),list(range(n,n*2))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]);o=b.data.objects.new('Bowl',mesh);s.collection.objects.link(o);part(o,mat,.058)

def lines(mat,w):
 c=b.data.curves.new('line','CURVE');c.dimensions='3D';c.bevel_depth=w/2;c.bevel_resolution=0;o=b.data.objects.new('line',c);s.collection.objects.link(o);part(o,mat,0)
 def draw(*pts,z=.0004):
  l=c.splines.new('POLY');l.points.add(len(pts)-1)
  for p,xy in zip(l.points,pts):p.co=(*xy,z,1)
 return draw
font=b.data.fonts.load('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf')
def label(x,y,t,size=.24,ang=0,z=.002):
 c=b.data.curves.new('type','FONT');c.body=t;c.size=size;c.font=font;c.align_x='CENTER';c.align_y='CENTER';o=b.data.objects.new('type',c);o.location=(x,y,z);o.rotation_euler.z=ang;s.collection.objects.link(o);part(o,ink,0)

def roundcol(x,y,z,r,h,mat,bevel=.012):
 b.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=h,location=(x,y,z+h/2));part(b.context.object,mat,bevel)
def look(o,at=(0,0,0)):o.rotation_euler=(Vector(at)-o.location).to_track_quat('-Z','Y').to_euler()
def studio(campos,scale,focus,sunpos,power,ang,fill=160):
 b.ops.object.camera_add(location=campos);cam=b.context.object;s.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=scale;look(cam,focus)
 b.ops.object.light_add(type='SUN',location=sunpos);sun=b.context.object;sun.data.energy=power;sun.data.angle=ang;look(sun)
 b.ops.object.light_add(type='AREA',location=(-6,-3,11));l=b.context.object;l.data.energy=fill;l.data.shape='DISK';l.data.size=9;look(l)
def railing(a,d,y,z):
 for i in range(8):roundcol(a+(d-a)*i/7,y,z,.014,.44,ink)
 for h in [.22,.44]:rect((d+a)/2,y,z+h,d-a,.028,.03,ink)
white=material('porcelain',(.94,.92,.86),.84,0,45)
sand=material('buff',(.68,.57,.4),.84,0,29)
glass=material('smoke',(.045,.072,.089),.25,.25)
def front(x,y,z,w,h,n):
 rect(x,y,z,w,.06,h,glass,.007)
 for i in range(n+1):rect(x-w/2+w*i/n,y-.04,z,.037,.04,h,black)
 for f in [0,.68,.98]:rect(x,y-.04,z+h*f,w,.05,.034,black)
def stair(x,y,z,w,n,h,d,mat):
 for i in range(n): rect(x,y+i*d,z,w,d+.003,(i+1)*h,mat,.006)
def blocks(view):
 rect(0,0,-.12,45,45,.12,paper)
 g=lines(graph,.009);f=lines(ink,.011);k=lines(ink,.022)
 for i in range(-32,33):
  v=i*.5;g((v,-15),(v,15));g((-15,v),(15,v))
 for x in [-4.3,-1.7,1.8,4.3]:f((x,-5.22),(x,5.25))
 for y in [-3.1,-.25,.25,3.1]:f((-6.1,y),(6.4,y))
 for x in [-4.3,4.3,-1.7,1.8]:
  for y in [-3.1,3.1]:k((x-.14,y),(x+.14,y));k((x,y-.14),(x,y+.14))
 def dim(a,d,y,t):
  f((a,y),(d,y));label((a+d)/2,y+.2,t,.29)
  for x in [a,d]:k((x-.09,y-.09),(x+.09,y+.09))
 dim(-4.3,-1.7,-3.96,'26');dim(-1.7,1.8,-3.96,'35');dim(1.8,4.3,-3.96,'25')
 f((-5,-3.1),(-5,3.1));label(-5.2,0,'62',.29,m.pi/2)
 for y in [-3.1,3.1]:k((-5.1,y-.1),(-4.9,y+.1))
 rect(0,0,.01,8.35,5.9,.15,white,.025)
 rect(0,0,.16,8.3,5.85,.055,sand,.018)
 rect(-1.7,.32,.215,3.85,3.85,2.1,white,.025)
 front(-1.66,-1.62,.25,3.35,1.65,7)
 rect(-1.65,-1.7,1.98,3.97,.45,.085,white,.018)
 rect(-2.87,.55,2.3,1.52,3.26,1.48,red,.042)
 for y in [-.82,.11,1.06,2.08]:roundcol(-1.24,y,2.28,.05,1.11,ink)
 rect(-1.67,.46,3.39,1.45,3.82,.12,white,.018)
 railing(-2.03,-.01,-1.46,2.32)
 rect(-1.77,.3,2.14,4.28,4.28,.18,white,.025)
 rect(.33,1.14,.215,1.65,2.55,4.3,red,.04)
 rect(.33,-.141,2.75,.88,.03,1.34,glass,.006)
 for i in range(6):rect(.33,-.17,2.75+i*.25,.9,.03,.025,ink)
 rect(.33,1.14,4.515,1.54,2.44,.05,red,.01)
 roundcol(2.35,1.65,.215,1.18,2.08,blue,.028)
 roundcol(2.35,1.65,2.29,1.20,.155,white,.022)
 rect(1.28,-.48,.215,1.52,2.25,2.09,blue,.025)
 rect(.26,-1.61,.215,1.36,.1,1.82,ink,.01)
 rect(.28,-1.72,.215,.91,.14,1.79,red,.016)
 rect(.59,-1.81,.89,.032,.08,.42,steel,.01)
 rect(.48,-1.85,1.98,2.24,1.07,.115,black,.012)
 stair(.31,-2.8,.22,1.74,5,.066,.235,white)
 stair(2.68,-2.38,.22,1.24,15,.15,.235,white)
 rect(3.64,-.47,.22,.21,3.64,2.18,white,.015)
 rect(2.66,1.79,.22,1.98,1.28,2.18,white,.015)
 rect(2.22,1.72,2.42,2.78,1.07,.08,white,.016)
 railing(1.31,2.02,1.35,2.50)
 if view == 'plan':
  studio((0,-.0001,22),12.8,(0,0,0),(-3,-3,13),2.45,.11)
 elif view == 'elevation':
  studio((-1,-24,5.5),12.2,(0,0,1.84),(-6,-5,9),2.85,.10)
 else:
  studio((9,-15,12),13.45,(0,0,1.49),(-6,-5,9),2.85,.10)
def arch(x,y,z,r,H,t,depth,mat):
 pts=[(-r-t,0),(-r,0)]+[(r*m.cos(i*m.pi/64),H+r*m.sin(i*m.pi/64)) for i in range(64,-1,-1)]+[(r,0),(r+t,0)]+[((r+t)*m.cos(i*m.pi/64),H+(r+t)*m.sin(i*m.pi/64)) for i in range(65)]
 # extrude a continuous round arch
 n=len(pts);mesh=b.data.meshes.new('arch');mesh.from_pydata([(x+a,y+v,z+c) for v in [-depth/2,depth/2] for a,c in pts],[],[list(range(n)),list(reversed(range(n,n*2)))]+[(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)]);o=b.data.objects.new('vault',mesh);s.collection.objects.link(o);part(o,mat,.017)
def court():
 clay=material('fired clay',(.52,.141,.058),.91,0,35)
 stone=material('limestone',(.8,.664,.477),.92,0,18)
 linen=material('linen',(.74,.608,.426),.94,0,28)
 brass=material('brass',(.65,.39,.166),.33,.75)
 for a in [clay,stone,linen]:
  n=a.node_tree.nodes
  n.get('Bump').inputs['Distance'].default_value=.045;n.get('Bump').inputs['Strength'].default_value=.43
 rect(0,0,-.2,44,44,.2,linen)
 rect(0,0,.01,8.45,5.9,.22,stone,.022)
 rect(-.78,.6,.23,5.48,3.64,1.13,stone,.02)
 stair(.4,-2.72,.23,2.05,7,.1614,.233,stone)
 arch(-1.48,1.21,1.36,1.16,1.6,.68,2.42,clay)
 arch(1.12,1.21,1.36,.75,1.13,.4,2.42,stone)
 rect(2.59,.43,.23,1.12,3.64,3.37,clay,.028)
 for i in range(13):rect(2.09+i*.084,-1.41,.23,.041,.087,3.36,clay,.009)
 roundcol(-2.31,-1.73,.23,1.02,.16,clay,.018)
 b.ops.mesh.primitive_uv_sphere_add(segments=72,ring_count=48,radius=.72,location=(-2.31,-1.73,1.105));part(b.context.object,brass,0);b.ops.object.shade_smooth()
 roundcol(3.39,-1.64,.23,.43,.94,stone,.017)
 s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.85,.825,.81,1);s.world.node_tree.nodes.get('Background').inputs[1].default_value=.34
 studio((7.7,-17,9),12.78,(0,0,1.96),(-7,-5,7.8),3.12,.083,140)

def pavilion():
 rect(0,0,-.1,45,45,.1,graph)
 rect(0,0,.001,8,5.9,.2,white,.022)
 rect(-.3,.3,.2,6.45,3.8,.26,blue,.018)
 front(-.3,-1.62,.46,6.38,1.98,14)
 rect(-.28,.32,2.44,6.8,4.35,.17,white,.016)
 for i in range(10):
  rect(2.92,-1.58+.396*i,.46,.08,.048,1.98,black,.008)
 rect(2.88,.21,.46,.05,3.77,1.98,glass)
 rect(-1.68,.7,2.61,1.67,3.22,.95,blue,.02)
 rect(-.47,.7,2.61,.62,3.22,.95,blue,.02)
 for i in range(8):rect(.01+.36*i,.7,2.61,.105,3.22,.35,white,.018)
 stair(1.03,-2.62,.2,2.87,4,.065,.247,white)
 roundcol(-2.01,-1.94,.2,.77,3.94,red,.02)
 roundcol(-2.01,-1.94,4.14,.773,.085,black,.02)
 studio((9,-16,10),11.91,(0,0,1.55),(-5,-6,9),2.73,.14)

for name in os.getenv('MODELS','model plan elevation studio court pavilion').split():
 for obj in list(s.objects):
  b.data.objects.remove(obj,do_unlink=True)
 if name=='court':court()
 elif name=='pavilion':pavilion()
 else:blocks(name)
 if name=='studio':
  s.camera.location=(-4,-17,5.1)
  look(s.camera,(-.7,-.6,2.1))
  s.camera.data.ortho_scale=6.7
 s.render.filepath=os.path.abspath('build/models/'+name+'.png')
 b.ops.render.render(write_still=True)
