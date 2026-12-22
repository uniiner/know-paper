import Knowledge from './Knowledge'
import Visuals from './Visuals'
import Pathway from './Pathway'
import React,{useState,useEffect} from 'react'
import {Sparkles,Play,Pause,RotateCcw,SkipForward} from 'lucide-react'

type Lesson={concept:string,question:string,options:string[],answer:number,explanation:string}
type Job<T>={status:string,error?:string,data?:T,model:string,tokens:number,seconds:number}
type Deep={sources?:{page:number,text:string}[],example:string,limitation:string,suggestion:string,questions:{concept:string,page:number,quote:string}[]}
type State={deep?:Job<Deep>,overview?:Job<Record<string,string>>,course?:Job<{lessons:Lesson[],steps:string[]}>,source?:{page:number,text:string}[]}
const fields=[['problem','研究问题'],['method','核心方法'],['result','主要结论']]

function Demo({steps}:{steps:string[]}){
  const [step,go]=useState(0)
  const [playing,play]=useState(false)
  useEffect(()=>{
    if(!playing)return
    if(step===steps.length-1){play(false);return}
    const t=setTimeout(()=>go(step+1),2500)
    return ()=>clearTimeout(t)
  },[step,playing,steps.length])
  return <section className="demo">
    <div className="flex items-center justify-between gap-2 flex-wrap"><b>方法演示 · {step+1} / {steps.length}</b>
      <div className="flex gap-4 text-blue-700">
        <button onClick={()=>{if(step===steps.length-1)go(0);play(!playing)}}>{playing?<Pause/>:<Play/>}{playing?'暂停':'播放'}</button>
        <button disabled={step===steps.length-1} onClick={()=>{play(false);go(step+1)}}><SkipForward/>下一步</button>
        <button onClick={()=>{go(0);play(true)}}><RotateCcw/>重播</button>
      </div>
    </div>
    <div className="steps">{steps.map((t,i)=><div key={i} className={i===step?'current':i<step?'past':''}><b>{["输入","处理","输出"][i]}</b>{t}</div>)}</div>
  </section>
}

export default function Study({id,owner,kind,reading,compare,shortcuts,mentoring,mentor,setTopic}:{setTopic:(v:number)=>void,mentor:()=>void,mentoring:boolean,shortcuts:React.ReactNode[],reading:boolean,compare:()=>void,id:number,owner:number,kind:string}){
  const path='/api/papers/'+id+'/study'
  const key='zhiyan:'+owner+':paper:'+id
  const [answers,save]=useState<number[]>(()=>JSON.parse(localStorage.getItem(key)||'[]'))
  const [state,set]=useState<State>({})
  const [error,warn]=useState('')
  const [busy,wait]=useState(false)
  const [refresh,reload]=useState(0)
  const [learning,showLesson]=useState(()=>localStorage.getItem(key+':view')==='lesson')
  const [mapping,mapTo]=useState(false)
  function enter(value:boolean){
    mapTo(false)
    localStorage.setItem(key+':view',value?'lesson':'overview')
    showLesson(value)
  }
  const {overview,course}=state
  useEffect(()=>{
    let stale=false, timer:number
    async function poll(){
      try{
        const r=await fetch(path)
        if(!r.ok)throw Error('无法读取，请刷新后确认当前账号。')
        const next:State=await r.json()
        if(stale)return
        set(next);warn('')
        if([next.overview,next.course,next.deep].some(j=>j&&['queued','running'].includes(j.status)))timer=window.setTimeout(poll,2500)
      }catch(e){if(!stale)warn((e as Error).message)}
    }
    poll()
    return ()=>{stale=true;clearTimeout(timer)}
  },[refresh])
  async function start(stage:string){
    wait(true)
    try{
      const r=await fetch(path+'/'+stage,{method:'POST'})
      if(!r.ok)throw Error((await r.json()).detail)
      if(stage==='course')enter(true)
      reload(v=>v+1)
    }catch(e){warn((e as Error).message)}finally{wait(false)}
  }
  function status(stage:string,job?:Job<unknown>){
    if(job?.status==='ready')return null
    if(!job||job.status==='failed')return <div className="flex items-center gap-3 flex-wrap">
      <button disabled={busy} className="primary" onClick={()=>start(stage)}>{job?'重试':stage==='overview'?'生成导读':'开始学习'}</button>
      <p>{job?.error||(stage==='course'?'首次学习时生成摸底题、微课与演示。':'旧版论文可手动生成导读。')}</p>
    </div>
    return <p className="text-blue-700" role="status">{stage==='overview'?'论文导读':'摸底题、微课与演示'}{job.status==='queued'?'已排队':'正在本机生成'}，可以先阅读原文或返回论文集。</p>
  }
  const info=overview?.data
  const unit=course?.data
  const deep=state.deep?.data
  const questions=unit?.lessons||[]
  const current=questions[answers.length]
  const done=unit&&!current
  const [chapter,change]=useState(-1)
  useEffect(()=>{setTopic(!mapping&&learning&&done?chapter:-1)},[mapping,learning,done,chapter,setTopic])
  return <section className="mt-6">
    {error&&<button role="alert" onClick={()=>reload(v=>v+1)}>{error} 点击重试</button>}
    <div className="switch8">
      <button aria-pressed={!mapping&&!learning} onClick={()=>enter(false)}>论文导读</button>
      {unit&&<button aria-pressed={!mapping&&learning} onClick={()=>enter(true)}>{done?'我的微课':answers.length?'继续摸底':'进入摸底'}</button>}
      <button aria-pressed={mapping} onClick={()=>mapTo(!mapping)}>章节树</button>
      <button aria-pressed={mentoring} onClick={mentor}>AI 导师</button>
      <button aria-pressed={reading} onClick={compare}>{reading?'收起对照':'对照原文'}</button>
    </div>
    {mapping&&<div className="studyBox"><Knowledge id={id} storage={key+':knowledge'}/></div>}
    <div className={mapping?'hidden':''}>
    {!!shortcuts.length&&<div className="row mb-4 text-sm"><b>重点精讲</b>{shortcuts}</div>}
    <div className="studyBox">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2><Sparkles color="#066aff"/>{learning?'论文学习':'AI 论文导读'}</h2>
        {info&&<p>{overview?.model} · {overview?.seconds} 秒 · {overview?.tokens} tokens</p>}

      </div>
      {!info&&status('overview',overview)}
      {info&&!learning&&<>
        <div>{info.summary}</div>
        <div className="grid gap-3 lg:grid-cols-3">{fields.map(([k,t])=><div key={k} className="bg-blue-50 rounded-xl p-4"><b className="block mb-2 text-blue-700">{t}</b>{info[k]}</div>)}</div>
        <div><b>核心创新点　</b>{info.innovation}</div>
        <details><summary className="text-blue-700 cursor-pointer">核对模型参考的原文片段</summary>
          {state.source?.map((b,i)=><p key={i} className="my-3"><a className="text-blue-600" href={'#page'+b.page}>原文 · {b.page}　</a>{b.text}</p>)}</details>
      </>}
      {info&&status('course',course)}
      {unit&&!learning&&<div className="deep">
        <div className="bar"><h3>深度精读</h3>
        {!state.deep||state.deep.status==='failed'?<button className="outlineBtn" disabled={busy} onClick={()=>start('deep')}>{state.deep?'重新尝试精读':'生成精读与拓展题'}</button>:
        deep?<small>新增 {deep.questions.length} 道复习题</small>:<p>本地分析中，可先学习其他内容</p>}</div>
        {!deep&&<p>{state.deep?.error||'结合正文讲解核心机制与改进思路，并将可核对的术语和数据题加入复习。'}</p>}
        {deep&&<>
          {deep.sources?.length>0&&<details><summary className="link cursor-pointer">方法拆解 · 查看原文片段</summary>{deep.sources.map((s,i)=><p className="my-3" key={i}><a className="link" href={"#page"+s.page}>原文 {s.page}　</a>{s.text}</p>)}</details>}
          <div><b>AI 教学示例　</b>{deep.example}</div>
          <div><b>AI 解读验证范围　</b>{deep.limitation}</div>
          <div className="insight"><b>AI 改进建议　</b>{deep.suggestion}</div>
          <details><summary className="link cursor-pointer">查看出题依据</summary>
          {deep.questions.map((q,i)=><p className="my-3" key={i}><a className="link" href={'#page'+q.page}>原文 {q.page} · {q.concept}　</a>{q.quote}</p>)}</details>
        </>}
      </div>}
      {learning&&unit&&current&&<>
        <p>基础摸底 · 第 {answers.length+1} / {questions.length} 题</p>
        <h3 className="text-lg font-semibold">{current.question}</h3>
        {[...current.options,'我还不确定'].map((opt,i)=><button className="outlineBtn justify-start! text-left hover:bg-blue-50" key={i} onClick={()=>{
          const next=[...answers,i];localStorage.setItem(key,JSON.stringify(next));save(next)
        }}>{'ABCD'[i]}　{opt}</button>)}
      </>}
      {done&&<div className={learning?"grid gap-4":"hidden"}>
        <b>摸底完成 · 答对 {questions.filter((q,i)=>answers[i]===q.answer).length} / {questions.length} 题</b>
        <Pathway onChapter={change} example={shortcuts.length===3} details={deep?[null,<div className="lesson8"><b>方法实例 · AI 解读</b><p>{deep.example}</p>{deep.sources?.slice(0,2).map((s,i)=><p key={i}><a className="link" href={'#page'+s.page}>对照第 {s.page} 页　</a>{s.text}</p>)}</div>,<div className="lesson8"><b>验证范围 · AI 解读</b><p>{deep.limitation}</p><b>下一步可以怎样验证？</b><p>{deep.suggestion}</p></div>]:[]} id={id} storage={key+':route'} info={info!} questions={questions} answers={answers} visual={<><Demo steps={unit.steps}/>{kind&&<Visuals kind={kind}/>}</>}/>
        <p>课程生成 · {course?.seconds} 秒 · {course?.tokens} tokens</p>
      </div>}
      <p>AI 根据论文选段生成，结论和答案请结合原文核实。</p>
    </div>
    </div>
  </section>
}
