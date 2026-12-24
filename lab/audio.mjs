export function sound(){
  let ctx,enabled=true,lastStep=0
  function wake(){
    if(!enabled) return
    try {
      ctx??=new AudioContext()
      if(ctx.state==='suspended') ctx.resume().catch(()=>{})
    }catch{}
  }
  for(const event of ['pointerdown','keydown']) window.addEventListener(event,wake,{capture:true})
  function note(f,end,amplitude,duration){
    if(!ctx||ctx.state!=='running'||!enabled) return
    const t=ctx.currentTime,osc=ctx.createOscillator(),gain=ctx.createGain()
    osc.frequency.setValueAtTime(f,t)
    osc.frequency.exponentialRampToValueAtTime(end,t+duration)
    gain.gain.setValueAtTime(.0001,t)
    gain.gain.exponentialRampToValueAtTime(amplitude,t+.006)
    gain.gain.exponentialRampToValueAtTime(.0001,t+duration)
    osc.connect(gain);gain.connect(ctx.destination)
    osc.start(t);osc.stop(t+duration)
  }
  return {
    toggle(){enabled=!enabled;wake();note(480,690,.065,.1);return enabled},
    step(speed){
      if(speed>.7 && performance.now()-lastStep>75) {note(172,76,.045,.086);lastStep=performance.now()}
    },
    contact(b,prev){
      if(b.hit>1.3) note(174,49,Math.min(.24,b.hit*.036),.21)
      if(b.land>1.1) note(b.kind==='ball'?310:170,70,.086,.14)
      if(b.grip>=0 && prev.grip<0) note(315,540,.077,.105)
      if(b.kick>0 && prev.kick<=0) note(350,112,.096,.18)
      if(b.vy>3 && prev.y===0 && b.kind==='person') note(185,412,.066,.14)
    }
  }
}
