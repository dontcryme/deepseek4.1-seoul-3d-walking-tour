import bpy, sys

path = sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=path)

print("=== ARMATURE-DEFORM MESHES (character body parts) ===")
for o in bpy.data.objects:
    if o.type == 'MESH' and any(m.type=='ARMATURE' and m.object for m in o.modifiers):
        mats=[m.name for m in o.data.materials if m]
        print(f"  {o.name} verts={len(o.data.vertices)} mats={mats}")

print("=== OTHER MESHES (not cs_*, no armature) ===")
for o in bpy.data.objects:
    if o.type == 'MESH' and not o.name.startswith('cs_') and not any(m.type=='ARMATURE' and m.object for m in o.modifiers):
        print(f"  {o.name} verts={len(o.data.vertices)} mats={[m.name for m in o.data.materials if m]}")

print("=== ARMATURE BONES ===")
for a in bpy.data.armatures:
    print(f"  {a.name}: {len(a.bones)} bones")
    for b in a.bones:
        d = 'D' if b.use_deform else ' '
        print(f"    {d} {b.name} parent={b.parent.name if b.parent else None} head={tuple(round(v,3) for v in b.head_local)} tail={tuple(round(v,3) for v in b.tail_local)}")

print("=== ANIMATIONS ===")
for a in bpy.data.actions:
    print(f"  {a.name} range={tuple(a.frame_range)}")

print("=== MATERIALS (unique) ===")
for m in bpy.data.materials:
    print(f"  {m.name}")
