import bpy, sys

path = sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=path)

print("=== OBJECTS ===")
for o in bpy.data.objects:
    print(f"  {o.name}  type={o.type}  parent={o.parent.name if o.parent else None}  loc={tuple(round(v,3) for v in o.location)}  scale={tuple(round(v,3) for v in o.scale)}")
    if o.type == 'MESH':
        print(f"      verts={len(o.data.vertices)}  mats={[m.name for m in o.data.materials if m]}")
        print(f"      modifiers={[(m.type, m.object.name if getattr(m,'object',None) else '') for m in o.modifiers]}")
        # vertex groups
        print(f"      vgroups={[g.name for g in o.vertex_groups][:20]}")
    if o.type == 'ARMATURE':
        print(f"      bones={len(o.data.bones)}")
        for b in o.data.bones:
            print(f"        bone {b.name}  parent={b.parent.name if b.parent else None}  head={tuple(round(v,3) for v in b.head_local)}  tail={tuple(round(v,3) for v in b.tail_local)}")

print("=== ARMATURES (data) ===")
for a in bpy.data.armatures:
    print(f"  {a.name}  bones={len(a.bones)}")

print("=== MATERIALS ===")
for m in bpy.data.materials:
    print(f"  {m.name}  use_nodes={m.use_nodes}")

print("=== ANIMATIONS ===")
for a in bpy.data.actions:
    print(f"  action {a.name}  frames={a.frame_range[0]}..{a.frame_range[1]}  fcurves={len(a.fcurves)}")
