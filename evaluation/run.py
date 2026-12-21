from pathlib import Path
import hashlib,json,re,sys,time,unicodedata
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT.parent))
import papers,tutor

sources={
'T':('1706.03762','attention','bdfaa68d8984f0dc02beaca527b76f207d99b666d31d1da728ee0728182df697'),
'B':('1810.04805','1810.04805','5692a5514787a8c6727b4ff3b726a3385798bc68e12138d1d4af83947e2acf6e'),
'R':('1512.03385','1512.03385','1e0651b6810ecba34a3dbc5b5b0209226f889004607c1f203540a48d64e5a93a')}
docs={}
for key,(arxiv,name,digest) in sources.items():
    data=(Path(sys.argv[2])/(name+'.pdf')).read_bytes() if len(sys.argv)>2 else papers.download('https://arxiv.org/abs/'+arxiv)[1]
    if hashlib.sha256(data).hexdigest()!=digest:
        raise ValueError('PDF version changed: '+arxiv)
    docs[key]=papers.extract(data,'PDF')[1]
cases=[]
for line in (ROOT/'cases.psv').read_text('utf-8-sig').splitlines()[1:]:
    uid,kind,q,gold,pp,regex=line.split('|')
    pages=docs[uid[0]]
    def matches(n,s,pp=pp,regex=regex):
        return str(n) in pp.split(',') and bool(re.search(regex,unicodedata.normalize('NFKC',s),re.I))
    if pp:
        found=[]
        for n,p in enumerate(pages,1):
            normalized=' '.join(re.sub(r'([a-z])-\n([a-z])',r'\1\2',p).split())
            for s in re.split(r'(?<=[.!?])\s+|(?<=[。！？])',normalized):
                if any(matches(n,s[i:i+560]) for i in range(0,len(s),520)):
                    found.append(n)
        if not found:print('Missing',uid,flush=True)
    cases.append((uid,kind,q,pages,matches))
if sys.argv[1]=='check':sys.exit()
if sys.argv[1]=='verify':
    saved=[json.loads(s) for s in (ROOT/'runs.jsonl').read_text('utf8').splitlines()]
    assert len(saved)==len(cases)*2
    for i,(uid,kind,q,pages,matches) in enumerate(cases):
        for j,mode in enumerate(('raw','expanded')):
            row=saved[2*i+j]
            assert (row['id'],row['mode'],row['question'],row['kind'])==(uid,mode,q,kind)
            terms=row['rewrite'].get('data',{}).get('terms','')
            refs=tutor.retrieve(pages,q+' '+terms if terms else q)
            assert row['candidates']==[[r['page'],hashlib.sha256(r['text'].encode()).hexdigest()] for r in refs],uid
            assert row['rank']==next((k for k,r in enumerate(refs,1) if matches(r['page'],r['text'])),0),uid
    print('Verified',len(saved),'rankings')
    sys.exit()
assert sys.argv[1]=='run'
with (ROOT/'rerun.jsonl').open('x',encoding='utf8') as f:
    for uid,kind,q,pages,matches in cases:
        for mode in ('raw','expanded'):
            start=time.perf_counter()
            rewrite=tutor.expand(q) if mode=='expanded' else {}
            terms=rewrite.get('data',{}).get('terms','')
            refs=tutor.retrieve(pages,q+' '+terms if terms else q)
            ms=round((time.perf_counter()-start)*1000,2)
            rank=next((i for i,r in enumerate(refs,1) if matches(r['page'],r['text'])),0)
            candidates=[(r['page'],hashlib.sha256(r['text'].encode()).hexdigest()) for r in refs]
            row=dict(id=uid,kind=kind,question=q,mode=mode,rank=rank,ms=ms,rewrite=rewrite,candidates=candidates)
            print(json.dumps(row,ensure_ascii=False),file=f,flush=True)
        print(uid,flush=True)

