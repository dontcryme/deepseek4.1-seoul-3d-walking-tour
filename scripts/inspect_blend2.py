import bpy, sys

path = sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath=path)

print("=== OBJECT TYPES ===")
from collections import Counter
c = Counter(o.type for o in bpy.data.objects)
print(dict(c))

print("=== MESH OBJECTS (deform candidates) ===")
for o in bpy.data.objects:
    if o.type == 'MESH':
        mods=[m.type for m in o.modifiers]
        arm = any(m.type=='ARMATURE' and m.object for m in o.modifiers)
        print(f"  {o.name} verts={len(o.data.vertices)} armature={arm} mods={mods} mats={[m.name for m in o.data.materials if m]}")
print("=== TOTAL MESH COUNT ===", sum(1 for o in bpy.data.objects if o.type=='MESH'))

print("=== ARMATURES ===")
for a in bpy.data.armatures:
    print(f"  armature {a.name} bones={len(a.bones)}")
    # list deform bones (bone.use_deform)
    for b in a.bones:
        if b.use_deform:
            print(f"    deform: {b.name} parent={b.parent.name if b.parent else None}")

print("=== ANIMATIONS ===")
for a in bpy.data.actions:
    print(f"  action {a.name} range={tuple(a.frame_range)}")

print("=== MATERIALS ===")
for m in bpy.data.materials:
    print(f"  {m.name}")
