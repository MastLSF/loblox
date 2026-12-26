import test from 'node:test'
import assert from 'node:assert/strict'
import {RelativeDrag} from '../input/relative.mjs'

test('a press preserves the offset and a new press resumes a fractional displacement',()=>{
  const drag=new RelativeDrag(), p={x:20.5,y:196.75}
  assert.ok(drag.begin(0,p,320,560))
  assert.deepEqual(p,{x:20.5,y:196.75})
  assert.equal(drag.move(0,320.25,559.5),p)
  assert.deepEqual(p,{x:20.75,y:196.25})
  drag.move(0,91,1003)
  drag.move(0,91,1003)
  assert.equal(drag.end(0),p)
  assert.deepEqual(p,{x:-208.5,y:639.75})
  drag.move(0,0,0)
  assert.ok(drag.begin(1,p,3.5,43))
  assert.deepEqual(p,{x:-208.5,y:639.75})
  drag.move(1,13.5,33)
  drag.end(1)
  assert.deepEqual(p,{x:-198.5,y:629.75})
})

test('pointers keep ownership across crossings and end independently',()=>{
  const drag=new RelativeDrag(), a={x:100,y:25}, b={x:300,y:100}
  assert.ok(drag.begin(5,a,50,10))
  assert.ok(!drag.begin(5,b,310,22))
  assert.ok(!drag.begin(6,a,310,22))
  assert.ok(drag.begin(6,b,310,22))
  drag.move(5,250,20)
  drag.move(6,110,12)
  drag.end(5)
  drag.move(5,250,120)
  drag.move(6,120,12)
  assert.deepEqual([a,b],[{x:300,y:35},{x:110,y:90}])
  drag.clear()
  assert.equal(drag.move(6,300,0),undefined)
  assert.ok(drag.begin(5,b,100,100))
  assert.deepEqual(b,{x:110,y:90})
})

test('invalid events do not alter the point and sample rate does not affect the endpoint',()=>{
  const drag=new RelativeDrag(), p={x:48,y:17}
  assert.ok(!drag.begin(0,p,Infinity,1))
  assert.ok(!drag.begin(0,null,1,1))
  assert.ok(drag.begin(0,p,150,150))
  drag.move(0,NaN,50)
  assert.deepEqual(p,{x:48,y:17})
  for(let i=0;i<1000;i++) drag.move(0,i/3,-i/9)
  drag.move(0,151,149)
  assert.deepEqual(p,{x:49,y:16})
})
