import React,{useState} from 'react'
import {api} from './Mentor'

type Feedback={sentence:string,hits:string[],feedback:string}
type Progress={results?:number[][],completed?:string,route:number[],passed:number[],deferred:number[],index:number,summary:string,feedback?:Feedback,phase:string}
type Question={explanation:string,concept:string,answer:number}
const keys=['problem','method','result']
const topics=['研究问题','核心方法','主要结论']
const all=[0,1,2]

export default function Pathway({id,storage,info,questions,answers,visual}:{id:number,storage:string,info:Record<string,string>,questions:Question[],answers:number[],visual:React.ReactNode}){
  const weak=all.filter(i=>questions[i].answer!==answers[i])
  const recommended=weak.length?weak:[1]
  const [p,set]=useState<Progress>(()=>JSON.parse(localStorage.getItem(storage)||'null')||{route:recommended,passed:[],deferred:[],index:0,summary:'',phase:'choose'})
  const [error,warn]=useState(''),[busy,wait]=useState(false)
  const [attempts,tries]=useState(0),[wrong,mark]=useState(false)
  function update(changes:Partial<Progress>){
    const next={...p,...changes}
    localStorage.setItem(storage,JSON.stringify(next));set(next)
  }
  function begin(route:number[]){
    update({route,index:0,phase:'lesson',feedback:undefined})
    mark(false);tries(0)
  }
  function record(correct:boolean){
    const results=(p.results||[[],[],[]]).map(row=>row.slice())
    results[i].push(Number(correct))
    return results
  }
  function advance(skip:boolean){
    const i=p.route[p.index]
    const end=p.index+1>=p.route.length
    update({results:skip?p.results:record(true),index:p.index+1,phase:end?'summary':'lesson',
      passed:skip?p.passed:[...new Set([...p.passed,i])],
      deferred:skip?[...new Set([...p.deferred,i])]:p.deferred.filter(x=>x!==i)})
    mark(false);tries(0)
  }
  const missed=all.filter(i=>p.feedback&&!p.feedback.hits.includes(keys[i]))
  const i=p.route[p.index]
  const focus=p.phase==='lesson'
  const order=all.map(k=>(k+i*2+attempts+1)%3)
  return <div className="pathway">
    <nav><b>学习路线</b>
      {all.map(n=><div key={n} className={focus&&i===n?'active':''}>{topics[n]}<p>{p.deferred.includes(n)?'待巩固':p.passed.includes(n)?'已巩固':weak.includes(n)?'建议补学':'摸底答对'}</p></div>)}
      <div className={p.phase==='summary'?'active':''}>一句话总结</div>
      {p.phase!=='choose'&&<button className="text-blue-700" disabled={busy} onClick={()=>update({phase:'choose'})}>调整路线</button>}
    </nav>
    <div className="min-w-0 grid gap-4 content-start">
    {p.phase==='choose'&&<>
      <h3>先把握论文框架</h3>
      {all.map(n=><div key={n}><b>{topics[n]}　</b>{info[keys[n]]}</div>)}
      <p>{weak.length?'根据摸底，建议优先学习'+weak.map(n=>topics[n]).join('、')+'。':'三题全部答对，建议重点回顾核心方法。'}</p>
      <div className="flex flex-wrap gap-3"><button className="primary" onClick={()=>begin(recommended)}>按推荐路线学习</button>
      <button className="outlineBtn" onClick={()=>begin(all)}>完整学习</button></div>
      <details><summary className="text-blue-600 cursor-pointer">自定义路线</summary>
        {all.map(n=><label key={n} className="flex items-center gap-2 my-3"><input className="w-auto!" type="checkbox" checked={p.route.includes(n)} onChange={()=>update({route:p.route.includes(n)?p.route.filter(v=>v!==n):[...p.route,n]})}/>{topics[n]}</label>)}
        <button className="primary" disabled={!p.route.length} onClick={()=>begin(p.route)}>开始自选章节</button>
      </details>
    </>}
    {focus&&<>
      <small className="justify-self-start">第 {p.index+1} / {p.route.length} 阶段</small>
      <h3>{topics[i]}</h3>
      <div>{questions[i].explanation}</div>
      {i===1&&visual}
      {p.phase==='lesson'&&<div className="flex gap-3 flex-wrap">
        <button className="primary" onClick={()=>update({phase:'check'})}>阶段巩固</button>
        <button className="text-blue-600" onClick={()=>advance(true)}>暂存到待巩固</button>
      </div>}
    </>}
    {p.phase==='check'&&<>
      <h3>阶段巩固 · {topics[i]}</h3>
      {!wrong?<><b>{attempts%2?'下面这段话在论文中起什么作用？':'哪一项最符合论文的'+topics[i]+'？'}</b>
      {attempts%2!==0&&<div>{info[keys[i]]}</div>}
      {order.map(n=><button key={n} className="outlineBtn text-left justify-start!" onClick={()=>{
        if(n===i)advance(false);else {update({results:record(false)});mark(true)}
      }}>{attempts%2?topics[n]:questions[n].explanation}</button>)}</>:<>
        <b className="text-amber-700">再看一遍这个知识点</b>
        <p>{['研究问题回答「为什么要做」，关注旧方法遇到了什么困难。','核心方法回答「怎么做」，关注作者采用的操作或技术。','主要结论回答「做得怎样」，关注实验结果和比较。'][i]}</p>
        <div>{info[keys[i]]}</div>
        {attempts>0&&<p>可以打开 AI 导师，请它结合原文举例，或先复习其他章节。</p>}
        <button className="primary" onClick={()=>{tries(attempts+1);mark(false)}}>换一题再试</button>
        <button onClick={()=>advance(true)}>暂存到待巩固</button>
      </>}
    </>}
    {p.phase==='summary'&&<>
      <h3>用一句话概括论文</h3>
      <p>试着串起研究问题、核心方法和主要结论。请用自己的话写。</p>
      <textarea value={p.summary} maxLength={240} disabled={busy} placeholder="为了解决……，作者采用……，结果表明……" onChange={e=>update({summary:e.target.value,feedback:undefined})}/>
      <button className="primary" disabled={busy||!p.summary.trim()} onClick={async()=>{
        wait(true);warn('')
        try{
          const feedback=await api('/api/papers/'+id+'/summary',{text:p.summary})
          update({feedback,completed:feedback.hits.length===3&&!p.deferred.length?new Date().toLocaleDateString('zh-CN'):undefined})
        }
        catch(e){warn((e as Error).message)}finally{wait(false)}
      }}>{busy?'正在核对论文…':'提交总结'}</button>
      {error&&<p role="alert">{error}</p>}
      {p.feedback&&<div className="rounded-xl bg-blue-50 p-4">
        <b>{missed.length?'建议补充或核实 '+missed.map(n=>topics[n]).join('、'):p.deferred.length?'总结已覆盖三项，仍有待巩固内容':'本次学习完成'}</b>
        <p className="mt-2">{p.feedback.feedback}</p>
        {missed.length>0&&<button className="outlineBtn mt-3" onClick={()=>begin(missed)}>只补学薄弱项</button>}
      </div>}
      {!!p.deferred.length&&<button className="outlineBtn" onClick={()=>begin(p.deferred)}>继续待巩固章节</button>}
    </>}
    </div>
  </div>
}
