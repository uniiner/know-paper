import Report from './Report'
import React,{useState,useEffect} from 'react'
import {ChevronLeft,ChevronRight,Languages,BookOpen,Upload,ArrowLeft,ExternalLink,X} from 'lucide-react'

import {parts} from './Ideas'
import {api} from './Mentor'
import {Star,Folder} from 'lucide-react'
import Mentor from "./Mentor"
import Study from './Study'
import Reader,{locate,Position,readingLinks} from './Reader'

export type Paper={seconds:number,folder:string,tags:string,favorite:number,id:number,title:string,source:string,kind:string,units:number,overview:string,course:string}

export function statusOf(owner:number,id:number){
  const k='zhiyan:'+owner+':paper:'+id
  const route=JSON.parse(localStorage.getItem(k+':route')||'{}')
  const n=JSON.parse(localStorage.getItem(k)||'[]').length
  const done=route.feedback?.hits?.length===3&&!route.deferred?.length
  const passed=route.passed?.length||0
  return {label:done?'待复习':n?'学习中':'待学习',note:done?'已完成总结':n<3?'基础摸底 · '+n+'/3':'已巩固 '+passed+'/3 章',percent:done?100:Math.round((n+passed)*100/7)}
}

export function Cover({paper}:{paper:Paper}){
  const colors=['#0947ac','#067476','#6142b8','#a3512a','#215478']
  return <span className="cover art" style={{backgroundColor:colors[(paper.id-1)%5]}}>
    <svg viewBox="0 0 100 144" aria-hidden="true">
      {Array.from({length:25},(_,i)=><path key={i} fill="none" stroke="#ffffff88" strokeWidth=".6" d={'M-10 '+(68+2*i)+' Q32 '+(5+i*5)+' 60 '+(84-2*i)+' T118 '+(23+i*3)}/>)}
    </svg><b>{paper.kind}</b>
  </span>
}

function PaperBody({id,count,storage}:{id:number,count:number,storage:string}){
  const [page,setPage]=useState(()=>Math.min(count,Number(localStorage.getItem(storage))||1))
  const [open,toggle]=useState(false)
  const [translations,save]=useState<Record<number,string>>({})
  const [pending,wait]=useState<number>()
  const [failed,error]=useState<{page:number,message:string}>()
  const url='/api/papers/'+id+'/pages/'+page
  const translated=translations[page]
  const [credits,abstract]=translated?.includes('@')?translated.split('\n\n摘要\n\n'):[]
  function turn(n:number){
    toggle(false)
    setPage(n)
    localStorage.setItem(storage,String(n))
  }
  async function translate(){
    toggle(!open)
    if(open)return
    await retryTranslation()
  }

  async function retryTranslation(){
    if(translations[page]||pending)return
    wait(page);error(undefined)
    try{
      const {text}=await api(url+'/translate',{})
      save(prev=>({...prev,[page]:text}))
    }catch(e){error({page,message:(e as Error).message})}
    finally{wait(undefined)}
  }
  return <section className="paperBody">
    <div className="bar">
      <h2>论文正文</h2>
      <div className="row">
        <button aria-label="上一页" disabled={page===1} onClick={()=>turn(page-1)}><ChevronLeft/></button>
        <select aria-label="正文页码" value={page} onChange={e=>turn(+e.target.value)}>
          {Array.from({length:count},(_,i)=><option key={i} value={i+1}>{i+1} / {count}</option>)}
        </select>
        <button aria-label="下一页" disabled={page===count} onClick={()=>turn(page+1)}><ChevronRight/></button>
      </div>
      <a className="outlineBtn" href={'/api/papers/'+id+'?original=true#page='+page} target="_blank" rel="noopener">打开本页 PDF</a>
      <button className="outlineBtn" aria-expanded={open} disabled={!!pending&&pending!==page} onClick={translate}>
        <Languages/>{open?'收起翻译':pending&&pending!==page?'第 '+pending+' 页翻译中':'中文翻译'}
      </button>
    </div>
    <div className={open?'sheets bilingual':'sheets'}>
      <img key={page} loading="lazy" src={url} alt={'PDF 原版第 '+page+' 页'}/>
      {open&&<section key={'zh'+page} aria-live="polite">
        <b>中文翻译 · 第 {page} 页</b>
        <p>本地 AI 翻译，公式、图表和数字请核对原文。</p>
        {abstract&&<details><summary className="link cursor-pointer">标题与署名原文</summary><div>{credits}</div></details>}
        <div>
          {abstract?'摘要\n'+abstract:translated||(
            failed?.page===page?
            <>
              <p>{failed.message}</p>
              <button
                className="outlineBtn"
                onClick={retryTranslation}
                disabled={!!pending}>
                重新翻译
              </button>
            </>
            :'正在翻译本页，请稍候…'
          )}
        </div>
      </section>}
    </div>
  </section>
}

export default function Library({owner,initial,target,onActive,onIdea}:{onIdea:(id:number,quote:string)=>void,owner:number,initial:boolean,target:number,onActive:(id:number)=>void}){
  const [items,list]=useState<Paper[]>([])
  const [modal,show]=useState(initial)
  const [online,mode]=useState(false)
  const [error,warn]=useState('')
  const [busy,wait]=useState(false)
  const [query,search]=useState('')
  const [report,showReport]=useState(false)
  const [selected,select]=useState<Paper>()
  const [pages,read]=useState<string[]>([])
  const [pos,position]=useState<Position>({page:1,index:0})
  const [panel,panelTo]=useState<'mentor'|'reader'|'closed'>('closed')
  const [chapter,setTopic]=useState(-1)
  const reading=panel==='reader'
  function closeReader(){panelTo(matchMedia('(min-width:1100px)').matches?'mentor':'closed')}
  const storage='zhiyan:'+owner+':paper:'+selected?.id
  function move(p:Position){
    position(p);panelTo('reader')
    localStorage.setItem(storage+':position',JSON.stringify(p))
  }
  async function load(){
    const r=await fetch('/api/papers')
    if(!r.ok)throw Error('论文集加载失败，请刷新重试')
    list(await r.json())
  }
  useEffect(()=>{load().catch(e=>warn(e.message))},[])
  useEffect(()=>{
    if(selected||!items.some(p=>[p.overview,p.course].some(s=>['running','queued'].includes(s))))return
    const t=setTimeout(()=>load().catch(e=>warn(e.message)),3000)
    return ()=>clearTimeout(t)
  },[items,selected])
  useEffect(()=>{if(target)loadTarget();else select(undefined)
    async function loadTarget(){
      const r=await fetch('/api/papers')
      const item=(await r.json()).find((p:Paper)=>p.id===target)
      if(item)open(item)
    }
  },[target])
  useEffect(()=>{onActive(selected?.id||0);return ()=>onActive(0)},[selected?.id])
  async function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const file=data.get('paper') as File
    const params=new URLSearchParams({owner:String(owner)})
    if(online)params.set('link',String(data.get('link')).trim())
    else{
      if(file.size>32*1024*1024)return warn('文件不能超过 32 MB')
      params.set('filename',file.name)
    }
    wait(true);warn('')
    try{
      const r=await fetch('/api/papers?'+params,{method:'POST',body:online?null:file})
      if(!r.ok)throw Error((await r.json()).detail)
      await load();search('');filterState('全部');favorite(false);folder('');tag('');select(undefined);show(false)
    }catch(e){warn((e as Error).message)}finally{wait(false)}
  }
  async function open(item:Paper){
    try{
      const r=await fetch('/api/papers/'+item.id)
      if(!r.ok)throw Error('无法读取论文，请刷新页面')
      read(await r.json());select(item);warn('')
      const k='zhiyan:'+owner+':paper:'+item.id
      position(JSON.parse(localStorage.getItem(k+':position')||'null')||{page:1,index:0})
      setTopic(-1);closeReader()
    }catch(e){warn((e as Error).message)}
  }
  const [state,filterState]=useState('全部')
  const [group,folder]=useState(''),[topic,tag]=useState(''),[fav,favorite]=useState(false)
  const [editing,edit]=useState<Paper>()
  async function label(p:Paper){
    try{
      await api('/api/papers/'+p.id+'/labels',{folder:p.folder,tags:p.tags,favorite:!!p.favorite})
      await load();edit(undefined);warn('')
    }catch(e){warn((e as Error).message)}
  }
  const groups=[...new Set(items.map(p=>p.folder).filter(Boolean))]
  const tags=[...new Set(items.flatMap(p=>parts(p.tags)))]
  const visible=items.filter(p=>state==="全部"||statusOf(owner,p.id).label===state).filter(p=>(!group||p.folder===group)&&(!topic||parts(p.tags).includes(topic))&&(!fav||p.favorite)).filter(p=>(p.title+' '+p.source).toLowerCase().includes(query.trim().toLowerCase()))
  if(selected&&report)return <Report owner={owner} paper={selected} pages={pages} back={()=>showReport(false)}/>
  if(selected)return <section className="py-6">
    <div className="bar paperTools">
      <button onClick={()=>{select(undefined);load().catch(e=>warn(e.message))}}><ArrowLeft/>返回论文集</button>
      <button onClick={()=>showReport(true)}>学习成果报告</button>
      <button onMouseDown={e=>e.preventDefault()} onClick={()=>onIdea(selected.id,window.getSelection()?.toString().slice(0,2400)||'')}>记录 Idea</button>
      <a className="flex gap-2"  href={'/api/papers/'+selected.id+'?original=true'} target="_blank" rel="noopener">{selected.kind==='DOCX'?'下载原文':'查看原文'}<ExternalLink size={18}/></a>
    </div>
    <h2 className="break-all">{selected.title}</h2><p className="mt-2 break-all">{selected.kind} · {selected.source}</p>
    <div className={panel==='closed'?'workspace8':'workspace8 split8'} onClick={e=>{
      const a=(e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#page"]')
      if(!a)return
      e.preventDefault()
      const n=Number(a.hash.slice(5))
      if(pages[n-1]!=null)move(locate(pages,n,a.dataset.start?pages[n-1].slice(+a.dataset.start,+a.dataset.start+36):a.dataset.quote||a.nextSibling?.textContent||''))
    }}>
    <div className="min-w-0">
    <Study setTopic={setTopic} mentoring={panel==='mentor'} mentor={()=>panelTo(panel==='mentor'?'closed':'mentor')} shortcuts={readingLinks(pages).map(l=><button className="link" key={l.name} onClick={()=>move({...locate(pages,l.page,l.start),mode:l.mode})}>{l.name} · 第 {l.page} 页</button>)} reading={reading} compare={()=>reading?closeReader():move(pos)} kind={/attention|注意力|transformer/i.test(selected.title+pages[0])?'attention':/卷积|\bcnn\b|convolution/i.test(selected.title+pages[0])?'cnn':''} key={selected.id} id={selected.id} owner={owner}/>
    </div>
    <Mentor key={'mentor'+selected.id} id={selected.id} topic={chapter} open={panel==='mentor'} close={()=>panelTo('closed')}/>
    <div className={reading?"contents":"hidden"}><Reader key={selected.id} storage={storage} id={selected.id} pages={pages} pdf={selected.kind!=='DOCX'} pos={pos} move={move} close={closeReader}/></div>
    </div>
    {selected.kind!=='DOCX'?<PaperBody key={selected.id} id={selected.id} count={pages.length} storage={storage+':pdfPage'}/>:<>
    <h2 className="mt-8">论文正文</h2>
    {pages.map((text,i)=><section id={"page"+(i+1)} className="mt-6 border-t border-slate-200 pt-5" key={i}>
      <small>正文</small>
      <div className="readText">{text||'本页未提取到文字，请查看原文。'}</div>
    </section>)}
    </>}
  </section>
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 my-6">
      <div className="filters">{['全部','待学习','学习中','待复习'].map(t=><button key={t} className={t===state?'chosen':''} onClick={()=>filterState(t)}>{t} {items.filter(i=>t==='全部'||statusOf(owner,i.id).label===t).length}</button>)}</div>
      <input className="max-w-xs" type="search" placeholder="搜索标题、文件名或 arXiv 编号" value={query} onChange={e=>search(e.target.value)}/>
      <button className="primary" onClick={()=>{warn('');show(true)}}><Upload/>上传论文</button>
    </div>
    <div className="row mb-5">
      <select aria-label="筛选文件夹" value={group} onChange={e=>folder(e.target.value)}><option value="">全部文件夹</option>{groups.map(g=><option key={g}>{g}</option>)}</select>
      <select aria-label="筛选标签" value={topic} onChange={e=>tag(e.target.value)}><option value="">全部标签</option>{tags.map(t=><option key={t}>{t}</option>)}</select>
      <button className={fav?'primary':'outlineBtn'} onClick={()=>favorite(!fav)}><Star size={16}/>仅收藏</button>
      {(group||topic||fav||query)&&<button className="link" onClick={()=>{folder('');tag('');favorite(false);search('')}}>清空筛选</button>}
    </div>
    {editing&&<div className="overlay"><form onSubmit={e=>{e.preventDefault();label(editing)}}>
      <h2>整理论文</h2><p>{editing.title}</p>
      <input placeholder="文件夹名称" list="folders" value={editing.folder} maxLength={80} onChange={e=>edit({...editing,folder:e.target.value})}/>
      <datalist id="folders">{groups.map(t=><option key={t}>{t}</option>)}</datalist>
      <input placeholder="多个标签用逗号分隔" maxLength={300} value={editing.tags} onChange={e=>edit({...editing,tags:e.target.value})}/>
      {error&&<p role="alert">{error}</p>}
      <button className="primary">保存分类</button><button type="button" onClick={()=>edit(undefined)}>取消</button>
    </form></div>}
    {!modal&&error&&<p role="alert">{error}</p>}
    {!visible.length&&<section className="py-20 text-center border border-dashed border-blue-200 rounded-2xl bg-blue-50/40 mb-5">
      <BookOpen size={42} className="mx-auto mb-5 text-blue-600"/>
      <h3 className="text-xl font-semibold mb-3">{items.length?'没有匹配的论文':'从第一篇论文开始'}</h3>
      <p>{items.length?'换个关键词试试':'上传 PDF、Word 文档，或粘贴 arXiv 链接。'}</p>
    </section>}
    <div className="grid lg:grid-cols-2 gap-4 mb-6">
      {visible.map(p=><section key={p.id} className="book"><button className="paper" onClick={()=>open(p)}>
        <Cover paper={p}/>
        <div className="min-w-0 flex-1"><small>{statusOf(owner,p.id).label}</small> <span className="text-xs text-slate-500">{({queued:'排队中',running:'生成中',failed:'可重试',ready:p.course?'微课已就绪':'导读已就绪'})[p.course||p.overview]||''}</span>
        <h3 className="text-lg font-semibold my-2 line-clamp-2 break-words">{p.title}</h3>
        <p className="truncate">{p.kind!=='DOCX'&&p.units+' 页 · '}{p.source}</p>
        <div className="text-blue-600 text-sm mt-3">{statusOf(owner,p.id).note} →</div></div>
      </button>
      <div className="bar"><button className="link" onClick={()=>edit(p)}><Folder size={16}/>{p.folder||'分类与标签'}</button>
        <div className="row">{parts(p.tags).map((t,i)=><small key={i}>{t}</small>)}</div>
        <button aria-label={p.favorite?'取消收藏':'收藏论文'} onClick={()=>label({...p,favorite:p.favorite?0:1})}>
        <Star size={20} fill={p.favorite?'#ffbb35':'none'} color={p.favorite?'#e69e12':'#64748b'}/></button>
      </div></section>)}
    </div>
    {modal&&<div className="overlay"><form onSubmit={submit}>
      <button type="button" disabled={busy} className="absolute right-5 top-5" aria-label="关闭" onClick={()=>{show(false);warn('')}}><X/></button>
      <h2>导入论文</h2>
      <div className="flex gap-5 text-sm">{['本地文件','arXiv 链接'].map((name,i)=><button disabled={busy} key={i} type="button" className={online===!!i?'text-blue-600 border-b-2 pb-1':'pb-1'} onClick={()=>{mode(!!i);warn('')}}>{name}</button>)}</div>
      {online?<input key="url" name="link" required type="url" placeholder="https://arxiv.org/abs/1706.03762"/>:<input key="file" name="paper" type="file" accept=".pdf,.docx" required/>}
      <p>{online?'支持 arXiv 摘要页和 PDF 链接，下载后保存在当前空间。':'PDF 或 DOCX，单篇不超过 32 MB。扫描件请先做 OCR。'}</p>
      {!owner&&<p>你正在使用本机共享空间，私人论文请先登录。</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy?'正在导入并提取正文…':'导入论文集'}</button>
    </form></div>}
  </>
}
