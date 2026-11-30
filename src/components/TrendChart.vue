<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { brl, monthDate, monthLabel, shortMonth } from '../utils/finance.js'
const props=defineProps({monthly:{type:Array,required:true}})
const chart=ref(null)
const label=computed(()=>props.monthly.map(row=>{
  const computedBalance=row.has?`receitas ${brl(row.income)}, despesas ${brl(row.expense)}, saldo calculado ${brl(row.result)}`:'sem lançamentos'
  const reportedBalance=row.reported==null?'':`, saldo informado ${brl(row.reported)}`
  return `${monthLabel(row.key)}, ${computedBalance}${reportedBalance}`
}).join('. '))
let observer
function draw(){
  const canvas=chart.value, monthly=props.monthly
  if(!canvas||!canvas.clientWidth)return
  const width=canvas.clientWidth,height=canvas.clientHeight,ratio=window.devicePixelRatio||1
  canvas.width=width*ratio
  canvas.height=height*ratio
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  ctx.scale(ratio,ratio)
  const vals=monthly.flatMap(row=>[row.income,row.expense,row.result,...(row.reported==null?[]:[row.reported])]);
  const min=Math.min(0,...vals), max=Math.max(100,...vals);
  const left=55, right=width-9, top=15, bottom=height-30, step=(right-left)/monthly.length;
  const y=value=>bottom-(value-min)/(max-min)*(bottom-top);
  const x=i=>left+step*(i+.5);
  ctx.font="11px system-ui";
  for(let i=0;i<=4;i++){
    const value=min+(max-min)*i/4, at=y(value);
    ctx.strokeStyle="#e6ece6";ctx.beginPath();ctx.moveTo(left,at);ctx.lineTo(right,at);ctx.stroke();
    ctx.fillStyle="#505f57";ctx.textAlign="right";
    ctx.fillText(new Intl.NumberFormat("pt-BR",{notation:"compact",maximumFractionDigits:1}).format(value/100),left-7,at+4);
  }
  monthly.forEach((row,i)=>{
    const at=x(i), w=Math.min(22,step*.25), zero=y(0);
    ctx.fillStyle="#505f57";ctx.textAlign="center";if(step>=35||i%2===0)ctx.fillText(shortMonth.format(monthDate(row.key)),at,height-9);
    if (!row.has) return;
    for(const [key,color,offset] of [["income","#17443a",-w-2],["expense","#a3d878",2]]){
      const yy=y(row[key]), barHeight=Math.abs(zero-yy)
      if (!barHeight) continue
      ctx.fillStyle=color
      if (typeof ctx.roundRect==='function') {
        ctx.beginPath()
        ctx.roundRect(at+offset,Math.min(zero,yy),w,barHeight,Math.min(4,barHeight/2))
        ctx.fill()
      } else ctx.fillRect(at+offset,Math.min(zero,yy),w,barHeight)
    }
  });
  function line(value,color,dash){
    ctx.lineWidth=2
    ctx.strokeStyle=color
    ctx.setLineDash(dash)
    ctx.beginPath()
    let started=false
    monthly.forEach((row,i)=>{
      const amount=value(row)
      if(amount==null){started=false;return}
      if(started)ctx.lineTo(x(i),y(amount))
      else ctx.moveTo(x(i),y(amount))
      started=true
    })
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle=color
    monthly.forEach((row,i)=>{
      const amount=value(row)
      if(amount==null)return
      ctx.beginPath()
      ctx.arc(x(i),y(amount),3,0,2*Math.PI)
      ctx.fill()
    })
  }
  line(row=>row.has?row.result:null,'#688b81',[])
  line(row=>row.reported,'#7150a0',[5,4])
}
onMounted(()=>{observer=new ResizeObserver(draw);observer.observe(chart.value);draw()})
onBeforeUnmount(()=>observer?.disconnect())
watch(()=>props.monthly,draw,{flush:'post'})
</script>
<template><canvas ref="chart" role="img" :aria-label="label"/></template>
