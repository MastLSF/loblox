import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {puppet} from '../view/puppet.mjs'
import {arena} from './arena.mjs'

const PI=Math.PI, V=(...xyz)=>new T.Vector3(...xyz)
function texture(w,h,paint) {
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  paint(c.getContext('2d'),w,h)
  const t=new T.CanvasTexture(c)
  t.colorSpace=T.SRGBColorSpace
  t.anisotropy=4
  return t
}
const blob=texture(128,128,c=>{
  const g=c.createRadialGradient(64,64,0,64,64,64)
  for(const [p,a] of [[0,.97],[.35,.67],[.72,.17],[1,0]]) g.addColorStop(p,'rgba(9,43,60,'+a+')')
  c.fillStyle=g;c.fillRect(0,0,128,128)
})
function mesh(p,geo,mat,x=0,y=0,z=0){
  const m=new T.Mesh(geo,mat)
  p.add(m);m.position.set(x,y,z)
  m.receiveShadow=m.castShadow=true
  return m
}
const paint=(color,map=null)=>new T.MeshStandardMaterial({color,map,roughness:.65})
const white=paint(0xfffcf4), dark=paint(0x244661), gold=paint(0xffc333)
function shadow(p,w,h){
  const s=mesh(p,new T.PlaneGeometry(w*2,h*2),new T.MeshBasicMaterial({map:blob,transparent:true,depthWrite:false}))
  s.rotation.x=-PI/2
  s.castShadow=s.receiveShadow=false
  return s
}
function floorMap(){
  return texture(2048,1280,(ctx,w,h)=>{
    const g=ctx.createLinearGradient(0,0,0,h)
    g.addColorStop(0,'#68cacc');g.addColorStop(.4,'#67c7c9');g.addColorStop(1,'#43aeb9')
    ctx.fillStyle=g;ctx.fillRect(0,0,w,h)
    ctx.translate(w/2,h/2);ctx.scale(128,128)
    const line=(x,y,X,Y,color,width=.02)=>{
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.stroke()
    }
    const ink='rgba(236,255,255,.82)'
    for(let i=-16;i<=16;i++) line(i/2,-5,i/2,5,'#258d9a24',.011)
    for(let i=-10;i<=10;i++) line(-8,i/2,8,i/2,'#258d9a24',.011)
    ctx.strokeStyle=ink;ctx.lineWidth=.043
    ctx.beginPath();ctx.roundRect(-7.59,-4.59,15.18,9.18,.59);ctx.stroke()
    ctx.beginPath();ctx.arc(0,0,2.38,0,2*PI);ctx.stroke()
    ctx.strokeStyle='#e2ffff65'
    ctx.lineWidth=.019
    ctx.beginPath();ctx.arc(0,0,2.5,0,2*PI);ctx.stroke()
    ctx.setLineDash([.164,.121]);line(0,-4.6,0,4.6,ink,.029);ctx.setLineDash([])
    for(let i=-35;i<=35;i++) {
      const x=i*.2
      const length=i%5===0?.244:.092
      line(x,3.55,x,3.55+length,ink,i%5===0?.036:.021)
      if(i%5===0) {
        ctx.fillStyle=ink;ctx.textAlign='center';ctx.font='bold .23px Arial'
        ctx.fillText(String(i/5),x,4.07)
      }
    }
    line(-7.24,3.55,7.24,3.55,ink,.027)
    ctx.fillStyle='#edffffba';ctx.textAlign='center';ctx.font='italic 900 .58px Arial'
    ctx.fillText('loblox',0,-3.3)
    for(const s of [-1,1]){
      for(let i=0;i<3;i++){
        const x=s*(4.15+i*.335)
        line(x,-.25,x+s*.16,0,ink,.083);line(x+s*.16,0,x,.25,ink,.083)
      }
      for(let i=0;i<2;i++){
        const x=s*(i?5.75:3.25),z=i?2.55:-2.15
        ctx.strokeStyle='#f6ffffc4';ctx.lineWidth=.042
        ctx.beginPath();ctx.arc(x,z,.79,0,2*PI);ctx.stroke()
      }
    }
    const data=ctx.getImageData(0,0,w,h)
    let seed=29431
    for(let i=0;i<data.data.length;i+=4){
      seed=seed*16807%2147483647
      const n=(seed%13)-6
      for(let j=0;j<3;j++) data.data[i+j]+=n
    }
    ctx.putImageData(data,0,0)
  })
}
function stadium(scene) {
  const floor=mesh(scene,new T.PlaneGeometry(16,10),paint(0xffffff,floorMap()))
  floor.rotation.x=-PI/2
  floor.castShadow=false
  const boxes=new Map()
  function box(x,y,z,w,h,d,r,mat) {
    if(!boxes.has(mat)) boxes.set(mat,[])
    const geo=new RoundedBoxGeometry(w,h,d,2,r)
    geo.deleteAttribute('uv')
    boxes.get(mat).push(geo.translate(x,y,z))
  }
  box(0,-.52,0,16.76,1,10.76,.29,dark)
  box(0,-.26,0,16.79,.15,10.79,.07,white)
  for(const s of [-1,1]) {
    for(let i=0;i<10;i++){
      const mat=i===0||i===9?gold:white
      box(-7.2+i*1.6,s<0?.17:.038,s*5.15,1.585,s<0?.51:.205,.38,.081,mat)
      if(s<0) box(-7.2+i*1.6,.18,-4.955,1.17,.063,.029,.012,dark)
    }
    for(let i=0;i<6;i++) box(s*8.15,.135,-4.15+i*1.66,.38,.44,1.64,.08,i===2||i===3?gold:white)
  }
  for(const [mat,geos] of boxes) mesh(scene,mergeGeometries(geos),mat)
  const ocean=texture(64,512,(c,w,h)=>{
    const grad=c.createLinearGradient(0,0,0,h)
    grad.addColorStop(0,'#e1faff');grad.addColorStop(.24,'#95dce5')
    grad.addColorStop(.46,'#3bb9d5');grad.addColorStop(.69,'#7ad5e2');grad.addColorStop(1,'#c7eff4')
    c.fillStyle=grad;c.fillRect(0,0,w,h)
  })
  const sea=mesh(scene,new T.PlaneGeometry(240,74),new T.MeshBasicMaterial({map:ocean}),0,-2.5,0)
  sea.rotation.x=-PI/2;sea.castShadow=false
  const waves=[]
  let seed=812
  const random=()=>{seed=seed*16807%2147483647;return seed/2147483647}
  for(let i=0;i<1200;i++){
    const x=(random()-.5)*68,z=(random()-.5)*62
    waves.push(new T.PlaneGeometry(.17+i%12*.089,.061).rotateX(-PI/2).translate(x,-2.475,z))
  }
  mesh(scene,mergeGeometries(waves),new T.MeshBasicMaterial({color:0xade8e8})).castShadow=false
  // Painted horizon. The camera always looks north.
  const coast=texture(2048,512,(c,w,h)=>{
    const grad=c.createLinearGradient(0,0,0,h)
    grad.addColorStop(0,'#93d9ed');grad.addColorStop(.78,'#fff7df')
    c.fillStyle=grad;c.fillRect(0,0,w,h)
    for(let k=0;k<2;k++){
      c.fillStyle=k?'#abdbe1':'#c3e6e8'
      c.beginPath();c.moveTo(0,h)
      for(let i=0;i<=w;i+=2){
        c.lineTo(i,378+54*k+Math.cos(i*.009+k*8)*42+Math.sin(i*.024)*15+Math.sin(i*.053+k)*6)
      }
      c.lineTo(w,h);c.fill()
    }
  })
  const horizon=mesh(scene,new T.PlaneGeometry(120,25),new T.MeshBasicMaterial({map:coast,fog:false}),0,9.98,-28)
  horizon.castShadow=false
  return horizon
}
function bumper(root){
  const profile=[[0,0],[.44,0],[.53,.036],[.566,.11],[.57,.22],[.57,1.09],[.56,1.15],[.526,1.2],[.459,1.239],[.36,1.25],[0,1.25]]
  mesh(root,new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),36),gold)
  mesh(root,new T.CylinderGeometry(.575,.575,.14,36),white,0,.35)
  mesh(root,new T.CylinderGeometry(.575,.575,.049,36),white,0,.204)
  mesh(root,new T.CylinderGeometry(.319,.319,.014,32),white,0,1.25)
  mesh(root,new T.CylinderGeometry(.19,.19,.021,32),gold,0,1.25)
  const s=shadow(root,.95,.95)
  s.position.y=.006;s.material.opacity=.64
  for(const part of root.children){
    if(part===s) continue
    part.material=part.material.clone()
  }
  return fade=>{
    for(const part of root.children){
      if(part===s) continue
      if(part.material.transparent!==fade){
        part.material.transparent=fade
        part.material.opacity=fade?.21:1
        part.material.needsUpdate=true
      }
    }
  }
}
function ball(root){
  const map=texture(512,256,(c,w,h)=>{
    c.fillStyle='#ff632a';c.fillRect(0,0,w,h)
    c.fillStyle='#fff4d9'
    for(let i=0;i<4;i++) c.fillRect(i*128,0,26,h)
    c.fillRect(0,108,w,40)
    c.fillStyle='#ff632a';c.fillRect(0,116,w,24)
    c.fillStyle='#183d60';c.fillRect(0,120,w,16)
  })
  return mesh(root,new T.SphereGeometry(.40,36,24),paint(0xffffff,map))
}

// Render the same dimensions, slopes and transforms as the physics scene.
function fixtures(scene,sim){
  const root=new T.Group()
  scene.add(root)
  const surfaces=sim.terrain.map(t=>{
    const w=2*t.halfX,d=2*t.halfZ,h=t.thickness||t.top
    const color=t.disc?0x6749d9:t.pivot?0x305794:t.launch?0xffb400:t.beltX?0x16a67e:
      t.slopeX?(t.friction<.1?0x289ce5:0xf08543):0x1362c6
    const slab=mesh(root,t.disc?new T.CylinderGeometry(t.halfX,t.halfX,h,48):new T.BoxGeometry(w,h,d),paint(color))
    slab.geometry.translate(0,-h/2,0)
    if(!t.thickness){
      const attr=slab.geometry.attributes.position
      for(let i=0;i<attr.count;i++) if(attr.getY(i)<0)
        attr.setY(i,-h-attr.getX(i)*t.slopeX-attr.getZ(i)*t.slopeZ)
    }
    const ink=texture(768,256,(c,w,h)=>{
      c.lineWidth=7;c.strokeStyle='#ffffffaa'
      c.beginPath()
      if(t.disc)c.ellipse(w/2,h/2,w*.46,h*.46,0,0,PI*2)
      else c.roundRect(10,9,w-20,h-18,15)
      c.stroke()
      c.fillStyle='#ffffffda'
      if(t.launch||t.disc){
        c.beginPath();c.ellipse(w*.5,h*.5,w*.19,h*.19,0,0,PI*2);c.stroke()
        c.fillRect(w*.76,h*.46,w*.17,h*.08)
      }else if(t.pivot){
        for(let i=1;i<20;i++) c.fillRect(w*i/20,14,4,i%5?20:52)
        c.fillRect(w*.5-2,10,5,h-20)
      }else{
        for(let i=0;i<7;i++){
          const x=w*(.1+i*.125)
          c.beginPath();c.moveTo(x,80);c.lineTo(x+21,128);c.lineTo(x,176);c.stroke()
        }
      }
    })
    const plate=mesh(slab,new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map:ink,transparent:true,depthWrite:false}),0,.006)
    plate.castShadow=false;plate.rotation.x=-PI/2
    if(sim.arms==='wall'){
      const grid=texture(768,768,(c,w,h)=>{
        c.fillStyle='#1751a2';c.fillRect(0,0,w,h)
        c.textAlign='center';c.font='bold 23px Arial'
        for(let i=1;i<=10;i++){
          const y=h-i*h/10.4
          c.fillStyle=i%2?'#ffffff30':'#ffffff65';c.fillRect(0,y-1,w,2)
          for(let x=45;x<w;x+=75) c.fillRect(x-9,y-4,18,8)
          if(!(i%2)){
            c.fillStyle='#1751a2';c.fillRect(w/2-36,y-14,72,28)
            c.fillStyle='#b8f5ff';c.fillText(i/2+' m',w/2,y+8)
          }
        }
      })
      mesh(slab,new T.PlaneGeometry(w,h),paint(0xffffff,grid),0,-h/2,d/2+.002)
    }else if(sim.arms==='swing'){
      mesh(slab,new T.CylinderGeometry(.47,.47,.19,32),paint(0xffbb27),0,-h+.09)
      mesh(slab,new T.CylinderGeometry(.48,.48,.05,32),paint(0x163467),0,-h+.2)
      mesh(slab,new T.CylinderGeometry(.052,.052,6,12),paint(0x193452),0,3)
      const ring=mesh(root,new T.RingGeometry(.65,.71,64),paint(0xfff2c6),t.x,.013,t.z)
      ring.rotation.x=-PI/2
    }
    if(t.pivot) mesh(root,new T.CylinderGeometry(.19,.62,t.top,20),paint(0xffbd30),t.x,t.top/2,t.z)
    slab.matrixAutoUpdate=false
    return ()=>{
      slab.matrix.makeRotationY(-t.angle)
      slab.matrix.elements[1]=t.slopeX;slab.matrix.elements[9]=t.slopeZ
      slab.matrix.setPosition(t.x,t.top,t.z);slab.matrixWorldNeedsUpdate=true
    }
  })
  const boxes=sim.bodies.filter(b=>b.kind==='box').map(b=>{
    const box=mesh(root,new RoundedBoxGeometry(.86,.86,.86,2,.055),paint(b.mass>1?0x284464:0xf69932))
    for(const x of [-.26,.26]) mesh(box,new T.BoxGeometry(.061,.87,.87),paint(0xffffdd),x)
    return bodies=>{const p=bodies[b.id];box.position.set(p.x,p.y+p.r,p.z)}
  })
  const cables=sim.links.map(l=>{
    if(sim.arms==='hammer'){
      const handle=new T.Group()
      root.add(handle)
      mesh(handle,new T.CylinderGeometry(.057,.071,l.length,16),paint(0x264164),0,l.length*.5)
      mesh(handle,new T.CylinderGeometry(.093,.093,.37,16),paint(0xffad27),0,.05)
      for(const y of [-.14,.24,.52]) mesh(handle,new T.CylinderGeometry(.109,.109,.046,16),paint(0x21314e),0,y)
      mesh(handle,new RoundedBoxGeometry(.45,.41,.58,3,.073),paint(0xff6929),0,l.length)
      for(const side of [-1,1]){
        mesh(handle,new RoundedBoxGeometry(.43,.39,.09,2,.038),paint(0x273b58),0,l.length,side*.305)
        mesh(handle,new T.BoxGeometry(.46,.42,.032),paint(0xffe083),0,l.length,side*.192)
      }
      return bodies=>{
        const a=bodies[l.a],b=bodies[l.b]
        handle.position.set(a.x,a.y+a.r,a.z)
        handle.quaternion.setFromUnitVectors(V(0,1,0),V(b.x,b.y+b.r,b.z).sub(handle.position).normalize())
      }
    }
    const cable=mesh(root,new T.CylinderGeometry(.032,.032,1,10),paint(0x263855))
    const anchor=V(l.x,l.y,l.z)
    mesh(root,new T.SphereGeometry(.12,12,10),paint(0xffc333),l.x,l.y,l.z)
    return bodies=>{
      const b=bodies[l.a],end=V(b.x,b.y+b.r,b.z)
      cable.position.lerpVectors(anchor,end,.5)
      cable.scale.y=end.distanceTo(anchor)
      cable.quaternion.setFromUnitVectors(V(0,1,0),end.sub(anchor).normalize())
    }
  })
  const grips=sim.arms?sim.bodies.filter(b=>b.kind==='person').flatMap(b=>[0,1].map(side=>{
    const glow=mesh(root,new T.SphereGeometry(.14,16,12),new T.MeshBasicMaterial({color:side?0x36ffce:0xffc936,transparent:true,opacity:.66}))
    glow.castShadow=false
    return bodies=>{
      const h=bodies[b.id].hands?.[side]
      glow.visible=!!(h?.active&&(h.body>=0||h.terrain>=0))
      if(glow.visible) glow.position.set(h.x,h.y,h.z)
    }
  })):[]
  return {
    arms:sim.arms,
    active:!!(surfaces.length||boxes.length||cables.length),
    draw(bodies){for(const update of surfaces) update()
      for(const update of boxes) update(bodies)
      for(const update of cables) update(bodies)
      for(const update of grips) update(bodies)
    },
    clear(){
      scene.remove(root)
      root.traverse(m=>{if(m.isMesh){m.geometry.dispose();m.material.map?.dispose();m.material.dispose()}})
    }
  }
}

export function stage(canvas,makeSkin){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(33,1,.1,180)
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  scene.background=new T.Color(0xbde9f2)
  scene.fog=new T.FogExp2(0xc9f0f3,.015)
  const sky=new T.HemisphereLight(0xebf8ff,0xa9d1da,1.65)
  const sun=new T.DirectionalLight(0xffedd7,2.12)
  sun.position.set(-5.3,9,4)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{top:9,bottom:-9,left:-10,right:10,near:.1,far:28})
  sun.shadow.mapSize.set(1536,1536)
  sun.shadow.bias=-.0003;sun.shadow.normalBias=.018
  const rim=new T.DirectionalLight(0xfaffe9,1.45)
  rim.position.set(1,3,-5)
  scene.add(sky,sun,rim)
  const horizon=stadium(scene)
  const tags=[document.querySelector('#p1'),document.querySelector('#p2')]
  const items=arena.bodies.map((b,i)=>{
    const group=new T.Group()
    scene.add(group)
    if(b.kind==='person'){
      const model=puppet(group,shadow,makeSkin?.(i))
      const marker=mesh(group,new T.RingGeometry(.484,.526,56),new T.MeshBasicMaterial({color:i?0xff6532:0x2260ff,side:T.DoubleSide}))
      marker.rotation.x=-PI/2
      marker.castShadow=false
      return {group,model,marker}
    }
    if(b.kind==='ball') return {group,prop:ball(group),contact:shadow(group,.58,.58)}
    return {group,fade:bumper(group)}
  })
  const focus=V(),target=V(),projected=V()
  let distance=0,fresh=true,azimuth=0,lastView
  const mark=mesh(scene,new T.PlaneGeometry(.043,5),new T.MeshBasicMaterial({color:0xfff49a}))
  mark.rotation.x=-PI/2;mark.castShadow=false
  function resize(){
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(2,devicePixelRatio,Math.sqrt(2350000/(innerWidth*innerHeight))))
    renderer.setSize(innerWidth,innerHeight,false)
    fresh=true
  }
  let field
  function reset(sim){
    field?.clear()
    field=fixtures(scene,sim)
    for(const {model,prop} of items) {
      model?.reset()
      if(prop) prop.rotation.set(.26,0,.42)
    }
    fresh=true
  }
  function render(bodies,dt,flair,view,onStep,line,heading) {
    field.draw(bodies)
    const [a,b]=bodies
    const pair=view==='pair' && b, overview=view==='wide', chase=view==='chase'
    if(view!==lastView){fresh=true;lastView=view}
    const diff=heading+PI-azimuth
    azimuth=chase?(fresh?heading+PI:azimuth+Math.atan2(Math.sin(diff),Math.cos(diff))*(1-Math.exp(-dt*17))):0
    const sin=Math.sin(azimuth),cos=Math.cos(azimuth)
    horizon.rotation.y=azimuth
    horizon.position.set(-28*sin,9.98,-28*cos)
    const ratio=camera.aspect
    const separation=pair?Math.abs(a.x-b.x):0
    const deltaZ=pair?Math.abs(a.z-b.z):0
    let span=chase?Math.max(5.1,3.2/ratio):overview?Math.max(21/ratio,14.4):Math.max(6.25,4.93/ratio,(separation+2.42+deltaZ*.29)/ratio,deltaZ*1.1+4.5)
    if(field.active && !overview && !chase) span=Math.max(span,8.35,6.6/ratio)
    if(field.arms && !overview && !chase) span=Math.max(5.6,4.7/ratio,(separation+2.7)/ratio,deltaZ+4.3,pair?Math.abs(a.y-b.y)*1.48+4.35:0)
    const tilt=chase?.48:overview?.75:.393+Math.min(.31,deltaZ*.044)
    target.set(overview?0:pair?(a.x+b.x)*.5:a.x,overview?.1:.64,overview?0:pair?(a.z+b.z)*.5:a.z)
    if(chase) target.y=1.09+a.y*.32
    if(field.active && !overview) target.y+=pair?(a.y+b.y)*.5+.55:a.y*.65
    if(field.arms && !overview){
      target.y=1.12+(pair?(a.y+b.y)*.5:a.y)
      if(!chase && innerHeight>515 && innerWidth<=820 && ratio>1) target.y+=.56
    }
    const speed=fresh?1:1-Math.exp(-dt*(chase?15:8.5))
    distance+=(span/(2*Math.tan(camera.fov*PI/360))-distance)*speed
    focus.lerp(target,speed)
    const reach=distance*Math.cos(tilt)-(chase?.86:0)
    camera.position.set(focus.x+sin*reach,focus.y+Math.sin(tilt)*distance,focus.z+cos*reach)
    camera.lookAt(focus.x-(chase?.86*sin:0),focus.y,focus.z-(chase?.86*cos:0))
    camera.updateMatrixWorld()
    mark.visible=Number.isFinite(line)
    if(mark.visible) mark.position.set(line,.012,.7)
    for(const [i,item] of items.entries()){
      const {group,model,marker,prop,contact,fade}=item
      const body=bodies[i]
      group.visible=!!body && body.kind!=="box" && !(field.arms==='hammer' && i>=2)
      if(!group.visible) {if(tags[i]) tags[i].hidden=true;continue}
      const {x,y,z}=body
      if(model) {
        model.pose(body,bodies,dt,flair,onStep)
        marker.position.set(x,(body.grounded?y:0)+.015,z)
        marker.quaternion.setFromUnitVectors(V(0,0,1),V(-body.slopeX,1,-body.slopeZ).normalize())
        projected.set(x,y+body.height+.21,z).project(camera)
        const tag=tags[i]
        const label=(i+1)+'P'+(body.down>0?' 倒地':body.stumble>.12?' 踉跄':bodies.some(p=>p.grip===i||p.hands?.some(h=>h.body===i))?' 被抓':'')
        if(tag.textContent!==label) tag.textContent=label
        tag.hidden=Math.abs(projected.x)>.94||Math.abs(projected.y)>.94||Math.abs(projected.z)>1
        tag.style.left=((1+projected.x)*50)+'%'
        tag.style.top=((1-projected.y)*50)+'%'
        item.labelX=(1+projected.x)*innerWidth/2
        item.labelY=(1-projected.y)*innerHeight/2
      } else {
        group.position.set(x,0,z)
        if(fade) fade(bodies.some(p=>{
          if(p.kind!=='person') return false
          const dx=camera.position.x-p.x,dz=camera.position.z-p.z
          const t=((x-p.x)*dx+(z-p.z)*dz)/(dx*dx+dz*dz)
          return t>0 && t<1 && p.y+.22+t*(camera.position.y-p.y)<1.36 && Math.hypot(p.x+t*dx-x,p.z+t*dz-z)<.79
        }))
        if(prop) {
          prop.scale.setScalar(body.r/.4)
          prop.position.y=y+body.r
          if(!bodies.some(p=>p.grip===i)){
            prop.rotateOnWorldAxis(V(body.vz,0,-body.vx).normalize(),Math.hypot(body.vx,body.vz)*dt/body.r)
          }
          contact.position.y=(body.grounded?y:0)+.007
          contact.material.opacity=.67/(1+5*y)
        }
      }
    }
    if(!tags[1].hidden && !tags[0].hidden){
      const dx=items[1].labelX-items[0].labelX
      const gap=tags.some(t=>t.textContent.length>2)?72:38
      if(Math.abs(dx)<gap && Math.abs(items[0].labelY-items[1].labelY)<29){
        const mid=(items[0].labelX+items[1].labelX)*.5
        tags[0].style.left=mid-(dx>=0?gap/2:-gap/2)+'px'
        tags[1].style.left=mid+(dx>=0?gap/2:-gap/2)+'px'
      }
    }
    fresh=false
    renderer.render(scene,camera)
    return renderer.info.render
  }
  resize()
  return {render,resize,reset}
}
