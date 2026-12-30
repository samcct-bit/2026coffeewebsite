// The photo supplies geometry and traces. Numeric scales are device settings,
// never inferred from the machine name alone.
export const defaults={minutes:15,min:-10,max:50,power:100,ror:'green',fire:'red',fan:'blue'};
export const colors={green:'綠',red:'紅',blue:'藍',cyan:'青',orange:'橙',purple:'紫',off:'略過'};
export function valid(p){
    const active=[p.ror,p.fire,p.fan].filter(c=>c!=='off');
    return Number.isInteger(p.minutes)&&p.minutes>=1&&p.minutes<=60&&
        Number.isFinite(p.min)&&Number.isFinite(p.max)&&p.min>=-150&&p.max<=250&&p.min<p.max&&
        Number.isFinite(p.power)&&p.power>=1&&p.power<=100&&active.length>0&&
        active.every(c=>Object.hasOwn(colors,c))&&new Set(active).size===active.length;
}
const stamp=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
function classify(r,g,b){
    const delta=Math.max(r,g,b)-Math.min(r,g,b);
    if(delta<39)return;
    if(r>g+18&&r>b+20)return g>b+delta*.35?'orange':'red';
    if(g>r+16&&g>b+delta*.26)return 'green';
    if(b>g+16&&b>r+10)return r>g+delta*.25?'purple':'blue';
    if(Math.min(b,g)>r+20&&Math.abs(b-g)<delta*.36)return 'cyan';
}
// Detect long, contrasting grid lines in both polarities. Reject sparse
// borders, text, and portrait paper without a plotted series.
export function grid({data,width:w,height:h}){
    if(w<320||h<180||w<h)return;
    const gray=new Uint8Array(w*h);
    for(let i=0;i<gray.length;i++)gray[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])/4;
    function edges(n,m,step,stride){
        const lines=[];
        for(let i=3;i<n-3;i++){
            let score=0;
            for(let j=0;j<m;j+=2){
                const k=i*step+j*stride;
                if(Math.abs(gray[k]-(gray[k-3*step]+gray[k+3*step])/2)>19)score++;
            }
            if(score<m*.17)continue;
            const last=lines.at(-1);
            if(last&&i-last.end<5){
                last.end=i;
                if(score>last.score)Object.assign(last,{score,i});
            }else lines.push({start:i,end:i,score,i});
        }
        if(lines.length<3)return;
        const peak=Math.max(...lines.map(l=>l.score));
        const strong=lines.filter(l=>l.score>=peak*.58);
        if(strong.length>=3&&strong.at(-1).i-strong[0].i>n*.36)
            return [strong[0],strong.at(-1)].map(l=>Math.round((l.start+l.end)/2));
    }
    const x=edges(w,h,1,w),y=edges(h,w,w,1);
    if(!x||!y||x[1]-x[0]<y[1]-y[0])return;
    return [{x:x[0],y:y[0]},{x:x[1],y:y[0]},{x:x[1],y:y[1]},{x:x[0],y:y[1]}];
}
export function scan({data,width},corners,drop,p){
    if(!valid(p)||!(drop>0&&drop<=p.minutes*60))throw Error('請核對刻度與下豆時間');
    const [a,,b]=corners,span=p.minutes*60;
    const samples=[];
    for(let s=0;s<=drop;s+=3){
        const x=Math.round(a.x+(b.x-a.x)*s/span),bands=[[],[],[]];
        for(let y=a.y;y<=b.y;y++){
            for(let dx=-2;dx<=2;dx++){
                const k=4*(y*width+x+dx);
                const color=classify(data[k],data[k+1],data[k+2]);
                if(!color)continue;
                const i=color===p.ror?0:color===p.fire?1:color===p.fan?2:-1;
                if(i<0)continue;
                const list=bands[i],last=list.at(-1);
                if(last&&y-last.end<=2){last.end=y;last.votes++;}
                else list.push({start:y,end:y,votes:1});
            }
        }
        samples.push(bands.map(list=>{
            list.sort((a,b)=>b.votes-a.votes);
            const best=list[0];
            if(!best||best.votes<4||list[1]?.votes>best.votes*.55||best.end-best.start>(b.y-a.y)*(list===bands[0] ? .08 : .035))return null;
            return {v:(b.y-(best.start+best.end)/2)/(b.y-a.y),weak:best.votes<9||list.length>1};
        }));
    }
    const points=[],events=[],last=[null,null];
    for(let i=0;i<samples.length;i++){
        const s=i*3,[line]=samples[i];
        if(i%5===0&&p.ror!=='off'){
            const ror=line?Math.round((p.min+line.v*(p.max-p.min))*10)/10:null;
            points.push({timeS:s,timeStr:stamp(s),beanTemp:null,ror,estimated:true,rorBasis:line?'photo-estimate':'unreadable',
                confidence:!line||line.weak?'low':'estimate',temperatureBasis:'missing',note:''});
        }
        let changed=false,changeAt=i;
        for(let c=0;c<2;c++){
            const here=samples[i][c+1];
            if(!here)continue;
            const value=Math.round(here.v*p.power);
            const stable=samples.slice(i,i+5).filter(v=>v[c+1]&&Math.abs(v[c+1].v*p.power-value)<=Math.max(.6,p.power*.014));
            if(stable.length<4||last[c]!=null&&Math.abs(value-last[c])<Math.max(1,p.power*.025))continue;
            // The vertical edge is deliberately discarded as an ambiguous
            // reading. Date a step halfway across a short unreadable interval.
            let prior=i-1;
            while(prior>=0&&!samples[prior][c+1]&&i-prior<=5)prior--;
            if(prior<0&&i<=1)changeAt=0;
            else if(prior>=0&&i-prior<=5)changeAt=Math.min(changeAt,Math.round((prior+i)/2));
            last[c]=value;changed=true;
        }
        if(changed){
            const label=v=>v==null?'':'約'+v+(p.power===100?'%':'');
            const time=stamp(changeAt*3);
            if(events.at(-1)?.time>=time)events.pop();
            events.push({time,temp:'未辨識',burner:label(last[0]),damper:label(last[1]),
                estimated:true,settingEstimated:true,confidence:'low',note:'照片階梯估讀，請核對時間與風火'});
        }
    }
    const found=points.filter(pt=>pt.ror!=null);
    const hasLine=found.length>=4&&found.length>=points.length*.18;
    return {points:hasLine?points:[],events:events.length>60||(!hasLine&&events.length<2)?[]:events};
}
export function position(corners,u,v){
    const [a,b,c,d]=corners;
    const coord=k=>(a[k]*(1-u)+b[k]*u)*(1-v)+(d[k]*(1-u)+c[k]*u)*v;
    return {x:coord('x'),y:coord('y')};
}
export function warning(pt,prev,next){
    if(!Number.isFinite(pt.ror))return '缺測';
    if(pt.rorBasis==='manual')return '';
    if(pt.confidence==='low')return '線色微弱或重疊';
    if(prev&&next){
        if(prev.ror==null||next.ror==null)return '鄰點缺測';
        if(Math.abs(pt.ror-(prev.ror+next.ror)/2)>5)return '局部突變';
    }
    return '';
}
