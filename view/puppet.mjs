import * as T from 'three'
import {skin} from './skin.mjs'

const V = (x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const up=V(0,1,0)
const clamp=T.MathUtils.clamp
const sat=v=>clamp(v,0,1)
const damp=(dt,rate)=>1-Math.exp(-dt*rate)
function joint(a,b,pole,l1,l2) {
  const axis=b.clone().sub(a)
  const d=clamp(axis.length(),Math.abs(l1-l2)+.005,l1+l2-.001)
  axis.normalize()
  b.copy(a).addScaledVector(axis,d)
  const proj=(d*d+l1*l1-l2*l2)/(2*d)
  const bend=pole.clone().addScaledVector(axis,-pole.dot(axis)).normalize()
  return a.clone().addScaledVector(axis,proj).addScaledVector(bend,Math.sqrt(Math.max(0,l1*l1-proj*proj)))
}

function spring(p,v,target,dt,k,drag) {
  const steps=Math.ceil(dt*100)
  for(let i=0;i<steps;i++){
    const h=dt/steps
    v.addScaledVector(target.clone().sub(p),k*h).multiplyScalar(Math.exp(-drag*h))
    p.addScaledVector(v,h)
  }
}

export function puppet(parent,shadow,createSkin=skin){
  const root=new T.Group()
  parent.add(root)
  const dress=createSkin(root)
  const sides=[-1,1].map(s=>({
    s,sole:new T.Quaternion(),
    contact:shadow(root,.31,.38),last:V(),start:V(),end:V(),wrist:V(),vel:V()
  }))
  const shade=shadow(root,.76,.53)
  let current=null,progress=0,elapsed=0,landing=0,stepSide=1
  let lastY=0,lastV=0,first=true,effort=0,headLean=V(),headSpeed=V()
  const previousBase=V(),releaseDir=V()
  let held=-1,releasePower=0,releaseTime=0
  function reset(){
    first=true
    current=null
    stepSide=1
    progress=elapsed=landing=lastY=lastV=effort=0
    headLean.setScalar(0)
    headSpeed.setScalar(0)
    held=-1;releasePower=releaseTime=0
  }
  function pose(b,others,dt,flair,onStep){
    elapsed+=dt
    const sx=b.slopeX||0,sz=b.slopeZ||0
    const floor=b.grounded?b.y:0
    const level=v=>floor+(v.x-b.x)*sx+(v.z-b.z)*sz
    const speed=Math.hypot(b.vx-(b.carryX||0),b.vz-(b.carryZ||0))
    const slip=b.grounded?sat(1-(b.gripScale??1)*3)*sat(speed/1.5):0
    const run=sat(speed/4.6)*(1-slip)
    const target=others[b.grip]
    const climbing=b.climbMode>0
    const wallNormal=climbing?(b.climbSide===0?V(1,0,0):b.climbSide===1?V(-1,0,0):b.climbSide===2?V(0,0,1):V(0,0,-1)):null
    const forward=climbing?wallNormal.clone().negate():(target?V(target.x-b.x,0,target.z-b.z).normalize():V(b.fx,0,b.fz).normalize())
    const side=V(forward.z,0,-forward.x)
    if(b.kick>0 && held>=0){
      const thrown=others[held]
      releaseDir.set(thrown.vx,0,thrown.vz).normalize()
      releasePower=sat((b.kick-.14)/.11)
      releaseTime=b.kick
    }
    held=b.grip
    const follow=b.kick>0?sat(b.kick/Math.max(.001,releaseTime)):0
    const heave=follow*releasePower
    const drag=target?sat((speed+Math.abs(target.vx-b.vx)+Math.abs(target.vz-b.vz))*.19):0
    const base=V(b.x,b.y,b.z), velocity=V(b.vx,0,b.vz)
    const angle=Math.hypot(b.tx,b.tz), flat=sat((angle-.43)/.94)
    const air=sat((b.y-floor)*6), stagger=Math.max(.74*slip,b.stumble,sat(angle*1.35-.32))
    const yaw=Math.atan2(forward.x,forward.z)
    const loose=.32+flair*1.15
    if(lastY>.001 && b.y-floor<.001) landing=Math.min(.122,Math.abs(lastV)*.024)
    landing*=Math.exp(-dt*13)
    lastY=b.y-floor; lastV=b.vy
    effort+=(run-effort)*damp(dt,14)
    // Anchor the planted shoe in world space. Predict the next foothold from velocity.
    const duration=.237-run*.086-.024*stagger
    for(const f of sides){
      const home=base.clone().addScaledVector(side,f.s*(.16+.06*stagger))
      home.addScaledVector(forward,slip*f.s*.14)
      home.y=level(home)+.115
      if(b.support>=0 && !first){
        f.last.x+=dt*b.carryX;f.last.z+=dt*b.carryZ
        f.last.y=level(f.last)+.115
      }
      f.home=home
      if(first || air>.5 || flat>.7 || slip>.45) {
        f.last.copy(home)
        if(first) f.vel.setScalar(0)
      }
    }
    if(!current && air<.45 && flat<.7 && slip<=.45){
      const a=sides[0],c=sides[1]
      const da=a.last.distanceTo(a.home), dc=c.last.distanceTo(c.home)
      if(Math.max(da,dc)>.085 || speed>.55){
        current=Math.abs(da-dc)>.075 ? (da>dc?a:c) : (stepSide<0?a:c)
        progress=Math.max(0,progress-1)
        current.start.copy(current.last)
        current.end.copy(current.home).addScaledVector(velocity,duration*1.35)
        stepSide=-current.s
      }
    }
    let lift=0,swing=0,armPhase=0
    if(air>.45 || flat>.7 || slip>.45){current=null;progress=0}
    if(current){
      progress+=dt/duration
      const t=Math.min(1,progress)
      const u=t*t*(3-2*t)
      const next=current.home.clone().addScaledVector(velocity,duration*(1.5-progress))
      current.end.lerp(next,damp(dt,18))
      current.last.lerpVectors(current.start,current.end,u)
      lift=Math.sin(t*Math.PI)
      swing=current.s*Math.cos(t*Math.PI)
      armPhase=current.s*Math.cos(t*Math.PI+1.06)
      if(progress>=1){
        current.last.copy(next)
        current=null
        onStep(speed)
      }
    }else progress=0
    const bob=(lift-.5)*effort*.074*loose
    const pelvis=base.clone().addScaledVector(side,swing*effort*.047*loose)
    const tuck=air*sat(.97-Math.abs(b.vy)*.158)
    pelvis.y+=.713+bob-landing-.416*flat-.052*stagger-.064*effort-.052*drag
    const tilt=V(b.tx,0,b.tz).addScaledVector(side,swing*effort*.086*loose)
      .addScaledVector(releaseDir,heave*.19).addScaledVector(forward,.073*tuck)
    if(target) tilt.clampLength(0,.29)
    const dir=tilt.clone().normalize().multiplyScalar(Math.sin(Math.min(1.48,tilt.length())))
    dir.y=Math.cos(Math.min(1.48,tilt.length()))
    const lean=new T.Quaternion().setFromUnitVectors(up,dir)
    const hips=new T.Quaternion().setFromAxisAngle(up,yaw)
    const twist=heave*.46*side.dot(releaseDir)
    const rotation=lean.clone().multiply(new T.Quaternion().setFromAxisAngle(up,yaw+swing*.19*effort*loose+twist))
    const shoulder=pelvis.clone().addScaledVector(dir,.384)
    const shift=base.clone().sub(previousBase)
    previousBase.copy(base)
    const neck=pelvis.clone().addScaledVector(dir,.508)
    const desired=tilt.clone().multiplyScalar(.77+flat*.26)
    if(first) headLean.copy(desired)
    spring(headLean,headSpeed,desired,dt,245,25-11*flair)
    const hAngle=Math.min(1.48,headLean.length())
    const hDir=headLean.clone().normalize().multiplyScalar(Math.sin(hAngle))
    hDir.y=Math.cos(hAngle)
    const head=neck.clone().addScaledVector(hDir,.269)
    head.y=Math.max(floor+.31,head.y)
    const headQ=new T.Quaternion().setFromUnitVectors(up,hDir).multiply(hips)
    shade.position.set(b.x+dir.x*.29,floor+.008,b.z+dir.z*.29)
    const align=new T.Quaternion().setFromUnitVectors(up,V(-sx,1,-sz).normalize())
    shade.quaternion?.setFromUnitVectors(V(0,0,1),V(-sx,1,-sz).normalize())
    shade.material.opacity=.29/(1+(b.y-floor)*4)
    for(const f of sides){
      const sign=f.s
      const hip=pelvis.clone().addScaledVector(side,sign*.134)
      const ankle=f.last.clone()
      const raise=current===f ? lift*(.083+run*.113+stagger*.07)*(.79+.32*flair) : 0
      ankle.y+=raise
      if(air>0){
        const leap=base.clone().addScaledVector(side,sign*.19).addScaledVector(forward,sign*(.095+.103*tuck)-.12)
        leap.y+=.126+(.103+(sign+1)*.073)*tuck
        ankle.lerp(leap,air)
      }
      ankle.lerp(base.clone().addScaledVector(side,sign*.225).addScaledVector(dir,-.56).addScaledVector(up,.145),flat)
      ankle.y=Math.max(level(ankle)+.113,ankle.y)
      const footLimb=f.s<0?2:3
      if(climbing && (b.climbMask&(1<<footLimb))!==0){
        ankle.set(b[footLimb===2?'leftFootX':'rightFootX'],b[footLimb===2?'leftFootY':'rightFootY'],b[footLimb===2?'leftFootZ':'rightFootZ'])
          .addScaledVector(wallNormal,.035)
      }
      const pole=forward.clone().addScaledVector(side,.29*sign).addScaledVector(up,.58*flat)
      const knee=joint(hip,ankle,pole,.336,.318)
      f.hip=hip;f.knee=knee;f.ankle=ankle
      f.sole.setFromEuler(new T.Euler(raise*.98-air*.31,yaw+sign*.115,0,'YXZ'))
      f.contact.position.copy(ankle).addScaledVector(forward,.055)
      if(sx||sz) f.sole.premultiply(align)
      if(f.contact.quaternion) f.contact.quaternion.copy(shade.quaternion)
      f.contact.position.y=level(f.contact.position)+.009
      f.contact.material.opacity=.58/(1+Math.max(0,ankle.y-level(ankle)-.114)*18)
      const start=shoulder.clone().addScaledVector(V(sign*.254,0,0).applyQuaternion(rotation),1)
      const hand=start.clone().addScaledVector(side,sign*(.134+.054*effort+.27*stagger+.21*air))
      const wag=sign*armPhase*effort
      hand.addScaledVector(forward,.076+wag*.52*loose+.13*air)
      hand.y+=-.603+effort*(.098+wag*wag*.17)*loose+.49*air+.54*stagger
      hand.y+=Math.sin(elapsed*17+sign*1.7)*stagger*.244*loose
      hand.y+=air*clamp(b.vy*.045,-.21,.2)
      if(target){
        if(target.kind==='ball'){
          const center=V(target.x,target.y+target.r,target.z)
          const normal=forward.clone().negate().addScaledVector(side,sign*1.22)
          normal.y=clamp((start.y-center.y)*.86-.18,-.56,.54)
          hand.copy(center).addScaledVector(normal.normalize(),target.r+.076)
        }else{
          const shoulderHeight=target.height*.58
          hand.set(target.x+target.tx*.29,target.y+shoulderHeight,target.z+target.tz*.29)
            .addScaledVector(forward,-.186).addScaledVector(side,sign*.21)
        }
      } else if((b.hold || b.kick>0) && !b.down){
        const aim=forward.clone().lerp(releaseDir,heave*.88).normalize()
        hand.copy(start).addScaledVector(aim,.64)
          .addScaledVector(up,b.kick>0?.085+heave*.49:-.055)
          .addScaledVector(side,sign*.16*heave)
      }
      const handLimb=f.s<0?0:1
      if(climbing && (b.climbMask&(1<<handLimb))!==0){
        hand.set(b[handLimb===0?'leftHandX':'rightHandX'],b[handLimb===0?'leftHandY':'rightHandY'],b[handLimb===0?'leftHandZ':'rightHandZ'])
          .addScaledVector(wallNormal,.065)
      }
      const physical=b.hands?.[handLimb]
      if(physical?.active){
        f.wrist.set(physical.x,physical.y,physical.z)
        f.vel.setScalar(0)
      } else if(first || target || (climbing && (b.climbMask&(1<<handLimb))!==0)) {
        f.wrist.copy(hand)
        f.vel.setScalar(0)
      } else {
        f.wrist.addScaledVector(shift,.78)
        spring(f.wrist,f.vel,hand,dt,follow?1020:445,follow?40:31-11*flair)
      }
      if(!physical?.active) f.wrist.y=Math.max(.13+level(f.wrist),f.wrist.y)
      const elbowPole=forward.clone().negate().addScaledVector(side,.66*sign).addScaledVector(up,-.68)
      const stretch=physical?.active?Math.max(1,(start.distanceTo(f.wrist)+.002)/.634):target?clamp(start.distanceTo(hand)/.63,1,1.115):1
      const elbow=joint(start,f.wrist,elbowPole,.318*stretch,.316*stretch)
      f.startArm=start;f.elbow=elbow
    }
    dress({pelvis,rotation,headCenter:head,headRotation:headQ,hips,sides})
    first=false
  }
  return {root,pose,reset}
}
