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
    const traction = (ground ? brace*grip*this.friction : .27)*(prone ? .065 : 1.-.84*this.stumble)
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
    if (this.down > 0.) return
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

export function tick(): void {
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
    for (let i=0;i<count;i++) bodies[i].holders=0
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
      for (let i=0;i<count;i++) for (let j=i+1;j<count;j++) contact(bodies[i],bodies[j],i,j)
      for (let i=0;i<count;i++) if (bodies[i].inv>0.) { if(rigs[i].mode==0) terrainCollide(bodies[i]); bodies[i].walls() }
    }
  }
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
