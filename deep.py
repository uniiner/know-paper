import random
import re
import unicodedata
from pydantic import BaseModel, Field

# Select standalone factual sentences. Skip the bibliography and dense table rows.
def facts(pages):
    pool=[]
    for page,raw in enumerate(pages,1):
        raw=re.split(r'(?im)^\s*(?:\d+\.?\s*)?(?:references|参考文献)\s*$',raw)
        text=unicodedata.normalize('NFKC',re.sub(r'([a-z])-\n([a-z])',r'\1\2',raw[0]))
        for line in re.split(r'(?<=[.!?])\s+|(?<=[。！？])',' '.join(text.split())):
            line=re.sub(r'^(?:\d+\s+)?\d+(?=[A-Z])','',line)
            if not 32<=len(line)<=245 or not re.search(r'[.!?。！？]$',line) or line.count('[')>2:
                continue
            if re.search(r'\b(fig(?:ure)?|table|section|appendix|et al)\b|https?://|@|\x00',line,re.I):
                continue
            if re.search(r'\b(?:is|are|uses?|using|employ|train(?:ed)?|achieves?|contains?|consists?|apply|applied|obtain|reaches|replace|perform|propose|has|have|adopt|set|was|were)\b|采用|提出|使用|通过|得到|实现|实验|结果',line,re.I):
                pool.append((page,line))
        if len(raw)>1:
            break
    return pool


def bank(pages):
    pool=facts(pages)
    terms=re.compile(r'\b[A-Z][A-Z0-9-]{2,11}\b|\b[A-Z][a-z]+[A-Z][a-zA-Z]*\b|[\u4e00-\u9fff]{1,4}(?:模型|网络|机制|算法|方法)')
    nums=re.compile(r'(?<![\w.\[/-])\d+(?:\.\d+)?%?(?!\w|[./-]\d|\])')
    rng=random.Random(43)

    used=set()
    result=[]
    for pattern,limit in [(terms,2),(nums,6)]:
        candidates=[]
        for page,line in pool:
            if pattern is nums and (re.search(r'\[[\d, ]+\]|\d+%-|^\d+\.|^\d+\s+[A-Z]',line) or line[0].islower()):
                continue
            matches=[m for m in pattern.finditer(line) if not (pattern is nums and
              (m[0] in ('0','1') or re.match(r'^(19|20)\d\d$',m[0]) or m.start()<3))]
            if not matches or len(matches)>4:
                continue
            m=max(matches,key=lambda m:len(m[0]))
            priority=2*bool(re.search(r'batch|trained|layers|heads|accuracy|epochs|dropout|vocabulary|训练|准确率|样本|improve|achieve|optimizer|model|error|dataset|rate|steps|tokens',line,re.I))
            candidates.append((priority-len(matches)*.45-abs(len(line)-110)/160,page,line,m))
        for _,page,line,m in sorted(candidates,key=lambda t:-t[0]):
            if len(result)>=limit:
                break
            answer=m[0]
            if line in used or answer in used or line.count(answer)>1:
                continue
            if pattern is terms:
                other=list(dict.fromkeys(t for _,s in pool for t in terms.findall(s) if t not in line and t!=answer))
            else:
                number=float(answer.rstrip('%'))
                suffix='%' if answer.endswith('%') else ''
                if not number or number>1e9:
                    continue
                other=[f'{value:g}'+suffix for value in (number/2,number*2,number*3,number/4,number*4,number*5,number+1,number-1)
                       if (number>=1 or value<=1) and value>0 and (not suffix or value<=100) and ('.' in answer or value.is_integer())]
            other=list(dict.fromkeys(x for x in other if x!=answer and x not in line))
            if len(other)<2:
                continue
            opts=[answer]+rng.sample(other,2)
            rng.shuffle(opts)
            used.update([answer,line])
            result.append(dict(question='根据论文原文，哪一项应填入空白？\n'+line[:m.start()]+' ____ '+line[m.end():],
                               concept=('术语' if pattern is terms else '数据')+'辨析 · '+str(len(result)+1),
                               options=opts,answer=opts.index(answer),page=page,quote=line,
                               explanation='原文中的对应内容为 '+answer+'。'))
    return result


class Reading(BaseModel):

    example: str=Field(min_length=5)
    limitation: str=Field(min_length=5)
    suggestion: str=Field(min_length=5)


def deepen(pages,overview,source,infer):
    items=bank(pages)
    evidence='\n'.join(q['quote'] for q in items)
    methods=[]
    for page,text in enumerate(pages,1):
        for line in re.split(r'(?<=[.!?])\s+|(?<=[。！？])',' '.join(text.split())):
            if 40<len(line)<350 and re.search(r'\b(maps|takes? as input|consists? of|composed of|transforms)\b|输入|输出|映射',line,re.I):
                methods.append(dict(page=page,text=line))
    methods=methods[:6]
    prompt=('给研究生写中文精读笔记。example 给一个便于理解的具体例子，'
            'limitation 只描述材料中能确认的限制或验证范围，suggestion 提出一项可验证的改进实验。'
            '每项一至三句，不得捏造指标，不确定时说明材料不足。\n研究方法：'+overview['method']
            +'\n输入输出相关原文：'+'\n'.join(m['text'] for m in methods)+'\n论文摘要：'+source[0]['text']+'\n事实片段：'+evidence)
    reply=infer(Reading,prompt+'\n请用自己的话讲清新方法，全部使用中文短句，不复述背景或照抄英文。',750)
    reply['data']['questions']=items
    reply['data']['sources']=methods
    return reply




