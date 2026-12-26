// Scene fixtures belong to this lab. The core knows nothing about players or rules.
export const arena = {
  halfX:8, halfZ:5,
  bodies:[
    {kind:'person',r:.36,x:-1.38,z:.7,yaw:1.04},
    {kind:'person',r:.36,x:1.38,z:.7,yaw:-1.04},
    {kind:'ball',r:.40,x:0,z:-.65},
    {kind:'pad',r:.57,x:-3.25,z:-2.15},
    {kind:'pad',r:.57,x:3.25,z:-2.15},
    {kind:'pad',r:.57,x:-5.75,z:2.55},
    {kind:'pad',r:.57,x:5.75,z:2.55}
  ]
}
export const trials = {
  brake:{name:'急停',label:'滑行距离',unit:'m'},
  reverse:{name:'折返',label:'反向到半速',unit:'s'},
  shove:{name:'侧推',label:'恢复站稳',unit:'s'},
  carry:{name:'抱球撞柱',label:'失衡',unit:'s'}
}
export function trialScene(test) {
  if(test==='carry') return {...arena,bodies:[
    {...arena.bodies[0],x:-2.25,z:0,yaw:Math.PI/2},
    {...arena.bodies[1],x:-7,z:4},
    {...arena.bodies[2],x:-1.25,z:0},
    {...arena.bodies[3],x:2.25,z:0}
  ]}
  return {...arena,bodies:[{kind:'person',x:test==='shove'?-1:-3.65,z:.7,r:.36,yaw:test==='shove'?0:Math.PI/2}]}
}
// 30 Hz. Record only the first crossing of a threshold.
export function trialStep(sim,test,frame) {
  const b=sim.bodies[0]
  if (test==='carry') {
    if(frame===0) sim.impact=null
    // Stop driving on contact. Do not retry the grip after a knockdown.
    sim.input(0,{x:sim.impact?0:1,hold:!sim.impact || b.grip>=0})
    sim.tick()
    if(!sim.impact && sim.bodies[2].hit>2 && b.hit>1.6){
      sim.impact={frame,dropped:b.grip<0}
    }
    if(sim.impact && !b.down && !b.stumble) return (frame-sim.impact.frame)/30
  } else if (test==='shove') {
    if (frame===9) sim.push(0,6.35,.8,0)
    sim.tick()
    if(frame>10 && Math.abs(b.vx)<.1 && Math.hypot(b.tx,b.tz)<.08 && Math.hypot(b.wx,b.wz)<.55 && !b.down && !b.stumble) return (frame-8)/30
  } else {
    sim.input(0,{x:frame<30?1:test==='brake'?0:-1})
    sim.tick()
    if (frame===29) sim.mark=b.x
    if (frame>=30 && test==='brake' && b.vx<.01) return b.x-sim.mark
    if (frame>=30 && test==='reverse' && b.vx<=-4.65/2) return (frame-29)/30
  }
}

// These examples use the public scene format. No per-scene forces are injected.
const person=(x,y,z=0)=>({kind:'person',x,y,z,r:.36,yaw:Math.PI*.5})
const crate=(x,y,z,mass)=>({kind:'box',x,y,z,r:.43,mass})
export const labs=[
  {...arena,title:'平地',hint:'推搡 · 抓投 · 失衡'},
  {halfX:8,halfZ:5,title:'坡道',hint:'蓝色冰坡会打滑 · 橙色粗面可站稳',
    bodies:[person(-2.6,2.1,1.32),person(-2.6,2.1,-1.32)],
    terrain:[1,-1].map(side=>({x:0,z:1.32*side,halfX:4.4,halfZ:1.21,top:1.32,
      slopeX:-.3,friction:side>0?.035:1,pace:side>0?1:.64}))},
  {halfX:8,halfZ:5,title:'机关',hint:'站上转盘和升降台 · 黄垫弹跳 · 绿带输送',
    bodies:[person(-1.32,1,0),person(2.6,1.1,0)],
    terrain:[
      {x:-2.3,z:0,top:1,halfX:1.96,halfZ:1.96,spin:1.35,disc:true,thickness:.24},
      {x:2.6,z:0,top:1.1,halfX:1.45,halfZ:1.12,travelY:.76,travelZ:1.38,period:4,thickness:.23},
      {x:0,z:3.26,top:.12,halfX:3.4,halfZ:.61,beltX:3.6},
      {x:4.3,z:3.26,top:.12,halfX:.88,halfZ:.71,launch:8.7},
      {x:-4.98,z:0,top:.14,halfX:.71,halfZ:.82,launch:8.4}
    ]},
  {halfX:8,halfZ:5,title:'承重',hint:'左右移动改变平衡 · 推箱子试试重量',
    bodies:[person(-1.7,1.1),person(1.7,1.1),crate(-1.4,0,2.35,.65),crate(-1.4,.86,2.35,.65),crate(1.4,0,2.35,2.4)],
    terrain:[{x:0,z:0,top:1.1,halfX:3.95,halfZ:1.12,pivot:1.35,thickness:.16}]},
  {halfX:8,halfZ:5,title:'摆锤',hint:'避开摆锤 · 按住抓取再抛出',
    bodies:[person(-1.6,0,1.16),person(1.6,0,1.16),{kind:'ball',x:-2.4,y:1.52,z:0,r:.48,mass:2.8}],
    links:[{a:2,x:0,y:3.8,z:0,length:3}]},
  {halfX:8,halfZ:5,title:'挥锤',arms:'hammer',action:'挥锤',aux:'松手',hint:'按 E 横扫 · 拖动挥锤键瞄准 · Q 抛锤',
    bodies:[{...person(0,0),yaw:Math.PI},person(-.55,0,-1.25),
      {kind:'ball',x:.844,y:.976,z:-.33,r:.12,mass:.13},
      {kind:'ball',x:1.564,y:.836,z:-.725,r:.26,mass:.38}],
    links:[{a:2,b:3,length:.82}]},
  {halfX:8,halfZ:5,title:'绕柱',arms:'swing',action:'抓柱',hint:'按住 E 跳抓 · A/D 绕柱 · 松手飞出',
    bodies:[{...person(.24,0,.18),yaw:Math.PI},person(2.1,0,1.3)],
    terrain:[{x:0,z:0,top:3.7,thickness:1.25,halfX:.46,halfZ:.46,disc:true}]},
  {halfX:8,halfZ:5,title:'攀墙',arms:'wall',action:'右手',aux:'左手',hint:'Q / E 交替抓墙 · 抓稳再松另一手',
    bodies:[-1,1].map(x=>({...person(x,0,.45),yaw:Math.PI})),
    terrain:[{x:0,z:-.52,top:5.2,halfX:2.6,halfZ:.52,climbable:true}]},
  {halfX:8,halfZ:5,title:'拉扯',arms:'tug',action:'抓人',aux:'左手',hint:'按住 E 后退或拖动抓人键甩人 · 2P 按 Shift',
    bodies:[person(-.49,0),{...person(.49,0),yaw:-Math.PI/2}]}
]

// Lab input mappings only. Each example uses the same public wrist API.
export function armControls(sim,kind,p1,p2,aux=false,drag=null,leftDrag=null){
  const [a,b]=sim.bodies
  const grip=p1.hold
  p1.hold=false
  if(kind==='hammer'){
    p1.faceX=0;p1.faceZ=-1
    const h=a.hands?.[0]
    if(aux) sim.releaseHand(0,0)
    else if(!h || h.active || grip){
      const aim=h?.body===2
      // Traverse the arc even on a digital input. Reversing both goals in
      // one tick would cut through the chest instead of sweeping in front.
      const desired=aim?(drag?drag.x*1.52:grip?-1.28:1.07):1.07
      const previous=sim.sweep??1.07
      const angle=sim.sweep=previous+Math.max(-.37,Math.min(.37,desired-previous))
      const lift=aim&&drag?-drag.y*.95:.06
      const axis={x:Math.sin(angle),y:lift,z:-Math.cos(angle)}
      sim.hand(0,0,{x:axis.x*.47,y:lift*.45,z:axis.z*.47,hold:true,body:2,axis,force:155})
    }
  }else if(kind==='swing'){
    p1.faceX=0;p1.faceZ=-1
    const h=a.hands?.[1]
    if(!grip) sim.releaseHand(0,1)
    else{
      if(h?.terrain!==0){
        p1.jump=true
        if(Math.hypot(a.x-.24,a.z)<.55) p1.x=p1.z=0
      }else if(Math.abs(p1.x)>.05){
        // A/D applies normal movement input tangent to the pivot.
        const x=a.x-.24-h.x,z=a.z-h.z,r=Math.hypot(x,z),turn=p1.x
        if(r>.055){p1.x=turn*z/r;p1.z=-turn*x/r}
      }
      sim.hand(0,1,{y:.74,z:-.18,terrain:0,hold:true,mode:'swing'})
    }
  }else{
    for(let i=0;i<2;i++){
      const p=i?p2:p1,me=i?b:a,other=i?a:b
      const right=i?p2.hold:grip,left=i?p2.left:aux
      p.hold=false
      const dx=other.x-me.x,dz=other.z-me.z,d=Math.max(.001,Math.hypot(dx,dz))
      p.faceX=kind==='wall'?0:dx/d
      p.faceZ=kind==='wall'?-1:dz/d
      for(const side of [0,1]){
        if(!(side?right:left)){sim.releaseHand(i,side);continue}
        const h=me.hands?.[side]
        if(kind==='wall'){
          const anchored=h?.terrain===0
          sim.hand(i,side,{y:anchored?-.25:.54,z:anchored?-.35:-.47,terrain:0,hold:true})
        }else{
          const swivel=!i&&(side?drag:leftDrag)
          const reach=h?.body===1-i ? .39 : .68
          const offset=side ? .21 : -.21
          sim.hand(i,side,{x:swivel?swivel.x*.69:p.faceX*reach-p.faceZ*offset,
            y:swivel?-swivel.y*.69:0,z:swivel ? (side ? .23 : -.23) : p.faceZ*reach+p.faceX*offset,body:1-i,hold:true})
        }
      }
    }
  }
}
