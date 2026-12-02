import osmium, json, gzip, sys, time, math
from collections import defaultdict
W,S,E,N = 76.80, 28.38, 77.55, 28.90
ROADS = {"motorway","trunk","primary","secondary","tertiary","unclassified","residential","motorway_link","trunk_link","primary_link","secondary_link","tertiary_link","living_street","service"}
t0=time.time()
roads=[]; bld=defaultdict(lambda:[0,0.0,0.0]); poi=defaultdict(int); res=[]
G=0.0025  # ~250 m grid
def cell(lat,lon): return (int((lat-S)/G), int((lon-W)/G))
class H(osmium.SimpleHandler):
    def way(self, w):
        t=w.tags
        hw=t.get("highway")
        try:
            pts=[(n.lat,n.lon) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        if not pts: return
        la,lo=pts[0]
        if not (S<=la<=N and W<=lo<=E): 
            la,lo=pts[-1]
            if not (S<=la<=N and W<=lo<=E): return
        if hw in ROADS:
            roads.append(dict(id=w.id,hw=hw,name=t.get("name"),lanes=t.get("lanes"),width=t.get("width"),
                ow=t.get("oneway"),lf=t.get("lanes:forward"),lb=t.get("lanes:backward"),svc=t.get("service"),
                pts=[[round(a,5),round(b,5)] for a,b in pts]))
        elif "building" in t:
            la0=sum(p[0] for p in pts)/len(pts); c=cell(la0, sum(p[1] for p in pts)/len(pts))
            lv=t.get("building:levels")
            try: lv=float(lv)
            except: lv=0
            kx=111320*math.cos(math.radians(la0)); ky=110540
            ar=0.0
            for i in range(len(pts)-1):
                ar+=(pts[i][1]*kx)*(pts[i+1][0]*ky)-(pts[i+1][1]*kx)*(pts[i][0]*ky)
            ar=abs(ar)/2
            if len(bld[c])<3: bld[c].append(0.0)
            bld[c][0]+=1; bld[c][1]+=lv; bld[c][2]+=min(ar,20000)
        if t.get("landuse")=="residential" and t.get("name"):
            res.append(dict(name=t.get("name"), lat=round(sum(p[0] for p in pts)/len(pts),5), lon=round(sum(p[1] for p in pts)/len(pts),5), n=len(pts)))
    def node(self, n):
        t=n.tags
        if not len(t): return
        la,lo=n.location.lat,n.location.lon
        if not (S<=la<=N and W<=lo<=E): return
        for k in ("amenity","shop","office"):
            if k in t: poi[(cell(la,lo),k)]+=1
H().apply_file(sys.argv[1], locations=True, idx="flex_mem")
out=dict(bbox=[W,S,E,N], grid=G, roads=roads,
         buildings=[[k[0],k[1],v[0],round(v[1],1),round(v[2])] for k,v in bld.items()],
         poi=[[k[0][0],k[0][1],k[1],v] for k,v in poi.items()], residential=res)
with gzip.open(sys.argv[2],"wt") as f: json.dump(out,f,separators=(",",":"))
print("done",len(roads),len(bld),len(poi),len(res),round(time.time()-t0))
