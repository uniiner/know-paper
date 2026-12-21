const {buildSync}=require('esbuild')
const src=buildSync({entryPoints:['src/Visuals.tsx'],bundle:true,platform:'node',write:false}).outputFiles[0].text
const target={exports:{}}
new Function('module','exports','require',src)(target,target.exports,require)
const {weights,convolution}=target.exports
const assert=require('node:assert/strict')
for(let j=0;j<4;j++)assert(Math.abs(weights(j).reduce((a,b)=>a+b)-1)<1e-12)
const x=[[1,2,0,1],[2,3,1,0],[0,1,2,3],[1,0,2,1]]
for(let r=0;r<3;r++)for(let c=0;c<3;c++){
 const [a,b]=x[r].slice(c,c+2),[d,e]=x[r+1].slice(c,c+2)
 const expected=[a-e,(a+b+d+e)/4,b+e-a-d]
 for(let k=0;k<3;k++)assert.equal(convolution(r*3+c,k),expected[k])
}
console.log('4 weight sums and 27 convolution values OK')

