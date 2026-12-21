import React,{useState} from 'react'
import {GitBranch,LockKeyhole,CheckCircle2,CircleDot,ChevronDown} from 'lucide-react'
import {api} from './Mentor'

type Feedback={sentence:string,hits:string[],feedback:string}
type Dialogue={thought?:string,caution?:boolean,feedback?:string,question?:string,reply?:string}
type Progress={cleared?:number[],guided?:boolean,dialogues?:Record<number,Dialogue>,wrong?:boolean,attempts?:number,results?:number[][],completed?:string,route:number[],passed:number[],deferred:number[],index:number,summary:string,feedback?:Feedback,phase:string}
type Question={explanation:string,concept:string,answer:number}
const keys=['problem','method','result']
const topics=['研究问题','核心方法','主要结论']
const concepts=[['原有瓶颈','研究动机'],['输入与处理','方法推演'],['实验依据','适用范围']]
const sample=[['序列依赖','并行训练'],['多头注意力','权重计算'],['对照实验','结论边界']]
const all=[0,1,2]
const sampleNotes=[
  ['循环模型在位置 t 需要先得到位置 t−1 的隐藏状态。即使输入词都已经知道，仍有一条不能直接并行的计算链。','自注意力可以同时计算不同位置的相关性。训练时，解码器还要用掩码遮住未来的词。生成时，模型仍需逐词生成。'],
  ['不同的头分别对输入做投影，得到各自的查询、键和值。每个头独立加权，然后拼接输出。这里 8 个头各有 64 维，拼接得到 512 维。','切换查询词，观察点积、归一化权重和输出向量如何一起变化。'],
  ['表 3 的 A 组保持计算量相近，同时改变头数和键值维度。单头比最佳设置低 0.9 BLEU，头数过多时质量也会下降。','这组实验同时改变了两个变量。要区分头数和每头维度的影响，可以固定其中一项，改变另一项，并同时报告计算开销。']
]
const attentionChecks=[
  {q:'循环模型按顺序计算隐藏状态。即使有更多计算单元，哪个限制仍然存在？',choices:['当前状态依赖上一步结果','输入必须是固定长度','每个词都要单独训练一个模型'],hint:'想一想，计算第三个位置时，第二个位置的结果准备好了吗？'},
  {q:'若某个查询与四个键的点积完全相同，经过缩放和 softmax 后，输出是什么？',choices:['四个值向量的平均值','只保留第一个值向量','四个值向量直接相加'],hint:'四个分数相同，且归一化后的权重之和为 1。'},
  {q:'表 3 中改变头数时也调整了键值维度。哪项结论最稳妥？',choices:['在这些设置下，单头比最佳设置低 0.9 BLEU','只要增加头数，质量就会一直提升','性能差异只能由头数解释'],hint:'区分原文直接报告的结果和只改变一个变量才能支持的因果解释。'}
]
const prompts=[
  '如果沿用原来的方法，哪一步仍然会遇到困难？为什么？',
  '假如去掉作者最关键的操作，输出会发生什么变化？',
  '作者的结论依赖哪个对照？换一组数据，哪些判断还需要重新验证？'
]
const followUps=[
  '能举一个使这个瓶颈更加明显的输入例子吗？',
  '如果只改变这个操作，你会比较哪个指标来验证预测？',
  '除了方法本身，还有什么因素可能造成这个差异？你会如何控制它？'
]

export default function Pathway({id,storage,info,questions,answers,visual,details,example,onChapter}:{onChapter:(n:number)=>void,example:boolean,details:React.ReactNode[],id:number,storage:string,info:Record<string,string>,questions:Question[],answers:number[],visual:React.ReactNode}){
  const weak=all.filter(i=>questions[i].answer!==answers[i])
  const recommended=weak.length?weak:[1]
  const [p,set]=useState<Progress>(()=>JSON.parse(localStorage.getItem(storage)||'null')||{route:recommended,passed:[],deferred:[],index:0,summary:'',phase:'choose'})
  const [error,warn]=useState(''),[busy,wait]=useState(false)
  const {attempts=0,wrong=false,guided=false}=p
  const orderByNeed=[...weak,...all.filter(n=>!weak.includes(n))]
  const cleared=p.cleared||[]
  const pending=orderByNeed.filter(n=>!cleared.includes(n)||p.deferred.includes(n))
  const levels=[...orderByNeed.filter(n=>!pending.includes(n)),...pending]
  const i=p.route[p.index]
  const discussion=p.dialogues?.[i]||{}
  const main=React.useRef<HTMLDivElement>(null)
  function discuss(values:Dialogue){
    update({dialogues:{...p.dialogues,[i]:{...discussion,...values}}})
  }
  async function ask(){
    wait(true);warn('')
    try{
      const result=await api('/api/papers/'+id+'/coach',{topic:i,text:discussion.thought})
      discuss(result)
    }catch(e){warn((e as Error).message)}
    finally{wait(false)}
  }
  function update(changes:Partial<Progress>){
    const next={...p,...changes}
    if(changes.phase){
      warn('')
      requestAnimationFrame(()=>{
        const el=main.current
        if(el&&el.getBoundingClientRect().top<70)el.scrollIntoView({block:'start'})
      })
    }
    localStorage.setItem(storage,JSON.stringify(next));set(next)
  }
  function begin(route:number[],guided=false){
    const index=guided?route.length-pending.length:0
    update({guided,route,index,phase:index===route.length?'summary':'lesson',wrong:false,attempts:0})
  }
  function record(correct:boolean){
    const results=(p.results||[[],[],[]]).map(row=>row.slice())
    results[i].push(Number(correct))
    return results
  }
  function advance(skip:boolean){
    const revisit=p.route.findIndex(n=>n!==i&&!p.passed.includes(n)&&!p.deferred.includes(n))
    const next=p.index+1<p.route.length?p.index+1:revisit
    const end=next<0
    update({wrong:false,attempts:0,results:skip?p.results:record(true),index:end?p.route.length:next,phase:end?'summary':'lesson',
      cleared:guided&&!skip?[...new Set([...cleared,i])]:cleared,
      passed:skip?p.passed:[...new Set([...p.passed,i])],
      deferred:skip?[...new Set([...p.deferred,i])]:p.deferred.filter(x=>x!==i)})
  }
  function jump(n:number){
    const route=p.route.includes(n)?p.route:[...p.route,n]
    update({route,index:route.indexOf(n),phase:'lesson',wrong:false,guided:p.phase!=='choose'&&guided})
  }
  const missed=all.filter(i=>p.feedback&&!p.feedback.hits.includes(keys[i]))
  const focus=p.phase==='lesson'
  const challenge=guided&&example&&p.phase==='check'?attentionChecks[i]:undefined
  const correct=challenge?0:i
  const order=all.map(k=>(k+i*2+attempts+1)%3)
  const inGame=guided&&p.phase!=='choose'
  const gate=(n:number)=>!pending.includes(n)
  const [preview,peek]=useState<{n:number,part:number}>()
  const [expanded,expand]=useState(false)
  const active=p.phase==='summary'?3:p.phase==='choose'?-1:i
  const current=preview?.n??active
  const inlineLab=example&&focus&&active===1&&preview?.n===1&&preview.part===1
  const names=example?sample:concepts
  React.useEffect(()=>{onChapter(current)},[current,onChapter])
  function view(n?:number,part=0){
    peek(n===undefined?undefined:{n,part})
    expand(false)
    requestAnimationFrame(()=>{
      const lab=n===1&&part===1&&main.current?.querySelector('.lab')
      const target=lab||main.current
      target?.scrollIntoView({block:'start'})
    })
  }
  function navigate(n:number){
    if(inGame||n===active)view(n===active?undefined:n)
    else {peek(undefined);expand(false);jump(n)}
  }
  return <div className="pathway">
    <nav aria-label="论文知识树" className={expanded?'tree10 expanded10':'tree10'}>
      <b className="treeTitle10"><GitBranch size={19}/>知识树</b>
      <button className="treeHeader" aria-expanded={expanded} onClick={()=>expand(!expanded)}><GitBranch/>知识树<ChevronDown/></button>
      <div className="branches10">
        {(inGame?p.route:all).map(n=>{
          const locked=inGame&&n!==active&&!gate(n)
          const passed=inGame?gate(n):p.passed.includes(n)&&!p.deferred.includes(n)
          const Icon=locked?LockKeyhole:passed?CheckCircle2:CircleDot
          return <section key={n} className={current===n?'current10':''}>
            <button disabled={busy||locked} aria-current={current===n?'step':undefined} onClick={()=>navigate(n)}>
              <Icon size={16}/><b>{topics[n]}</b>
              <span>{locked?'待解锁':passed?'已通过':active===n?'进行中':p.deferred.includes(n)?'待巩固':weak.includes(n)?'建议补学':'摸底答对'}</span>
            </button>
            <div>{names[n].map((v,part)=><button key={v} className={preview?.n===n&&preview.part===part?'selected10':''} disabled={busy||locked} onClick={()=>view(n,part)}>{v}</button>)}</div>
          </section>
        })}
        <section className={current===3?'current10':''}><button disabled={busy||active!==3} onClick={()=>view()}>
          {active===3?<CircleDot size={16}/>:<LockKeyhole size={16}/>}<b>一句话总结</b>
          <span>{p.completed?'已完成':active===3?'已解锁':inGame?'三关通过后解锁':'完成路线后解锁'}</span>
        </button></section>
      </div>
      {p.phase!=='choose'&&<button className="link adjust10" disabled={busy} onClick={()=>{peek(undefined);expand(false);update({phase:'choose'})}}>调整路线</button>}
    </nav>
    <div className="min-w-0 scroll-mt-24" ref={main}>
    {preview&&<div className="grid gap-4">
      <div className="bar"><small>知识回顾 · {topics[preview.n]}</small><button className="link" onClick={()=>view()}>返回当前学习</button></div>
      <h3>{names[preview.n][preview.part]}</h3>
      <p>{example?sampleNotes[preview.n][preview.part]:info[keys[preview.n]]}</p>
      {preview.part===0?<><p>{questions[preview.n].explanation}</p>
        <div className="lesson8"><b>{['这项困难催生了什么方法？','方法要解决什么困难？','哪一项方法产生了这个结果？'][preview.n]}</b>
        <p>{preview.n===1?info.problem:info.method}</p></div></>:<>
        {preview.n===1&&!inlineLab&&visual}
        {!inlineLab&&details[preview.n]}
        <div className="lesson8"><b>思考一下</b><p>{prompts[preview.n]}</p>
        {p.dialogues?.[preview.n]?.thought&&<p>你的思路　{p.dialogues[preview.n].thought}</p>}
        <p>{p.dialogues?.[preview.n]?.question||followUps[preview.n]}</p>
        {p.dialogues?.[preview.n]?.reply&&<p>你的回应　{p.dialogues[preview.n].reply}</p>}</div>
      </>}
      {!inGame&&preview.n!==active&&<button className="primary" onClick={()=>navigate(preview.n)}>学习这一章</button>}
    </div>}
    <div className={inlineLab?'labOnly10':preview?'hidden':'grid gap-4 content-start'}>
    {inGame&&p.phase!=='summary'&&<div className="gate9">
      <div className="bar"><b>第 {p.index+1} 关 · {topics[i]}</b><span>已通过 {3-pending.length} / 3</span></div>
      <div className="steps9">{['读讲解','说出思路','过关检测'].map((label,k)=><span key={label} className={k<=['lesson','think','check'].indexOf(p.phase)?'now9':''}>{label}</span>)}</div>
    </div>}
    {p.phase==='choose'&&<>
      <div className="gate9">
        <h3>引导闯关</h3>
        <p>{pending.length?weak.length?'先练摸底薄弱项。每关先读讲解，再回答追问，答对检测题就能解锁下一关。':'摸底全对。试着解释每一步为什么成立，再用检测题验证理解。':'三关已通过，可以继续完善一句话总结。'}</p>
        <div className="steps9">{levels.map((n,k)=><span key={n} className={gate(n)||n===pending[0]?'now9':''}>{gate(n)?'✓ ':k+1+'. '}{topics[n]}</span>)}</div>
        <button className="primary" onClick={()=>begin(levels,true)}>{!pending.length?'进入一句话总结':p.guided||cleared.length?'继续闯关':'开始闯关'}</button>
      </div>
      <h3>自由学习</h3>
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
      {!guided&&<><small className="justify-self-start">第 {p.index+1} / {p.route.length} 阶段</small>
      <h3>{topics[i]}</h3></>}
      <div>{questions[i].explanation}</div>
      {guided&&example&&i===2&&<p>{sampleNotes[2][0]}可点上方「表 3 对照」核查第 9 页。</p>}
      <div className="lesson8">
        <b>{['旧方法的哪一步构成瓶颈？','从输入到输出，哪一步改变了信息？','换一个对照组，结论还成立吗？'][i]}</b>
        <p>{['先在引言中找出已有方法、使用场景和限制。试着说出如果保留原方法，问题为什么还会存在，再对照作者提出的新操作。','沿着下方演示，先预测处理后的输出。再去方法段找一处作者解释设计动机的句子，想一想去掉这个操作会影响什么。','打开原文结果段，核对数据集、指标方向和基线是否一致。如果同时改变了两个变量，单次比较无法分辨各自的贡献。'][i]}</p>
        <p><b>{['作者的应对方法','要解决的问题','对应的研究问题'][i]}　</b>{i===0?info.method:info.problem}</p>
      </div>
      {i===1&&visual}
      {details[i]}
      {guided?<button className="primary justify-self-start" onClick={()=>update({phase:'think'})}>进入引导提问</button>:<div className="flex gap-3 flex-wrap">
        <button className="primary" onClick={()=>update({phase:'check'})}>阶段巩固</button>
        <button className="text-blue-600" onClick={()=>advance(true)}>暂存到待巩固</button>
      </div>}
    </>}
    {p.phase==='think'&&<>
      <div className="bar"><h3>先说说你的判断</h3><button disabled={busy} className="link" onClick={()=>jump(i)}>回看讲解</button></div>
      <p>{prompts[i]}</p>
      <textarea aria-label="我的思路" maxLength={600} placeholder="我认为……因为……" disabled={busy} value={discussion.thought||''} onChange={e=>{
        warn('');discuss({thought:e.target.value,question:undefined,feedback:undefined,caution:false,reply:''})
      }}/>
      {!discussion.question?<div className="row">
        <button className="primary" disabled={busy||!discussion.thought?.trim()} onClick={ask}>{busy?'AI 正在读你的思路…':'请 AI 追问'}</button>
        <button className="link" disabled={busy||!discussion.thought?.trim()} onClick={()=>{warn('');discuss({question:followUps[i]})}}>使用预设追问</button>
      </div>:<>
        <div className="lesson8">
          <b>{discussion.caution?'证据检查与 AI 追问':discussion.feedback?'AI 点评与追问 · 请核对原文':'预设追问'}</b>
          {discussion.feedback&&<p>{discussion.feedback}</p>}
          {discussion.caution&&example&&i===2&&<p>对照第 9 页表 3，比较单头、最佳设置和头数过多时的表现，并留意每头维度也发生了变化。</p>}
          <p>{discussion.question}</p>
        </div>
        <textarea aria-label="回答追问" maxLength={600} value={discussion.reply||''} placeholder="结合原文，补充一条理由或证据…" onChange={e=>discuss({reply:e.target.value})}/>
        <button className="primary justify-self-start" disabled={!discussion.reply?.trim()} onClick={()=>update({phase:'check'})}>开始过关检测</button>
      </>}
      {error&&<p role="alert">{error}，也可以使用预设追问。</p>}
    </>}
    {p.phase==='check'&&<>
      <div className="bar"><h3>{guided?'过关检测':'阶段巩固'} · {topics[i]}</h3><button className="link" onClick={()=>jump(i)}>回看讲解</button></div>
      {!wrong?<><b>{challenge?challenge.q:attempts%2?'下面这段话在论文中起什么作用？':'哪一项最符合论文的'+topics[i]+'？'}</b>
      {!challenge&&attempts%2!==0&&<div>{info[keys[i]]}</div>}
      {order.map(n=><button key={n} className="outlineBtn text-left justify-start!" onClick={()=>{
        if(n===correct)advance(false);else {update({results:record(false),wrong:true})}
      }}>{challenge?challenge.choices[n]:attempts%2?topics[n]:questions[n].explanation}</button>)}</>:<>
        <b className="text-amber-700">再看一遍这个知识点</b>
        <p>{challenge?challenge.hint:['研究问题回答「为什么要做」，关注旧方法遇到了什么困难。','核心方法回答「怎么做」，关注作者采用的操作或技术。','主要结论回答「做得怎样」，关注实验结果和比较。'][i]}</p>
        <div>{info[keys[i]]}</div>
        {attempts>0&&<p>可以打开 AI 导师，请它结合原文举例，或先复习其他章节。</p>}
        <button className="primary" onClick={()=>{update({attempts:attempts+1,wrong:false})}}>{challenge?'重新作答':'换一题再试'}</button>
        {!guided&&<button onClick={()=>advance(true)}>暂存到待巩固</button>}
      </>}
    </>}
    {p.phase==='summary'&&<>
      {guided&&<div className="gate9"><h3>✓ 三关已通过</h3><details><summary>回顾我的推理记录</summary>
      {all.map(n=>p.dialogues?.[n]?.thought&&<div className="my-3" key={n}><b>{topics[n]}</b><p>{p.dialogues[n].thought}</p><p>{p.dialogues[n].question}</p><p>{p.dialogues[n].reply}</p></div>)}</details></div>}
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
  </div>
}
