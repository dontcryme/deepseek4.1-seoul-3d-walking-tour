# gen_character.py — armature-rigged rounded humanoid with walk+idle clips -> GLB
# Uses SKINNING (vertex groups + armature modifier) so glTF preserves mesh positions
# and joint transforms correctly (empty/shared-action and bone-parenting both corrupted
# the export). Run: blender --background --python gen_character.py
import bpy, math, sys
from mathutils import Vector, Matrix

OUT = "/mnt/d/test_portal/copy_world/public/models/character.glb"
argv = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
if argv and argv[0] == "--out":
    OUT = argv[1]

bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, color, rough=0.7, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m

M = {
    "skin":  mat("skin",  (0.95, 0.78, 0.62)),
    "hair":  mat("hair",  (0.17, 0.17, 0.21)),
    "shirt": mat("shirt", (0.51, 0.75, 0.74)),
    "pants": mat("pants", (0.30, 0.36, 0.42)),
    "shoe":  mat("shoe",  (0.24, 0.26, 0.30)),
    "eye":   mat("eye",   (0.06, 0.06, 0.08)),
}

def sphere(name, loc, scale, material, seg=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg//2, radius=1.0, location=loc)
    o = bpy.context.active_object; o.name = name; o.scale = scale
    o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth = True
    return o

def bevelbox(name, loc, size, material, bevel=0.05):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    o = bpy.context.active_object; o.name = name
    o.scale = (size[0]/2, size[1]/2, size[2]/2)
    bpy.ops.object.transform_apply(scale=True)
    mod = o.modifiers.new("bev", 'BEVEL'); mod.width = bevel; mod.segments = 3
    bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.materials.append(material)
    for p in o.data.polygons: p.use_smooth = True
    return o

# ---- build meshes at WORLD positions (z-up; feet at z=0), then bake to world coords ----
head_mesh = sphere("head_mesh", (0,0,1.40), (0.22,0.20,0.22), M["skin"])
hair_mesh = sphere("hair_mesh", (0,0.01,1.45), (0.235,0.225,0.20), M["hair"])
eyeL = sphere("eyeL", (0.07,-0.16,1.42), (0.028,0.028,0.045), M["eye"], seg=12)
eyeR = sphere("eyeR", (-0.07,-0.16,1.42), (0.028,0.028,0.045), M["eye"], seg=12)
torso = bevelbox("torso_mesh", (0,0,1.02), (0.40,0.24,0.46), M["shirt"], bevel=0.08)
bpy.context.view_layer.objects.active = torso
for v in torso.data.vertices:
    if v.co.z > 0.16: v.co.x *= 0.82; v.co.y *= 0.86

def build_arm(side):
    s = 1 if side == "L" else -1
    up = sphere("uparm_mesh"+side, (0.26*s,0,1.16), (0.085,0.085,0.20), M["shirt"])
    fore = sphere("fore_mesh"+side, (0.27*s,0,0.82), (0.072,0.072,0.19), M["skin"])
    hand = sphere("hand_mesh"+side, (0.275*s,0,0.60), (0.07,0.07,0.09), M["skin"], seg=16)
    return up, fore, hand

def build_leg(side):
    s = 1 if side == "L" else -1
    th = sphere("thigh_mesh"+side, (0.10*s,0,0.62), (0.10,0.10,0.22), M["pants"])
    sh = sphere("shin_mesh"+side, (0.105*s,0,0.28), (0.085,0.085,0.20), M["pants"])
    ft = bevelbox("foot_mesh"+side, (0.11*s,-0.05,0.05), (0.13,0.26,0.10), M["shoe"], bevel=0.03)
    return th, sh, ft

upL, foreL, handL = build_arm("L")
upR, foreR, handR = build_arm("R")
thL, shL, ftL = build_leg("L")
thR, shR, ftR = build_leg("R")

# bake object transforms into vertices so meshes live in world space (needed for skinning)
all_meshes = [head_mesh,hair_mesh,eyeL,eyeR,torso,upL,foreL,handL,upR,foreR,handR,thL,shL,ftL,thR,shR,ftR]
for o in all_meshes:
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)

# ---- armature ----
arm_data = bpy.data.armatures.new("rig")
arm = bpy.data.objects.new("rig", arm_data)
bpy.context.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')

def bone(name, head, tail, parent=None):
    b = arm_data.edit_bones.new(name)
    b.head = Vector(head); b.tail = Vector(tail)
    if parent: b.parent = arm_data.edit_bones[parent]
    return b

bone("hips",  (0,0,0.82), (0,0,0.98))
bone("spine", (0,0,0.98), (0,0,1.22), "hips")
bone("headb", (0,0,1.22), (0,0,1.52), "spine")
bone("upper_arm.L", (0.24,0,1.10), (0.27,0,0.78), "spine")
bone("forearm.L",   (0.27,0,0.78), (0.28,0,0.50), "upper_arm.L")
bone("upper_arm.R", (-0.24,0,1.10), (-0.27,0,0.78), "spine")
bone("forearm.R",   (-0.27,0,0.78), (-0.28,0,0.50), "upper_arm.R")
bone("thigh.L", (0.10,0,0.80), (0.105,0,0.42), "hips")
bone("shin.L",  (0.105,0,0.42), (0.11,0,0.06), "thigh.L")
bone("thigh.R", (-0.10,0,0.80), (-0.105,0,0.42), "hips")
bone("shin.R",  (-0.105,0,0.42), (-0.11,0,0.06), "thigh.R")
bpy.ops.object.mode_set(mode='OBJECT')

# ---- skin each mesh to one bone (rigid skinning) ----
def skin_mesh(obj, bone_name):
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    mod = obj.modifiers.new("arm", 'ARMATURE'); mod.object = arm
    obj.parent = arm

skin_mesh(head_mesh,"headb"); skin_mesh(hair_mesh,"headb"); skin_mesh(eyeL,"headb"); skin_mesh(eyeR,"headb")
skin_mesh(torso,"spine")
skin_mesh(upL,"upper_arm.L"); skin_mesh(foreL,"forearm.L"); skin_mesh(handL,"forearm.L")
skin_mesh(upR,"upper_arm.R"); skin_mesh(foreR,"forearm.R"); skin_mesh(handR,"forearm.R")
skin_mesh(thL,"thigh.L"); skin_mesh(shL,"shin.L"); skin_mesh(ftL,"shin.L")
skin_mesh(thR,"thigh.R"); skin_mesh(shR,"shin.R"); skin_mesh(ftR,"shin.R")

# ---- animation (pose bones) ----
scene = bpy.context.scene; scene.render.fps = 24
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
PB = arm.pose.bones

def krot(bone, f, rx=0, ry=0, rz=0):
    pb = PB[bone]; pb.rotation_mode = 'XYZ'
    pb.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
    pb.keyframe_insert("rotation_euler", frame=f)

def walk_pose(f):
    t = (f % 24)/24.0
    ang = math.sin(2*math.pi*t)
    kneeL = max(0.0, math.sin(2*math.pi*t + math.pi*0.5))
    kneeR = max(0.0, math.sin(2*math.pi*t - math.pi*0.5))
    krot("thigh.L", f, rx=ang*30); krot("thigh.R", f, rx=-ang*30)
    krot("shin.L", f, rx=kneeL*38); krot("shin.R", f, rx=kneeR*38)
    krot("upper_arm.L", f, rx=-ang*24); krot("upper_arm.R", f, rx=ang*24)
    krot("forearm.L", f, rx=-max(0,-ang)*16); krot("forearm.R", f, rx=-max(0,ang)*16)
    krot("spine", f, rz=ang*4, ry=ang*2)
    krot("headb", f, ry=-ang*3)

def idle_pose(f):
    t = (f % 48)/48.0
    b = math.sin(2*math.pi*t)
    krot("thigh.L", f); krot("thigh.R", f); krot("shin.L", f); krot("shin.R", f)
    krot("upper_arm.L", f, rx=b*3); krot("upper_arm.R", f, rx=-b*3)
    krot("forearm.L", f); krot("forearm.R", f)
    krot("spine", f, rx=b*1.5); krot("headb", f, ry=b*4)

def build_action(name, frames, pose_fn):
    act = bpy.data.actions.new(name)
    if arm.animation_data is None: arm.animation_data_create()
    arm.animation_data.action = act
    for f in frames: pose_fn(f)
    return act

def stash(name, act):
    adt = arm.animation_data
    tr = adt.nla_tracks.new(); tr.name = name
    st = tr.strips.new(name, 0, act)
    if hasattr(st, "action_slot") and getattr(act, "slots", None):
        try: st.action_slot = act.slots[0]
        except Exception: pass
    adt.action = None

walk = build_action("walk", range(0,25), walk_pose)
stash("walk", walk)
idle = build_action("idle", range(0,49), idle_pose)
stash("idle", idle)

bpy.ops.object.mode_set(mode='OBJECT')

# ---- export ----
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True,
    export_animations=True, export_apply=False,
    export_skins=True,
    export_animation_mode='ACTIONS',
)
print("EXPORTED", OUT)
