import osmium, json, sys, time
t0=time.time()
fp = osmium.FileProcessor(sys.argv[1]).with_areas(osmium.filter.TagFilter(('admin_level','4'))).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
out={}
for a in fp:
    if a.is_area() and a.tags.get('admin_level')=='4':
        nm=a.tags.get('name:en') or a.tags.get('name')
        if nm and any(x in nm for x in ('Delhi','Haryana','Uttar Pradesh')):
            polys=[]
            for o in a.outer_rings():
                polys.append([[round(n.lat,5),round(n.lon,5)] for n in o])
            out[nm]=polys
            print(nm,len(polys),sum(len(p) for p in polys))
json.dump(out,open(sys.argv[2],'w'))
print('t',round(time.time()-t0))
