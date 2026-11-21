import json
d = json.load(open('src/data/seoul_world.json'))
b = d['buildings']; r = d['roads']
print("buildings:", len(b), "roads:", len(r))
near = [x for x in b if abs(x['poly'][0][0]) < 150 and abs(x['poly'][0][1]) < 150]
print("buildings within 150m of center:", len(near))
xs = [p[0] for x in b for p in x['poly']]
zs = [p[1] for x in b for p in x['poly']]
print("x range", round(min(xs)), round(max(xs)))
print("z range", round(min(zs)), round(max(zs)))
for x in near[:5]:
    print("near-center building poly[0..2]:", x['poly'][:3], "h=", x['h'])
rnear = [x for x in r if abs(x['line'][0][0]) < 200 and abs(x['line'][0][1]) < 200]
print("roads within 200m:", len(rnear))
for x in rnear[:4]:
    print("road type", x['type'], "npts", len(x['line']))
hs = [x['h'] for x in b]
print("height min/avg/max", round(min(hs)), round(sum(hs) / len(hs)), round(max(hs)))
