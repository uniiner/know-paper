import React,{useState,useEffect,useRef} from 'react'
import {MessagesSquare,Send,X} from 'lucide-react'

export async function api(path:string,body?:object){
  const res=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  const result=await res.json()
  if(!res.ok)throw Error(typeof result.detail==='string'?result.detail:'请检查输入')
  return result
}

type Turn={question:string,answer:string,refs:{page:number,text:string}[]}
const suggestions=[
  ['研究问题','旧方法遇到了什么具体瓶颈？'],
  ['核心方法','作者的核心方法如何处理输入并产生输出？'],
  ['主要结论','哪组实验直接支持作者的主要结论？'],
  ['一句话总结','论文的实验结论有哪些适用条件？']
]
export default function Mentor({id,open,close,topic}:{id:number,open:boolean,close:()=>void,topic:number}){
  const [label,question]=suggestions[topic]||['论文导读','作者要解决的主要问题是什么？']
  const path='/api/papers/'+id+'/chat'
  const [turns,set]=useState<Turn[]>([])
  const [text,write]=useState(''),[busy,wait]=useState(false),[error,warn]=useState('')
  const list=useRef<HTMLDivElement>(null)
  useEffect(()=>{api(path).then(set).catch(e=>warn(e.message))},[id])
  useEffect(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight},[turns,open,busy])
  if(!open)return null
  return <section className="mentor" aria-label="课堂导师">
      <div className="flex items-center justify-between"><h2><MessagesSquare color="#1564dc"/>AI 导师</h2><button aria-label="收起导师" onClick={close}><X/></button></div>
      <p className="text-sm">当前主题 · {label}</p>
      <div ref={list} className="overflow-y-auto grow">
        {!turns.length&&<p className="mt-6">想了解哪一部分？试试问「作者是怎样验证方法的？」</p>}
        {turns.map((t,i)=><div key={i} className="my-4">
          <div className="bg-blue-50 rounded-xl p-3 mb-2">{t.question}</div>
          <div className="whitespace-pre-wrap">{t.answer}</div>
          {t.refs.map(b=><details key={b.page} className="mt-2"><summary className="cursor-pointer text-blue-700">检索依据 · 原文 {b.page}</summary>
          <p className="my-2">{b.text}</p><a className="text-blue-600" href={'#page'+b.page} data-quote={b.text}>对照原文 →</a></details>)}
        </div>)}
        {busy&&<p role="status">正在检索并组织回答…</p>}
        {error&&<p role="alert">{error}</p>}
      </div>
      {!text&&<button className="suggest10" disabled={busy} onClick={()=>write(question)}>{question}</button>}
      <form onSubmit={async e=>{
        e.preventDefault();if(!text.trim()||busy)return
        wait(true);warn('')
        try{const turn=await api(path,{text:text.trim()});set(old=>[...old,turn]);write('')}
        catch(e){warn((e as Error).message)}finally{wait(false)}
      }}><input value={text} disabled={busy} maxLength={800} placeholder="向导师提问…" onChange={e=>write(e.target.value)}/>
      <button className="text-blue-600" disabled={busy||!text.trim()} aria-label="发送"><Send/></button></form>
    </section>
}
