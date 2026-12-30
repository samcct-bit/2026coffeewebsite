const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Users/samcc/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge'});
 try{
 const p=await browser.newPage({viewport:{width:390,height:844}});
 await p.route('**/*',r=>{
    const file=path.basename(new URL(r.request().url()).pathname);
    return /^[a-z_]+\.js$/.test(file)?r.fulfill({path:path.resolve('js',file)}):
        r.fulfill({contentType:'text/html',body:'<form><section></section></form>'});
 });
 await p.goto('https://coffee.test/');
 const result=await p.evaluate(async()=>{
    const {reviewPhoto}=await import('/quick_review.js');
    const {machines}=await import('/machines.js');
    const {grid,scan,defaults,warning}=await import('/chart_reader.js');
    const {settings}=await import('/photo_overlay.js');
    const c=document.createElement('canvas'),ctx=c.getContext('2d'),host=document.querySelector('section');
    c.width=960;c.height=540;
    const out=[];
    for(const [id,machine] of Object.entries(machines)){
        const dark=id==='black',swap=id==='tank';
        ctx.fillStyle=dark?'#111':'white';ctx.fillRect(0,0,960,540);
        function line(color,coords,width=4){
            ctx.beginPath();ctx.lineWidth=width;ctx.strokeStyle=color;
            for(const [x,y] of coords)ctx.lineTo(x,y);
            ctx.stroke();
        }
        for(let x=80;x<=880;x+=80)line('#888',[[x,40],[x,480]],2);
        for(let y=40;y<=480;y+=44)line('#888',[[80,y],[880,y]],2);
        line(swap?'#ac39d2':'#009944',[[80,128],[880,304]]);
        line(swap?'#124af0':'#ed1818',[[80,216],[400,216],[400,326],[880,326]]);
        line(swap?'#ed1818':'#124af0',[[80,392],[560,392],[560,370],[880,370]]);
        ctx.fillStyle=dark?'#111':'white';ctx.fillRect(470,180,20,70);
        const source=ctx.getImageData(0,0,960,540);
        const read=await reviewPhoto(host,source,{dataUrl:c.toDataURL()},{machine});
        const find=s=>host.querySelector(s);
        if(!swap&&!find('#quick-points input'))throw Error('no automatic preview '+id);
        if(swap&&find('#quick-points input'))throw Error('unexpected green trace on purple chart');
        find('[aria-label="時間軸最右（分）"]').value='10';
        if(swap){
            find('[aria-label="ROR 線"]').value='purple';
            find('[aria-label="火力線"]').value='blue';
            find('[aria-label="風門線"]').value='red';
        }
        if(dark)find('[aria-label="ROR 最高"]').value='70';
        find('[name=dropTime]').value='09:00';
        find('[data-calibration] button').click();
        let blocked=false;
        try{read()}catch(e){blocked=e.message.includes('圖框')}
        find('[data-check] input').checked=true;
        const data=read(),points=JSON.parse(data.rorDatapointsJson),events=JSON.parse(data.timelineActionsJson);
        const overlay=find('[data-photo] canvas');
        const drawn=overlay.getContext('2d').getImageData(155,135,12,18).data.some(n=>n>0);
        find('[data-toggle]').click();
        const hidden=overlay.hidden;
        const errors=points.filter(q=>q.ror!=null).map(q=>Math.abs(q.ror-(-10+(dark?80:60)*(.8-.4*q.timeS/600))));
        out.push({id,blocked,hidden,drawn,read:errors.length,worst:Math.max(...errors),gap:points.find(q=>q.timeS===300)?.ror,
            warn:find('#quick-points').textContent.includes('缺測'),events:events.map(e=>[e.time,e.burner,e.damper])});
    }
    if(settings(machines.tank).ror!=='purple'||settings(machines.black).max!==70||settings(machines.yang).max!==50)throw Error('machine settings');
    if(!warning({ror:28},{ror:11},{ror:12}))throw Error('jump');
    return out;
 });
 console.log(JSON.stringify(result));
 for(const r of result){
    assert.ok(r.blocked&&r.hidden&&r.drawn&&r.warn&&r.gap===null&&r.read>=32&&r.worst<1);
    assert.equal(r.events.length,3);
    assert.deepEqual(r.events.map(e=>e.slice(1)),[['約60%','約20%'],['約35%','約20%'],['約35%','約25%']]);
    assert.deepEqual(r.events.map(e=>e[0]),['00:00','04:00','06:00']);
 }
 const dir='roast_db20260510_Tank200';
 if(fs.existsSync(dir)){
    const images=fs.readdirSync(dir).filter(f=>/#\d+\.jpg$/i.test(f)).map(f=>'data:image/jpeg;base64,'+fs.readFileSync(path.join(dir,f)).toString('base64'));
    const hits=await p.evaluate(async photos=>{
        const m=await import('/chart_reader.js'),a=await import('/auto_curve.js');
        let found=0;
        for(const url of photos){
            const img=new Image();img.src=url;await img.decode();
            const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
            const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
            const source=ctx.getImageData(0,0,c.width,c.height),box=m.grid(source);
            const d=box?m.scan(source,box,600,m.defaults):a.recognize(source);
            if(d.events.length||d.points.length)found++;
        }
        return found;
    },images);
    console.log('paper',images.length,'false positives',hits);assert.equal(hits,0);
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
