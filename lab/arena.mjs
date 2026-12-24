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
    links:[{a:2,x:0,y:3.8,z:0,length:3}]}
]
