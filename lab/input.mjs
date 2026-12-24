export function controls({canvas,reset,push,unfold,cancel}){
  const down=new Set(), held=new Map(), pressed=new Set()
  const stick=document.querySelector('#stick'),hint=document.querySelector('#hint')
  let pointer=null,x=0,z=0
  const allowed=['KeyW','KeyS','KeyA','KeyD','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','KeyE','ShiftRight','ShiftLeft','Space','Enter','KeyF','KeyR']
  const keys=(...names)=>names.some(k=>down.has(k) || pressed.has(k))
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||!allowed.includes(e.code)||document.querySelector('dialog').open) return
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
  for(const name of ['jump','push','grab']){
    const el=document.querySelector('#'+name)
    capture(el,e=>{
      if(held.has(name)) return false
      held.set(name,e.pointerId)
      el.classList.add('active')
      if(name==='push') push()
      else pressed.add(name)
    },null,e=>{
      if(held.get(name)!==e.pointerId) return
      el.classList.remove('active')
      held.delete(name)
      if(e.type!=='pointerup') {
        pressed.delete(name)
        if(name==='grab') cancel(0)
      }
    })
  }
  function clear(){
    cancel(0);cancel(1)
    down.clear();held.clear();pressed.clear()
    pointer=null;x=z=0;stick.hidden=true
    for(const el of document.querySelectorAll('#actions button')) el.classList.remove('active')
  }
  let heading=0
  function align(a){heading=Math.atan2(a.fx,a.fz)}
  function apply(sim,chase){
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
    sim.input(0,p1)
    sim.input(1,p2)
    pressed.clear()
  }
  window.addEventListener('blur',clear)
  document.addEventListener('visibilitychange',clear)
  return {clear,apply,align,get heading(){return heading}}
}
