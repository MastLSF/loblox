import {armControls} from './arena.mjs'
import {bindRelativeDrag} from '../input/relative.mjs'

// A two-zone test surface. Routing, display and reset belong only to the lab.
export function relativePad(){
  const pad=document.querySelector('#pad'),area=document.querySelector('#padArea')
  const points=[...area.children].map(section=>({
    section,marker:section.querySelector('b'),finger:section.querySelector('i'),
    readout:section.querySelector('output'),x:0,y:0
  }))
  function place(node,x,y){
    node.style.left=x+'px'
    node.style.top=y+'px'
  }
  function draw(p,phase,e){
    const active=phase==='start'||phase==='move'
    p.finger.hidden=!active
    if(active){
      const rect=p.section.getBoundingClientRect()
      place(p.finger,e.clientX-rect.left,e.clientY-rect.top)
    }
    place(p.marker,p.x,p.y)
    p.readout.textContent=p.marker.textContent+'  Δ '+Math.round(p.x-p.homeX)+', '+Math.round(p.y-p.homeY)+' px'
  }
  const drag=bindRelativeDrag(area,e=>{
    const rect=area.getBoundingClientRect()
    return points[+(e.clientX>=rect.left+rect.width/2)]
  },draw)
  function reset(){
    drag.clear()
    for(const p of points){
      p.x=p.homeX=p.section.clientWidth/2
      p.y=p.homeY=p.section.clientHeight/2
      draw(p)
    }
  }
  pad.addEventListener('close',drag.clear)
  window.addEventListener('resize',()=>{if(pad.open) reset()})
  document.querySelector('#padExit').onclick=()=>pad.close()
  document.querySelector('#padReset').onclick=reset
  return ()=>{
    pad.showModal()
    reset()
  }
}

export function controls({canvas,reset,push,unfold,cancel}){
  const down=new Set(), held=new Map(), pressed=new Set()
  const stick=document.querySelector('#stick'),hint=document.querySelector('#hint')
  let pointer=null,x=0,z=0
  const origin={},drag={}
  const allowed=['KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','KeyE','ShiftRight','ShiftLeft','Space','Enter','KeyF','KeyR']
  const keys=(...names)=>names.some(k=>down.has(k) || pressed.has(k))
  allowed.push('KeyQ','Slash')
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||!allowed.includes(e.code)||document.querySelector('dialog[open]')) return
    if(e.target.type==='range' && e.code.startsWith('Arrow')) return
    e.preventDefault()
    if(e.repeat) return
    if(e.code==='KeyR') return reset()
    if(e.code==='KeyF') return push()
    down.add(e.code);pressed.add(e.code)
  })
  window.addEventListener('keyup',e=>down.delete(e.code))
  function capture(element,start,move,stop){
    element.addEventListener('pointerdown',e=>{
      if(e.button!==0 || start(e)===false) return
      e.preventDefault()
      element.setPointerCapture(e.pointerId)
    })
    if(move) element.addEventListener('pointermove',move)
    for(const name of ['pointerup','pointercancel','lostpointercapture']) element.addEventListener(name,stop)
  }
  capture(canvas,e=>{
    if(pointer) return false
    document.activeElement?.blur()
    unfold(false)
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY}
    hint.hidden=true;stick.hidden=false
    stick.style.left=pointer.x+'px';stick.style.top=pointer.y+'px'
    stick.firstElementChild.style.transform='none'
  },e=>{
    if(e.pointerId!==pointer?.id) return
    const dx=e.clientX-pointer.x,dz=e.clientY-pointer.y
    const distance=Math.hypot(dx,dz)
    x=distance<4?0:dx/Math.max(46,distance)
    z=distance<4?0:dz/Math.max(46,distance)
    stick.firstElementChild.style.transform='translate('+x*46+'px,'+z*46+'px)'
  },e=>{
    if(e.pointerId!==pointer?.id) return
    pointer=null;stick.hidden=true;x=z=0
  })
  for(const name of ['jump','push','grab','aux']){
    const el=document.querySelector('#'+name)
    capture(el,e=>{
      if(held.has(name)) return false
      held.set(name,e.pointerId)
      if(name==='grab'||name==='aux') origin[name]={x:e.clientX,y:e.clientY}
      el.classList.add('active')
      if(name==='push') push()
      else pressed.add(name)
    },e=>{
      const aim=origin[name]
      if(held.get(name)!==e.pointerId||!aim) return
      const x=e.clientX-aim.x,y=e.clientY-aim.y,d=Math.hypot(x,y)
      if(d>5 || drag[name]) drag[name]={x:x/Math.max(58,d),y:y/Math.max(58,d)}
    },e=>{
      if(held.get(name)!==e.pointerId) return
      origin[name]=drag[name]=null
      el.classList.remove('active')
      held.delete(name)
      if(e.type!=='pointerup') {
        pressed.delete(name)
        if(name==='grab'||name==='aux') cancel(0)
      }
    })
  }
  function clear(){
    cancel(0);cancel(1)
    down.clear();held.clear();pressed.clear()
    origin.grab=origin.aux=drag.grab=drag.aux=null
    pointer=null;x=z=0;stick.hidden=true
    for(const el of document.querySelectorAll('#actions button')) el.classList.remove('active')
  }
  let heading=0
  function align(a){heading=Math.atan2(a.fx,a.fz)}
  function apply(sim,chase,arms){
    const a=sim.bodies[0]
    const p1={x:x+keys('KeyD')-keys('KeyA'),z:z+keys('KeyS')-keys('KeyW'),
      jump:held.has('jump')||keys('Space','jump'),hold:held.has('grab')||keys('KeyE','grab')}
    const p2={x:+keys('ArrowRight')-keys('ArrowLeft'),z:+keys('ArrowDown')-keys('ArrowUp'),
      jump:keys('Enter'),hold:keys('ShiftRight','ShiftLeft')}
    if(chase){
      const pulling=sim.bodies[a.grip]?.kind==='person'
      if(pulling || a.down>0) align(a)
      else heading-=Math.max(-1,Math.min(1,p1.x))*.105
      const fx=Math.sin(heading),fz=Math.cos(heading)
      // While grappling, face the other player. Lateral input circles the target.
      const strafe=pulling?p1.x:0
      p1.x=-p1.z*fx-strafe*fz
      p1.z=-p1.z*fz+strafe*fx
      p1.faceX=fx;p1.faceZ=fz
      const right=p2.x
      p2.x=-p2.z*fx-right*fz
      p2.z=-p2.z*fz+right*fx
    }
    if(arms){
      p2.left=keys('Slash')
      armControls(sim,arms,p1,p2,held.has('aux')||keys('KeyQ','aux'),drag.grab,drag.aux)
    }
    sim.input(0,p1)
    sim.input(1,p2)
    pressed.clear()
  }
  window.addEventListener('blur',clear)
  document.addEventListener('visibilitychange',clear)
  return {clear,apply,align,get heading(){return heading}}
}
