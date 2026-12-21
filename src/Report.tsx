import React,{useEffect,useState} from 'react'
import {api} from './Mentor'
import {ArrowLeft,Download,Printer} from 'lucide-react'

const topics=['研究问题','核心方法','主要结论']
function score(row:number[]){
  return row.length?Math.round(100*row.reduce((a,b)=>a+b,0)/row.length):null
}
const percent=(v:number|null)=>v==null?'未测':v+'%'
function Radar({before,after}:{before:(number|null)[],after:(number|null)[]}){
  const points=(values:number[])=>values.map((v,i)=>[165+v*.88*Math.sin(2*Math.PI*i/3),124-v*.88*Math.cos(2*Math.PI*i/3)].join(',')).join(' ')
  return <svg viewBox="0 0 330 213" className="max-w-sm w-full" aria-label="摸底和巩固正确率" role="img">
    {[100,75,50,25].map(n=><polygon key={n} points={points([n,n,n])} stroke="#c8d6e9" fill="none"/>)}
    {[before,after].map((data,j)=>data.every(v=>v!=null)&&<polygon key={j} points={points(data as number[])} stroke={j?'#075aff':'#8799b0'} fill={j?'#4e95ff38':'#b3c5dd35'} strokeWidth="2.5"/>)}
    {topics.map((label,i)=><text key={i} x={[165,265,65][i]} y={i?191:20} fill="#1b355c" fontSize="14" textAnchor="middle">{label}</text>)}
  </svg>
}

export default function Report({paper,owner,pages,back}:{paper:{id:number,title:string},owner:number,pages:string[],back:()=>void}){
  const key='zhiyan:'+owner+':paper:'+paper.id
  const answers=JSON.parse(localStorage.getItem(key)||'[]')
  const route=JSON.parse(localStorage.getItem(key+':route')||'{}')
  const [all,set]=useState<any[]>(),[error,warn]=useState('')
  const [section,tab]=useState(0)
  const path='/api/papers/'+paper.id
  useEffect(()=>{
    Promise.all([api(path+'/study'),api(path+'/stats'),api(path+'/chat'),api('/api/ideas'),api('/api/review')]).then(set).catch(e=>warn(e.message))
  },[path])
  const close=<button className="link screenOnly" onClick={back}><ArrowLeft/>返回论文</button>
  if(!all)return <div className="stack">{close}<p>{error||'读取报告中…'}</p></div>
  const [study,stats,chats,notes,sets]=all
  const lessons=study.course?.data?.lessons||[]
  const overview=study.overview?.data
  const before=topics.map((_,i)=>lessons[i]&&answers[i]!=null?Number(lessons[i].answer===answers[i])*100:null)
  const after=topics.map((_,i)=>score(route.results?.[i]||[]))
  const reviews=sets.find((s:any)=>s.id===paper.id)?.lessons||[]
  const weak=topics.filter((_,i)=>route.deferred?.includes(i)||(after[i]??before[i]??100)<80||(reviews[i]?.mistakes&&!reviews[i].streak))
  const metrics=[['论文学习时长',Math.floor(stats.seconds/60)+' 分 '+stats.seconds%60+' 秒'],['完成日期',route.feedback?.hits.length===3&&!route.deferred.length&&route.completed||'暂无记录'],['阶段答题正确率',percent(score((route.results||[]).flat()))],['总结覆盖项',route.feedback?route.feedback.hits.length+' / 3':'未提交']]
  const deep=study.deep?.data
  const refs=pages.flatMap((text,i)=>text.split('\n').filter(l=>/^(figure|table|图|表)\s*\d|[=∑∫]/i.test(l.trim())&&l.trim().length>4).map(line=>'原文 '+(i+1)+' · '+line.trim())).slice(0,12)
  const ideas=notes.filter((n:any)=>n.pid===paper.id)
  const sections:[string,string[]][]=[
    ['论文要点',overview?[overview.summary,...['problem','method','result','innovation'].map((k,i)=>(topics[i]||'创新点')+'　'+overview[k])]:[]],
    ['精读与拓展',deep?['方法　'+deep.mechanism,'示例　'+deep.example,'验证范围　'+deep.limitation,'AI 改进建议　'+deep.suggestion,...reviews.slice(3).map((q:any)=>q.concept+'　答对 '+q.correct+' / '+q.total+'　原文 '+q.page+'　'+q.quote)]:[]],
    ['公式与图表',refs],
    ['导师问答',chats.map((c:any)=>'问　'+c.question+'\n答　'+c.answer+(c.refs[0]&&!/没有提到|没有提及|未提及|未找到|没有找到|没有明确|无法确定|没有提供/.test(c.answer)?'\n原文 '+c.refs[0].page+'　'+c.refs[0].text:''))],
    ['我的 Idea',ideas.map((n:any)=>(n.title||'未命名')+'\n'+n.body)]
  ]
  const summary=route.feedback?.sentence||route.summary||'尚未填写'
  const feedback=route.feedback?.feedback||'尚未提交评价'
  const advice=weak.length?'优先回顾'+weak.join('、')+'，再到复习页重练。':after.some(a=>a==null)?'完成尚未测验的章节，再查看前后变化。':'按复习页的下次日期回顾知识点。'
  const rows=topics.map((t,i)=>[t,percent(before[i]),percent(after[i]),reviews[i]?.total?reviews[i].correct+' / '+reviews[i].total:'未测'])
  const explanation='摸底按每章首道题统计，巩固按阶段答题记录统计。未测不计分，三项齐全才绘制对应雷达图。'
  function markdown(){
    const text=['# '+paper.title+' · 学习成果报告',...metrics.map(m=>m.join('　')),'## 知识掌握','|知识点|摸底|巩固|复习答对数 / 作答数|\n|---|---|---|---|\n'+rows.map(r=>'|'+r.join('|')+'|').join('\n'),explanation,'## 一句话总结',summary,feedback,advice,...sections.flatMap(([title,lines])=>['## '+title,...(lines.length?lines:['暂无内容'])])].join('\n\n')
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text.replace(/</g,'&lt;').replace(/!\[/g,'!&#91;')],{type:'text/markdown;charset=utf-8'}));a.download='知研-'+paper.id+'-学习报告.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
  return <section className="stack report">
    <div className="bar screenOnly">{close}<div className="row">
      <button className="primary" onClick={()=>window.print()}><Printer/>打印 / 存为 PDF</button>
      <button className="outlineBtn" onClick={markdown}><Download/>导出 Markdown</button>
    </div></div>
    <h2>学习成果报告</h2><h3>{paper.title}</h3>
    <div className="metrics">{metrics.map(([t,v])=><div key={t}><p>{t}</p><b>{v}</b></div>)}</div>
    <section className="studyBox">
      <h3>知识掌握</h3>
      <div className="reportGrid">
        <div><Radar before={before} after={after}/><p>● 摸底　<span className="text-blue-600">● 阶段巩固</span></p></div>
        <table><thead><tr>{['知识点','摸底','巩固','复习答对 / 总数'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(row=><tr key={row[0]}>{row.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table>
      </div>
      <p>{explanation}</p>
    </section>
    <section className="studyBox"><h3>一句话总结</h3><div>{summary}</div><p>AI 反馈　{feedback}</p><div className="feedback">{advice}</div></section>
    <h3>科研学习笔记</h3>
    <div className="tabs screenOnly">{sections.map(([t],i)=><button key={t} className={i===section?'active':''} onClick={()=>tab(i)}>{t}</button>)}</div>
    {sections.map(([name,lines],i)=><section key={name} className={section===i?'entry':'entry printOnly'}>
      <b>{name}</b>{i===2&&<p>从正文匹配的公式与图表线索，排版请核对原文。</p>}
      {(lines.length?lines:['暂无内容']).map((line,n)=><div className="my-3 whitespace-pre-wrap" key={n}>{line}</div>)}
    </section>)}
  </section>
}
