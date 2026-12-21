import React,{useState,useEffect,useRef} from 'react'
import {api} from './Mentor'

const modes={
  text:['逐段精讲','原句含义','推理与例子','自测与思路'],
  math:['公式与图表','符号与含义','推导或比较','易错点'],
  experiment:['实验与改进','假设和对照','实验能说明什么','局限与改进建议']
}
type Mode=keyof typeof modes
type Note={meaning:string,reasoning:string,check:string}
export type Position={page:number,index:number,mode?:Mode}

const landmarks=[
  {mode:'math',name:'缩放点积',start:'We call our particular attention',end:'The two most commonly',tip:'式 (1) 先算 QKᵀ，再除以 √dₖ，按行做 softmax，最后乘 V。若两个键的点积为 2 和 0，dₖ 为 4，缩放后得到 1 和 0。权重约为 73.1% 和 26.9%。若值为 10 和 2，则输出约为 7.85。数值为教学示例。'},
  {mode:'text',name:'多头维度',start:'In this work we employ h = 8 parallel',end:'3.2.3',tip:'8 个头并行工作，每个头的键和值有 64 维。拼接时 8 × 64 = 512，接着再作输出投影。头数和编码器的堆叠层数是两个不同概念。'},
  {mode:'experiment',name:'表 3 对照',start:'In Table 3 rows (A), we vary',end:'In Table 3 rows (B)',tip:'作者保持计算量相近，同时调整头数与键值维度。单头比最佳设置低 0.9 BLEU，头数过多也有下降。这是两项观察，不能从第一项推出第二项。改进建议：分别控制每头维度和总维度，比较两组曲线并报告计算量。'}
] as const
export function readingLinks(pages:string[]){
  return landmarks.flatMap(l=>{
    const i=pages.findIndex(s=>s.includes(l.start)&&s.includes(l.end))
    return i<0?[]:[{...l,page:i+1}]
  })
}

// Preserve verbatim substrings so the API can check the selected source.
function passages(raw:string){
  const parts:string[]=[]
  const marker=landmarks.find(l=>raw.includes(l.start)&&raw.includes(l.end))
  if(marker){
    const from=raw.indexOf(marker.start),to=raw.indexOf(marker.end,from)
    if(to>from&&to-from<=1800)return [...passages(raw.slice(0,from)),raw.slice(from,to).trim(),...passages(raw.slice(to))]
  }
  while(raw.length){
    const window=raw.slice(0,800)
    const ends=Array.from(window.matchAll(/(?:[.!?](?=\s)|[。！？]|\n\n)/g),m=>m.index!+1)
    const end=ends.find(n=>n>=310) || (raw.length<=800?raw.length:ends.at(-1)||800)
    const s=raw.slice(0,end).trim()
    if(s)parts.push(s)
    raw=raw.slice(end)
  }
  return parts
}
export function locate(pages:string[],page:number,quote=''){
  const hint=quote.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,65)
  return {page,index:Math.max(0,passages(pages[page-1]).findIndex(t=>t.normalize('NFKC').replace(/\s+/g,' ').includes(hint)))}
}

export default function Reader({pages,id,pdf,storage,pos,move,close}:{pages:string[],id:number,pdf:boolean,storage:string,pos:Position,move:(p:Position)=>void,close:()=>void}){
  const {page,index}=pos
  const parts=passages(pages[page-1])
  const text=parts[index]||''
  const mode=pos.mode||'text'
  const lesson=landmarks.find(l=>text.startsWith(l.start)&&mode===l.mode)
  const [original,toggle]=useState(false)
  const [busy,wait]=useState(''),[error,warn]=useState('')
  const box=useRef<HTMLDivElement>(null)
  const key=storage+':note:'+page+':'+index+':'+mode
  const [notes,set]=useState<Record<string,Note>>(()=>JSON.parse(localStorage.getItem(storage+':notes')||'{}'))
  const note=notes[key]
  useEffect(()=>{warn('');if(box.current)box.current.scrollTop=0},[key])
  async function explain(){
    wait(key);warn('')
    try{
      const result=await api('/api/papers/'+id+'/explain',{text,page,mode})
      const next={...notes,[key]:result}
      set(next)
      localStorage.setItem(storage+':notes',JSON.stringify(next))
    }catch(e){warn(e instanceof DOMException?'浏览器空间不足，本次讲解未保存。':(e as Error).message)}
    finally{wait('')}
  }
  return <section className="reader8" aria-label="原文对照">
    <div className="bar"><b>原文对照</b>
      <select aria-label="跳到原文页" value={page} onChange={e=>move({page:+e.target.value,index:0})}>
        {pages.map((_,i)=><option key={i} value={i+1}>{pdf?'第 '+(i+1)+' 页':'正文'}</option>)}
      </select>
      {pdf&&<button className="link" onClick={()=>toggle(!original)}>{original?'收起 PDF':'原版 PDF'}</button>}
      <button aria-label="收起原文" onClick={close}>收起</button>
    </div>
    <div className="readerScroll" ref={box}>
      {original&&<iframe title="原版 PDF" key={page} src={'/api/papers/'+id+'?original=true#page='+page+'&view=FitH'}/>}
      <div className="bar">
        <button disabled={page===1&&!index} onClick={()=>move(index?{page,index:index-1}:{page:page-1,index:Math.max(0,passages(pages[page-2]).length-1)})}>← 上一段</button>
        <span>{parts.length?('片段 '+(index+1)+' / '+parts.length):'无文字'}</span>
        <button disabled={page===pages.length&&index+1>=parts.length} onClick={()=>move(index+1<parts.length?{page,index:index+1}:{page:page+1,index:0})}>下一段 →</button>
      </div>
      <div className="excerpt8">{text.replace(/([a-z])-\n([a-z])/g,"$1$2")||'本页没有可提取的文字，请查看原版。'}</div>
      <div className="modes8">{(Object.keys(modes) as Mode[]).map(m=><button key={m} aria-pressed={mode===m} onClick={()=>move({...pos,mode:m})}>{modes[m][0]}</button>)}</div>
      {mode==='math'&&<p>模型只读取文字。图像、上下标与表格对齐请核对原版。</p>}
      {lesson&&<div className="lesson8"><b>配套讲解 · {lesson.name}</b><p>{lesson.tip}</p></div>}
      {note?<><small>AI 解读 · 请对照上方原句</small>{(['meaning','reasoning','check'] as const).map((k,i)=><div key={k}><b>{modes[mode][i+1]}</b><p className="whitespace-pre-wrap">{note[k]}</p></div>)}</>:
        <button className="primary" disabled={!!busy||!text} onClick={explain}>{busy?(busy===key?'正在精讲本段…':'另一段正在生成…'):lesson?'让 AI 补充讲解':'讲解本段'}</button>}
      {error&&<p role="alert">{error}</p>}
    </div>
  </section>
}
