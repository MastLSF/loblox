import assert from 'node:assert/strict'
import {chromium} from '../../games/rubber-ball-arena/node_modules/playwright/index.mjs'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({offline:true,viewport:{width:960,height:600},hasTouch:true})
  const errors=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('request',req=>{if(/^https?:/.test(req.url())) errors.push(req.url())})
  // Observe the actual WASM module and its public snapshot, without production debug hooks.
  await page.addInitScript(()=>{
    const ctor=WebAssembly.Instance
    WebAssembly.Instance=class extends ctor{
      constructor(...args){super(...args);window.core=this.exports}
    }
    const raf=window.requestAnimationFrame.bind(window)
    let last,queued
    window.framesMs=[]
    window.requestAnimationFrame=fn=>{
      if(!window.stepByStep) return raf(t=>{
        if(last) framesMs.push(t-last)
        last=t
        fn(t)
      })
      queued=fn
    }
    window.advance=ms=>{
      if(!queued) throw Error('No queued frame')
      while(ms>0){
        const dt=Math.min(ms,50)
        last+=dt
        queued(last)
        ms-=dt
      }
    }
    let draws=0,triangles=0
    for(const proto of [WebGL2RenderingContext.prototype,WebGLRenderingContext.prototype]){
      for(const name of ['drawElements','drawArrays']){
        const original=proto[name]
        proto[name]=function(...args){
          if(window.countPass && this.getParameter(this.FRAMEBUFFER_BINDING)===null){
            draws++
            triangles+=args[name==='drawElements'?1:2]/3
          }
          return original.call(this,...args)
        }
      }
    }
    window.report=()=>{const v={draws,triangles};draws=triangles=0;return v}
  })
  const shot=name=>process.env.NO_SHOTS?undefined:page.screenshot({path:'out/'+name+'.png'})
  const read=(id=0)=>page.evaluate(i=>Array.from(new Float64Array(core.memory.buffer,core.snapshot()+i*192,24)),id)
  const click=async selector=>{
    const box=await page.locator(selector).boundingBox()
    assert.ok(box,selector)
    await page.mouse.click(box.x+box.width/2,box.y+box.height/2)
  }
  const go=ms=>page.evaluate(n=>advance(n),ms)
  async function closeup(name) {
    const tag=await page.locator('#p1').boundingBox()
    const w=innerWidthForShot/2.6
    await page.screenshot({path:'out/'+name+'.png',clip:{x:tag.x+tag.width/2-w/2,y:tag.y+24,width:w,height:w}})
  }
  const innerWidthForShot=1560
  const key=page.keyboard
  await page.goto(new URL('../playground.html',import.meta.url).href)
  assert.ok(await page.locator('canvas[data-ready]').count(),errors.join(','))
  console.log('Edge',browser.version(),'load to ready by DOMContentLoaded ms',await page.evaluate(()=>performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd))
  await page.waitForFunction(()=>framesMs.length>=3,undefined,{timeout:15000})
  await key.down('d')
  await page.waitForFunction(()=>new Float64Array(core.memory.buffer,core.snapshot(),1)[0]>-1.38,undefined,{timeout:5000})
  await key.up('d')
  assert.ok((await read())[0]>-1.38)
  await page.waitForTimeout(1100)
  console.log('live frame spacing (ms)',await page.evaluate(()=>framesMs.slice(2).sort((a,b)=>a-b).filter((_,i,a)=>i===Math.floor(a.length*.5)||i===Math.floor(a.length*.95))))
  await page.evaluate(()=>window.stepByStep=true)
  await page.waitForTimeout(650)
  await click('#lab');await click('[data-lab="1"]')
  await go(950)
  assert.ok((await read())[0]>-1.1 && (await read(1))[0]===-2.6)
  const hint=await page.locator('#toast').boundingBox()
  const player=await page.locator('#p2').boundingBox()
  if(hint) assert.ok(hint.y+hint.height<player.y,'slope hint covers 2P')
  await go(1300)
  assert.equal((await read())[1],0)
  await key.press('r');await go(40)
  assert.ok((await read())[0]<-2.58)
  await key.press('v');await go(1000)
  assert.ok((await read())[2]>.85 && (await read(1))[1]>1.8)
  await key.down('Space');await go(240);await key.up('Space')
  assert.ok((await read())[1]>1.5)
  await key.press('v');await key.down('d');await go(460);await key.up('d');await go(550)
  assert.ok((await read(1))[1]<1)
  await key.press('v');await go(940)
  assert.ok((await read(2))[0]>1)
  await key.press('v');await go(45)
  assert.equal((await read())[0],-1.38)
  const climbed=await page.evaluate(()=>{
    core.reset(5,5)
    core.addTerrain(0,0,2,.5,1.5,true)
    const id=core.spawn(0,0,1.1,.36,Math.PI)
    for(let i=0;i<35;i++){core.inputClimb(id,0,1,0,0,1,0);core.tick()}
    for(let i=0;i<10;i++){core.inputClimb(id,0,0,0,0,0,0);core.tick()}
    const body=new Float64Array(core.memory.buffer,core.snapshot(),24)
    const climb=new Float64Array(core.memory.buffer,core.snapshotClimb(),16)
    return [body[1],body[2],climb[0],climb[3]]
  })
  assert.ok(climbed[0]>=1.49 && climbed[2]===0 && climbed[3]===0)
  await page.evaluate(()=>core.reset(8,5))
  await key.press('r')
  await go(36)
  await page.evaluate(()=>{window.countPass=true;report()})
  await go(35)
  console.log('main pass',await page.evaluate(()=>{window.countPass=false;return report()}))
  await key.press('c');await go(80)
  assert.equal(await page.locator('#view span').innerText(),'背后')
  const startHeading=await read()
  await key.down('w');await go(245);await key.up('w')
  const ahead=await read()
  assert.ok(ahead[0]>startHeading[0] && ahead[2]>startHeading[2])
  await shot('chase')
  await key.down('d');await go(476);await key.up('d')
  const turned=await read()
  assert.ok(turned[6]<0 && turned[7]>.5)
  await key.down('s');await go(410);await key.up('s')
  const reverse=await read()
  assert.ok(reverse[0]>turned[0] && reverse[2]<turned[2] && reverse[6]===turned[6])
  await shot('turn')
  await key.press('r')
  await click('#view');await click('#view');await click('#view');await go(125)
  if(process.env.POSE){
    await page.setViewportSize({width:innerWidthForShot,height:1360})
    await page.waitForTimeout(140);await go(90)
    await closeup('stand')
    await key.down('s');await go(120);await key.up('s');await go(620)
    await closeup('front')
    await key.press('r')
    await key.down('e');await key.down('w');await key.down('d')
    await go(490);await key.up('w');await key.up('d');await go(340)
    await closeup('ball-rest')
    await key.down('a');await key.down('s')
    for(let i=0;i<9;i++){
      await go(60)
      assert.equal((await read())[12],2)
      await closeup('arc'+i)
    }
    await key.up('e');await key.up('a');await key.up('s');await key.press('r')
    await page.setViewportSize({width:960,height:600});await page.waitForTimeout(150);await go(120)
  }
  if(process.env.GAIT){
    await key.down('a')
    await go(330)
    for(let i=0;i<11;i++){
      await go(33)
      const box=await page.locator('#p1').boundingBox()
      await page.screenshot({path:'out/gait'+i+'.png',clip:{x:box.x-97,y:box.y+24,width:224,height:208}})
    }
    await go(530)
    await shot('wall')
    await key.up('a');await key.press('r')
    await key.down('d');await key.down('ArrowLeft');await go(510);await shot('clash')
    await go(490);await shot('press')
    await key.up('d');await key.up('ArrowLeft')
    await key.press('r')
    await key.down('w');await key.down('ArrowDown');await go(1340);await shot('far')
    await key.up('w');await key.up('ArrowDown')
    await key.press('r')
    await click('#view');await click('#view');await click('#view');await go(750);await shot('wide')
    await click('#view');await go(750)
  }
  await key.down('e');await key.down('d');await key.down('w')
  await go(245);await shot('reach')
  await go(240);await key.up('d');await key.up('w')
  await go(240)
  assert.equal((await read())[12],2)
  await shot('carry')
  await key.up('e');await key.down('Space');await go(225);await shot('leap');await key.up('Space')
  assert.ok((await read())[1]>.6 && (await read(2))[3]>4)
  await key.press('r');await key.down('e');await key.down('d');await go(605)
  await key.up('d')
  assert.equal((await read())[12],1)
  assert.match(await page.locator('#p2').textContent(),/被抓/)
  await shot('grip')
  await key.up('e');await go(205);await shot('shove')
  await key.press('r')
  const slider=await page.locator('#loss').boundingBox()
  await page.mouse.click(slider.x+slider.width-2,slider.y+12)
  await key.press('f');await go(243);await shot('fall')
  assert.ok((await read())[11]>0)
  assert.match(await page.locator('#p1').textContent(),/倒地/)
  await go(1650);assert.ok((await read())[11]===0)
  await key.press('r')
  await key.down('ArrowLeft');await key.down('Enter');await key.down('Shift')
  await go(227)
  assert.ok((await read(1))[0]<1.35 && (await read(1))[1]>.5 && (await read(1))[13]===1)
  await key.up('ArrowLeft');await key.up('Enter');await key.up('Shift')
  await click('#reset')
  await click('#fine')
  await click('[data-test=carry]')
  await go(1150)
  assert.equal((await read())[12],-1)
  assert.match(await page.locator('#p1').textContent(),/倒地/)
  await shot('carry-fall')
  await go(1600)
  assert.match(await page.locator('#result').innerText(),/倒地脱手.*0\.80 s/)
  await click('#fine')
  await page.locator('#instability').fill('46')
  await click('#close')
  await go(1100)
  assert.match(await page.locator('#p1').textContent(),/踉跄/)
  await shot('carry-stagger')
  await go(1550)
  assert.equal((await read())[12],2)
  assert.match(await page.locator('#result').innerText(),/保住球.*0\.30 s/)
  await shot('carry-result')
  await click('#exit')
  await page.locator('#loss').fill('100')
  await click('#fine')
  await click('[data-test=brake]')
  await go(2050)
  assert.match(await page.locator('#result').innerText(),/1\.78 m/)
  await shot('trial')
  await click('#again')
  await go(750)
  await click('#exit')
  const trajectories=[]
  for (const amplitude of [0,100]){
    await click('#fine')
    const r=await page.locator('#flair').boundingBox()
    await page.mouse.click(r.x+(amplitude?r.width-1:1),r.y+12)
    assert.equal(await page.locator('#flair').inputValue(),String(amplitude))
    await click('[data-test=shove]')
    const samples=[]
    for(let i=0;i<20;i++) {
      await go(100)
      samples.push(await read())
      if(i===5) await shot('amplitude'+amplitude)
    }
    assert.match(await page.locator('#result').innerText(),/1\.53 s/)
    trajectories.push(samples)
    await click('#exit')
  }
  assert.deepEqual(trajectories[0],trajectories[1])
  console.log('20 physical samples identical across visual settings')
  await click('#fine')
  await click('[data-test=reverse]')
  await go(1910)
  assert.match(await page.locator('#result').innerText(),/0\.67 s/)
  await click('#exit')
  await go(105)
  assert.equal((await read())[0],-1.38)
  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(150)
  await go(100)
  const cdp=await page.context().newCDPSession(page)
  const touch=async (type,...points)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:points})
  const button=async (name,id)=>{
    const b=await page.locator(name).boundingBox()
    return {x:b.x+b.width/2,y:b.y+b.height/2,id}
  }
  const menu=await button('#lab',1)
  await page.touchscreen.tap(menu.x,menu.y)
  const ramp=await button('[data-lab="1"]',1)
  await page.touchscreen.tap(ramp.x,ramp.y)
  await go(950)
  assert.ok((await read())[0]>-1.1)
  await click('#lab');await click('[data-lab="0"]');await go(70)
  const grab=await button('#grab',2), jump=await button('#jump',3)
  const axis={x:69,y:671,id:1}
  await touch('Start',axis);axis.x+=130
  await touch('Move',axis);await touch('Start',axis,grab)
  await go(485)
  await touch('Start',axis,grab,jump);await go(150)
  await shot('touch')
  const state=await read()
  assert.ok(state[0]>-1 && state[1]>0 && state[13]===1)
  await touch('Cancel');await go(120)
  assert.equal((await read())[13],0)
  assert.equal((await read())[20],0)
  await click('#reset')
  await click('#view');await go(90)
  assert.equal(await page.locator('#view span').innerText(),'背后')
  await touch('Start',{x:72,y:667,id:1})
  await touch('Move',{x:72,y:538,id:1})
  await page.waitForFunction(()=>document.querySelector('#stick i').style.transform.includes('-46px'),undefined,{polling:20,timeout:2000})
  await go(440)
  assert.ok((await read())[0]>-1.1)
  await touch('Move',{x:148,y:667,id:1})
  await page.waitForFunction(()=>document.querySelector('#stick i').style.transform.includes('(46px'),undefined,{polling:20,timeout:2000})
  await go(460)
  assert.ok((await read())[6]<0)
  await touch('End');await shot('chase-touch')
  await click('#view');await click('#view');await click('#view')
  await click('#reset')
  await click('#help')
  assert.ok(await page.locator('#manual').isVisible())
  await click('#done')
  await click('#sound')
  assert.equal(await page.locator('#sound').getAttribute('aria-pressed'),'false')
  for(const [width,height] of [[360,640],[390,844],[360,840],[600,800],[844,390],[736,414],[320,568],[568,320],[1024,768]]){
    await page.setViewportSize({width,height})
    await page.waitForTimeout(95)
    await go(100)
    await click('#lab')
    const bounds=await page.locator('#scenes').boundingBox()
    assert.ok(bounds.x>=0 && bounds.y+bounds.height<=height)
    await click('[data-lab="0"]')
    await go(65);await shot('screen-'+width+'x'+height)
    await click('#fine')
    if(width===844||width===390) await shot('fine-'+width)
    const problems=await page.evaluate(()=>Array.from(document.querySelectorAll('button,#dock,#keys')).filter(el=>{
      const r=el.getBoundingClientRect()
      return r.width>0 && (r.top<0||r.right>innerWidth+1||r.left<0||r.bottom>innerHeight+1)
    }).map(n=>n.id||n.textContent))
    assert.deepEqual(problems,[],'overflow at '+width+' '+problems.join(','))
    if(width===320||width===568){
      await click('[data-test=carry]')
      await go(2100)
      assert.match(await page.locator('#result').innerText(),/倒地脱手/)
      const box=await page.locator('#result').boundingBox()
      assert.ok(box.x>=0 && box.x+box.width<=width)
      await shot('carry-'+width)
      await click('#exit')
      continue
    }
    await click('#close')
  }
  console.log('errors',errors)
  assert.deepEqual(errors,[])
}finally{await browser.close()}
