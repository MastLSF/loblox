import * as T from 'three'

const V=(...xyz)=>new T.Vector3(...xyz)
const down=V(0,-1,0)
const white=new T.MeshStandardMaterial({color:0xfffdfa,roughness:.64})
const quat=()=>new T.Quaternion()

// One Catmull-Clark pass. Keep the topology and weights fixed as the pose changes.
function surface(root,points,faces){
  const neighbors=points.map(()=>[]), edges=new Map()
  const weights=points.map(()=>new Map()), triangles=[]
  function add(row,i,w){ row.set(i,(row.get(i)||0)+w) }
  const rings=faces.map((face,k)=>{
    const center=weights[points.length+k]=new Map()
    for(const i of face) add(center,i,1/face.length)
    return face.map((a,j)=>{
      const b=face[(j+1)%face.length],key=Math.min(a,b)*points.length+Math.max(a,b)
      if(!edges.has(key)) edges.set(key,points.length+faces.length+edges.size)
      const id=edges.get(key)
      const row=weights[id]??=new Map()
      add(row,a,.25)
      for(const i of face) add(row,i,.25/face.length)
      neighbors[a].push({b,center})
      return id
    })
  })
  for(const [a,adj] of neighbors.entries()){
    if(!adj.length) continue
    const n=adj.length,row=weights[a]
    add(row,a,1-2/n)
    for(const {b,center} of adj){
      add(row,b,1/(n*n))
      for(const [i,w] of center) add(row,i,w/(n*n))
    }
  }
  faces.forEach((face,k)=>face.forEach((a,j)=>{
    const ids=rings[k], c=points.length+k
    triangles.push(a,ids[j],c,a,c,ids[(j+ids.length-1)%ids.length])
  }))
  const ids=[],coeff=[],offset=[0]
  for(const row of weights){
    for(const [i,w] of row){ids.push(i);coeff.push(w)}
    offset.push(ids.length)
  }
  const geo=new T.BufferGeometry()
  const xyz=new T.BufferAttribute(new Float32Array(3*weights.length),3).setUsage(T.DynamicDrawUsage)
  geo.setIndex(triangles);geo.setAttribute('position',xyz)
  const mesh=new T.Mesh(geo,white)
  mesh.frustumCulled=false
  mesh.castShadow=mesh.receiveShadow=true
  root.add(mesh)
  return ()=>{
    for(let i=0;i<weights.length;i++){
      let x=0,y=0,z=0
      for(let j=offset[i];j<offset[i+1];j++){
        const p=points[ids[j]],w=coeff[j]
        x+=p.x*w;y+=p.y*w;z+=p.z*w
      }
      xyz.setXYZ(i,x,y,z)
    }
    xyz.needsUpdate=true
    geo.computeVertexNormals()
  }
}

// Cross sections run from the soles through the pelvis to the crown.
// Arms share the shoulder opening. The two legs share the crotch seam.
export function skin(root){
  const points=[],faces=[]
  const vertex=()=>points.push(V())-1
  const loop=n=>Array.from({length:n},vertex)
  const at=(ring,i)=>ring[(i+ring.length)%ring.length]
  function bridge(low,high,skip=()=>false){
    low.forEach((i,j)=>{
      if(!skip(j)) faces.push([i,high[j],at(high,j+1),at(low,j+1)])
    })
  }
  function section(ring,center,q,x,z,y=0,front=0){
    for(let i=0;i<ring.length;i++){
      const a=i*Math.PI*2/ring.length
      points[ring[i]].set(x*Math.cos(a),y,front+z*Math.sin(a)).applyQuaternion(q).add(center)
    }
  }
  // [elevation, half width, half depth, forward offset]
  const profile=[
    [-.042,.275,.171,0],[.041,.265,.189,0],[.151,.252,.192,0],
    [.258,.248,.197,.002],[.372,.247,.196,.003],[.469,.232,.168,.002],
    [.492,.161,.14],[.52,.118,.117],[.556,.136,.128]
  ]
  const skull=[
    [-.255,.164,.147,.024],[-.211,.246,.221,.028],[-.119,.309,.275,.023],
    [-.017,.328,.305,.015],[.101,.323,.293,.003],[.206,.275,.251],
    [.277,.186,.17],[.311,.092,.084],[.319,.031,.029]
  ]
  const body=profile.map(()=>loop(16)),head=skull.map(()=>loop(16))
  const torso=body.concat(head)
  for(let i=1;i<torso.length;i++){
    bridge(torso[i-1],torso[i],j=>(i===4||i===5)&&((j+2)%8<4))
  }
  faces.push([...head.at(-1)].reverse())
  const seam=loop(3)
  function branch(socket,n){
    const rings=[]
    for(let i=0;i<n;i++){
      const child=loop(12)
      bridge(child,rings.at(-1)||socket)
      rings.push(child)
    }
    faces.push(rings.at(-1))
    return rings
  }
  const limbs=[-1,1].map(s=>{
    const i=s>0?0:8
    const shoulder=[0,1,2].map(j=>at(body[5],i+j))
      .concat(at(body[4],i+2),[2,1,0,-1,-2].map(j=>at(body[3],i+j)),
        at(body[4],i-2),at(body[5],i-2),at(body[5],i-1))
    const thigh=[0,1,2,3,4].map(j=>at(body[0],i+j))
      .concat(s>0?seam:seam.slice().reverse(),[-4,-3,-2,-1].map(j=>at(body[0],i+j)))
    const orient=ring=>s>0?ring:ring.slice(6).concat(ring.slice(0,6))
    return {arm:branch(orient(shoulder),11),leg:branch(orient(thigh),12)}
  })
  const finish=surface(root,points,faces)
  const along=V(),axis=V()
  function bone(rings,a,b,c,base,arm){
    const ab=b.clone().sub(a).normalize(),bc=c.clone().sub(b).normalize()
    const q1=quat().setFromUnitVectors(axis.copy(down).applyQuaternion(base),ab).multiply(base)
    const q2=quat().setFromUnitVectors(ab,bc).multiply(q1)
    const qa=base.clone().slerp(q1,.69)
    const radius=arm?.106:.132
    section(rings[0],along.lerpVectors(a,b,arm?.16:.29),qa,radius*1.14,radius*1.12)
    section(rings[1],along.lerpVectors(a,b,.55),q1,radius,radius*1.01)
    section(rings[2],along.lerpVectors(a,b,.79),q1,radius*.92,radius*.94)
    section(rings[3],b,q1.clone().slerp(q2,.5),radius*.97,radius*.99)
    section(rings[4],along.lerpVectors(b,c,.22),q2,radius*.96,radius*.97)
    section(rings[5],along.lerpVectors(b,c,.49),q2,radius*.94,radius*.95)
    return q2
  }
  return ({pelvis,rotation,headCenter,headRotation,hips,sides})=>{
    const waist=hips.clone()
    for(const [i,[height,x,z,front]] of profile.entries()){
      waist.copy(hips).slerp(rotation,Math.min(1,Math.max(0,height/.337)))
      section(body[i],pelvis,waist,x,z,height,front)
    }
    for(const [i,[height,x,z,front]] of skull.entries()) section(head[i],headCenter,headRotation,x,z,height,front)
    seam.forEach((v,i)=>points[v].set(0,i===1?-.113:-.10,(1-i)*.112).applyQuaternion(hips).add(pelvis))
    for(const [i,f] of sides.entries()){
      const {arm,leg}=limbs[i]
      const q=bone(arm,f.startArm,f.elbow,f.wrist,rotation,true)
      // Mittens grow from tapered wrists, with no ball joint at the cuff.
      section(arm[6],f.wrist,q,.088,.087,.102)
      section(arm[7],f.wrist,q,.117,.111,.049)
      section(arm[8],f.wrist,q,.127,.123,-.029)
      section(arm[9],f.wrist,q,.097,.098,-.101)
      section(arm[10],f.wrist,q,.041,.045,-.134)
      const shin=bone(leg,f.hip,f.knee,f.ankle,hips,false)
      const foot=f.sole
      section(leg[6],f.ankle,shin.clone().slerp(foot,.4),.109,.113,.092)
      section(leg[7],f.ankle,foot,.117,.143,.055,.021)
      section(leg[8],f.ankle,foot,.144,.202,.022,.053)
      section(leg[9],f.ankle,foot,.156,.218,-.044,.059)
      section(leg[10],f.ankle,foot,.134,.201,-.104,.061)
      section(leg[11],f.ankle,foot,.094,.153,-.115,.058)
    }
    finish()
  }
}
