import React,{useState,useEffect} from 'react'
import {api} from './Mentor'
import {GitBranch,ChevronRight} from 'lucide-react'

type Term={name:string,page:number,quote:string}
type Lesson={meaning:string,example:string,prerequisites:string[]}
type Section={title:string,page:number,start:number,level:number,fallback?:boolean,terms?:Term[],notes?:Record<string,Lesson>}

export default function Knowledge({id,storage}:{id:number,storage:string}){
  const url='/api/papers/'+id+'/knowledge'
  const [tree,set]=useState<Section[]>([])
  const [cursor,save]=useState<{index:number,path:string[]}>(()=>JSON.parse(localStorage.getItem(storage)||'null')||{index:0,path:[]})
  const {index,path}=cursor
  const [busy,wait]=useState(false),[error,warn]=useState(''),[selected,select]=useState('')
  const section=tree[index],term=path.at(-1)||''
  const note=section?.notes?.[term]
  const source=section?.terms?.find(t=>t.name===path[0])
  const next=note?.prerequisites.filter(t=>!path.some(v=>v.toLowerCase()===t.toLowerCase()))||[]
  function visit(index:number,path:string[]){
    select('');warn('');save({index,path})
    localStorage.setItem(storage,JSON.stringify({index,path}))
  }
  async function load(){
    warn('')
    try{
      const data:Section[]=await api(url)
      set(data)
      if(!data[index])visit(0,[])
      else if(path.length&&!data[index].notes?.[term])visit(index,[])
    }catch(e){warn((e as Error).message)}
  }
  useEffect(()=>{load()},[url])
  async function open(i:number,trail:string[]){
    const name=trail.at(-1)||'',s=tree[i]
    visit(i,trail)
    if(name?s.notes?.[name]:s.terms)return
    wait(true)
    try{
      const data=await api(url,{section:i,term:name})
      set(tree.map((v,j)=>i!==j?v:name?{...v,notes:{...v.notes,[name]:data}}:{...v,terms:data}))
    }catch(e){warn((e as Error).message)}
    finally{wait(false)}
  }
  function selection(){
    const text=window.getSelection()?.toString().trim()||''
    select(text&&text.length<=80&&(note?.meaning.includes(text)||note?.example.includes(text))&&!path.includes(text)?text:'')
  }
  if(!section)return <p>{error||'正在读取章节…'}{error&&<button onClick={load}>重试</button>}</p>
  return <div className="map11">
    <nav aria-label="原文章节">
      <b className="row"><GitBranch size={18}/>{section.fallback?'阅读分组':'原文章节'} · {tree.length}</b>
      {tree.map((s,i)=><button key={i} style={{paddingLeft:10+Math.min(s.level,3)*13}} aria-current={i===index?'true':undefined} disabled={busy} onClick={()=>open(i,[])}>
        <span>{s.title}</span>{s.terms&&<strong>{s.terms.length}</strong>}
      </button>)}
    </nav>
    <div className="grid gap-4 content-start min-w-0">
      <div className="bar"><h3>{section.title}</h3>
        <a className="link" href={'#page'+section.page} data-start={section.start}>查看原文 · {section.page}</a>
      </div>
      {section.fallback&&<p>未识别到可靠标题，按页或正文长度分组。</p>}
      {section.terms&&<div className="row">{section.terms.map(t=><button key={t.name} className={path[0]===t.name?'primary':'outlineBtn'} disabled={busy} onClick={()=>open(index,[t.name])}>{t.name}</button>)}</div>}
      {!section.terms&&!busy&&!error&&<><p>选择章节后，AI 会从本节选段提取术语。点击术语可以沿着前置知识逐层回顾。</p><button className="primary justify-self-start" onClick={()=>open(index,[])}>提取本节术语</button></>}
      {section.terms&&!term&&<p>选择一个术语，查看原文出处和学习路径。</p>}
      {path.length>1&&(
        <button
          className="outlineBtn"
          disabled={busy}
          onClick={()=>visit(index,path.slice(0,-1))}
        >
          ← 返回上一级知识点
        </button>
      )}
      {!!term&&<div className="row trail11">{path.map((t,j)=><React.Fragment key={t}>{j>0&&<ChevronRight size={14}/>}<button disabled={busy} onClick={()=>visit(index,path.slice(0,j+1))}>{t}</button></React.Fragment>)}</div>}
      {busy&&<p role="status">{term?'正在讲解「'+term+'」…':'正在提取并核对本节术语…'}</p>}
      {error&&<div role="alert">{error}<button className="link" onClick={()=>open(index,path)}>重试</button></div>}
      {note&&<>
        <div className="lesson8" onMouseUp={selection} onTouchEnd={()=>setTimeout(selection,150)}>
          <b>{term} · AI 讲解</b><p>{note.meaning}</p>
          <b>教学示例</b><p>{note.example}</p>
        </div>
        <b>前置知识 · AI 建议</b>
        <div className="row">{next.map(t=><button key={t} className="outlineBtn" onClick={()=>open(index,[...path,t])}>{t}</button>)}</div>
        {selected?<button className="link" onClick={()=>open(index,[...path,selected])}>继续解释「{selected}」</button>:<p>{!next.length&&'这条路径暂时没有更基础的建议。'}也可以选中上方讲解或示例中的词语继续学习。</p>}
      </>}
      {source&&<div className="excerpt8"><a className="link" data-quote={source.quote} href={'#page'+source.page}>{source.name} · 原文 {source.page}</a><p>{source.quote}</p></div>}
      <p className="text-sm">前置关系和例子由模型补充，可能出错，请对照原文核实。</p>
    </div>
  </div>
}
