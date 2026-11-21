import bpy, sys
path = sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=path)

keep = {'CC_Game_Body','AxelHair','CC_Base_Eye','CC_Base_Teeth','CC_Eye lash',
        'CC_Game_Tongue','Jeans','Toon_Eyebrows_E','Toon_Shirt_A','Toon_Sneakers'}

# evaluate depsgraph (applies armature modifier)
deps = bpy.context.evaluated_depsgraph_get()

import mathutils
for name in sorted(keep):
    o = bpy.data.objects.get(name)
    if not o: continue
    eo = o.evaluated_get(deps)
    me = eo.to_mesh()
    mw = eo.matrix_world
    if len(me.vertices)==0:
        print(name, "EMPTY"); continue
    xs=[(mw @ v.co) for v in me.vertices]
    mn=[min(v[i] for v in xs) for i in range(3)]
    mx=[max(v[i] for v in xs) for i in range(3)]
    print(f"{name}: world bbox min={tuple(round(v,2) for v in mn)} max={tuple(round(v,2) for v in mx)}")
    eo.to_mesh_clear()
