import {Simulation,hz} from '../core/simulation.mjs'
import {labs,trialScene,trialStep,trials} from './arena.mjs'
import {stage} from './stage.mjs'
import {controls} from './input.mjs'
import {sound} from './audio.mjs'
const $=s=>document.querySelector(s)
function init(){
  const module=new WebAssembly.Module(Uint8Array.from(atob(__PHYSICS__),c=>c.charCodeAt(0)))
  const sim=new Simulation(module)
  const scene=stage($('canvas')),audio=sound()
  let previousTerrain=[],surfaces=[]
  let lab=0,trial=null,frame=0,finish=-1,previous=[],actors=[],view=0,acc=0,toast,flair=.68
  const views=['pair','chase','follow','wide'],names=['双人','背后','跟随','全景']
  function unfold(open) {
    $('#settings').hidden=!open
    $('#fine').setAttribute('aria-expanded',String(open))
  }
  function say(message){
    clearTimeout(toast)
    $('#toast').hidden=false
    $('#toast').textContent=message
    toast=setTimeout(()=>$('#toast').hidden=true,1300)
  }
  function push(){
    if(trial) return
    const a=sim.bodies[0]
    sim.push(0,a.x>0?-6.35:6.35,.8,0)
  }
  const input=controls({canvas:$('canvas'),reset:()=>start(),push,unfold,cancel:id=>sim.cancel(id)})
  function start(test=null){
    trial=test
    frame=0;finish=-1;acc=0
    sim.setup(test?trialScene(test):labs[lab])
    sim.mark=undefined
    previousTerrain=sim.terrain.map(t=>({...t}))
    surfaces=sim.terrain.map(t=>({...t}))
    scene.reset({terrain:surfaces,bodies:sim.bodies,links:sim.links})
    $('#lab').disabled=!!test
    $('#lab').textContent=labs[lab].title+' ▾'
    $('#scenes').hidden=true
    input.align(sim.bodies[0])
    input.clear()
    previous=sim.bodies.map(b=>({...b}))
    actors=sim.bodies.map(b=>({...b}))
    $('#toast').hidden=true
    $('#result').hidden=!test
    $('#actions').hidden=$('#keys').hidden=$('#hint').hidden=!!test
    $('#view').disabled=!!test
    $('#view span').textContent=test?'测试':names[view]
    if(test) $('#result span').textContent=trials[test].name+'测量中…'
    unfold(false)
  }
  function tune(source){
    const loss=$('#loss'),slide=$('#inertia'),balance=$('#instability')
    if(source===loss) slide.value=balance.value=loss.value
    loss.value=Math.round((+slide.value + +balance.value)/2)
    for(const el of document.querySelectorAll('input')){
      const out=el.nextElementSibling
      out.value=el===loss&&slide.value!==balance.value?'分调':el.value
      el.style.setProperty('--pct',el.value+'%')
    }
    sim.tune({inertia:slide.value/100,instability:balance.value/100})
    flair=$('#flair').value/100
    if(trial) {
      const wasOpen=!$('#settings').hidden
      start(trial);unfold(wasOpen)
    }
  }
  for(const el of document.querySelectorAll('input')){
    el.oninput=()=>tune(el)
    el.onpointerup=()=>el.blur()
  }
  for(const el of document.querySelectorAll('[data-test]')) el.onclick=()=>start(el.dataset.test)
  const choices=$('#scenes')
  $('#lab').onclick=()=>{unfold(false);choices.hidden=!choices.hidden}
  for(const [i,fixture] of labs.entries()){
    const btn=document.createElement('button')
    btn.textContent=fixture.title
    btn.dataset.lab=i
    btn.onclick=()=>{lab=i;start();say(fixture.hint)}
    choices.append(btn)
  }
  window.addEventListener('pointerdown',e=>{
    if(!choices.contains(e.target) && e.target!==$('#lab')) choices.hidden=true
  })
  $('#reset').onclick=$('#exit').onclick=()=>start()
  $('#again').onclick=()=>start(trial)
  $('#fine').onclick=()=>unfold($('#settings').hidden)
  $('#close').onclick=()=>unfold(false)
  $('#help').onclick=()=>{input.clear();unfold(false);$('#manual').showModal()}
  $('#done').onclick=()=>$('#manual').close()
  $('#sound').onclick=()=>{
    const active=audio.toggle()
    $('#sound').setAttribute('aria-pressed',String(active))
    $('#speaker').setAttribute('d',active?'M16 8q4 4 0 8m3-11q7 7 0 14':'M16 9l6 6m0-6-6 6')
  }
  $('#view').onclick=()=>{
    view=(view+1)%views.length
    input.align(sim.bodies[0])
    $('#view span').textContent=names[view]
    say(['双人镜头','背后视角 · 前后移动，左右转向','跟随 1P','场地全景'][view])
  }
  window.addEventListener('keydown',e=>{
    if(e.code==='KeyV'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!trial&&!$('#manual').open) choices.children[(lab+1)%labs.length].click()
    if(e.code==='KeyC'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!$('#manual').open) $('#view').click()
  })
  window.addEventListener('resize',()=>{input.clear();scene.resize()})
  function step(){
    for(const t of sim.terrain) Object.assign(previousTerrain[t.id],t)
    for(const b of sim.bodies) Object.assign(previous[b.id],b)
    if(!trial) {
      input.apply(sim,views[view]==='chase')
      sim.tick()
    } else if(finish<0){
      const metric=trialStep(sim,trial,frame)
      if(metric!==undefined){
        finish=frame
        const {label,unit}=trials[trial]
        const outcome=trial==='carry'?(sim.impact.dropped?'倒地脱手 · ':'保住球 · '):''
        $('#result span').textContent=outcome+label+'  '+metric.toFixed(2)+' '+unit
      }
    } else if (frame-finish<28) {
      sim.input(0,{hold:trial==='carry' && sim.bodies[0].grip>=0})
      sim.tick()
    }
    if(!trial || finish<0 || frame-finish<28) {
      for(const b of sim.bodies) audio.contact(b,previous[b.id])
    }
    const a=sim.bodies[0]
    if(!trial && a.grip!==previous[0].grip && a.grip>=0) say('跑动或转身时松手，顺势甩出')
    if(!trial && a.grip<0 && previous[0].grip>=0) $('#toast').hidden=true
    const caption=a.grip>=0?(Math.hypot(a.vx,a.vz)>1.4||a.vy>1?'甩出':a.grip===1?'推开':'抛出'):a.hold?'抓取中':'按住抓'
    if($('#grab span').textContent!==caption) $('#grab span').textContent=caption
    frame++
  }
  let last=0
  function loop(now){
    const dt=last?Math.min(.1,(now-last)/1000):0
    last=now
    if(!document.hidden && !$('#manual').open){
      acc+=dt*hz
      // Avoid losing a tick at an exact 30 Hz boundary after a long RAF timeline.
      while(acc>=1-1e-9){step();acc=Math.max(0,acc-1)}
      for(const t of surfaces){
        const b=sim.terrain[t.id],p=previousTerrain[t.id]
        for(const key of ['x','z','top','slopeX','slopeZ','angle']) t[key]=p[key]+(b[key]-p[key])*acc
      }
      for(const actor of actors){
        const b=sim.bodies[actor.id],p=previous[b.id]
        Object.assign(actor,b)
        for(const key of ['x','y','z','vx','vy','vz','fx','fz','tx','tz','height','stumble','slopeX','slopeZ']){
          actor[key]=p[key]+(b[key]-p[key])*acc
        }
      }
      scene.render(actors,dt,flair,trial?'follow':views[view],audio.step,trial?sim.mark:undefined,input.heading)
    }
    requestAnimationFrame(loop)
  }
  tune()
  start()
  loop(performance.now())
  $('canvas').dataset.ready='true'
}
try{init()}catch(e){
  $('#fatal').textContent='无法启动试验场。请使用支持 WebGL 和 WebAssembly 的现代浏览器。'+e.message
  $('#fatal').hidden=false
  console.error(e)
}
