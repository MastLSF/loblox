import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const wasm=readFileSync('out/core.wasm')
const result=await build({entryPoints:['lab/main.mjs'],bundle:true,format:'iife',target:'es2020',minify:true,write:false,
  define:{__PHYSICS__:JSON.stringify(wasm.toString('base64'))}})
const license=['three/LICENSE','assemblyscript/LICENSE','assemblyscript/NOTICE']
  .map(file=>readFileSync('node_modules/'+file,'utf8')).join('\n')
const doc=readFileSync('lab/shell.html','utf8').replace('<!--build-->',()=>
  '<!--'+license+'-->\n<script>'+result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>')
writeFileSync('playground.html',doc)
console.log('playground.html',Buffer.byteLength(doc),'bytes | WASM',wasm.length,'bytes')
