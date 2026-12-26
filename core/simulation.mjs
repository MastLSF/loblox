const keys = 'x y z vx vy vz fx fz tx tz stumble down grip hold hit land kick height wx wz ix iz queued jump'.split(' ')
const climbKeys = 'climbMode climbTerrain climbSide climbMask leftHandX leftHandY leftHandZ rightHandX rightHandY rightHandZ leftFootX leftFootY leftFootZ rightFootX rightFootY rightFootZ'.split(' ')
const types = ['person','ball','pad','box']
const handKeys='active x y z vx vy vz body terrain load hit broken hold mode'.split(' ')
const handModes=['pull','swing','elastic']
export const hz = 30
export class Simulation {
  constructor(module) {
    this.core = new WebAssembly.Instance(module).exports
  }
  setup({halfX,halfZ,bodies,terrain=[],links=[]}) {
    if (![halfX,halfZ].every(n=>Number.isFinite(n)&&n>=1.5)) throw Error('Invalid arena')
    this.core.reset(halfX,halfZ)
    this.handView=null
    this.terrain = terrain.map(t=>({...t}))
    for(const t of this.terrain){
      const id=this.core.addTerrain(t.x,t.z,t.halfX??t.hx,t.halfZ??t.hz,t.top,!!t.climbable)
      if(id<0) throw Error('Invalid terrain')
      const {slopeX=0,slopeZ=0,friction=1,pace=1,bounce=0,launch=0,beltX=0,beltZ=0,
        travelX=0,travelY=0,travelZ=0,period=4,spin=0,disc=false,pivot=0,thickness=0}=t
      const hx=t.halfX??t.hx,hz=t.halfZ??t.hz
      if(![t.x,t.z,hx,hz,t.top,slopeX,slopeZ,friction,pace,bounce,launch,beltX,beltZ,travelX,travelY,travelZ,period,spin,pivot,thickness].every(Number.isFinite)
        || Math.abs(t.x)+hx+Math.abs(travelX)>halfX || Math.abs(t.z)+hz+Math.abs(travelZ)>halfZ
        || t.top+1e-8<Math.abs(travelY)+Math.abs(slopeX)*hx+Math.abs(slopeZ)*hz+thickness
        || Math.min(friction,pace,bounce,launch,pivot,thickness)<0 || bounce>1 || period<.2
        || (disc && hx!==hz) || (spin && !disc) || (pivot && (slopeX||slopeZ||travelY||t.top<.1))
        || (t.climbable && (disc||slopeX||slopeZ||travelX||travelY||travelZ||pivot||thickness))) throw Error('Invalid terrain settings')
      this.core.surface(id,slopeX,slopeZ,friction,pace,bounce,launch,beltX,beltZ)
      const rate=travelX||travelY||travelZ?2*Math.PI/period:0
      this.core.mechanism(id,travelX,travelY,travelZ,rate,spin,+disc,pivot,thickness)
      Object.assign(t,{id,halfX:hx,halfZ:hz})
    }
    this.bodies = bodies.map(({kind,x,z,r,yaw=0,y=0,mass=kind==="ball"?.5:1,friction=1})=>{
      if (![x,z,r,yaw,y].every(Number.isFinite) || y<0 || Math.abs(x)+r>halfX || Math.abs(z)+r>halfZ) throw Error('Invalid body')
      const id = this.core.spawn(types.indexOf(kind),x,z,r,yaw)
      if (id<0) throw Error('Invalid type, radius or capacity')
      if(y>0) this.core.setY(id,y)
      if(!Number.isFinite(mass+friction)||mass<.01||friction<0) throw Error('Invalid material')
      this.core.material(id,mass,friction)
      return {id,kind,r,mass,friction}
    })
    this.core.locateSupports()
    this.links=links.map(({a,b=-1,x=0,y=0,z=0,length,slack=false})=>{
      if(!Number.isInteger(a)||!Number.isInteger(b)||!this.core.link(a,b,x,y,z,length,+slack)) throw Error('Invalid link')
      return {a,b,x,y,z,length,slack}
    })
    this.sceneView=new Float64Array(this.core.memory.buffer,this.core.snapshotScene(),6*terrain.length+5*bodies.length)
    this.view = new Float64Array(this.core.memory.buffer,this.core.snapshot(),keys.length*bodies.length)
    this.climbView = new Float64Array(this.core.memory.buffer,this.core.snapshotClimb(),climbKeys.length*bodies.length)
    this.read()
    return this
  }
  read() {
    this.core.snapshot()
    let k=0
    for (const body of this.bodies) for (const key of keys) body[key]=this.view[k++]
    this.core.snapshotScene()
    k=0
    for(const t of this.terrain){
      t.x=this.sceneView[k++];t.top=this.sceneView[k++];t.z=this.sceneView[k++]
      t.slopeX=this.sceneView[k++];t.slopeZ=this.sceneView[k++];t.angle=this.sceneView[k++]
    }
    for(const b of this.bodies){
      b.support=this.sceneView[k++];b.slopeX=this.sceneView[k++];b.slopeZ=this.sceneView[k++]
      b.carryX=this.sceneView[k++];b.carryZ=this.sceneView[k++]
      b.gripScale=(this.terrain[b.support]?.friction??1)*b.friction
      b.grounded=b.support>=0 || (b.y<.0001 && b.vy<=0)
    }
    this.core.snapshotClimb()
    k=0
    for (const body of this.bodies) for (const key of climbKeys) body[key]=this.climbView[k++]
    if(this.handView){
      this.core.snapshotHands()
      for(const b of this.bodies) if(b.hands){
        let index=b.id*2*handKeys.length
        for(const h of b.hands) for(const key of handKeys) h[key]=this.handView[index++]
      }
    }
  }
  tune({inertia,instability}) { this.core.tune(inertia,instability) }
  input(id,{x=0,z=0,jump=false,hold=false,climb=false,climbMode=0,faceX=0,faceZ=0}={}) {
    this.core.inputClimb(id,x,z,+jump,+hold,+climb,climbMode)
    if(faceX || faceZ) this.core.face(id,faceX,faceZ)
  }
  cancel(id) { this.core.cancel(id) }
  // Shoulder-relative metres along world axes. Omit the offset to reach forward.
  hand(id,side,{x,y,z,hold=false,mode='pull',body,terrain,reach=.74,force=105,strength=0,axis}={}) {
    const b=this.bodies[id]
    if(!Number.isInteger(id)||b?.kind!=='person'||(side!==0&&side!==1)) return false
    if(body!==undefined&&(!Number.isInteger(body)||!this.bodies[body]||terrain!==undefined)) return false
    if(terrain!==undefined&&(!Number.isInteger(terrain)||!this.terrain[terrain])) return false
    const target=terrain!==undefined?16+terrain:body??-1
    if(x===undefined&&y===undefined&&z===undefined){x=b.fx*reach;z=b.fz*reach}
    if(!this.core.hand(id,side,x??0,y??0,z??0,+hold,handModes.indexOf(mode),target,
      reach,force,strength,axis?.x??0,axis?.y??0,axis?.z??0)) return false
    if(!this.handView) this.handView=new Float64Array(this.core.memory.buffer,this.core.snapshotHands(),2*handKeys.length*this.bodies.length)
    b.hands??=[{},{}]
    return true
  }
  releaseHand(id,side) {
    if(Number.isInteger(id) && this.bodies[id] && (side===0||side===1)) this.core.releaseHand(id,side)
  }
  beginClimb(id,mode=1) { const ok=!!this.core.beginClimb(id,mode); this.read(); return ok }
  endClimb(id) { this.core.endClimb(id); this.read() }
  attachClimbLimb(id,{limb,terrain=0,side=0,u=0,height=1}={}) {
    const terrainId=typeof terrain==='number'?terrain:(terrain.id??0)
    const ok=!!this.core.attachClimbLimb(id,limb,terrainId,side,u,height); this.read(); return ok
  }
  releaseClimbLimb(id,limb) { this.core.releaseClimbLimb(id,limb); this.read() }
  push(id,x,y,z) { this.core.impulse(id,x,y,z) }
  tick() { this.core.tick(); this.read() }
}
