import {samplePhoto} from './photo_curve.js';

// Locate the bright display inside its dark bezel. Fit each edge independently
// so that reflections, cropped corners and perspective do not shift all cells.
function line(samples, tol){
    let best=[];
    const stride=Math.max(1,Math.floor(samples.length/18));
    for(let i=0;i<samples.length;i+=stride)for(let j=i+stride;j<samples.length;j+=stride){
        const [x,y]=samples[i],[u,v]=samples[j],m=(v-y)/(u-x);
        if(Math.abs(m)>.23)continue;
        const near=samples.filter(([a,b])=>Math.abs(b-y-m*(a-x))<tol);
        if(near.length>best.length)best=near;
    }
    if(best.length<15)return null;
    const avg=fn=>best.reduce((s,p)=>s+fn(...p),0)/best.length;
    const x=avg(a=>a),y=avg((a,b)=>b);
    const m=avg((a,b)=>(a-x)*(b-y))/avg(a=>(a-x)**2);
    return a=>y+m*(a-x);
}
export function locate({data,width:w,height:h}){
    if(w<600 || w/h<1.05 || w/h>2.25)return;
    const bright=(x,y)=>{
        const k=4*(Math.round(y)*w+Math.round(x));
        return data[k+2]>118 && data[k+1]>100 && data[k+2]>data[k]-12;
    };
    function edge(horizontal,rev,start,end){
        const N=horizontal?h:w,s=[];
        for(let a=start;a<end;a+=(end-start)/90){
            for(let b=0;b<N*.48;b+=2){
                const c=rev?N-1-b:b;
                const test=d=>horizontal?bright(a,c+d):bright(c+d,a);
                if(test(0)&&test(rev?-5:5)&&test(rev?-9:9)){s.push([a,c]);break;}
            }
        }
        return line(s,Math.max(3,N*.005));
    }
    const top=edge(true,false,.15*w,.86*w),bot=edge(true,true,.15*w,.86*w);
    if(!top||!bot||bot(w/2)-top(w/2)<.38*h)return;
    const a=top(w/2),b=bot(w/2);
    const left=edge(false,false,a+.08*(b-a),b-.08*(b-a)),right=edge(false,true,a+.08*(b-a),b-.08*(b-a));
    if(!left||!right||right(h/2)-left(h/2)<.6*w)return;
    function corner(x,y){
        let u=x(h/2);
        for(let i=0;i<5;i++)u=x(y(u));
        return {x:u,y:y(u)};
    }
    return [corner(left,top),corner(right,top),corner(right,bot),corner(left,bot)];
}

export function project([a,b,c,d]){
    const dx=b.x-c.x,dy=b.y-c.y,ex=d.x-c.x,ey=d.y-c.y;
    const u=a.x-b.x+c.x-d.x,v=a.y-b.y+c.y-d.y;
    const det=dx*ey-dy*ex,g=(u*ey-v*ex)/det,k=(v*dx-u*dy)/det;
    return (x,y)=>{
        x/=1024;y/=600;
        const q=1+g*x+k*y;
        const val=t=>(a[t]*(1-x-y)+b[t]*(1+g)*x+d[t]*(1+k)*y)/q;
        return {x:val('x'),y:val('y')};
    };
}
// Normalized 8 × 13 digit prototypes averaged from the October calibration set.
// Each nibble is ink coverage, not a photo, filename, batch or lookup of roast values.
const templates=[
    "1223200038bcb6108ddcec40bb75ae81d9415da2d8304cb2d8204cb2d9204ca2da315c91cc759d618ddbca3148bb951001342000",
    "01221000259a61007ade820067bd8200138d8200017c8201017c8200016c9100016c8100127c931068beda62699aa96223333320",
    "1233200059bcb710adccee61ba55be9232029e930016bb63025ab82216bb82025cb62001bd953201eedccb62abbbaa6223333320",
    "0122100069bba610bcbadd61a966bd712223ac82026bd930039cd9400026bd8142227cb2ca65aca2bfdbcb6247aa952101221100",
    "000123000038cb20016bed4113acdc412898bc416b65ac419943ad41b944bd62dcabdec699abeda41114bc620001693100001100",
    "233333209dcdcc70cda99851bc521100ceba9600cedeee7077558ec321015bd511113cd4a7337da3beecdc6148aba62001122100",
    "0244300039ccd9106dcbeb5099648840a9564111ceddd931cb86ce71cb126e93ba226da2cd437c927edbba602599742000100000",
    "23322210cdddcc7189aadf912236cd510017d921003ad401017c910004ac500115cb200129d910023ad700023793000001100000",
    "16996300ceaaed10fb12bf61fb12cb50ba54bb40afeef800ec85ef90f4206fd2f5008ee1da96ab90dfeee8108566300013332000",
    "012210005abc9400bedcda30ea55bd50e7127d71eb43ae82cebade828cdbde922444ad818745bc40adccc71059aa720002210000"
].map(row=>Array.from(row,x=>parseInt(x,16)/15));

function panelFields(p){
    // RUBASSE 1024 × 600 display. Locate each numeric row separately.
    const rows=[44,73,130],out=[];
    for(const [ri,cy] of rows.entries()){
        const cols=[33,42,55,64,79,87,...(ri===0?[100]:[96,109])];
        const ink=(x,y)=>Math.min(1,Math.max(0,(10-parseInt(p[y][x],16))/7));
        let best=Infinity,dx=0,dy=0;
        for(let y=-5;y<=5;y++)for(let x=-6;x<=5;x++){
            let score=.04*(x*x+y*y);
            for(let j=-5;j<=5;j++)for(const k of [29,37,46,50,59,69,74,83,ri?91:92,ri?104:105,113])score+=ink(k+x,cy+y+j);
            for(const i of cols)for(let k=-2;k<=2;k++)score+=2*(ink(i+x+k,cy+y-7)+ink(i+x+k,cy+y+7))-ink(i+x+k,cy+y-4)-ink(i+x+k,cy+y+4);
            if(score<best){best=score;dx=x;dy=y}
        }
        function patch(center,ox,oy){
            const a=[];
            for(let y=-6;y<=6;y++)for(let x=-3;x<=4;x++)a.push(ink(center+dx+x+ox,cy+dy+y+oy));
            return a;
        }
        const digits=cols.map(c=>{
            const scores=templates.map(()=>1e6);
            for(let ox=-2;ox<=2;ox++)for(let oy=-1;oy<=1;oy++){
                const a=patch(c,ox,oy);
                templates.forEach((t,i)=>{
                    let d=.35*(ox*ox+oy*oy);
                    for(let j=0;j<a.length;j++)d+=(a[j]-t[j])**2;
                    scores[i]=Math.min(scores[i],d);
                });
            }
            const order=scores.map((d,i)=>({i,d})).sort((a,b)=>a.d-b.d);
            return [order[0].i,Math.round(order[0].d*10)/10,Math.round((order[1].d-order[0].d)*10)/10];
        });
        out.push(digits);
    }
    return out;
}

function readEvents(image,at){
    const crop=[];
    for(let y=421;y<580;y++){
        let row='';
        for(let x=832;x<968;x++){
            const p=at(x,y);
            const k=4*(Math.round(p.y)*image.width+Math.round(p.x));
            row+=(image.data[k+1]>>4).toString(16);
        }
        crop.push(row);
    }
    const result={};
    const digits=arr=>arr.every(([,dist,margin])=>dist<11 && margin>=.5)?arr.map(d=>d[0]).join(''):'';
    panelFields(crop).forEach((row,i)=>{
        const key=['tp','fc','drop'][i];
        const t=digits(row.slice(0,4)),v=digits(row.slice(4));
        const seconds=Number(t.slice(0,2))*60+Number(t.slice(2));
        if(t && +t.slice(2)<60 && seconds>0 && seconds<=900)
            result[key+'Time']=t.slice(0,2)+':'+t.slice(2);
        if(v && +v/10>(i?120:25) && +v/10<(i?260:100))result[key+'Temp']=+v/10;
    });
    return result;
}

function controls({data,width},corners,drop){
    // Follow the red and dark-blue horizontal runs independently. Reject
    // isolated crossings with the rising BT and lighter exhaust traces.
    const at=project(corners);
    const readings=[];
    for(let sec=0;sec<drop-4;sec+=2){
        const votes=[new Map(),new Map()];
        for(let j=0;j<=200;j++){
            const p=at(sec*1024/900,600-j);
            const y=Math.round(p.y),x=Math.round(p.x);
            let fire=0,fan=0;
            for(let k=-3;k<=3;k++){
                const idx=4*(y*width+x+k),r=data[idx],g=data[idx+1],b=data[idx+2];
                if(r>g+24 && r>b+10 && g<145)fire++;
                if(b>r+34 && b>g+23 && g<119 && (b-g)>(g-r)*1.15)fan++;
            }
            for(const [channel,n] of [fire,fan].entries()){
                if(n<3 || (channel===1 && j<46 && n<6))continue;
                const val=Math.round(j/10)*5, map=votes[channel];
                map.set(val,Math.max(n,map.get(val)||0));
            }
        }
        readings.push(votes.map(m=>[...m].sort((a,b)=>b[1]-a[1])[0]?.[0]));
    }
    const last=[null,null],events=[];
    for(let i=0;i<readings.length;i++){
        let changed=false;
        for(let c=0;c<2;c++){
            const val=readings[i][c];
            if(val==null||val===last[c]||i<5)continue;
            // A large downward jump must persist across multiple windows:
            // avoid substituting the darker pressure trace for a lost fan line.
            if(c===1 && last[c]!=null && val<last[c]-15 &&
                readings.slice(i,i+18).filter(r=>r[c]===val).length<13)continue;
            const run=readings.slice(i,i+8).filter(r=>r[c]===val);
            if(run.length<4 || (c===1 && run.length<5))continue;
            if(c===1 && last[c]!=null && val<last[c] && run.length<7)continue;
            if(last[c]!=null && Math.abs(val-last[c])===5 && run.length<6)continue;
            last[c]=val;
            changed=true;
        }
        if(!changed||last.includes(null)||(!events.length && last[0]<40))continue;
        const s=i*2,time=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
        const action={time,temp:'未辨識',burner:'約'+last[0]+'%',damper:'約'+last[1]+'%',estimated:true,settingEstimated:true,note:'照片紅火藍風階梯估讀，請核對設定及變更時間'};
        if(events.length && s-events.at(-1).s<=8)events.pop();
        if(events.at(-1)?.action.burner!==action.burner || events.at(-1)?.action.damper!==action.damper)events.push({s,action});
    }
    return events.map(e=>e.action);
}
export function trace(image,corners,seconds){
    const {points}=samplePhoto(image,corners,seconds);
    return {points,events:controls(image,corners,seconds)};
}
export function recognize(image){
    const empty={corners:[],points:[],events:[],tpTime:'',fcTime:'',dropTime:'',tpTemp:null,fcTemp:null,dropTemp:null};
    const screen=locate(image);
    if(!screen)return empty;
    const at=project(screen);
    const corners=[at(27,12),at(581,12),at(581,520),at(27,520)];
    const fields=readEvents(image,at);
    if(Object.keys(fields).length<3)return empty;
    if(fields.tpTime>=fields.fcTime || fields.fcTime>=fields.dropTime || fields.tpTime>=fields.dropTime)return empty;
    const [m,s]=(fields.dropTime||'').split(':').map(Number);
    const result={...empty,...fields,corners};
    if(!fields.dropTime)return result;
    const traced=trace(image,corners,60*m+s);
    if(traced.points.filter(p=>p.ror!==null).length<3)return empty;
    return {...result,...traced};
}
