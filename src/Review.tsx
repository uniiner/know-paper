import React,{useEffect,useState} from 'react'
import {api} from './Mentor'

type Topic={page?:number,quote?:string,concept:string,question:string,answer:number,options:string[],explanation:string,due:string,today:boolean,mistakes:number,streak:number,correct:number,total:number}
export type SetInfo={id:number,title:string,lessons:Topic[]}
type Quiz={id:number,mode:string,indices:number[],picks:Record<number,number>,index:number,checked:boolean,finished:boolean,attempt:string}
export default function Review({owner,onRead,onActive}:{owner:number,onRead:(id:number)=>void,onActive:(id:number)=>void}){
  const key='review:'+owner
  const [sets,list]=useState<SetInfo[]>([])
  const [mode,change]=useState('日常复习')
  const [q,set]=useState<Quiz|null>(()=>JSON.parse(localStorage.getItem(key)||'null'))
  const [error,warn]=useState(''),[busy,wait]=useState(false)
  const load=()=>api('/api/review').then(list).catch(e=>warn(e.message))
  useEffect(()=>{load()},[])
  const paper=sets.find(p=>p.id===q?.id)
  useEffect(()=>{onActive(paper&&q&&!q.finished?paper.id:0);return ()=>onActive(0)},[paper?.id,q?.finished])
  function update(next:Quiz|null){
    localStorage.setItem(key,JSON.stringify(next));set(next);warn('')
  }
  function launch(p:SetInfo,indices:number[]){
    update({id:p.id,indices,index:0,picks:{},mode,attempt:crypto.randomUUID(),checked:false,finished:false})
  }
  if(!q||!paper)return <section className="stack">
    <div className="tabs">{['日常复习','综合检测','错题集'].map(m=><button key={m} className={mode===m?'active':''} onClick={()=>change(m)}>{m}</button>)}</div>
    <p>{mode==='综合检测'?'答完后统一交卷，提交前可修改答案。':mode==='错题集'?'保留曾经答错的知识点，支持单独重练。':'按到期时间安排复习，也可以主动练习整篇论文。'}</p>
    {error&&<p role="alert">{error}</p>}
    {!sets.length&&<p>先在论文详情里点击「开始学习」，生成微课后即可复习。</p>}
    {mode==='错题集'&&!!sets.length&&!sets.some(p=>p.lessons.some(l=>l.mistakes))&&<p>目前没有错题。</p>}
    {sets.map(p=>{
      const all=p.lessons.map((_,i)=>i)
      const due=all.filter(i=>p.lessons[i].today)
      const mistakes=all.filter(i=>p.lessons[i].mistakes)
      if(mode==='错题集'&&!mistakes.length)return null
      return <div className="studyBox" key={p.id}>
        <div className="bar"><h3>{p.title}</h3><button className="link" onClick={()=>onRead(p.id)}>查看论文</button></div>
        {(mode==='错题集'?mistakes:all).map(i=>{
          const l=p.lessons[i]
          return <div key={i} className="bar"><b>{l.concept}</b><p>答对 {l.correct} / {l.total}　错 {l.mistakes} 次</p>
          {mode==='错题集'?<button className="link" onClick={()=>launch(p,[i])}>重练此题</button>:<small>{l.today?'今日待复习':'下次 '+l.due}</small>}</div>
        })}
        <div className="row">{mode==='日常复习'&&!!due.length&&<button className="primary" onClick={()=>launch(p,due)}>复习到期题 · {due.length}</button>}
        <button className="outlineBtn" onClick={()=>launch(p,mode==='错题集'?mistakes:all)}>{mode==='日常复习'?'整篇练习':mode==='错题集'?'重练错题':'开始检测'}</button></div>
      </div>
    })}
  </section>
  const exam=q.mode==='综合检测', idx=q.indices[q.index], t=paper.lessons[idx]
  const count=q.indices.length, last=q.index+1===count
  const selected=q.picks[idx]
  async function submit(){
    wait(true);warn('')
    try{
      await api('/api/papers/'+q!.id+'/review',{answers:exam?q!.picks:{[idx]:selected},attempt:q!.attempt+'-'+(exam?'exam':idx)})
      update({...q!,checked:true,finished:exam});await load()
    }catch(e){warn((e as Error).message)}finally{wait(false)}
  }
  const details=(i:number)=>{
    const item=paper.lessons[i]
    return <div className="feedback" key={i}><b>{item.concept} · {item.answer===q.picks[i]?'正确':'已加入错题集'}</b>
      <p>{item.question}</p><p>你的选择　{item.options[q.picks[i]]||'我不确定'}</p>
      <div>正确答案　{item.options[item.answer]}</div><p>{item.explanation}</p>
      {item.quote&&<div className="sourceLine">原文 {item.page}　{item.quote}</div>}<p>下次复习　{item.due}</p><button className="link" onClick={()=>onRead(paper.id)}>回看论文与导读 →</button></div>
  }
  return <section className="studyBox my-6">
    <div className="bar"><b>{q.mode} · {paper.title}</b><button disabled={busy} className="link" onClick={()=>{if(q.finished||confirm('结束本轮？尚未提交的答案将丢失。'))update(null)}}>返回复习列表</button></div>
    {error&&<p role="alert">{error}</p>}
    {q.finished?<><h2>答对 {q.indices.filter(i=>q.picks[i]===paper.lessons[i].answer).length} / {count} 题</h2>{q.indices.map(details)}</>:<>
      <div className="quizGrid">
        <div className="grid content-start gap-4">
          <p>第 {q.index+1} / {count} 题</p>
      <h2>{t.question}</h2>
      {[...t.options,'我不确定'].map((v,i)=><button key={i} disabled={busy||q.checked} className={'answer '+(q.checked&&i===t.answer?'right':selected===i?(q.checked?'wrong':'active'):'')} onClick={()=>update({...q,picks:{...q.picks,[idx]:i}})}>{'ABCD'[i]}　{v}</button>)}
        </div>
        <section className="quizPanel">
          {q.checked?details(idx):<b>{exam?'答题卡':'选择后提交，查看解析'}</b>}
          <div className="row">{q.indices.map((n,i)=><button className={q.index===i?'active':'outlineBtn'} key={n} disabled={!exam||busy} onClick={()=>update({...q,index:i})}>{i+1}{q.picks[n]!=null?' ✓':''}</button>)}</div>
      <div className="row">
        {exam&&!last||q.checked?<button className="primary" disabled={busy} onClick={()=>update({...q,index:last?q.index:q.index+1,checked:false,finished:last})}>{last?'查看结果':'下一题'}</button>:null}
        {!q.checked&&<button className={exam?'outlineBtn':'primary'} disabled={busy||(exam?Object.keys(q.picks).length!==count:selected==null)} onClick={submit}>{exam?'交卷':'提交答案'}</button>}
        {exam&&<p>已答 {Object.keys(q.picks).length} / {count}，交卷后显示解析。</p>}
      </div>
        </section>
      </div>
    </>}
  </section>
}

