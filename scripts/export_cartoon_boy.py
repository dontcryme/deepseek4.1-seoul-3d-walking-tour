import bpy, sys, os

path = sys.argv[-1]
out = sys.argv[-2]
bpy.ops.wm.open_mainfile(filepath=path)

# 1) Delete widget/helper meshes and the UNFITTED (floating) hair/shirt
DROP_PREFIXES = ('cs_', 'WGT-rig_', 'WGT_rig_')
DROP_EXACT = {'AxelHair', 'Toon_Shirt_A'}
dropped = []
for o in list(bpy.data.objects):
    if o.type == 'MESH' and (o.name in DROP_EXACT or o.name.startswith(DROP_PREFIXES)):
        dropped.append(o.name)
        bpy.data.objects.remove(o, do_unlink=True)
print("DROPPED:", len(dropped))

# 2) Keep only the fitted character meshes + armature; remove anything else
keep_names = {'CC_Game_Body','Varun___Hair','TSHIRT','CC_Base_Eye','CC_Base_Teeth',
              'CC_Eye lash','CC_Game_Tongue','Jeans','Toon_Eyebrows_E','Toon_Sneakers'}
for o in list(bpy.data.objects):
    if o.type == 'ARMATURE':
        continue
    if o.type == 'MESH' and o.name in keep_names:
        continue
    if o.name not in keep_names:
        bpy.data.objects.remove(o, do_unlink=True)

# 3) Decimate the huge hair (373K verts) down to game-friendly size
hair = bpy.data.objects.get('Varun___Hair')
if hair:
    # ensure object mode
    bpy.context.view_layer.objects.active = hair
    for o in bpy.data.objects: o.select_set(False)
    hair.select_set(True)
    mod = hair.modifiers.new('Decimate', 'DECIMATE')
    mod.ratio = 0.06   # ~373K -> ~22K verts
    bpy.ops.object.modifier_apply(modifier=mod.name)
    print("HAIR after decimate verts:", len(hair.data.vertices))

# 4) Delete all actions except walk/run
for a in list(bpy.data.actions):
    if a.name not in ('walk', 'run'):
        bpy.data.actions.remove(a)
print("ACTIONS:", [a.name for a in bpy.data.actions])

# 5) Pack images
try:
    bpy.ops.file.pack_all()
except Exception as e:
    print("pack_all warn:", e)

# 6) armature active action = walk
arm = next((o for o in bpy.data.objects if o.type=='ARMATURE'), None)
print("ARMATURE:", arm.name if arm else None, "bones:", len(arm.data.bones) if arm else 0)
if arm:
    w = bpy.data.actions.get('walk')
    if w:
        arm.animation_data_create()
        arm.animation_data.action = w

meshes = [o for o in bpy.data.objects if o.type=='MESH']
print("EXPORT MESHES:", [(o.name, len(o.data.vertices)) for o in meshes])

# 7) Export GLB
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=False, export_yup=True,
    export_apply=False, export_skins=True, export_animations=True,
    export_animation_mode='ACTIONS', export_force_sampling=True,
    export_def_bones=True, export_morph=False,
)
print("EXPORTED:", out, os.path.getsize(out), "bytes")
