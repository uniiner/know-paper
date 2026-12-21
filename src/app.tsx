import Ideas from './Ideas'
import Review from './Review'
import React, {useEffect, useState} from "react"
import {createRoot} from "react-dom/client"
import Library,{Cover,statusOf,Paper} from "./Library"
import {ClipboardCheck,LibraryBig,Upload,BookOpen, Home, Lightbulb, Lock, Play, Pause, Sun, User, X, Check} from "lucide-react"

type Space = {signedDays:string[],uid:number,name:string,ideas:string[],seconds:number,signed:number}
async function request(path:string, data?:object){
  const r=await fetch('/api/'+path,data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(path==="auth/logout" ? null : data)} : {})
  const result=await r.json()
  if(!r.ok)throw Error(typeof result.detail==='string'?result.detail:'请检查账号格式和密码长度')
  return result
}

function App(){
  const [s,set]=useState<Space>()
  const [modal,show]=useState('')
  const [error,warn]=useState('')
  const [running,run]=useState(false)
  const [page,view]=useState('home')
  const [target,choose]=useState(0)
  const [reading,track]=useState(0)
  function openPaper(id:number){choose(id);view('papers')}
  const notes=page==='notes'
  const library=page==='papers'||page==='upload'
  const [source,seed]=useState<{id:number,quote:string}|null>(null)
  function idea(id=0,quote=''){seed(id?{id,quote}:null);view('notes')}
  const refresh=()=>request('space').then(set).catch(fail)
  const [extra,add]=useState(0)
  function fail(e:Error){warn(e.message);run(false);add(0)}
  useEffect(()=>{request('space').then(set).catch(fail)},[])
  const [visible,visibleNow]=useState(!document.hidden)
  const [idle,pause]=useState(false)
  const [calendar,toggle]=useState(false)
  const active=visible&&!idle&&(running||reading>0)
  const [due,dueCount]=useState(0)
  const [recent,resume]=useState<Paper[]>([])
  useEffect(()=>{
    if(page==='home')request('papers').then(papers=>resume(papers.filter((p:any)=>p.seconds>0).slice(0,2))).catch(fail)
    if(page==='home')request('review').then(sets=>dueCount(sets.filter((p:any)=>p.lessons.some((q:any)=>q.today)).length)).catch(fail)
  },[page])
  useEffect(()=>{
    let timer:number
    function activity(){pause(false);clearTimeout(timer);timer=window.setTimeout(()=>pause(true),120000)}
    function visibility(){visibleNow(!document.hidden);activity()}
    const events=['pointerdown','pointermove','keydown','wheel','scroll']
    events.forEach(name=>window.addEventListener(name,activity))
    document.addEventListener('visibilitychange',visibility)
    activity()
    return ()=>{clearTimeout(timer);events.forEach(name=>window.removeEventListener(name,activity));document.removeEventListener('visibilitychange',visibility)}
  },[])
  const chain=React.useRef(Promise.resolve())
  function act(action:string){
    const args={owner:s!.uid,action,pid:reading}
    chain.current=chain.current.then(async()=>{
      const result=await request('space',args)
      set(result);add(0);warn('')
    }).catch(fail)
    return chain.current
  }
  useEffect(()=>{
    if(!active||!s)return
    act('start')
    let elapsed=0
    const timer=setInterval(()=>{if(++elapsed%5===0)act('tick');else add(elapsed%5)},1000)
    return ()=>{clearInterval(timer);act('stop')}
  },[active,reading,s?.uid])
  if(!s)return <p className="p-8">{error||'正在打开学习空间…'}</p>
  const seconds=s.seconds+extra
  const percent=Math.min(100,seconds/18)
  const clock=(n:number)=>String(n).padStart(2,'0')
  const login=modal==='login'
  return <div className="layout">
    <aside>
      <h1><BookOpen color="#06f" size={31}/>知研</h1>
      <button className={page==='home'?'active':''} onClick={()=>view('home')}><Home/>首页</button>
      <button className={library?'active':''} onClick={()=>openPaper(0)}><LibraryBig/>论文集</button>
      <button className={page==='review'?'active':''} onClick={()=>view('review')}><ClipboardCheck/>复习</button>
      <button className={notes?'active':''} onClick={()=>idea()}><Lightbulb/>我的 Idea</button>
    </aside>
    <main>
      <header><h2>{page==='review'?'论文复习':library?'我的论文集':notes?'我的 Idea':new Date().getHours()<12?'上午好':new Date().getHours()<18?'下午好':'晚上好'}{page==="home"&&<Sun color="#eea515"/>}</h2>
      <div className="flex gap-3 items-center">{page==='home'&&<button className="primary" onClick={()=>{choose(0);view('upload')}}><Upload/>上传论文</button>}
      <button className="outlineBtn"  onClick={()=>{warn('');show(s.uid?'logout':'login')}}><User/>{s.name} · {s.uid?'退出':'登录'}</button></div></header>
      {page!=='home'&&(reading>0||running)&&<p className="mt-3 text-blue-600">{active?'学习计时中':'已暂停'} · 今日 {clock(Math.floor(seconds/60))}:{clock(seconds%60)}</p>}
      {error&&!modal&&<p role="alert">{error}</p>}
      {notes?<Ideas key={source?.id||0} owner={s.uid} source={source} refresh={refresh} onRead={openPaper}/>:page==='review'?<Review owner={s.uid} onActive={track} onRead={openPaper}/>:library?<Library onIdea={idea} target={target} onActive={track} owner={s.uid} initial={page==="upload"}/>:<>
      <div className="bar mt-4">
        <button className="link" onClick={()=>toggle(!calendar)}>签到记录 · {s.signedDays.length} 天</button>
        <button className="link" onClick={()=>view('review')}>今日待复习 · {due} 篇 →</button>
      </div>
      {calendar&&<div className="row my-3">{s.signedDays.length?s.signedDays.map(day=><small key={day}>{day}</small>):'还没有签到记录'}</div>}
      <section className={active?"hero ticking":"hero"}>
        <svg viewBox="0 0 1000 200" preserveAspectRatio="none" className="wave">{Array.from({length:16},(_,i)=><path key={i} d={'M0 '+(50+6*i)+' C170 '+(300-24*i)+' 250 '+(-150+28*i)+' 500 105 S820 '+(240-18*i)+' 1000 '+(45+6*i)} fill="none" stroke="#d9eaff"/>)}</svg>
        <div className="dial"><svg viewBox="0 0 300 300" className="absolute inset-0 -rotate-90">
          <circle cx="150" cy="150" r="144" fill="white" stroke="#adc9ff" strokeWidth="6" strokeDasharray="1 14.08"/>
          <circle cx="150" cy="150" r="130" fill="white" stroke="#e7eef9" strokeWidth="7"/>
          <circle cx="150" cy="150" r="130" fill="none" stroke="#0966ff" pathLength="100" strokeDasharray={percent+' 100'} strokeWidth="7" strokeLinecap="round"/>
        </svg>
        <span>今日学习</span><strong>{clock(Math.floor(seconds/60))}:{clock(seconds%60)}</strong><small>目标 30 分钟 · {Math.floor(percent)}%</small></div>
        <div className="flex gap-3 my-5"><button className="primary" onClick={()=>run(!running)}>{running?<><Pause/>暂停专注</>:<><Play/>开始专注</>}</button>
        <button className="primary" disabled={s.seconds<1800||!!s.signed} onClick={()=>act('sign')}>{s.signed?<><Check/>已签到</>:<>{s.seconds<1800&&<Lock/>}学习签到</>}</button></div>
        <p>{idle?'计时已暂停，操作页面后继续':running?'离开当前标签页将暂停计时':s.signed?'今天已完成签到':seconds>=1800?'已完成今日目标':'再学习 '+Math.floor((1800-seconds)/60)+' 分 '+(1800-seconds)%60+' 秒即可签到'}</p>
      </section>
      {recent.length>0&&<section className="mb-6">
        <div className="bar"><h2>继续学习</h2><button className="link" onClick={()=>openPaper(0)}>查看全部 →</button></div>
        <div className="grid md:grid-cols-2 gap-4 mt-4">{recent.map(r=><button key={r.id} className="paper resume" onClick={()=>openPaper(r.id)}>
          <Cover paper={r}/><div className="flex-1 min-w-0"><h3 className="truncate font-semibold">{r.title}</h3>
          <p className="mt-1">{statusOf(s.uid,r.id).note}　·　已学 {Math.floor(r.seconds/60)} 分 {r.seconds%60} 秒</p>
          <progress aria-label="课程进度" max="100" value={statusOf(s.uid,r.id).percent}/></div>
        </button>)}</div>
      </section>}
      <div className="flex justify-between items-center border-t border-slate-200 pt-6"><h2>最近的 Idea</h2><button className="text-blue-600" onClick={()=>idea()}>记录灵感 →</button></div>
      {!s.ideas.length&&<p className="py-6">这里还没有笔记。</p>}
      <div className="grid md:grid-cols-2 gap-4 my-5">{s.ideas.slice(0,2).map((text,i)=><article key={i}><Lightbulb color="#066aff"/>{text}</article>)}</div>
      </>}
      {!s.uid&&<p>本地空间无需密码，同一台电脑上的使用者都可访问。</p>}
    </main>
    {modal&&<div className="overlay"><form onSubmit={async e=>{
      e.preventDefault()
      const body=Object.fromEntries(new FormData(e.currentTarget))
      try{if(active)await act('stop');await request('auth/'+modal,body);location.reload()}catch(e){fail(e as Error)}
    }}>
      <button type="button" className="absolute right-5 top-5" aria-label="关闭" onClick={()=>{show('');warn('')}}><X/></button>
      <h2>{s.uid?'退出账号':login?'登录知研':'创建本地账号'}</h2>
      <p>{s.uid?'退出后返回免登录空间，账号中的数据保留。':'免登录空间由本机使用者共享。新账号从空白空间开始，不会转移原有笔记。'}</p>
      {!s.uid&&<><input required name="name" autoComplete="username" placeholder="账号（2–20 位中文、字母、数字或下划线）" pattern="[a-zA-Z0-9_一-龥]{2,20}"/>
      <input required name="password" autoComplete={login?'current-password':'new-password'} placeholder="密码（至少 8 位）" type="password" minLength={8} maxLength={128}/></>}
      {error&&<p role="alert">{error}</p>}
      <button className="primary">{s.uid?'确认退出':login?'登录':'注册并登录'}</button>
      {!s.uid&&<button type="button" className="text-blue-600" onClick={()=>{show(login?'register':'login');warn('')}}>{login?'创建账号':'已有账号，去登录'}</button>}
    </form></div>}
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)

