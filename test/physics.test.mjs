import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Simulation} from '../core/simulation.mjs'
import {labs,arena,armControls,trialScene,trialStep,trials} from '../lab/arena.mjs'
import {puppet} from '../view/puppet.mjs'
import {Group, Object3D} from 'three'

const bytes=readFileSync(new URL('../out/core.wasm',import.meta.url))
const module=new WebAssembly.Module(bytes)
function run(level=.45,scene=arena) {
  const sim=new Simulation(module).setup(scene)
  sim.tune({inertia:level,instability:level})
  return sim
}
const climbScene={
  halfX:5,halfZ:5,
  terrain:[{x:0,z:0,halfX:2,halfZ:.5,top:1.5,climbable:true}],
  bodies:[{kind:'person',r:.36,x:0,z:1.1,yaw:Math.PI}]
}
test('fixed size, no imports, declared linear memory cap',()=>{
  assert.equal(WebAssembly.Module.imports(module).length,0)
  assert.ok(bytes.length<256*1024)
  const {memory}=run().core
  assert.throws(()=>memory.grow(65-memory.buffer.byteLength/65536),RangeError)
})
test('multi-level terrain supports landing and simple climbing onto a top',()=>{
  const sim=new Simulation(module).setup({
    halfX:5,halfZ:5,
    terrain:[
      {x:0,z:0,halfX:2,halfZ:.5,top:1.5,climbable:true},
      {x:0,z:-2.1,halfX:1.4,halfZ:.6,top:2.7,climbable:false}
    ],
    bodies:[{kind:'person',r:.36,x:0,z:1.1,yaw:Math.PI},{kind:'ball',r:.4,x:0,z:-2.1,yaw:0,y:4}
    ]
  })
  const [person,ball]=sim.bodies
  for(let i=0;i<90;i++) sim.tick()
  assert.ok(Math.abs(ball.y-2.7)<.02)
  sim.input(0,{climb:true,z:1})
  for(let i=0;i<45;i++) {
    sim.input(0,{climb:true,z:1})
    sim.tick()
    if(person.climbMode===0) break
  }
  assert.equal(person.climbMode,0)
  assert.ok(person.y>=1.48 && person.z<.4)
  sim.input(0)
  for(let i=0;i<15;i++) sim.tick()
  assert.ok(person.y>=1.45)
})
test('decomposed climbing exposes four limb anchors and solves their body constraint',()=>{
  const sim=new Simulation(module).setup(climbScene)
  const p=sim.bodies[0]
  assert.equal(sim.beginClimb(0,2),true)
  for(const [limb,u,height] of [[0,-.55,1.55],[1,.55,1.55],[2,-.35,.36],[3,.35,.36]]) {
    assert.equal(sim.attachClimbLimb(0,{limb,terrain:0,side:2,u,height}),true)
  }
  assert.equal(p.climbMode,2)
  assert.equal(p.climbMask,15)
  const anchors=[p.leftHandY,p.rightHandY,p.leftFootY,p.rightFootY]
  assert.deepEqual(anchors,[1.55,1.55,.36,.36])
  const climbModel=puppet(new Group(),()=>({position:new Object3D().position,material:{}}))
  sim.tick()
  climbModel.pose(p,sim.bodies,1/30,.68,()=>{})
  for(let i=0;i<5;i++){sim.input(0,{x:.2});sim.tick()}
  assert.ok(p.y>.2 && p.y<.5)
  const before=[p.x,p.y,p.z]
  sim.releaseClimbLimb(0,0);sim.releaseClimbLimb(0,1)
  assert.equal(p.climbMask,12)
  for(let i=0;i<5;i++) sim.tick()
  assert.ok(Math.abs(p.y-before[1])<.1)
  sim.endClimb(0)
  assert.equal(p.climbMode,0)
})
test('repeatable trials distinguish handling settings',()=>{
  for (const test of Object.keys(trials)) {
    const results=[0,.45,1].map(level=>{
      const sim=run(level,trialScene(test))
      for (let n=0;n<100;n++) {
        const result=trialStep(sim,test,n)
        if (result!==undefined) return result
      }
      assert.fail(test)
    })
    console.log(test,...results.map(v=>v.toFixed(3)))
    assert.ok(results[0]<results[1] && results[1]<results[2])
  }
})
test('carry into pad transmits recoil, stagger or knockdown, even if ball touches first',()=>{
  for(const [instability,frames,dropped] of [[.46,9,false],[1,24,true]]){
    const sim=run(1,trialScene('carry'))
    sim.tune({inertia:1,instability})
    const [p,,ball,pad]=sim.bodies
    let metric,down=0
    for(let n=0;n<80 && metric===undefined;n++){
      metric=trialStep(sim,'carry',n)
      if(p.down) down++
      if(sim.impact?.frame===n){
        assert.ok(ball.hit>2 && p.vx<0 && p.stumble>0)
        assert.ok(pad.x-p.x>pad.r+p.r)
        assert.equal(p.grip<0,dropped)
      }
    }
    assert.equal(metric,frames/30)
    assert.equal(down,dropped?13:0)
    assert.equal(p.grip,dropped?-1:2)
  }
})
test('approach from behind to grab a carrier or face them to contest their ball',()=>{
  for(const behind of [true,false]){
    const sim=run(.45,{...arena,bodies:[
      {kind:'person',r:.36,x:0,z:0},
      {kind:'person',r:.36,x:0,z:behind?-1:1.8,yaw:behind?0:Math.PI},
      {kind:'ball',r:.4,x:0,z:.9}
    ]})
    const [carrier,opponent]=sim.bodies
    sim.input(0,{hold:true})
    for(let i=0;i<15;i++) sim.tick()
    sim.input(1,{hold:true})
    for(let i=0;i<8;i++) sim.tick()
    assert.equal(opponent.grip,behind?0:2)
    assert.equal(carrier.grip,2)
    assert.equal(carrier.stumble,0)
    sim.input(behind?1:0)
    sim.tick()
    if(behind) assert.ok(carrier.stumble>0 && carrier.vz>1)
    else assert.equal(opponent.grip,2)
  }
})
test('forward run, lateral sweep and jump change ball and person releases',()=>{
  for(const kind of ['ball','person']){
    function release(mode){
      const sim=run(.45,{...arena,halfZ:10,bodies:[
        {kind:'person',r:.36,x:0,z:0},{kind,r:kind==='ball'?.4:.36,x:0,z:1}
      ]})
      for(let n=0;n<27;n++){
        sim.input(0,{hold:true,z:mode==='run'?1:0,x:mode==='sweep'&&n>=23?1:0,faceZ:1})
        sim.tick()
      }
      assert.equal(sim.bodies[0].grip,1)
      sim.input(0,{jump:mode==='jump'})
      sim.tick()
      return sim.bodies[1]
    }
    const rest=release('rest')
    assert.ok(release('run').vz>rest.vz+3)
    assert.ok(release('sweep').vx>1)
    assert.ok(release('jump').vy>rest.vy+2)
  }
})
test('a project can drive a replacement joint rig without changing world state',()=>{
  const sim=run(1,trialScene('carry'))
  const root=new Group()
  const shadow=()=>({position:new Object3D().position,material:{}})
  const joints=[]
  const model=puppet(root,shadow,parent=>{
    for(let i=0;i<14;i++){
      const node=new Object3D()
      parent.add(node)
      joints.push(node)
    }
    return ({pelvis,rotation,hips,headCenter,headRotation,sides})=>{
      const positions=[pelvis,headCenter,...sides.flatMap(s=>[s.startArm,s.elbow,s.wrist,s.hip,s.knee,s.ankle])]
      joints.forEach((node,i)=>node.position.copy(positions[i]))
      for(const q of [rotation,hips,headRotation,...sides.map(s=>s.sole)]) assert.ok(Math.abs(q.length()-1)<1e-5)
    }
  })
  for(let n=0;n<60;n++){
    trialStep(sim,'carry',n)
    const before=structuredClone(sim.bodies)
    model.pose(sim.bodies[0],sim.bodies,1/30,.68,()=>{})
    assert.deepEqual(sim.bodies,before)
    assert.ok(joints.every(j=>Number.isFinite(j.position.length())))
    if(n===10) assert.ok(joints[1].position.y>1.3 && joints[4].position.x>joints[0].position.x)
  }
  model.reset()
})
test('grasp, carry, throw, release, jump edge and landing',()=>{
  const sim=run(.4,{...arena,bodies:[
    {kind:'person',r:.36,x:0,z:0},{kind:'ball',r:.4,x:0,z:1}
  ]})
  const [a,b]=sim.bodies
  sim.input(0,{hold:true})
  for(let n=0;n<25;n++) sim.tick()
  assert.equal(a.grip,1)
  assert.ok(b.y>.5)
  sim.input(0,{jump:true})
  sim.tick()
  assert.equal(a.grip,-1)
  assert.ok(b.vz>6 && b.vy>1 && a.vy>4)
  for(let n=0;n<27;n++) sim.tick()
  assert.equal(a.y,0)
})
test('two actors can grab, pull, release and recover',()=>{
  const sim=run(.9)
  const [a,b]=sim.bodies
  sim.input(0,{x:1,hold:true})
  for(let n=0;n<18;n++) sim.tick()
  assert.equal(a.grip,1)
  sim.input(0,{x:-1,hold:true})
  const start=b.x
  for(let n=0;n<20;n++) sim.tick()
  assert.ok(b.x<start)
  sim.input(0)
  sim.tick()
  assert.ok(b.down>0 && b.vx>0)
  for(let n=0;n<90;n++) sim.tick()
  assert.ok(!b.down && !b.stumble && Math.abs(b.tx)<.01)
})
test('contested ball, simultaneous release, cancellation and clean restart',()=>{
  const scene={...arena,bodies:[
    {kind:'person',r:.36,x:-1,z:0,yaw:Math.PI/2},
    {kind:'person',r:.36,x:1,z:0,yaw:-Math.PI/2},
    {kind:'ball',r:.4,x:0,z:0}
  ]}
  const sim=run(.5,scene)
  for(const mode of ['yield','both','cancel']){
    sim.setup(scene)
    const [a,b,ball]=sim.bodies
    sim.input(0,{hold:true});sim.input(1,{hold:true})
    for(let k=0;k<23;k++) sim.tick()
    assert.equal(a.grip,2);assert.equal(b.grip,2)
    if(mode==='cancel'){sim.cancel(0);sim.cancel(1)}
    else {
      sim.input(0)
      if(mode==='both') sim.input(1)
    }
    sim.tick()
    assert.equal(a.grip,-1)
    assert.equal(b.grip,mode==='yield'?2:-1)
    assert.ok(Math.abs(ball.vx)<1 && ball.vy<.2)
  }
})
test('bounded input, deterministic resets and high stress twin simulation',()=>{
  const a=run(), b=run()
  a.input(0,{x:NaN,z:Infinity,jump:true})
  a.tick()
  assert.ok(a.view.every(Number.isFinite))
  a.setup(arena)
  for(let i=0;i<6000;i++){
    for (const sim of [a,b]) {
      for(let j=0;j<2;j++) sim.input(j,{x:Math.cos(.033*i+j),z:Math.sin(.067*i+j),jump:i%35===3,hold:i%63<40})
      if(i%65===0) sim.push(i%2,7,0,-6)
      sim.tick()
    }
    assert.ok(a.view.every(Number.isFinite))
    assert.ok(a.view.every((n,j)=>n===b.view[j]))
    for(const body of a.bodies){
      assert.ok(Math.abs(body.x)<=arena.halfX-body.r+.0001 && Math.abs(body.z)<=arena.halfZ-body.r+.0001 && body.y>=0)
    }
  }
})
test('30 Hz full lab benchmark, including readback',()=>{
  const sim=run()
  const size=sim.core.memory.buffer.byteLength
  const samples=[]
  for(let i=0;i<310;i++){
    const t=performance.now()
    for(let n=0;n<100;n++){
      sim.input(0,{x:Math.sin(i),z:.4,hold:n<40})
      sim.input(1,{x:Math.cos(i),z:-.5,jump:n===5})
      sim.tick()
    }
    if(i>=10) samples.push((performance.now()-t)/100)
  }
  samples.sort((a,b)=>a-b)
  console.log(bytes.length,'bytes,',size,'initial memory, p50 / p95 ms per tick (100-tick batches)',samples[150],samples[285])
  assert.equal(sim.core.memory.buffer.byteLength,size)
  assert.ok(samples[285]<2)
})

const floor={x:0,z:0,top:1,halfX:3,halfZ:2}
const walker={kind:'person',x:0,y:1,z:0,r:.36}
const upright={...walker,y:0}
const prop={kind:'ball',x:.24,z:.90,y:.83,r:.25,friction:0}
const wall={x:0,z:1,top:3,hx:2,hz:.55,climbable:true}
function armsLab(kind) {
  const sim=run(.45,labs.find(l=>l.arms===kind))
  const [a,b]=sim.bodies
  function frame(hold,x=0,aux=false,other=false,drag=null){
    const p={hold,x,z:0},q={hold:other,x:0,z:0}
    armControls(sim,kind,p,q,aux,drag)
    sim.input(0,p);sim.input(1,q);sim.tick()
  }
  return {sim,a,b,frame}
}

test('physical hands collide, respect reach and match a replacement skin',()=>{
  const w=scene([upright,prop])
  assert.ok(w.hand(0,0,{x:-20,reach:.5}))
  assert.ok(w.hand(0,1,{z:.74}))
  let peak=0
  for(let i=0;i<8;i++){w.tick();peak=Math.max(peak,w.bodies[0].hands[1].hit)}
  const [p,ball]=w.bodies,[left,right]=p.hands
  assert.ok(peak>.1 && ball.vz>1 && right.body===-1)
  assert.ok(Math.abs(left.x+.74)<.01)
  const model=puppet(new Group(),()=>({position:new Object3D().position,material:{}}),()=>({sides})=>{
    sides.forEach(({wrist},i)=>assert.ok(wrist.distanceTo(p.hands[i])<1e-8))
  })
  model.pose(p,w.bodies,1/30,.68,()=>{})
  assert.equal(w.hand(0,0,{x:NaN}),false)
  assert.equal(w.hand(0,0,{body:0}),false)
  assert.equal(w.hand(1,1,{}),false)
  assert.equal(w.hand(0,2,{}),false)
  assert.equal(w.hand(0,0,{mode:'invalid'}),false)
  assert.equal(w.hand(0,0,{terrain:2}),false)
  assert.equal(w.hand(0,0,{body:1,terrain:0}),false)
  w.hand(0,0,{hold:true,body:1})
  advance(w,10)
  assert.equal(left.body,-1,'an id filter cannot fetch a distant ball')
})

test('arm reaction depends on mass, releasing preserves actual sweep velocity',()=>{
  const results=[.2,4].map(mass=>{
    const s=scene([{...upright,friction:0},{...prop,mass}])
    const [a,b]=s.bodies
    s.hand(0,1,{z:.6,hold:true,body:1});advance(s,4)
    assert.equal(a.hands[1].body,1)
    s.hand(0,1,{x:.52,z:.24,y:.18,hold:true,body:1});advance(s,2)
    assert.ok(a.vx<0 && b.vx>0 && Math.abs(a.vx+mass*b.vx)<.02)
    const v=b.vx,back=-a.vx
    s.releaseHand(0,1);s.tick()
    assert.equal(a.hands[1].active,0)
    assert.ok(Math.abs(v-b.vx)<.03)
    return {v,back}
  })
  assert.ok(results[0].v>3*results[1].v && results[1].back>3*results[0].back)
})

test('elastic grip yields, overload latches open, reset and legacy climb take control',()=>{
  function pull(mode){
    const s=scene([upright],[wall])
    s.hand(0,1,{z:.38,y:.52,hold:true,mode});advance(s,6)
    s.hand(0,1,{z:.35,y:-.22,hold:true,mode});advance(s,4)
    return s.bodies[0].y
  }
  assert.ok(pull('pull')>pull('elastic')+.2)
  assert.equal(pull('swing'),0)
  const s=scene([upright],[wall])
  s.hand(0,1,{hold:true,terrain:0,strength:1})
  const p=advance(s,12),h=p.hands[1]
  assert.ok(h.broken && h.terrain===-1)
  s.hand(0,1,{hold:true,terrain:0});advance(s,3)
  assert.equal(h.terrain,-1)
  s.hand(0,1,{hold:false});s.tick()
  s.hand(0,1,{hold:true,terrain:0});advance(s,3)
  assert.equal(h.terrain,0)
  assert.ok(s.beginClimb(0,2))
  assert.equal(h.active,0)
  assert.ok(!s.hand(0,1,{}))
  s.endClimb(0)
  s.hand(0,1,{hold:true});s.tick();s.cancel(0);s.tick()
  assert.equal(h.active,0)
  s.setup(labs[0])
  assert.equal(s.handView,null)
  assert.equal(s.bodies[0].hands,undefined)
})

test('anchors ride translating and rotating surfaces in local coordinates',()=>{
  for(const moving of [{travelY:.45,period:3},{disc:true,spin:1.4}]){
    const s=scene([upright],[{...wall,hx:.55,climbable:false,...moving}])
    s.hand(0,1,{z:.6,y:.23,hold:true,terrain:0})
    const h=advance(s,8).hands[1],t=s.terrain[0]
    const dx=h.x-t.x,dz=h.z-t.z,dy=h.y-t.top,angle=t.angle
    advance(s,30)
    const c=Math.cos(t.angle-angle),sn=Math.sin(t.angle-angle)
    assert.equal(h.terrain,0)
    assert.ok(Math.abs(h.y-t.top-dy)<1e-8)
    assert.ok(Math.hypot(h.x-t.x-c*dx+sn*dz,h.z-t.z-sn*dx-c*dz)<1e-8)
  }
})

test('a linked hammer hits on the forward arc, stays assembled and can fly free',()=>{
  const {sim,a,b,frame}=armsLab('hammer')
  const [, ,grip,head]=sim.bodies
  let hit=0,recoil=0
  for(let i=0;i<40;i++){
    frame(i>=18)
    hit=Math.max(hit,b.hit);recoil=Math.max(recoil,a.vx)
    assert.ok(Math.abs(Math.hypot(grip.x-head.x,grip.y+grip.r-head.y-head.r,grip.z-head.z)-.82)<.025)
  }
  assert.ok(hit>4 && recoil>.5 && b.x<-.9)
  assert.equal(a.hands[0].body,2)
  const y=head.y
  for(let i=0;i<14;i++) frame(true,0,false,false,{x:0,y:-1})
  assert.ok(head.y>y+.3)
  frame(true,0,true)
  assert.equal(a.hands[0].active,0)
  advance(sim,30)
  assert.ok(head.y<.2)
})

test('one-handed orbit conserves tangent on release and falls back to ground',()=>{
  const {a,frame}=armsLab('swing')
  let min=Infinity,max=-Infinity
  for(let n=0;n<46;n++){
    frame(true,1)
    if(n>=8){
      const h=a.hands[1]
      assert.equal(h.terrain,0)
      assert.ok(Math.hypot(a.x-.24-h.x,a.y+1.09-h.y,a.z-h.z)<.745)
      min=Math.min(min,a.z);max=Math.max(max,a.z)
    }
  }
  assert.ok(min<-.28 && max>.28 && a.y>.45)
  const {vx,vz}=a
  frame(false)
  assert.ok(a.vx*vx+a.vz*vz>.85*(vx*vx+vz*vz))
  for(let n=0;n<15;n++) frame(false)
  assert.ok(a.grounded && !a.hands[1].active)
})

test('alternating independent physical holds climb without locking the torso',()=>{
  const {a,frame}=armsLab('wall')
  for(let n=0;n<90;n++) frame(n%30<18,0,(n+15)%30<18)
  assert.equal(a.climbMode,0)
  assert.ok(a.y>3.5 && a.hands[0].terrain===0)
  for(let n=0;n<35;n++) frame(false)
  assert.equal(a.y,0)
})

test('two people can grab each other, release separately and drag a passive player',()=>{
  const {a,b,frame}=armsLab('tug')
  for(let n=0;n<18;n++) frame(true,0,false,true)
  assert.equal(a.hands[1].body,1)
  assert.equal(b.hands[1].body,0)
  for(let n=0;n<24;n++) frame(true,-1)
  assert.ok(a.x<-2 && b.x<-1 && b.hands[1].body===-1 && a.hands[1].body===1)
})

test('active hand replay is bounded, deterministic and uses fixed memory',()=>{
  for(const kind of ['hammer','swing','wall','tug']){
    const first=armsLab(kind),second=armsLab(kind)
    const size=first.sim.core.memory.buffer.byteLength
    for(let i=0;i<1500;i++){
      for(const lab of [first,second]){
        if(kind==='hammer') lab.frame(i%30<15)
        if(kind==='swing') lab.frame(true,1)
        if(kind==='wall') lab.frame(i%30<18,0,(i+15)%30<18)
        if(kind==='tug') lab.frame(true,Math.sin(.1*i),true,true,{x:Math.cos(.1*i),y:Math.sin(.1*i)})
      }
      for(const key of ['view','handView']) assert.ok(first.sim[key].every((v,k)=>Number.isFinite(v)&&v===second.sim[key][k]))
      for(const p of [first.a,first.b]) for(const [side,h] of (p.hands??[]).entries()){
        if(!h.active) continue
        const offset=side ? .24 : -.24
        assert.ok(Math.hypot(h.x-p.x-offset*p.fz,h.y-p.y-1.09,h.z-p.z+offset*p.fx)<.78)
      }
    }
    assert.equal(first.sim.core.memory.buffer.byteLength,size)
  }
})
function advance(sim,n){for(let i=0;i<n;i++) sim.tick();return sim.bodies[0]}
function scene(bodies,terrain=[],links=[]){return run(.45,{...arena,bodies,terrain,links})}
test('same incline, different traction, walk off and jump again only on landing',()=>{
  const sim=run(.45,labs[1])
  const [ice,dry]=sim.bodies
  advance(sim,30)
  assert.ok(ice.x>-1 && ice.vx>3 && dry.x===-2.6)
  assert.ok(Math.abs(ice.y-(1.32-.3*ice.x))<.001)
  advance(sim,60)
  assert.equal(ice.y,0)
  assert.equal(ice.support,-1)
  const edge=scene([{...walker,x:2.8}],[floor])
  edge.input(0,{x:1})
  const p=advance(edge,7)
  assert.equal(p.grounded,false)
  edge.input(0,{jump:true})
  advance(edge,1)
  assert.ok(p.vy<0)
  advance(edge,20)
  assert.equal(p.y,0)
})
test('walk uphill from a flush edge, slide downward on both axes, ball rolls',()=>{
  const ramp={...floor,slopeX:-.3,top:.9}
  const up=scene([{...walker,x:4,y:0}],[ramp])
  up.input(0,{x:-1})
  assert.ok(advance(up,30).y>.9)
  const ball=scene([{...walker,kind:'ball'}],[{...floor,slopeZ:.3,slopeX:.1}])
  const b=advance(ball,13)
  assert.ok(b.x<0 && b.z<0 && b.support===0)
})
test('disc retains passenger radius and lift returns after fifteen cycles',()=>{
  const sim=run(.45,labs[2])
  const [a,b]=sim.bodies
  for(let i=0;i<1800;i++){
    sim.tick()
    assert.ok(Math.abs(Math.hypot(a.x+2.3,a.z)-.98)<.001)
    assert.ok(Math.abs(b.y-sim.terrain[1].top)<.001 && Math.abs(b.z-sim.terrain[1].z)<.001)
  }
  sim.input(1,{jump:true})
  advance(sim,3)
  assert.ok(!b.grounded && b.y>1.5 && b.vz>1)
  const lift=scene([{...walker,y:0}],[{...floor,top:2.5,thickness:.25}])
  lift.input(0,{jump:true})
  for(let i=0;i<25;i++) assert.ok(advance(lift,1).y<=.491)
})
test('surface speed, conveyors, launch and material rebound',()=>{
  const moving=scene([walker],[{...floor,beltX:2}])
  assert.ok(advance(moving,15).x>.85)
  const mud=scene([walker],[{...floor,pace:.4}])
  mud.input(0,{x:1})
  assert.ok(Math.abs(advance(mud,12).vx-1.86)<.01)
  assert.ok(advance(scene([walker],[{...floor,launch:7}]),10).y>2)
  assert.ok(advance(scene([{...walker,y:1.6}],[{...floor,bounce:.8}]),12).vy>0)
})
test('stack supports three crates, heavy cargo moves less, pivot reacts to mass',()=>{
  const box={kind:'box',x:0,z:0,r:.5}
  const stack=scene([0,1,2].map(y=>({...box,y})))
  advance(stack,150)
  stack.bodies.forEach((b,i)=>assert.ok(Math.abs(b.y-i)<.01 && Math.abs(b.vy)<.01))
  function shove(mass){
    const sim=scene([{...walker,x:-1,y:0},{...box,y:0,mass}])
    sim.input(0,{x:1});advance(sim,21)
    return sim.bodies[1].x
  }
  assert.ok(shove(.6)>shove(2.4)+1)
  const pivot=run(.45,labs[3])
  advance(pivot,25)
  assert.equal(pivot.terrain[0].slopeX,0)
  pivot.input(0,{x:1})
  advance(pivot,15)
  assert.ok(pivot.terrain[0].slopeX<-.01)
})
test('pendulum and slack cable constrain centres and survive resets',()=>{
  const sim=run(.45,labs[4])
  for(let i=0;i<120;i++){
    sim.tick()
    const b=sim.bodies[2]
    assert.ok(Math.abs(Math.hypot(b.x,b.y+b.r-3.8,b.z)-3)<.001)
    if(i===29) assert.ok(b.x>1)
  }
  const ball={...walker,kind:'ball',y:0}
  const rope=scene([ball,{...ball,x:1}],[],[{a:0,b:1,length:2,slack:true}])
  rope.tick()
  assert.equal(rope.bodies[1].x,1)
  rope.push(1,4,0,0)
  advance(rope,10)
  assert.ok(Math.abs(rope.bodies[1].x-rope.bodies[0].x-2)<.001)
  sim.setup(arena)
  advance(sim,5)
  assert.equal(sim.bodies[2].y,0)
  assert.equal(sim.links.length,0)
})
test('scene replay with mixed movement is deterministic and bounded',()=>{
  for(const lab of labs.slice(1)){
    const a=run(.45,lab),b=run(.45,lab)
    for(let i=0;i<600;i++){
      for(const s of [a,b]){
        s.input(0,{x:Math.cos(i*.05),z:Math.sin(i*.05),jump:i%45===3,hold:i%60<30})
        s.tick()
      }
      assert.ok(a.view.every((v,k)=>Number.isFinite(v)&&v===b.view[k]))
      assert.ok(a.sceneView.every((v,k)=>Number.isFinite(v)&&v===b.sceneView[k]))
    }
  }
  assert.throws(()=>scene([walker],[{...floor,friction:-1}]))
  assert.throws(()=>scene([walker],[{...floor,slopeX:.5}]))
  assert.throws(()=>scene([walker],[],[{a:0,b:0,length:1}]))
})

test('a moving pendulum strikes a player, and hard reset clears the constraint',()=>{
  const lab=labs[4]
  const sim=run(.45,{...lab,bodies:[{...walker,y:0},...lab.bodies.slice(1)]})
  let hit=0
  for(let i=0;i<38;i++) hit=Math.max(hit,advance(sim,1).hit)
  assert.ok(hit>5 && sim.bodies[0].x>1)
  sim.setup(labs[0])
  assert.equal(advance(sim,60).x,-1.38)
})
