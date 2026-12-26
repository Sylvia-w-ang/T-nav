"""Download one Overture Maps layer for one campus (box from data/campuses.json).
Usage: python scripts/fetch_overture.py transportation/type=segment stg raw/stg/segment.geojson"""
import os,sys,re,io,json,concurrent.futures as cf,requests
import pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc, shapely, urllib.parse
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
X0,Y0,X1,Y1=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../data/campuses.json')))[sys.argv[2]]['fetch']
s=requests.Session(); s.mount('https://',requests.adapters.HTTPAdapter(pool_maxsize=64,max_retries=4))
class F(io.RawIOBase):
    def __init__(f,k,size): f.k,f.size,f.p,f.c=k,size,0,[]
    def seekable(f):return True
    def readable(f):return True
    def seek(f,o,w=0): f.p={0:o,1:f.p+o,2:f.size+o}[w]; return f.p
    def tell(f): return f.p
    def read(f,n=-1):
        if n<0:n=f.size-f.p
        r=s.get(B+urllib.parse.quote(f.k),headers={'Range':f'bytes={f.p}-{f.p+n-1}'},timeout=120); r.raise_for_status()
        f.p+=len(r.content); return r.content
def files(t):
    out=[];tok=''
    while True:
        x=s.get(B+'?list-type=2&prefix=release/2026-12-16.0/theme='+t+'/'+(('&continuation-token='+urllib.parse.quote(tok,safe='')) if tok else ''),timeout=60).text
        out+=[(k,int(z)) for k,z in re.findall(r'<Key>(.*?)</Key>.*?<Size>(\d+)</Size>',x)]
        m=re.search('<NextContinuationToken>(.*?)<',x)
        if not m:return out
        tok=m[1]
def do(a):
    k,z=a; f=pq.ParquetFile(F(k,z)); md=f.metadata; names={md.schema.column(i).path:i for i in range(md.num_columns)}
    hit=[]
    for g in range(md.num_row_groups):
        rg=md.row_group(g); st=lambda c:rg.column(names['bbox.'+c]).statistics
        if st('xmin').min<=X1 and st('xmax').max>=X0 and st('ymin').min<=Y1 and st('ymax').max>=Y0: hit.append(g)
    res=[]
    for g in hit:
        t=f.read_row_group(g); b=t['bbox'].combine_chunks()
        m=pc.and_(pc.and_(pc.less_equal(b.field('xmin'),X1),pc.greater_equal(b.field('xmax'),X0)),pc.and_(pc.less_equal(b.field('ymin'),Y1),pc.greater_equal(b.field('ymax'),Y0)))
        res+=t.filter(m).to_pylist()
    return res
t=sys.argv[1]; fs=files(t); out=[]
with cf.ThreadPoolExecutor(16) as ex:
    for r in ex.map(do,fs): out+=r
fe=[]
for r in out:
    g=shapely.from_wkb(r.pop('geometry')); r.pop('bbox')
    fe.append({'type':'Feature','geometry':shapely.geometry.mapping(g),'properties':r})
json.dump({'type':'FeatureCollection','features':fe},open(sys.argv[3],'w'),default=str); print(t,len(fs),len(fe))
