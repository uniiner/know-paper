from pathlib import Path
import csv,json,statistics
root=Path(__file__).resolve().parent
rows=[json.loads(s) for s in (root/'runs.jsonl').read_text('utf8').splitlines()]
cases=[s.split('|')[0] for s in (root/'cases.psv').read_text('utf-8-sig').splitlines()[1:]]
assert len(rows)==48 and len(set(cases))==24
with (root/'details.csv').open('w',newline='',encoding='utf-8-sig') as f:
    w=csv.writer(f)
    w.writerow(['编号','类型','问题','组别','首个命中名次（0为未命中）','耗时ms','扩展词','候选页码'])
    for r in rows:
        w.writerow([r[k] for k in ('id','kind','question','mode','rank','ms')]+[r['rewrite'].get('data',{}).get('terms',''),' '.join(str(c[0]) for c in r['candidates'])])
metrics=[]
for mode in ('raw','expanded'):
    group=[r for r in rows if r['mode']==mode]
    assert [r['id'] for r in group]==cases
    ranks=[r['rank'] for r in group if r['kind']!='无依据']
    assert len(ranks)==21
    hits=[sum(0<x<=k for x in ranks) for k in (1,3,7)]
    metrics.append([n/21 for n in hits]+[sum(1/x for x in ranks if x)/21])
    print(mode,hits,metrics[-1],round(statistics.mean(r['ms'] for r in group),1),sum(bool(r['candidates']) for r in group if r['kind']=='无依据'))
    for kind in ('常规','边界'):
        print(kind,sum(r['rank']>0 for r in group if r['kind']==kind))
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="820" height="410" viewBox="0 0 820 410"><rect width="820" height="410" fill="#f6f9ff" rx="18"/><g font-family="Microsoft YaHei, sans-serif" fill="#18345a">']
def label(x,y,t,size=16):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}">{t}</text>')
label(32,42,'英文论文证据检索  /  21 道有依据题',22)
colors=['#8297af','#255fe6']
for j,title in enumerate(['原问题','原问题 + 英文扩词']):
    x=34+130*j
    svg.append(f'<rect x="{x}" y="65" width="16" height="12" rx="3" fill="{colors[j]}"/>')
    label(x+24,77,title)
for i,k in enumerate(['Hit@1','Hit@3','Hit@7','MRR@7']):
    y=104+i*75
    label(34,y+31,k,18)
    for j,m in enumerate(metrics):
        value=m[i]
        width=540*value
        top=y+25*j
        for length,color in [(540,'#e5ecf6'),(width,colors[j])]:
            svg.append(f'<rect x="140" y="{top}" width="{length}" height="18" rx="4" fill="{color}"/>')
        label(150+width,top+15,f'{value:.1%}' if i<3 else f'{value:.3f}')
(root/'comparison.svg').write_text(''.join(svg)+'</g></svg>',encoding='utf8')
