import React,{useEffect,useState} from 'react'
import {Pause,Play,RotateCcw,SkipBack,SkipForward} from 'lucide-react'

const words=['小猫','喝水','它','睡着']
const vectors=[[2,0],[0,1],[1,0],[-1,1]]
const pixels=[1,2,0,1, 2,3,1,0, 0,1,2,3, 1,0,2,1]
const kernels=[[1,0,0,-1],[.25,.25,.25,.25],[-1,1,-1,1]]

export function weights(i:number){
  const scores=vectors.map(([x,y])=>(x*vectors[i][0]+y*vectors[i][1])/Math.sqrt(2))
  const exps=scores.map(n=>Math.exp(n))
  return exps.map(n=>n/exps.reduce((a,b)=>a+b,0))
}
function Calculation({i,w}:{i:number,w:number[]}){
  const [x,y]=vectors[i]
  const dots=vectors.map(([a,b])=>x*a+y*b)
  const scores=dots.map(d=>d/Math.sqrt(2))
  const sum=scores.reduce((s,n)=>s+Math.exp(n),0)
  const result=[0,1].map(k=>w.reduce((s,n,j)=>s+n*vectors[j][k],0).toFixed(3))
  const best=dots.indexOf(Math.max(...dots))
  return <div className="lesson8">
    <b>算一遍「{words[i]}」的注意力</b>
    <p>① 点积衡量匹配程度。查询 [{x}, {y}] 与「{words[best]}」的键相乘，得到 {x} × ({vectors[best][0]}) + {y} × ({vectors[best][1]}) = {dots[best]}。四个得分为 [{dots.join('，')}]。</p>
    <p>② 键有两个维度。除以 √2 得到 [{scores.map(d=>d.toFixed(2)).join('，')}]。缩放可以缓解点积过大时 softmax 权重过于集中的问题。</p>
    <p>③ 对每个得分取指数，再除以总和。「{words[best]}」的权重约为 {Math.exp(scores[best]).toFixed(3)} ÷ {sum.toFixed(3)} ≈ {(100*w[best]).toFixed(1)}%。</p>
    <p>④ 本例让值向量与键向量相同。将四个值向量按权重相加，输出为 [{result.join('，')}]。真实模型可以分别学习查询、键和值的投影。</p>
    <details><summary>想一想：四个得分相等时会怎样？</summary>每项权重都是 25%，输出变成四个值向量的平均值。在这里是 [0.5, 0.5]。</details>
  </div>
}
function cells(i:number){
  const start=Math.floor(i/3)*4+i%3
  return [start,start+1,start+4,start+5]
}
export function convolution(i:number,k:number){
  return cells(i).reduce((sum,index,j)=>sum+pixels[index]*kernels[k][j],0)
}

export default function Visuals({kind}:{kind:string}){
  const [mode,switchTo]=useState(kind)
  const [i,go]=useState(0),[k,kernel]=useState(0)
  const [playing,play]=useState(false),[speed,rate]=useState(1)
  const att=mode==='attention',last=att?3:8
  const w=weights(i%4)
  useEffect(()=>{
    if(!playing)return
    if(i===last){play(false);return}
    const timer=setTimeout(()=>go(i+1),1800/speed)
    return ()=>clearTimeout(timer)
  },[playing,i,last,speed])
  function jump(n:number){play(false);go(n)}
  return <div className="lab">
    <div className="flex flex-wrap gap-3 items-center">
      <b>交互实验</b>
      {['attention','cnn'].map((v,n)=><button key={v} className={v===mode?'active':''} onClick={()=>{switchTo(v);jump(0)}}>{['自注意力','二维卷积'][n]}</button>)}
    </div>
    <p>教学示例 · 使用预设数值实时计算，与论文实验数据无关。</p>
    {att?<div>
      <svg className="w-full" viewBox="0 0 520 174" role="img" aria-label="当前查询词指向四个键的注意力权重">
        {w.map((a,j)=><path key={j} d={'M'+(65+130*i)+' 42 Q'+(65+65*(i+j))+' 92 '+(65+130*j)+' 124'} stroke="#1368ee" strokeOpacity={.2+.8*a} strokeWidth={1+12*a} strokeLinecap="round" fill="none"/>)}
        <rect x={12+130*i} y="6" width="106" height="36" rx="11" fill="#1465ef"/>
        <text x={65+130*i} y="29" fill="white" fontSize="15" textAnchor="middle">Q · {words[i]}</text>
        {w.map((a,j)=><g key={j} className="cursor-pointer" onClick={()=>jump(j)}>
          <rect x={9+130*j} y="117" width="112" height="49" rx="10" fill="#e4efff"/>
          <text x={65+130*j} y="137" fill="#164697" fontSize="15" textAnchor="middle">{words[j]}</text>
          <text x={65+130*j} y="156" fill="#125cd4" fontSize="15" textAnchor="middle">{(a*100).toFixed(1)}%</text>
        </g>)}
      </svg>
      <div className="flex flex-wrap gap-2 items-center">切换查询词 {words.map((t,j)=><button key={t} className={i===j?'active':''} onClick={()=>jump(j)}>{t}</button>)}</div>
      <p>按图中顺序，向量为 [2, 0]、[0, 1]、[1, 0]、[−1, 1]。线越粗，权重越大。</p>
      <Calculation i={i} w={w}/>
    </div>:<>
      <div className="flex flex-wrap gap-2">{['对角差分','均值','横向差分'].map((t,j)=><button className={j===k?'active':''} key={t} onClick={()=>{kernel(j);jump(0)}}>{t}</button>)}</div>
      <div className="flex items-center justify-around gap-3 flex-wrap">
        <div>输入 4 × 4<div className="matrix inputGrid">{pixels.map((v,j)=><span key={j}>{v}</span>)}
          <i style={{transform:'translate('+(i%3*50)+'%,'+(Math.floor(i/3)*50)+'%)'}}/></div></div>
        <div>卷积核<div className="matrix kernelGrid">{kernels[k].map((v,j)=><span key={j}>{v}</span>)}</div></div>
        <div>输出 3 × 3<div className="matrix outputGrid">{Array.from({length:9},(_,j)=><button key={j} aria-label={'输出格 '+(j+1)} className={i===j?'active':''} onClick={()=>jump(j)}>{j<=i?convolution(j,k):'·'}</button>)}</div></div>
      </div>
      <b className="text-blue-700">{cells(i).map((pos,j)=>pixels[pos]+' × '+(kernels[k][j]<0?'('+kernels[k][j]+')':kernels[k][j])).join(' + ')} = {convolution(i,k)}</b>
      <p>步长 1，无填充。按 CNN 常用的互相关计算，将窗口与卷积核逐项相乘再求和。点击任意输出格可定位窗口。输出边长为 (4 − 2) ÷ 1 + 1 = 3。{k===1?"均值核把四个像素各取四分之一，可以平滑局部波动。":"差分核计算两个位置的差。如果局部像素都相同，输出就是零。"}</p>
    </>}
    <div className="controls">
      <button aria-label="上一步演示" disabled={!i} onClick={()=>jump(i-1)}><SkipBack/></button>
      <button onClick={()=>{if(i===last)go(0);play(!playing)}}>{playing?<Pause/>:<Play/>}{playing?'暂停动画':'播放动画'}</button>
      <button aria-label="下一步演示" disabled={i===last} onClick={()=>jump(i+1)}><SkipForward/></button>
      <button aria-label="重播动画" onClick={()=>{go(0);play(true)}}><RotateCcw/></button>
      <select aria-label="动画速度" value={speed} onChange={e=>rate(Number(e.target.value))}>{[.5,1,2].map(n=><option value={n} key={n}>{n}×</option>)}</select>
      <span>{i+1} / {last+1}</span>
    </div>
  </div>
}

