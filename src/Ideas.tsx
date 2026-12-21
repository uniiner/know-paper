import React,{useEffect,useState} from 'react'
import {Lightbulb,Plus,ArrowLeft,ExternalLink} from 'lucide-react'
import {api} from './Mentor'

type Idea={id:number,pid:number,title:string,body:string,tags:string}
type Work={url:string,title:string,year:string,source:string,abstract:string}
type Search={id:number,day:string,query:string,results:Work[],errors:string[]}
type Diff={shared:string,difference:string,verify:string}
export const parts=(s:string)=>s.split(/[,，、]/).map(t=>t.trim()).filter(Boolean)
export default function Ideas({owner,source,refresh,onRead}:{owner:number,source:{id:number,quote:string}|null,refresh:()=>void,onRead:(id:number)=>void}){
  const empty={id:0,pid:0,title:'',tags:'',body:''}
  const [items,list]=useState<Idea[]>([]),[papers,paperList]=useState<{id:number,title:string}[]>([])
  const [note,edit]=useState<Idea|null>(source?{...empty,pid:source.id,body:source.quote?'原文摘录「'+source.quote+'」\n\n我的想法　':''}:null)
  const [filter,search]=useState(''),[tag,tagged]=useState('')
  const [query,write]=useState(''),[history,store]=useState<Search[]>([]),[index,choose]=useState(0)
  const [error,warn]=useState(''),[busy,wait]=useState(''),[saved,mark]=useState(false)
  const [diff,compare]=useState<Record<number,Diff>>({})
  const title=(pid:number)=>papers.find(p=>p.id===pid)?.title||''
  const current=history[index]
  const visible=items.filter(i=>(!tag||parts(i.tags).includes(tag))&&[i.title,i.body,i.tags,title(i.pid)].join(' ').toLowerCase().includes(filter.toLowerCase()))
  const load=async()=>list(await api('/api/ideas'))
  useEffect(()=>{Promise.all([load(),api('/api/papers').then(paperList)]).catch(e=>warn(e.message))},[])
  useEffect(()=>{
    let stale=false
    choose(0);store([]);compare({});write('')
    if(note?.id)api('/api/ideas/'+note.id+'/history').then(h=>{if(!stale)store(h)}).catch(e=>warn(e.message))
    return ()=>{stale=true}
  },[note?.id])
  async function run(label:string,fn:()=>Promise<void>){
    wait(label);warn('')
    try{await fn()}catch(e){warn((e as Error).message)}finally{wait('')}
  }
  function change(patch:Partial<Idea>){edit({...note!,...patch});mark(false);compare({})}
  async function save(){
    const r=await api('/api/ideas',{...note,owner})
    edit({...note!,id:r.id});mark(true);await load();refresh()
  }
  if(!note)return <div className="stack">
    <div className="bar"><input type="search" className="max-w-sm" placeholder="搜索灵感或关联论文" value={filter} onChange={e=>search(e.target.value)}/>
      <select value={tag} onChange={e=>tagged(e.target.value)}><option value="">全部标签</option>{[...new Set(items.flatMap(i=>parts(i.tags)))].map(t=><option key={t}>{t}</option>)}</select>
      <button className="primary" onClick={()=>{edit(empty);mark(false)}}><Plus/>新建 Idea</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {!visible.length&&<p>没有匹配的笔记。可以从论文页选中一段原文，再点「记录 Idea」。</p>}
    <div className="grid lg:grid-cols-2 gap-4">{visible.map(i=><button key={i.id} className="ideaCard" onClick={()=>{edit(i);mark(true)}}>
      <h3 className="row"><Lightbulb color="#0966ff"/>{i.title||i.body.slice(0,24)}</h3>
      <p className="line-clamp-3">{i.body}</p>
      <div className="row">{parts(i.tags).map((t,n)=><small key={n}>{t}</small>)}</div>
      {!!i.pid&&<div className="link">{title(i.pid)}</div>}
    </button>)}</div>
  </div>
  const base='/api/ideas/'+note.id
  return <section className="stack">
    <div className="bar"><button className="link" disabled={!!busy} onClick={()=>{if(saved||!note.body||confirm('尚未保存，放弃本次修改？')){edit(null);warn('')}}}><ArrowLeft/>全部 Idea</button>
      <div className="row">{!!note.id&&<button disabled={!!busy} onClick={()=>{if(confirm('删除这条 Idea 及检索历史？'))run('删除',async()=>{await api(base+'/delete',{});edit(null);await load();refresh()})}}>删除</button>}
      <button className="primary" disabled={!note.body.trim()||!!busy} onClick={()=>run('保存',save)}>{saved?'已保存':'保存 Idea'}</button></div>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <fieldset disabled={!!busy} className="studyBox min-w-0">
        <input placeholder="想法标题" maxLength={160} value={note.title} onChange={e=>change({title:e.target.value})}/>
        <select aria-label="关联论文" value={note.pid} onChange={e=>change({pid:Number(e.target.value)})}><option value="0">不关联论文</option>{papers.map(p=><option value={p.id} key={p.id}>{p.title}</option>)}</select>
        {!!note.pid&&saved&&<button className="link" onClick={()=>onRead(note.pid)}>回到关联论文</button>}
        <input placeholder="标签，用逗号分隔" maxLength={300} value={note.tags} onChange={e=>change({tags:e.target.value})}/>
        <textarea placeholder="写下你的想法…" className="min-h-64!" maxLength={4000} value={note.body} onChange={e=>change({body:e.target.value})}/>
      </fieldset>
      <section className="studyBox">
        <h2>相似研究</h2>
        <p>保存后可检索。仅下方关键词会发给 arXiv 和 Crossref，推荐使用英文。检索结果不能证明想法是否首创。</p>
        <input value={query} onChange={e=>write(e.target.value)} placeholder="检索关键词" maxLength={120}/>
        <button disabled={!!busy||!saved||!query.trim()} className="primary" onClick={()=>run('检索',async()=>{
          await api(base+'/search',{text:query});store(await api(base+'/history'));choose(0);compare({})
        })}>检索相似研究</button>
        {busy&&<p role="status">正在{busy}…</p>}
        {current&&<>
          <select aria-label="历史记录" value={index} onChange={e=>{choose(+e.target.value);compare({})}} disabled={!!busy}>{history.map((h,n)=><option key={h.id} value={n}>{n?'历史':'最近'} · {h.day} · {h.query}</option>)}</select>
          {!!current.errors.length&&<p>{current.errors.join('、')} 暂时不可用，当前为部分结果。</p>}
          {!current.results.length&&<p>未找到结果，请更换检索词。</p>}
          {current.results.map((w,i)=><div key={w.url} className="work">
            <a className="link" href={w.url} target="_blank" rel="noopener noreferrer">{w.title} <ExternalLink className="inline" size={15}/></a>
            <div className="bar"><p>{w.source} · {w.year}</p><button disabled={!saved||!!busy} className="link" onClick={()=>run('本地分析',async()=>{
              const value=await api(base+'/compare/'+current.id+'/'+i,{})
              compare(old=>({...old,[i]:value}))
            })}>AI 对比</button></div>
            {w.abstract?<details><summary>摘要</summary><p>{w.abstract}</p></details>:<p>未提供摘要，仅可比较标题。</p>}
            {diff[i]&&<section className="feedback"><b>AI 对比 · 请核对原文</b><p>相似点　{diff[i].shared}</p><p>差异　{diff[i].difference}</p><p>待核实　{diff[i].verify}</p></section>}
          </div>)}
        </>}
      </section>
    </div>
  </section>
}
