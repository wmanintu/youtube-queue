const http=require('http'),fs=require('fs');const { chromium }=require('playwright-core');
http.createServer((q,r)=>{if(q.url==='/p.js'){r.setHeader('content-type','text/javascript');return r.end(fs.readFileSync('src/lib/youtubePlayer.js'))}r.setHeader('content-type','text/html');r.end('<!doctype html><body>x')}).listen(8099,async()=>{
const b=await chromium.launch({channel:'chrome'});const p=await b.newPage();await p.goto('http://localhost:8099/');
for(const [n,id] of [['Rick Astley 3:33','dQw4w9WgXcQ'],['first video 0:19','jNQXAC9IVRw'],['Gangnam 4:12','9bZkp7q19f0'],['missing','aaaaaaaaaaa'],['live','jfKfPfyJRdk']]){const t=Date.now();const r=await p.evaluate(async id=>{try{return await (await import('/p.js')).probeVideo(id)}catch(e){return 'ERR '+e.message}},id);console.log(`::notice::${n}: ${Date.now()-t}ms ${JSON.stringify(r)} leftovers ${await p.locator('iframe').count()}`)}
process.exit(0)});
