const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('C:/Users/samcc/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async()=>{
const browser=await chromium.launch({channel:'msedge'});
try{
const page=await browser.newPage();
await page.route('**/*',r=>{const name=path.basename(new URL(r.request().url()).pathname);return /^[a-z_]+\.js$/.test(name)?r.fulfill({path:path.resolve('js',name)}):r.fulfill({contentType:'text/html',body:'<html></html>'})});
await page.goto('https://coffee.test/');
const photos=Array.from({length:8},(_,i)=>'data:image/jpeg;base64,'+fs.readFileSync('rubase20261030-ror-data/'+(i+1)+'.jpg','base64'));
const expected=JSON.parse(fs.readFileSync('20261030_sca_roasting_data_export.md','utf8')).map(r=>[r.tp_time,r.tp_temp_c,r.fc_time,r.fc_temp_c,r.drop_time,r.drop_temp_c]);
const result=await page.evaluate(async({photos,expected})=>{
const mod=await import('/auto_curve.js');
const output=[];
for(const [i,url] of photos.entries()){
const img=new Image();img.src=url;await img.decode();
const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
const frame=ctx.getImageData(0,0,img.width,img.height);
const screen=mod.locate(frame);
if(!screen)throw Error('no screen');

const res=mod.recognize(frame);
const actual=[res.tpTime,res.tpTemp,res.fcTime,res.fcTemp,res.dropTime,res.dropTemp];
if(JSON.stringify(actual)!==JSON.stringify(expected[i]))throw Error('event mismatch '+(i+1));
const points=res.points.filter(p=>Number.isFinite(p.ror));
if(points.length<20||res.events.length<3||res.points.some(p=>!p.estimated))throw Error('curve '+(i+1));
output.push([i+1,points.length,res.events.length]);
}
if(mod.recognize(new ImageData(1024,768)).corners.length)throw Error('blank frame');
return output;
},{photos,expected});
console.log(JSON.stringify(result));
}finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
