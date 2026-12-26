// AssemblyScript. Metres, seconds, +Y up, +Z forward. No allocations after init.
export function trap(message:usize,file:usize,line:u32,column:u32): void { unreachable() }
const PERSON = 0, BALL = 1, PAD = 2, BOX = 3
const LIMIT = 16, TERRAIN_LIMIT = 32, STRIDE = 24, CLIMB_STRIDE = 16
const DT: f64 = 1.0 / 90
const GRAVITY: f64 = 18
let width: f64 = 8, depth: f64 = 5, count: i32 = 0, terrainCount: i32 = 0
let inertia: f64 = .4, instability: f64 = .4

@inline function limit(x: f64, bound: f64): f64 { return min(bound, max(-bound,x)) }
@inline function clampRange(x:f64,lo:f64,hi:f64):f64 { return min(hi,max(lo,x)) }
@inline function len(x: f64, z: f64): f64 { return Math.sqrt(x*x+z*z) }
@inline function unit(x: f64): f64 { return isFinite(x) ? max(0.,min(x,1.)) : 0. }

class Body {
  kind: i32 = 0
  r: f64 = 0
  inv: f64 = 1
  x: f64 = 0
  y: f64 = 0
  z: f64 = 0
  vx: f64 = 0
  vy: f64 = 0
  vz: f64 = 0
  // The lean is a two-axis angular spring, in world space.
  tx: f64 = 0
  tz: f64 = 0
  wx: f64 = 0
  wz: f64 = 0
  fx: f64 = 0
  fz: f64 = 1
  ix: f64 = 0
  iz: f64 = 0
  aimX: f64 = 0
  aimZ: f64 = 0
  grip: i32 = -1
  holders: i32 = 0
  hold: bool = false
  jump: bool = false
  queued: f64 = 0
  stumble: f64 = 0
  down: f64 = 0
  hit: f64 = 0
  land: f64 = 0
  kick: f64 = 0
  climbIntent: bool = false
  climbLock: bool = false
  hands: i32 = 0
  swinging: bool = false
  support: i32 = -1
  wasOn: i32 = -1
  carried: i32 = -1
  oldY: f64 = 0
  friction: f64 = 1
  carryX: f64 = 0
  carryZ: f64 = 0
  slopeX: f64 = 0
  slopeZ: f64 = 0
  get standing(): bool { return this.support>=0 || (this.y<.0001 && this.vy<=0.) }

  get height(): f64 {
    if (this.kind == BALL || this.kind == BOX) return 2*this.r
    if (this.kind == PAD) return 1.25
    return 1.76 - .83 * unit((len(this.tx,this.tz)-.37)/1.01)
  }

  shock(dx: f64, dz: f64): void {
    const speed = len(dx,dz)
    this.hit = max(this.hit,speed)
    if (this.kind != PERSON || speed < .35) return
    const scale = .65+1.4*instability
    this.wx += dx*scale
    this.wz += dz*scale
    this.stumble = max(this.stumble,unit((speed-1.6)*(.09+instability*.21)))
    if (speed*(.5+instability) > 6.7 && this.down <= 0.) {
      this.down = .18+.24*instability
      this.grip = -1
    }
  }

  drive(): void {
    const ground=this.standing
    const floor=this.support
    let grip:f64=1.,pace:f64=1.,cx:f64=0.,cz:f64=0.
    if(floor>=0 && floor<terrainCount){
      const t=terrains[floor]
      grip=t.friction
      pace=t.pace
      cx=t.vx+t.beltX
      cz=t.vz+t.beltZ
      if(t.spin!=0.){
        // Use the finite arc per substep so a stationary passenger cannot
        // spiral outwards over many rotations.
        const dx=this.x-t.x+t.vx*DT,dz=this.z-t.z+t.vz*DT
        const sn=Math.sin(t.spin*DT),cs=Math.cos(t.spin*DT)-1.
        cx+=(cs*dx-sn*dz)/DT
        cz+=(sn*dx+cs*dz)/DT
      }
      // Horizontal component of gravity projected onto the tangent plane.
      const k=GRAVITY*DT/(1.+t.sx*t.sx+t.sz*t.sz)
      this.vx-=t.sx*k
      this.vz-=t.sz*k
      this.slopeX=t.sx
      this.slopeZ=t.sz
    } else {
      this.slopeX=this.slopeZ=0.
      if(floor>=TERRAIN_LIMIT){
        const crate=bodies[floor-TERRAIN_LIMIT]
        cx=crate.vx;cz=crate.vz
      }
    }
    // Transfer acceleration of the support while the shoes have static grip.
    // Detaching retains the last world velocity, including takeoff momentum.
    if(this.kind==PERSON && floor>=0 && floor<terrainCount && grip>=.5 && this.down<=0.){
      if(this.carried==floor){
        this.vx+=cx-this.carryX
        this.vz+=cz-this.carryZ
      } else if(this.carried<0 && this.oldY==this.y && this.vy==0.){
        this.vx+=cx-terrains[floor].beltX
        this.vz+=cz-terrains[floor].beltZ
      }
    }
    this.carried=floor
    this.carryX=cx;this.carryZ=cz
    if (this.kind == BALL || this.kind == BOX) {
      const rate=this.kind==BOX ? 8. : .94
      const amount=min(1.,DT*(ground ? rate*grip*this.friction : .12))
      this.vx+=(cx-this.vx)*amount
      this.vz+=(cz-this.vz)*amount
      return
    }
    const input = len(this.ix,this.iz)
    const prone = this.down > 0.
    if (this.queued > 0 && ground && !prone) {
      this.vy = 5.85 + this.vy
      this.support=-1
      this.queued = 0
    }
    this.queued = max(0.,this.queued-DT)
    if (!prone && this.grip<0 && (this.aimX!=0. || this.aimZ!=0.)) {
      this.fx=this.aimX
      this.fz=this.aimZ
    } else if (input > .02 && !prone && this.grip < 0) {
      const angle = Math.atan2(this.ix*this.fz-this.iz*this.fx,this.ix*this.fx+this.iz*this.fz)
      const turn = limit(angle,DT*17.)
      const c = Math.cos(turn), s = Math.sin(turn)
      const fx = this.fx*c+this.fz*s
      this.fz = this.fz*c-this.fx*s
      this.fx = fx
    }
    const speed: f64 = this.grip < 0 ? 4.65 : 3.65
    let ax = this.ix*speed*pace+cx-this.vx, az = this.iz*speed*pace+cz-this.vz
    const power = input > .02 ? (42.-31.*inertia) : (46.-40.*inertia)
    const brace: f64 = this.holders>0 && input<.02 ? .23 : 1.
    const traction = (this.swinging && input<.02 ? 0. : ground ? brace*grip*this.friction : .27)*(prone ? .065 : 1.-.84*this.stumble)
    const ratio = min(1., power*traction*DT / max(.0001,len(ax,az)))
    ax *= ratio
    az *= ratio
    this.vx += ax
    this.vz += az
    // Starting leans into the run. Braking lets the chest overshoot the feet.
    const sign: f64 = (this.vx*ax+this.vz*az < 0.) ? -.44 : .43
    this.wx += ax*sign
    this.wz += az*sign
    const stiffness = 145.-81.*instability
    const damping = 19.-11.*instability
    const norm = max(.01,len(this.tx,this.tz))
    const pull = prone ? 1.44/norm : 0.
    const bias = prone ? 0. : .037
    this.wx += (((this.vx-cx)*bias+this.tx*(pull-1))*stiffness-this.wx*damping)*DT
    this.wz += (((this.vz-cz)*bias+this.tz*(pull-1))*stiffness-this.wz*damping)*DT
    this.tx += this.wx*DT
    this.tz += this.wz*DT
    if (len(this.tx,this.tz) > 1.46) {
      const k = 1.46/len(this.tx,this.tz)
      this.tx *= k
      this.tz *= k
      this.wx *= .2
      this.wz *= .2
    }
    this.stumble = max(0.,this.stumble-DT/(.23+.6*instability))
    this.down = max(0.,this.down-DT)
    this.kick = max(0.,this.kick-DT)
  }

  // Resolve the release in the basis of the grip. A sideways sweep
  // contributes sideways speed, but a backpedal cannot throw through the holder.
  release(b:Body,nx:f64,nz:f64): void {
    const light=b.kind==BALL
    const forward=this.vx*nx+this.vz*nz
    const side=this.vx*nz-this.vz*nx
    const swing=(b.vx-this.vx)*nz-(b.vz-this.vz)*nx
    const pace=unit(len(this.vx,this.vz)/3.65)
    const sweep=limit(side*1.65+swing*.83,light?9.:7.4)
    const lift=unit(max(0.,this.vy)/5.)
    const running=max(0.,forward)
    const outgoing=(light?7.3:5.35)+running*1.32+min(0.,forward)*.57
    const power=unit(pace*.85+abs(sweep)*.092+lift*.56)
    const radial=outgoing*(1.-unit(abs(sweep)/8.)*.61)
    const vx=nx*radial+nz*sweep, vz=nz*radial-nx*sweep
    const dx=vx-b.vx,dz=vz-b.vz
    b.vx=vx
    b.vz=vz
    b.vy=(light?2.45:1.55)+power*(light?1.9:2.55)+lift*1.6
    b.shock(dx,dz)
    // A fast heave briefly interrupts the other player's ground drive.
    if (!light) b.stumble=max(b.stumble,power*.94)
    this.vx-=dx*.29/b.inv
    this.vz-=dz*.29/b.inv
    this.wx+=nx*(.9+power)+nz*sweep*.16
    this.wz+=nz*(.9+power)-nx*sweep*.16
    this.grip=-1
    this.kick=.17+power*.11
  }

  reach(): void {
    if (this.down > 0. || this.hands!=0) return
    if (this.grip < 0 && this.hold) {
      let best: f64 = 2.
      for (let j=0; j<count; j++) {
        const b = bodies[j]
        if (b == this || b.kind == PAD || b.kind == BOX) continue
        const dx = b.x-this.x, dz = b.z-this.z
        const d = len(dx,dz)
        const dot = (dx*this.fx+dz*this.fz)/max(.001,d)
        if (d > b.r+.89 || dot < .12 || b.y > this.y+1.32 || b.y+b.height < this.y+.39) continue
        const rank = d-.36*dot
        if (rank < best) { best = rank; this.grip = j }
      }
    }
    if (this.grip < 0) return
    const b = bodies[this.grip]
    const dx = b.x-this.x, dz = b.z-this.z, d = len(dx,dz)
    const light = b.kind == BALL
    if (d > b.r+1.04 || abs(b.y-this.y) > 1.32 || d<.001) { this.grip = -1; return }
    const nx=dx/d, nz=dz/d
    this.fx=nx
    this.fz=nz
    if (!this.hold) {
      this.release(b,nx,nz)
      return
    }
    // Rotate around the holder along an arc. A linear spring driven through
    // the torso can strand the ball behind the character on a sharp reversal.
    let tangent: f64=0.
    const aimed=this.aimX!=0. || this.aimZ!=0.
    if (light && b.holders<2 && (aimed || len(this.ix,this.iz)>.02)) {
      const ax=aimed?this.aimX:this.ix,az=aimed?this.aimZ:this.iz
      const angle=Math.atan2(ax*nz-az*nx,ax*nx+az*nz)
      tangent=limit(angle*13.,8.6)*d
    }
    const reach = this.r+b.r+(light?.044:.072)
    const s = DT/(this.inv+b.inv)
    const gain: f64=light?39.:25.
    const radial=(reach-d)*(light?16.:11.)
    const jx=limit((nx*radial+nz*tangent+this.vx-b.vx)*gain,158.)*s
    const jz=limit((nz*radial-nx*tangent+this.vz-b.vz)*gain,158.)*s
    this.vx -= jx*this.inv
    this.vz -= jz*this.inv
    b.vx += jx*b.inv
    b.vz += jz*b.inv
    if (light) b.vy += (GRAVITY/max(1,b.holders)+(this.y+1.01-b.r-b.y)*240.+(this.vy-b.vy)*26.)*DT
  }

  walls(): void {
    const mx = width-this.r, mz = depth-this.r
    let dx: f64 = 0, dz: f64 = 0
    const bounce: f64 = this.kind == PERSON ? 1.29 : 1.78
    if (abs(this.x)>mx && this.x*this.vx>0.) dx = -this.vx*bounce
    if (abs(this.z)>mz && this.z*this.vz>0.) dz = -this.vz*bounce
    this.x = limit(this.x,mx)
    this.z = limit(this.z,mz)
    this.vx += dx
    this.vz += dz
    if (dx != 0. || dz != 0.) this.shock(dx,dz)
    if (this.y <= 0.) {
      this.y = 0.
      if (this.vy < 0.) {
        this.land = max(this.land,-this.vy)
        this.vy = this.kind == BALL && this.vy < -.82 ? -this.vy*.63 : 0.
      }
    }
  }
}

// Terrain is kept outside the body list. It has a solid rectangular footprint,
// a walkable top and optional climbable vertical sides.
class Terrain {
  x: f64 = 0
  z: f64 = 0
  hx: f64 = 0
  hz: f64 = 0
  top: f64 = 0
  climbable: bool = false
  sx:f64=0
  sz:f64=0
  friction:f64=1
  pace:f64=1
  bounce:f64=0
  launch:f64=0
  beltX:f64=0
  beltZ:f64=0
  spin:f64=0
  disc:bool=false
  baseX:f64=0
  baseZ:f64=0
  baseY:f64=0
  travelX:f64=0
  travelY:f64=0
  travelZ:f64=0
  rate:f64=0
  vx:f64=0
  vz:f64=0
  vy:f64=0
  pivot:f64=0
  tiltRate:f64=0
  angle:f64=0
  phase:f64=0
  thickness:f64=0

  heightAt(x:f64,z:f64):f64 {
    return this.top+limit(x-this.x,this.hx)*this.sx+limit(z-this.z,this.hz)*this.sz
  }
  advance(id:i32):void {
    this.phase+=DT
    if(this.rate!=0.){
      const u=Math.sin(this.phase*this.rate)
      const x=this.baseX+this.travelX*u,y=this.baseY+this.travelY*u,z=this.baseZ+this.travelZ*u
      this.vx=(x-this.x)/DT;this.vy=(y-this.top)/DT;this.vz=(z-this.z)/DT
      this.x=x;this.top=y;this.z=z
    }
    if(this.pivot>0.){
      let load:f64=0.
      for(let j=0;j<count;j++){
        const b=bodies[j]
        if(b.support==id && b.inv>0.) load+=(b.x-this.x)/b.inv
      }
      this.tiltRate+=(-load*this.pivot-5.*this.sx-3.6*this.tiltRate)*DT
      const maxSlope=min(.55,(this.top-max(this.thickness,.06))/this.hx)
      this.sx=limit(this.sx+this.tiltRate*DT,maxSlope)
      if(abs(this.sx)>=maxSlope) this.tiltRate=0.
    }
    this.angle+=this.spin*DT
  }
}

// Limb anchors are a compact host-facing layer. The core only needs the four
// world-space points to solve the body constraint. Rendering can choose its own
// hand and foot geometry.
class ClimbRig {
  mode: i32 = 0 // 0 free, 1 simple, 2 decomposed
  terrain: i32 = -1
  side: i32 = 0 // 0 +X, 1 -X, 2 +Z, 3 -Z
  mask: i32 = 0
  y: f64 = 0
  tangent: f64 = 0
  a0x: f64 = 0; a0y: f64 = 0; a0z: f64 = 0
  a1x: f64 = 0; a1y: f64 = 0; a1z: f64 = 0
  a2x: f64 = 0; a2y: f64 = 0; a2z: f64 = 0
  a3x: f64 = 0; a3y: f64 = 0; a3z: f64 = 0
}

const bodies = new StaticArray<Body>(LIMIT)
const data = new StaticArray<f64>(LIMIT*STRIDE)
const climbData = new StaticArray<f64>(LIMIT*CLIMB_STRIDE)
const terrains = new StaticArray<Terrain>(TERRAIN_LIMIT)
const rigs = new StaticArray<ClimbRig>(LIMIT)
for (let i=0;i<LIMIT;i++) { bodies[i] = new Body(); rigs[i] = new ClimbRig() }
for (let i=0;i<TERRAIN_LIMIT;i++) terrains[i] = new Terrain()

function sideNormal(side:i32): f64 { return side==0 ? 1. : side==1 ? -1. : 0. }
function sideNormalZ(side:i32): f64 { return side==2 ? 1. : side==3 ? -1. : 0. }
function sideTangentX(side:i32): f64 { return side==2 || side==3 ? 1. : 0. }
function sideTangentZ(side:i32): f64 { return side==0 || side==1 ? 1. : 0. }

function anchorSet(r:ClimbRig,limb:i32,x:f64,y:f64,z:f64):void {
  if(limb==0){r.a0x=x;r.a0y=y;r.a0z=z}
  else if(limb==1){r.a1x=x;r.a1y=y;r.a1z=z}
  else if(limb==2){r.a2x=x;r.a2y=y;r.a2z=z}
  else {r.a3x=x;r.a3y=y;r.a3z=z}
}
function anchorX(r:ClimbRig,limb:i32):f64 { return limb==0?r.a0x:limb==1?r.a1x:limb==2?r.a2x:r.a3x }
function anchorY(r:ClimbRig,limb:i32):f64 { return limb==0?r.a0y:limb==1?r.a1y:limb==2?r.a2y:r.a3y }
function anchorZ(r:ClimbRig,limb:i32):f64 { return limb==0?r.a0z:limb==1?r.a1z:limb==2?r.a2z:r.a3z }

function findClimbSurface(b:Body):i32 {
  let best=-1, bestD=1.0
  for(let i=0;i<terrainCount;i++){
    const t=terrains[i]
    // Once the feet reach the top plane, the next frame belongs to the
    // platform. This also prevents a held climb button from re-attaching.
    if(!t.climbable || b.y>=t.top-.04 || b.y>t.top+1.65) continue
    const dx=b.x-t.x,dz=b.z-t.z
    const nx=abs(abs(dx)-t.hx), nz=abs(abs(dz)-t.hz)
    if(abs(dz)<=t.hz+.42 && nx<bestD) {best=i;bestD=nx}
    if(abs(dx)<=t.hx+.42 && nz<bestD) {best=i;bestD=nz}
  }
  return best
}

function chooseSide(b:Body,t:Terrain):i32 {
  const dx=b.x-t.x,dz=b.z-t.z
  const nx=abs(abs(dx)-t.hx),nz=abs(abs(dz)-t.hz)
  if(nx<=nz) return dx>=0. ? 0 : 1
  return dz>=0. ? 2 : 3
}

function setWallPosition(b:Body,r:ClimbRig,t:Terrain):void {
  const normalX=sideNormal(r.side),normalZ=sideNormalZ(r.side)
  if(r.side==0 || r.side==1) {
    b.x=t.x+normalX*(t.hx+.45)
    const half=t.hz-.24
    b.z=clampRange(t.z+r.tangent,t.z-half,t.z+half)
  } else {
    const half=t.hx-.24
    b.x=clampRange(t.x+r.tangent,t.x-half,t.x+half)
    b.z=t.z+normalZ*(t.hz+.45)
  }
}

function tangentOf(r:ClimbRig,x:f64,z:f64,t:Terrain):f64 {
  return r.side==0 || r.side==1 ? z-t.z : x-t.x
}

function beginClimbBody(id:i32,mode:i32):bool {
  const b=bodies[id], r=rigs[id]
  if(b.kind!=PERSON || mode<1 || mode>2) return false
  const ti=findClimbSurface(b)
  if(ti<0) return false
  const t=terrains[ti]
  clearHands(id)
  r.mode=mode;r.terrain=ti;r.side=chooseSide(b,t);r.mask=0
  r.y=max(b.y,.02);r.tangent=tangentOf(r,b.x,b.z,t)
  setWallPosition(b,r,t)
  b.vx=b.vy=b.vz=0.
  b.support=-1
  return true
}

function climbDrive(id:i32):void {
  const b=bodies[id],r=rigs[id]
  if(r.mode<=0 || r.terrain<0 || r.terrain>=terrainCount) return
  const t=terrains[r.terrain]
  if(r.mode==1) {
    r.y=clampRange(r.y+b.iz*2.35*DT,.02,t.top+1.18)
    r.tangent=clampRange(r.tangent+b.ix*1.35*DT,-(r.side==0||r.side==1?t.hz-.24:t.hx-.24),r.side==0||r.side==1?t.hz-.24:t.hx-.24)
  } else if(r.mask!=0) {
    let sy:f64=0.,st:f64=0.,n:f64=0.
    for(let limb=0;limb<4;limb++) if((r.mask&(1<<limb))!=0) {
      const at=tangentOf(r,anchorX(r,limb),anchorZ(r,limb),t)
      const offT=limb==0?-.18:limb==1?.18:limb==2?-.13:.13
      sy+=anchorY(r,limb)-(limb<2?1.18:.12)
      st+=at-offT;n+=1.
    }
    r.y=clampRange(sy/n,.02,t.top+1.18)
    const half=r.side==0||r.side==1?t.hz-.24:t.hx-.24
    r.tangent=clampRange(st/n,-half,half)
  } else {
    r.y=clampRange(r.y+b.iz*2.1*DT,.02,t.top+1.18)
    const half=r.side==0||r.side==1?t.hz-.24:t.hx-.24
    r.tangent=clampRange(r.tangent+b.ix*1.2*DT,-half,half)
  }
  if(r.y>=t.top+1.12 && b.iz>.1) {
    r.mode=0;r.mask=0;b.climbLock=true;b.y=t.top;b.vy=0.;b.x=t.x;b.z=t.z
    return
  }
  b.support=-1;b.y=r.y;b.vx=b.vy=b.vz=0.;b.tx=b.tz=b.wx=b.wz=0.
  setWallPosition(b,r,t)
}

// Contact is evaluated against the current surface, not a global ground plane.
function terrainCollide(b:Body):void {
  for(let i=0;i<terrainCount;i++){
    const t=terrains[i], dx=b.x-t.x,dz=b.z-t.z
    const radius=t.disc?len(dx,dz):0.
    const px=t.hx+b.r-abs(dx),pz=t.hz+b.r-abs(dz)
    if(px<=0. || pz<=0. || (t.disc && radius>=t.hx+b.r)) continue
    const top=t.heightAt(b.x,b.z)
    const bottom=t.thickness>0.?top-t.thickness:0.
    if(b.y+b.height<=bottom) continue
    const relX=b.vx-t.vx,relZ=b.vz-t.vz
    const surfaceV=t.vy+t.sx*relX+t.sz*relZ+t.tiltRate*dx
    const vertical=b.vy-surfaceV
    const rest=b.wasOn==i || b.support==i
    if(b.support==i && b.vy>surfaceV+.1) b.support=-1
    const edge=t.disc?radius-t.hx:max(abs(dx)-t.hx,abs(dz)-t.hz)
    const inside=edge<=.001
    // Cross the top from above, follow an existing slope or step up a low lip.
    const step=b.kind==PERSON && top-b.oldY<=.165 && b.vy<=0.
    if(b.support==i && edge>0.) b.support=-1
    const crossing=b.oldY>=top-surfaceV*DT-.005 && vertical<=.001
    if(inside && (rest || step || crossing) && b.y<=top+(rest?.11:.001)){
      const hit=max(0.,-vertical)
      b.y=top
      b.land=max(b.land,hit)
      const rebound=max(t.launch,hit>.82?hit*t.bounce:0.)
      if(rebound>0. && (!rest || t.launch>0.)){
        b.vy=surfaceV+rebound
        b.support=-1
      } else {
        b.vy=surfaceV
        b.support=i
        b.slopeX=t.sx;b.slopeZ=t.sz
      }
      continue
    }
    const outward=t.disc?dx*relX+dz*relZ:(px<pz?dx*relX:dz*relZ)
    if(b.y>=top-.0001 || (edge>0. && (rest || step || crossing || b.oldY>=top-.04 || (b.vy<0. && outward>0.)))) continue
    if(t.thickness>0. && b.oldY+b.height<=bottom-t.vy*DT+.005 && b.vy>t.vy){
      b.y=bottom-b.height;b.vy=t.vy
      continue
    }
    let nx:f64=0.,nz:f64=0.,penetration:f64=0.
    if(t.disc && radius>.001){nx=dx/radius;nz=dz/radius;penetration=t.hx+b.r-radius}
    else if(px<pz){nx=dx>=0.?1.:-1.;penetration=px}
    else {nz=dz>=0.?1.:-1.;penetration=pz}
    b.x+=nx*penetration;b.z+=nz*penetration
    const incoming=max(0.,-relX*nx-relZ*nz)
    const impulse=incoming*(1.+t.bounce)
    b.vx+=nx*impulse;b.vz+=nz*impulse
    if(impulse>0.) b.shock(nx*impulse,nz*impulse)
  }
}

// A fixed-length strut (pendulum) or maximum length cable. End B can be
// another body or a world anchor. Attachment points are at body centres.
class Link {
  a:i32=0
  b:i32=-1
  x:f64=0
  y:f64=0
  z:f64=0
  length:f64=1
  slack:bool=false
  solve():void {
    const a=bodies[this.a], other=this.b>=0
    const b=other?bodies[this.b]:a
    const dx=a.x-(other?b.x:this.x), dz=a.z-(other?b.z:this.z)
    const dy=a.y+a.height*.5-(other?b.y+b.height*.5:this.y)
    const d=Math.sqrt(dx*dx+dy*dy+dz*dz)
    if(d<.00001 || (this.slack && d<this.length)) return
    const nx=dx/d,ny=dy/d,nz=dz/d
    const w=other?b.inv:0.,sum=a.inv+w
    const move=(d-this.length)/sum
    let speed=a.vx*nx+a.vy*ny+a.vz*nz
    if(other) speed-=b.vx*nx+b.vy*ny+b.vz*nz
    const j=(this.slack?max(0.,speed):speed)/sum
    a.x-=nx*move*a.inv;a.y-=ny*move*a.inv;a.z-=nz*move*a.inv
    a.vx-=nx*j*a.inv;a.vy-=ny*j*a.inv;a.vz-=nz*j*a.inv
    if(other){
      b.x+=nx*move*w;b.y+=ny*move*w;b.z+=nz*move*w
      b.vx+=nx*j*w;b.vy+=ny*j*w;b.vz+=nz*j*w
    }
  }
}
let linkCount:i32=0
const links=new StaticArray<Link>(LIMIT)
for(let i=0;i<LIMIT;i++) links[i]=new Link()
export function link(a:i32,b:i32,x:f64,y:f64,z:f64,length:f64,slack:bool):bool {
  if(linkCount>=LIMIT || a<0 || a>=count || b< -1 || b>=count || b==a ||
    bodies[a].inv==0. || !isFinite(x+y+z+length) || length<.1) return false
  const l=links[linkCount++]
  l.a=a;l.b=b;l.x=x;l.y=y;l.z=z;l.length=length;l.slack=slack
  return true
}

export function reset(halfX:f64,halfZ:f64): void {
  for(let i=0;i<count;i++) clearHands(i)
  count = 0
  terrainCount = 0
  linkCount = 0
  width = halfX
  depth = halfZ
  // Terrain is part of the next setup, so reset also clears old platforms.
  for(let i=0;i<TERRAIN_LIMIT;i++) terrains[i].climbable=false
  for(let i=0;i<LIMIT;i++) {
    const r=rigs[i]
    r.mode=0;r.terrain=-1;r.mask=r.side=0;r.y=0.;r.tangent=0.
    for(let k=0;k<4;k++) anchorSet(r,k,0.,0.,0.)
  }
}

export function addTerrain(x:f64,z:f64,hx:f64,hz:f64,top:f64,climbable:bool): i32 {
  if(terrainCount>=TERRAIN_LIMIT || !isFinite(x+z+hx+hz+top) || hx<.2 || hz<.2 || top<0.) return -1
  const t=terrains[terrainCount]
  t.x=x;t.z=z;t.hx=hx;t.hz=hz;t.top=top;t.climbable=climbable
  t.baseX=x;t.baseY=top;t.baseZ=z
  t.friction=t.pace=1.
  t.disc=false
  t.angle=t.phase=t.thickness=t.tiltRate=t.pivot=t.sx=t.sz=t.spin=0.
  t.vx=t.vy=t.vz=t.travelX=t.travelY=t.travelZ=t.rate=0.
  t.bounce=t.launch=t.beltX=t.beltZ=0.
  return terrainCount++
}
export function surface(id:i32,sx:f64,sz:f64,friction:f64,pace:f64,bounce:f64,launch:f64,beltX:f64,beltZ:f64):void {
  const t=terrains[id]
  t.sx=sx;t.sz=sz;t.friction=friction;t.pace=pace
  t.bounce=bounce;t.launch=launch;t.beltX=beltX;t.beltZ=beltZ
}
export function mechanism(id:i32,x:f64,y:f64,z:f64,rate:f64,spin:f64,disc:bool,pivot:f64,thickness:f64):void {
  const t=terrains[id]
  t.travelX=x;t.travelY=y;t.travelZ=z;t.rate=rate;t.spin=spin
  t.disc=disc;t.pivot=pivot;t.thickness=thickness
}
export function material(id:i32,mass:f64,friction:f64):void {
  const b=bodies[id]
  if(b.kind!=PAD) b.inv=1./mass
  b.friction=friction
}
export function tune(slide:f64,balance:f64): void {
  inertia = unit(slide)
  instability = unit(balance)
}
export function spawn(kind:i32,x:f64,z:f64,r:f64,yaw:f64): i32 {
  if (count >= LIMIT || kind<0 || kind>3 || r<.1 || r>1.) return -1
  const b = bodies[count]
  b.kind = kind
  b.inv = kind == PAD ? 0. : kind == BALL ? 2. : 1.
  b.r = r
  b.x = x
  b.z = z
  b.aimX=b.aimZ=0.
  b.y = b.vx = b.vy = b.vz = b.ix = b.iz = 0.
  b.tx = b.tz = b.wx = b.wz = b.queued = b.kick = 0.
  b.stumble = b.down = b.hit = b.land = 0.
  b.climbIntent=false;b.climbLock=false;b.support=b.wasOn=b.carried=-1
  b.oldY=b.carryX=b.carryZ=b.slopeX=b.slopeZ=0.
  b.friction=1.
  b.fx = Math.sin(yaw)
  b.fz = Math.cos(yaw)
  b.jump = b.hold = false
  b.grip = -1
  b.holders = 0
  return count++
}
export function locateSupports():void {
  for(let i=0;i<count;i++){
    const b=bodies[i]
    if(!b.inv) continue
    for(let j=0;j<terrainCount;j++){
      const t=terrains[j]
      if(t.launch>0. || abs(t.heightAt(b.x,b.z)-b.y)>.00001) continue
      if(abs(b.x-t.x)>t.hx || abs(b.z-t.z)>t.hz || (t.disc && len(b.x-t.x,b.z-t.z)>t.hx)) continue
      b.support=j;b.oldY=b.y;b.slopeX=t.sx;b.slopeZ=t.sz
      break
    }
  }
}
export function setY(i:i32,y:f64): void {
  if(i<0 || i>=count || !isFinite(y) || y<0.) return
  bodies[i].y=y
}
function setInput(i:i32,x:f64,z:f64,jump:bool,hold:bool,climb:bool,climbMode:i32): void {
  if (i<0 || i>=count || bodies[i].kind!=PERSON) return
  const b = bodies[i]
  b.aimX=b.aimZ=0.
  x = isFinite(x) ? limit(x,1.) : 0.
  z = isFinite(z) ? limit(z,1.) : 0.
  const scale = 1./max(1.,len(x,z))
  b.ix = x*scale
  b.iz = z*scale
  if (jump && !b.jump) b.queued = .14
  b.jump = jump
  b.hold = hold
  b.climbIntent = climb
  if(!climb) b.climbLock=false
  if(climbMode>0 && rigs[i].mode==0) beginClimbBody(i,climbMode)
}
export function input(i:i32,x:f64,z:f64,jump:bool,hold:bool): void { setInput(i,x,z,jump,hold,false,0) }
export function inputClimb(i:i32,x:f64,z:f64,jump:bool,hold:bool,climb:bool,climbMode:i32): void {
  setInput(i,x,z,jump,hold,climb,climbMode)
}
// Optional facing independent of travel for the over-the-shoulder controller.
export function face(i:i32,x:f64,z:f64): void {
  if(i<0 || i>=count || bodies[i].kind!=PERSON) return
  const d=len(x,z)
  if(!isFinite(d) || d<.001) return
  bodies[i].aimX=x/d
  bodies[i].aimZ=z/d
}
export function cancel(i:i32): void {
  if(i<0 || i>=count) return
  clearHands(i)
  const b=bodies[i]
  b.grip=-1
  b.hold=b.jump=false
  b.aimX=b.aimZ=0.
  b.ix=b.iz=b.queued=0.
  b.climbIntent=false
  rigs[i].mode=0;rigs[i].mask=0;rigs[i].terrain=-1
}

export function beginClimb(i:i32,mode:i32): bool { return i>=0 && i<count ? beginClimbBody(i,mode) : false }
export function endClimb(i:i32): void {
  if(i<0 || i>=count) return
  rigs[i].mode=0;rigs[i].mask=0;rigs[i].terrain=-1
}

// limb 0/1 are left/right hands, 2/3 are left/right feet. u is normalized
// along the selected side and y is an absolute world height.
export function attachClimbLimb(i:i32,limb:i32,terrain:i32,side:i32,u:f64,y:f64): bool {
  if(i<0 || i>=count || limb<0 || limb>3 || terrain<0 || terrain>=terrainCount || side<0 || side>3) return false
  const b=bodies[i],t=terrains[terrain],r=rigs[i]
  if(b.kind!=PERSON || !t.climbable || !isFinite(u+y)) return false
  if(r.mode==0){r.mode=2;r.terrain=terrain;r.side=side;r.y=b.y;r.tangent=tangentOf(r,b.x,b.z,t)}
  if(r.terrain!=terrain || r.side!=side) return false
  clearHands(i)
  const normalX=sideNormal(side),normalZ=sideNormalZ(side)
  const half=side==0||side==1?t.hz-.24:t.hx-.24
  const tangent=clampRange(u,-1.,1.)*half
  const ax=side==0||side==1?t.x+normalX*(t.hx+.02):t.x+tangent
  const az=side==0||side==1?t.z+tangent:t.z+normalZ*(t.hz+.02)
  anchorSet(r,limb,ax,clampRange(y,.02,t.top+1.3),az)
  r.mask|=1<<limb
  return true
}
export function releaseClimbLimb(i:i32,limb:i32): void {
  if(i<0 || i>=count || limb<0 || limb>3) return
  rigs[i].mask &= ~(1<<limb)
}
// For rules and local tests, never a network input.
export function impulse(i:i32,x:f64,y:f64,z:f64): void {
  if (i<0 || i>=count || !isFinite(x+y+z)) return
  const b = bodies[i]
  if (!b.inv) return
  x = limit(x,12.)*b.inv
  z = limit(z,12.)*b.inv
  b.vx += x
  if(y>0.) b.support=-1
  b.vy += limit(y,8.)*b.inv
  b.vz += z
  b.shock(x,z)
}

// A pad striking a carried prop loads the holder only if they are driving into
// the same contact. Glancing blows and spinning a ball in place are cushioned.
function transmit(ball:Body,nx:f64,nz:f64,closing:f64):void {
  if(!ball.holders || closing<1.6) return
  for(let i=0;i<count;i++){
    const p=bodies[i]
    if(p.grip<0 || bodies[p.grip]!=ball) continue
    const approach=-(p.vx*nx+p.vz*nz)
    const load=unit(-(p.fx*nx+p.fz*nz))
    const force=min(approach,closing)*load
    if(force<1.65) continue
    const recoil=force*1.56
    p.vx+=recoil*nx
    p.vz+=recoil*nz
    p.shock(recoil*nx,recoil*nz)
  }
}

// Upright crates retain their flat faces for stacking and pushing.
function boxContact(a:Body,b:Body,ia:i32,ib:i32):void {
  const x=b.x-a.x,z=b.z-a.z,y=b.y+b.height*.5-a.y-a.height*.5
  const px=a.r+b.r-abs(x),pz=a.r+b.r-abs(z),py=(a.height+b.height)*.5-abs(y)
  if(min(px,min(py,pz))<=0.) return
  let nx:f64=0.,ny:f64=0.,nz:f64=0.
  if(py<=min(px,pz)) ny=y>=0.?1.:-1.
  else if(px<pz) nx=x>=0.?1.:-1.
  else nz=z>=0.?1.:-1.
  // A resting lower box transfers vertical load into its support.
  const wa=ny>0. && a.standing ? 0. : a.inv
  const wb=ny<0. && b.standing ? 0. : b.inv
  const sum=wa+wb
  if(sum<=0.) return
  const c=min(py,min(px,pz))/sum
  a.x-=nx*c*wa;a.y-=ny*c*wa;a.z-=nz*c*wa
  b.x+=nx*c*wb;b.y+=ny*c*wb;b.z+=nz*c*wb
  const speed=(a.vx-b.vx)*nx+(a.vy-b.vy)*ny+(a.vz-b.vz)*nz
  if(speed<0.) return
  const j=speed*(a.kind==BALL || b.kind==BALL ? (speed>1.?1.34:1.) : 1.)/sum
  a.vx-=nx*j*wa;a.vy-=ny*j*wa;a.vz-=nz*j*wa
  b.vx+=nx*j*wb;b.vy+=ny*j*wb;b.vz+=nz*j*wb
  if(ny!=0.){
    const upper=ny>0.?b:a, lower=ny>0.?a:b
    if(lower.kind==BOX && upper.vy<=lower.vy+.001){
      upper.support=TERRAIN_LIMIT+(ny>0.?ia:ib)
      upper.land=max(upper.land,speed)
    }
  } else {
    a.shock(-nx*j*wa,-nz*j*wa);b.shock(nx*j*wb,nz*j*wb)
  }
}
function contact(a:Body,b:Body,ia:i32,ib:i32): void {
  if(a.kind==BOX || b.kind==BOX){boxContact(a,b,ia,ib);return}
  let dx = b.x-a.x, dz = b.z-a.z
  const r = a.r+b.r
  if (abs(dx)>=r || abs(dz)>=r || a.inv+b.inv==0.) return
  // Closest points on two vertical capsule spines, including sphere contacts.
  const dy = max(0.,b.y+b.r-(a.y+a.height-a.r))-max(0.,a.y+a.r-(b.y+b.height-b.r))
  const d2 = dx*dx+dy*dy+dz*dz
  if (d2 >= r*r) return
  const d = Math.sqrt(d2)
  const nx = d<.00001 ? 1. : dx/d, ny = dy/max(.00001,d), nz = dz/max(.00001,d)
  const w = 1./(a.inv+b.inv)
  const correction = (r-d)*w
  a.x -= correction*a.inv*nx
  a.y -= correction*a.inv*ny
  a.z -= correction*a.inv*nz
  b.x += correction*b.inv*nx
  b.y += correction*b.inv*ny
  b.z += correction*b.inv*nz
  const v = (b.vx-a.vx)*nx+(b.vy-a.vy)*ny+(b.vz-a.vz)*nz
  if (v>=0.) return
  const e: f64 = a.kind==PAD || b.kind==PAD ? .86 : a.kind==BALL || b.kind==BALL ? .62 : .33
  const j = -v*(v < -1. ? 1.+e : 1.)*w
  a.vx -= nx*j*a.inv
  a.vy -= ny*j*a.inv
  a.vz -= nz*j*a.inv
  b.vx += nx*j*b.inv
  b.vy += ny*j*b.inv
  b.vz += nz*j*b.inv
  if (a.inv > 0.) a.shock(-nx*j*a.inv,-nz*j*a.inv)
  if (b.inv > 0.) b.shock(nx*j*b.inv,nz*j*b.inv)
  if (a.kind==BALL && b.kind==PAD) transmit(a,-nx,-nz,-v)
  if (b.kind==BALL && a.kind==PAD) transmit(b,nx,nz,-v)
}

// Optional physical wrists. Hand coordinates are in world space. A motor goal
// is an offset from the shoulder in world axes, independent of the camera/skin.
const PALM:f64=.105, SHOULDER:f64=1.09
const PULL=0, SWING=1, ELASTIC=2
const HAND_STRIDE=14
@inline function norm3(x:f64,y:f64,z:f64):f64 { return Math.sqrt(x*x+y*y+z*z) }
class Hand {
  active:bool=false
  hold:bool=false
  broken:bool=false
  mode:i32=0
  filter:i32=-1
  body:i32=-1
  terrain:i32=-1
  side:f64=0.
  x:f64=0.; y:f64=0.; z:f64=0.
  vx:f64=0.; vy:f64=0.; vz:f64=0.
  // Goal, local contact offset and optional tool direction.
  gx:f64=0.; gy:f64=0.; gz:f64=0.
  ox:f64=0.; oy:f64=0.; oz:f64=0.
  ax:f64=0.; ay:f64=0.; az:f64=0.
  reach:f64=0.
  force:f64=0.
  strength:f64=0.
  load:f64=0.
  hit:f64=0.

  get attached():bool { return this.body>=0 || this.terrain>=0 }
  detach():void { this.body=this.terrain=-1 }
  overload(f:f64):bool {
    this.load=max(this.load,f)
    if(this.strength<=0. || f<=this.strength) return false
    this.broken=true
    this.detach()
    return true
  }
  follow():void {
    if(this.body<0) return
    const b=bodies[this.body]
    this.x=b.x+this.ox;this.y=b.y+this.oy;this.z=b.z+this.oz
    this.vx=b.vx;this.vy=b.vy;this.vz=b.vz
  }
  advanceAnchor():void {
    if(this.terrain<0){this.follow();return}
    const t=terrains[this.terrain]
    const c=Math.cos(t.angle),s=Math.sin(t.angle)
    const x=t.x+c*this.ox-s*this.oz,z=t.z+s*this.ox+c*this.oz
    const y=t.heightAt(x,z)+this.oy
    this.vx=(x-this.x)/DT;this.vy=(y-this.y)/DT;this.vz=(z-this.z)/DT
    this.x=x;this.y=y;this.z=z
  }

  // Test the palm against a capsule, upright crate or platform. A closed
  // hand can latch only here, so requesting an id cannot create a remote grip.
  touch(p:Body,id:i32,dx:f64,dy:f64,dz:f64,radius:f64):void {
    const d=norm3(dx,dy,dz), depth=radius+PALM-d
    const grab=this.hold && !this.broken && (this.filter<0 || this.filter==id)
    const gap:f64=grab ? -.035 : 0.
    if(depth < gap) return
    const nx=d>.00001?dx/d:0.,ny=d>.00001?dy/d:1.,nz=d>.00001?dz/d:0.
    this.x+=nx*depth;this.y+=ny*depth;this.z+=nz*depth
    let recoil:f64=0.
    if(id<LIMIT){
      const b=bodies[id]
      if(grab){
        this.body=id
        this.ox=this.x-b.x;this.oy=this.y-b.y;this.oz=this.z-b.z
        this.follow()
        return
      }
      const closing=(this.vx-b.vx)*nx+(this.vy-b.vy)*ny+(this.vz-b.vz)*nz
      if(closing>=0.) return
      const impulse=-1.16*closing/(6.+b.inv)
      const kick=impulse*b.inv
      recoil=impulse
      b.vx-=nx*kick;b.vy-=ny*kick;b.vz-=nz*kick
      if(b.inv>0.) b.shock(-nx*kick,-nz*kick)
      this.vx+=nx*impulse*6.;this.vy+=ny*impulse*6.;this.vz+=nz*impulse*6.
      this.hit=max(this.hit,impulse)
    }else{
      const t=terrains[id-LIMIT]
      if(grab){
        const c=Math.cos(t.angle),s=Math.sin(t.angle)
        this.terrain=id-LIMIT
        this.ox=c*(this.x-t.x)+s*(this.z-t.z)
        this.oz=c*(this.z-t.z)-s*(this.x-t.x)
        this.oy=this.y-t.heightAt(this.x,this.z)
        this.vx=t.vx;this.vy=t.vy;this.vz=t.vz
        return
      }
      const v=min(0.,(this.vx-t.vx)*nx+(this.vy-t.vy)*ny+(this.vz-t.vz)*nz)
      this.vx-=v*nx;this.vy-=v*ny;this.vz-=v*nz
      this.hit=max(this.hit,-v/6.)
      recoil=-v/6.
    }
    // Let the elbow absorb part of an open-palm impact.
    const back=recoil*p.inv*.48
    p.vx+=nx*back;p.vy+=ny*back;p.vz+=nz*back
    p.shock(nx*back,nz*back)
  }
  contacts(p:Body):void {
    for(let i=0;i<terrainCount && !this.attached;i++){
      const t=terrains[i],dx=this.x-t.x,dz=this.z-t.z
      const scale=t.disc?min(1.,t.hx/max(.00001,len(dx,dz))):1.
      const x=t.disc?dx*scale:limit(dx,t.hx),z=t.disc?dz*scale:limit(dz,t.hz)
      const top=t.heightAt(x+t.x,z+t.z)
      this.touch(p,LIMIT+i,dx-x,this.y-clampRange(this.y,t.thickness>0.?top-t.thickness:0.,top),dz-z,0.)
    }
    for(let i=0;i<count && !this.attached;i++){
      const b=bodies[i]
      if(b==p) continue
      const dx=this.x-b.x,dz=this.z-b.z,dy=this.y-b.y
      if(b.kind==BOX) this.touch(p,i,dx-limit(dx,b.r),dy-clampRange(dy,0.,b.height),dz-limit(dz,b.r),0.)
      else this.touch(p,i,dx,dy-clampRange(dy,b.r,b.height-b.r),dz,b.r)
    }
  }

  // A directed tool uses two masses on a rigid link. Apply opposite impulses
  // at the endpoints. Its head can lag, deflect, and rotate after release.
  orient(a:Body):void {
    if(this.ax==0. && this.ay==0. && this.az==0.) return
    for(let i=0;i<linkCount;i++){
      const l=links[i]
      if(l.a!=this.body || l.b<0 || l.slack) continue
      const b=bodies[l.b],d=l.length
      if(!b.inv) continue
      const x=(a.x-b.x+d*this.ax)*640.+(a.vx-b.vx)*30.
      const y=(a.y+a.height*.5-b.y-b.height*.5+d*this.ay)*640.+(a.vy-b.vy)*30.
      const z=(a.z-b.z+d*this.az)*640.+(a.vz-b.vz)*30.
      const k=DT*min(1./(a.inv+b.inv),this.force/max(.001,norm3(x,y,z)))
      a.vx-=x*k*a.inv;a.vy-=y*k*a.inv;a.vz-=z*k*a.inv
      b.vx+=x*k*b.inv;b.vy+=y*k*b.inv;b.vz+=z*k*b.inv
      break
    }
  }
  drive(p:Body):void {
    this.advanceAnchor()
    const sx=p.x+this.side*p.fz,sy=p.y+SHOULDER,sz=p.z-this.side*p.fx
    if(!this.attached){
      const k=min(1.,this.reach/max(.00001,norm3(this.gx,this.gy,this.gz)))
      this.vx+=((sx+this.gx*k-this.x)*1100.+(p.vx-this.vx)*48.)*DT
      this.vy+=((sy+this.gy*k-this.y)*1100.+(p.vy-this.vy)*48.)*DT
      this.vz+=((sz+this.gz*k-this.z)*1100.+(p.vz-this.vz)*48.)*DT
      const step=DT*min(1.,12./max(.001,norm3(this.vx,this.vy,this.vz)))
      this.x+=this.vx*step;this.y+=this.vy*step;this.z+=this.vz*step
      const bound=min(1.,this.reach/max(.00001,norm3(this.x-sx,this.y-sy,this.z-sz)))
      this.x=limit(sx+(this.x-sx)*bound,width-PALM)
      this.y=max(PALM,sy+(this.y-sy)*bound)
      this.z=limit(sz+(this.z-sz)*bound,depth-PALM)
      this.contacts(p)
      if(!this.attached) return
    }
    if(this.mode==SWING) return
    const b=this.body>=0?bodies[this.body]:p
    const w=this.body>=0?b.inv:0., inv=p.inv+w
    const k=this.mode==ELASTIC?94.:560.,drag=this.mode==ELASTIC?10.:37.
    const x=(sx+this.gx-this.x)*k+(p.vx-this.vx)*drag
    const y=(sy+this.gy-this.y)*k+(p.vy-this.vy)*drag
    const z=(sz+this.gz-this.z)*k+(p.vz-this.vz)*drag
    const f=norm3(x,y,z)/inv
    if(this.overload(min(f,this.force))) return
    const j=DT/inv*min(1.,this.force/max(f,.001))
    p.vx-=x*j*p.inv;p.vy-=y*j*p.inv;p.vz-=z*j*p.inv
    if(w>0.){
      b.vx+=x*j*w;b.vy+=y*j*w;b.vz+=z*j*w
      if(this.mode==PULL) this.orient(b)
    }
  }
  // Project only outward velocity at full extension. Tangential motion survives.
  solve(p:Body):void {
    this.follow()
    const x=this.x-p.x-this.side*p.fz,y=this.y-p.y-SHOULDER,z=this.z-p.z+this.side*p.fx
    const d=norm3(x,y,z)
    if(d<=this.reach) return
    if(!this.attached){
      const k=1.-this.reach/d
      this.x-=x*k;this.y-=y*k;this.z-=z*k
      return
    }
    const b=this.body>=0?bodies[this.body]:p
    const w=this.body>=0?b.inv:0.,inv=p.inv+w
    const v=max(0.,((this.vx-p.vx)*x+(this.vy-p.vy)*y+(this.vz-p.vz)*z)/d)
    if(this.overload(v/(DT*inv))) return
    const m=(d-this.reach)/(d*inv),j=v/(d*inv)
    p.x+=x*m*p.inv;p.y+=y*m*p.inv;p.z+=z*m*p.inv
    p.vx+=x*j*p.inv;p.vy+=y*j*p.inv;p.vz+=z*j*p.inv
    if(w>0.){
      b.x-=x*m*w;b.y-=y*m*w;b.z-=z*m*w
      b.vx-=x*j*w;b.vy-=y*j*w;b.vz-=z*j*w
    }
  }
}
const wrists=new StaticArray<Hand>(LIMIT*2)
const handData=new StaticArray<f64>(LIMIT*2*HAND_STRIDE)
for(let i=0;i<LIMIT*2;i++) wrists[i]=new Hand()
let activeHands:i32=0

export function releaseHand(id:i32,side:i32):void {
  if(id<0 || id>=count || side<0 || side>1) return
  const p=bodies[id],h=wrists[2*id+side]
  if(!h.active) return
  h.active=h.broken=h.hold=false
  h.detach()
  p.hands&=~(1<<side)
  activeHands--
}
function clearHands(id:i32):void {
  releaseHand(id,0);releaseHand(id,1)
  bodies[id].swinging=false
}
export function hand(id:i32,side:i32,x:f64,y:f64,z:f64,hold:bool,mode:i32,filter:i32,
    reach:f64,force:f64,strength:f64,ax:f64,ay:f64,az:f64):bool {
  if(id<0 || id>=count || side<0 || side>1 || mode<PULL || mode>ELASTIC ||
    !isFinite(x+y+z+reach+force+strength+ax+ay+az) || reach<.1 || reach>3. ||
    force<=0. || force>1000. || strength<0. || filter< -1 || filter==id ||
    (filter>=count && (filter<LIMIT || filter>=LIMIT+terrainCount))) return false
  const p=bodies[id],h=wrists[2*id+side]
  if(p.kind!=PERSON || p.down>0. || rigs[id].mode!=0 || p.climbIntent) return false
  if(!h.active){
    p.hands|=1<<side
    p.grip=-1
    h.side=side==0?-.24:.24
    h.x=p.x+p.fz*h.side;h.y=p.y+SHOULDER;h.z=p.z-p.fx*h.side
    h.vx=p.vx;h.vy=p.vy;h.vz=p.vz
    h.active=true;activeHands++
  }
  if(!hold || (filter>=0 && h.attached && filter!=(h.body>=0?h.body:LIMIT+h.terrain))) h.detach()
  if(!hold) h.broken=false
  const scale=min(1.,reach/max(.00001,norm3(x,y,z)))
  h.gx=x*scale;h.gy=y*scale;h.gz=z*scale
  const n=max(.00001,norm3(ax,ay,az))
  h.ax=ax/n;h.ay=ay/n;h.az=az/n
  h.mode=mode;h.filter=filter;h.hold=hold
  h.reach=reach;h.force=force;h.strength=strength
  return true
}
function prepareHands():void {
  for(let i=0;i<count;i++){
    const p=bodies[i]
    if(!p.hands) continue
    if(p.down>0.){clearHands(i);continue}
    for(let s=0;s<2;s++){
      const h=wrists[i*2+s]
      if(!h.attached) continue
      if(h.body>=0) bodies[h.body].holders++
      if(h.mode==SWING) p.swinging=true
    }
  }
}
function stepHands(project:bool):void {
  for(let i=0;i<count;i++){
    const p=bodies[i]
    if(!p.hands) continue
    for(let s=0;s<2;s++){
      const h=wrists[i*2+s]
      if(!h.active) continue
      if(project) h.solve(p)
      else h.drive(p)
    }
  }
}

export function snapshotHands():usize {
  for(let i=0;i<count*2;i++){
    const h=wrists[i],k=i*HAND_STRIDE
    if(!h.active){
      for(let j=0;j<HAND_STRIDE;j++) handData[k+j]=0.
      handData[k+7]=handData[k+8]=-1.
      continue
    }
    handData[k]=1.;handData[k+1]=h.x;handData[k+2]=h.y;handData[k+3]=h.z
    handData[k+4]=h.vx;handData[k+5]=h.vy;handData[k+6]=h.vz
    handData[k+7]=h.body;handData[k+8]=h.terrain;handData[k+9]=h.load
    handData[k+10]=h.hit;handData[k+11]=h.broken?1.:0.
    handData[k+12]=h.hold?1.:0.;handData[k+13]=h.mode
  }
  return changetype<usize>(handData)
}

export function tick(): void {
  if(activeHands) for(let i=0;i<2*count;i++) wrists[i].hit=wrists[i].load=0.
  for (let i=0;i<count;i++) { bodies[i].hit = 0.; bodies[i].land = 0. }
  // Resolve contested releases together. Two simultaneous releases drop the
  // ball, while a single release leaves the holder in control.
  for(let i=0;i<count;i++){
    const target=bodies[i].grip
    if(target<0 || bodies[i].hold) continue
    for(let j=0;j<count;j++){
      if(i==j || bodies[j].grip!=target) continue
      bodies[i].grip=-1
      if(!bodies[j].hold) bodies[j].grip=-1
    }
  }
  for (let step=0;step<3;step++) {
    for(let i=0;i<terrainCount;i++) terrains[i].advance(i)
    for (let i=0;i<count;i++) {bodies[i].holders=0;bodies[i].swinging=false}
    if(activeHands) prepareHands()
    for (let i=0;i<count;i++) {
      const target=bodies[i].grip
      if(target>=0) bodies[target].holders++
    }
    for (let i=0;i<count;i++) {
      const b=bodies[i],r=rigs[i]
      if(b.kind==PERSON && b.climbIntent && !b.climbLock && r.mode==0) beginClimbBody(i,1)
      if(b.kind==PERSON && !b.climbIntent && r.mode==1) {r.mode=0;r.mask=0;r.terrain=-1}
      if(b.inv>0. && r.mode==0) b.drive()
    }
    for (let i=0;i<count;i++) if (bodies[i].kind==PERSON) bodies[i].reach()
    if(activeHands) stepHands(false)
    for (let i=0;i<count;i++) {
      const b = bodies[i]
      if (!b.inv) continue
      if(b.kind==PERSON && rigs[i].mode>0) { b.oldY=b.y;b.wasOn=-1;climbDrive(i); continue }
      b.oldY=b.y;b.wasOn=b.support;b.support=-1
      if(b.wasOn<0) b.slopeX=b.slopeZ=0.
      b.vy = limit(b.vy-GRAVITY*DT,14.)
      b.vx = limit(b.vx,16.)
      b.vz = limit(b.vz,16.)
      b.x += b.vx*DT
      b.y += b.vy*DT
      b.z += b.vz*DT
      terrainCollide(b)
      b.walls()
    }
    for (let pass=0;pass<3;pass++) {
      for(let j=0;j<linkCount;j++) links[j].solve()
      if(activeHands) stepHands(true)
      for (let i=0;i<count;i++) for (let j=i+1;j<count;j++) contact(bodies[i],bodies[j],i,j)
      for (let i=0;i<count;i++) if (bodies[i].inv>0.) { if(rigs[i].mode==0) terrainCollide(bodies[i]); bodies[i].walls() }
    }
    if(activeHands) for(let i=0;i<count;i++) if(bodies[i].down>0.) clearHands(i)
  }
  if(activeHands) for(let i=0;i<2*count;i++) if(wrists[i].active) wrists[i].follow()
}

// Fixed readback layout shared with the host. No object pointers are exposed.
export function snapshot(): usize {
  for (let i=0;i<count;i++) {
    const b = bodies[i], k = STRIDE*i
    data[k] = b.x; data[k+1] = b.y; data[k+2] = b.z
    data[k+3] = b.vx; data[k+4] = b.vy; data[k+5] = b.vz
    data[k+6] = b.fx; data[k+7] = b.fz
    data[k+8] = b.tx; data[k+9] = b.tz
    data[k+10] = b.stumble; data[k+11] = b.down
    data[k+12] = b.grip; data[k+13] = b.hold ? 1. : 0.
    data[k+14] = b.hit; data[k+15] = b.land; data[k+16] = b.kick
    data[k+17] = b.height; data[k+18] = b.wx; data[k+19] = b.wz
    data[k+20] = b.ix; data[k+21] = b.iz; data[k+22] = b.queued; data[k+23] = b.jump ? 1. : 0.
  }
  return changetype<usize>(data)
}

export function snapshotClimb(): usize {
  for(let i=0;i<count;i++){
    const r=rigs[i],k=CLIMB_STRIDE*i
    climbData[k]=r.mode;climbData[k+1]=r.terrain;climbData[k+2]=r.side;climbData[k+3]=r.mask
    climbData[k+4]=r.a0x;climbData[k+5]=r.a0y;climbData[k+6]=r.a0z
    climbData[k+7]=r.a1x;climbData[k+8]=r.a1y;climbData[k+9]=r.a1z
    climbData[k+10]=r.a2x;climbData[k+11]=r.a2y;climbData[k+12]=r.a2z
    climbData[k+13]=r.a3x;climbData[k+14]=r.a3y;climbData[k+15]=r.a3z
  }
  return changetype<usize>(climbData)
}


// Keep the original body and climb layouts stable.
const sceneData=new StaticArray<f64>(TERRAIN_LIMIT*6+LIMIT*5)
export function snapshotScene():usize {
  for(let i=0;i<terrainCount;i++){
    const t=terrains[i],k=i*6
    sceneData[k]=t.x;sceneData[k+1]=t.top;sceneData[k+2]=t.z
    sceneData[k+3]=t.sx;sceneData[k+4]=t.sz;sceneData[k+5]=t.angle
  }
  for(let i=0;i<count;i++){
    const b=bodies[i],k=terrainCount*6+i*5
    sceneData[k]=b.support;sceneData[k+1]=b.slopeX;sceneData[k+2]=b.slopeZ
    sceneData[k+3]=b.carryX;sceneData[k+4]=b.carryZ
  }
  return changetype<usize>(sceneData)
}

// ---- Host-facing helpers for rules layers: teleport a body, and save/restore the whole world ----
// place() moves one body and clears its transient motion state (respawn, next leg, checkpoint return).
export function place(id:i32,x:f64,y:f64,z:f64,vx:f64,vy:f64,vz:f64):bool {
  if(id<0 || id>=count || !isFinite(x+y+z+vx+vy+vz) || y<0.) return false
  const b=bodies[id]
  if(!b.inv) return false
  if(b.kind==PERSON) clearHands(id)
  b.x=x;b.y=y;b.z=z;b.vx=vx;b.vy=vy;b.vz=vz
  b.tx=b.tz=b.wx=b.wz=0.;b.stumble=0.;b.down=0.;b.hit=0.;b.land=0.;b.kick=0.;b.queued=0.
  b.jump=b.hold=false;b.grip=-1;b.support=-1;b.wasOn=-1;b.carried=-1;b.oldY=y
  b.carryX=b.carryZ=b.slopeX=b.slopeZ=0.;b.ix=b.iz=b.aimX=b.aimZ=0.;b.holders=0;b.swinging=false
  if(b.kind==PERSON){const r=rigs[id];r.mode=0;r.mask=0;r.terrain=-1;b.climbIntent=false;b.climbLock=false}
  return true
}

const STATE_VERSION:f64=1., BODY_STATE=24, HAND_STATE=16, TERRAIN_STATE=10
const stateScratch=new StaticArray<f64>(640)
// Scratch buffer for hosts that want to save or edit a state without their own memory block.
export function scratch_ptr():usize { return changetype<usize>(stateScratch) }
// Number of f64 values saveState() writes for the current bodies and terrains.
export function stateFloats():i32 { return 3+BODY_STATE*count+HAND_STATE*2*count+TERRAIN_STATE*terrainCount }

// Deterministic checkpoint of everything that changes during play. Static setup
// (kinds, radii, materials, terrain surfaces and links) is rebuilt by the rules.
export function saveState(dst:usize,cap:i32):i32 {
  const n=stateFloats()
  if(cap<n) return -1
  let k=0
  store<f64>(dst+k*8,STATE_VERSION);k++
  store<f64>(dst+k*8,<f64>count);k++
  store<f64>(dst+k*8,<f64>terrainCount);k++
  for(let i=0;i<count;i++){
    const b=bodies[i]
    store<f64>(dst+k*8,b.x);store<f64>(dst+(k+1)*8,b.y);store<f64>(dst+(k+2)*8,b.z);k+=3
    store<f64>(dst+k*8,b.vx);store<f64>(dst+(k+1)*8,b.vy);store<f64>(dst+(k+2)*8,b.vz);k+=3
    store<f64>(dst+k*8,b.tx);store<f64>(dst+(k+1)*8,b.tz);store<f64>(dst+(k+2)*8,b.wx);store<f64>(dst+(k+3)*8,b.wz);k+=4
    store<f64>(dst+k*8,b.fx);store<f64>(dst+(k+1)*8,b.fz);k+=2
    store<f64>(dst+k*8,b.ix);store<f64>(dst+(k+1)*8,b.iz);store<f64>(dst+(k+2)*8,b.aimX);store<f64>(dst+(k+3)*8,b.aimZ);k+=4
    store<f64>(dst+k*8,b.stumble);store<f64>(dst+(k+1)*8,b.down);store<f64>(dst+(k+2)*8,b.kick);k+=3
    store<f64>(dst+k*8,<f64>b.grip);store<f64>(dst+(k+1)*8,b.queued);store<f64>(dst+(k+2)*8,b.hold?1.:0.);k+=3
    store<f64>(dst+k*8,b.jump?1.:0.);store<f64>(dst+(k+1)*8,<f64>b.support);k+=2
  }
  for(let i=0;i<count*2;i++){
    const h=wrists[i],p=bodies[i>>1]
    store<f64>(dst+k*8,h.active?1.:0.);store<f64>(dst+(k+1)*8,h.hold?1.:0.);store<f64>(dst+(k+2)*8,h.broken?1.:0.)
    store<f64>(dst+(k+3)*8,<f64>h.mode);store<f64>(dst+(k+4)*8,<f64>h.filter);store<f64>(dst+(k+5)*8,<f64>h.body)
    store<f64>(dst+(k+6)*8,<f64>h.terrain);k+=7
    store<f64>(dst+k*8,h.x);store<f64>(dst+(k+1)*8,h.y);store<f64>(dst+(k+2)*8,h.z);k+=3
    store<f64>(dst+k*8,h.vx);store<f64>(dst+(k+1)*8,h.vy);store<f64>(dst+(k+2)*8,h.vz);k+=3
    store<f64>(dst+k*8,h.ox);store<f64>(dst+(k+1)*8,h.oy);store<f64>(dst+(k+2)*8,h.oz);k+=3
  }
  for(let i=0;i<terrainCount;i++){
    const t=terrains[i]
    store<f64>(dst+k*8,t.x);store<f64>(dst+(k+1)*8,t.top);store<f64>(dst+(k+2)*8,t.z);k+=3
    store<f64>(dst+k*8,t.vx);store<f64>(dst+(k+1)*8,t.vy);store<f64>(dst+(k+2)*8,t.vz);k+=3
    store<f64>(dst+k*8,t.sx);store<f64>(dst+(k+1)*8,<f64>t.tiltRate);store<f64>(dst+(k+2)*8,t.angle);store<f64>(dst+(k+3)*8,t.phase);k+=4
  }
  return k
}

export function loadState(src:usize,n:i32):bool {
  if(n!=stateFloats()) return false
  let k=0
  if(load<f64>(src+k*8)!=STATE_VERSION) return false;k++
  if(<i32>load<f64>(src+k*8)!=count || <i32>load<f64>(src+(k+1)*8)!=terrainCount) return false
  k+=2
  for(let i=0;i<count;i++){
    const b=bodies[i]
    b.x=load<f64>(src+k*8);b.y=load<f64>(src+(k+1)*8);b.z=load<f64>(src+(k+2)*8);k+=3
    b.vx=load<f64>(src+k*8);b.vy=load<f64>(src+(k+1)*8);b.vz=load<f64>(src+(k+2)*8);k+=3
    b.tx=load<f64>(src+k*8);b.tz=load<f64>(src+(k+1)*8);b.wx=load<f64>(src+(k+2)*8);b.wz=load<f64>(src+(k+3)*8);k+=4
    b.fx=load<f64>(src+k*8);b.fz=load<f64>(src+(k+1)*8);k+=2
    b.ix=load<f64>(src+k*8);b.iz=load<f64>(src+(k+1)*8);b.aimX=load<f64>(src+(k+2)*8);b.aimZ=load<f64>(src+(k+3)*8);k+=4
    b.stumble=load<f64>(src+k*8);b.down=load<f64>(src+(k+1)*8);b.kick=load<f64>(src+(k+2)*8);k+=3
    b.grip=<i32>load<f64>(src+k*8);b.queued=load<f64>(src+(k+1)*8);b.hold=load<f64>(src+(k+2)*8)>0.5;k+=3
    b.jump=load<f64>(src+k*8)>0.5;b.support=<i32>load<f64>(src+(k+1)*8);k+=2
    b.hands=0;b.swinging=false;b.holders=0
  }
  activeHands=0
  for(let i=0;i<count*2;i++){
    const h=wrists[i],p=bodies[i>>1],s=i&1
    h.active=load<f64>(src+k*8)>0.5;h.hold=load<f64>(src+(k+1)*8)>0.5;h.broken=load<f64>(src+(k+2)*8)>0.5
    h.mode=<i32>load<f64>(src+(k+3)*8);h.filter=<i32>load<f64>(src+(k+4)*8);h.body=<i32>load<f64>(src+(k+5)*8)
    h.terrain=<i32>load<f64>(src+(k+6)*8);k+=7
    h.x=load<f64>(src+k*8);h.y=load<f64>(src+(k+1)*8);h.z=load<f64>(src+(k+2)*8);k+=3
    h.vx=load<f64>(src+k*8);h.vy=load<f64>(src+(k+1)*8);h.vz=load<f64>(src+(k+2)*8);k+=3
    h.ox=load<f64>(src+k*8);h.oy=load<f64>(src+(k+1)*8);h.oz=load<f64>(src+(k+2)*8);k+=3
    h.side=s==0?-.24:.24;h.load=0.;h.hit=0.
    if(h.active){p.hands|=1<<s;activeHands++}
  }
  for(let i=0;i<terrainCount;i++){
    const t=terrains[i]
    t.x=load<f64>(src+k*8);t.top=load<f64>(src+(k+1)*8);t.z=load<f64>(src+(k+2)*8);k+=3
    t.vx=load<f64>(src+k*8);t.vy=load<f64>(src+(k+1)*8);t.vz=load<f64>(src+(k+2)*8);k+=3
    t.sx=load<f64>(src+k*8);t.tiltRate=load<f64>(src+(k+1)*8);t.angle=load<f64>(src+(k+2)*8);t.phase=load<f64>(src+(k+3)*8);k+=4
  }
  return true
}
