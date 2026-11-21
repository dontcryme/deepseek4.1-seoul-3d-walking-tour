import bpy, sys
path = sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=path)
deps = bpy.context.evaluated_depsgraph_get()
names = ['Varun___Hair','TSHIRT','AxelHair','Toon_Shirt_A','CC_Game_Body','Jeans','Toon_Sneakers','Toon_Eyebrows_E','CC_Base_Eye','CC_Eye lash']
for name in names:
    o = bpy.data.objects.get(name)
    if not o: print(name, "MISSING"); continue
    eo = o.evaluated_get(deps)
    me = eo.to_mesh()
    mw = eo.matrix_world
    if len(me.vertices)==0: print(name,"EMPTY"); continue
    xs=[(mw @ v.co) for v in me.vertices]
    mn=[round(min(v[i] for v in xs),2) for i in range(3)]
    mx=[round(max(v[i] for v in xs),2) for i in range(3)]
    print(f"{name} verts={len(me.vertices)} bbox min={mn} max={mx}")
    eo.to_mesh_clear()
