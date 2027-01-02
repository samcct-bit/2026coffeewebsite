import {descriptors,scales} from './tasting_model.js';

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});

export function tastingTimeline(report){
    const {timeline,days,stats,unstable,excluded,repeated}=report;
    const box=node('section');
    box.style.cssText='overflow-wrap:anywhere;margin:1rem 0;line-height:1.6';
    box.append(node('h3','養豆與風味追蹤'));
    const status=stats?'可供 AI 校準 · '+days+' 天，平均強度 ｜ 酸 '+stats.acid+' · 甜 '+stats.sweet+' · 苦 '+stats.bitter
        :days<2?'合格盲測 '+days+' 天，還需要 '+(2-days)+' 天。請固定沖煮條件，另日盲測。'
        :unstable.join('、')+'跨日相差超過 1 級，暫不納入 AI。請確認沖煮條件並複測。';
    box.append(node('p',status));
    const skips=Object.entries(excluded).map(([k,v])=>k+' × '+v);
    if(skips.length)box.append(node('p','未採計 ｜ '+skips.join('、')));
    if(!timeline.length)return box;
    if(days>=2){
        box.append(node('strong','跨日重複描述 · 合格盲測中出現的天數'));
        for(const [key,title] of Object.entries(descriptors)){
            const words=repeated[key].map(([w,count])=>w+'（'+count+'/'+days+'）');
            box.append(node('div',title+' ｜ '+(words.join('、')||'尚無相同用詞')));
        }
    }
    box.append(node('p','烘焙當天為第 0 天。酸、甜、苦為強度，不能據此判斷最佳賞味日。'));
    for(const {age,note,reason} of timeline){
        const row=node('div');
        row.style.cssText='border-top:1px solid currentColor;padding:.6rem 0';
        row.append(node('strong','第 '+age+' 天 · '+note.date),node('div',reason||'當日合格盲測'));
        const bars=node('div');
        bars.style.cssText='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem';
        for(const [key,label] of Object.entries(scales)){
            const item=node('div',label+' '+note[key]);
            const rail=node('div'),fill=node('div');
            rail.style.cssText='background:rgba(152,138,115,.22);height:5px;border-radius:3px';
            fill.style.cssText='height:100%;border-radius:3px;background:currentColor';
            fill.style.width=note[key]*20+'%';
            rail.append(fill);item.append(rail);bars.append(item);
        }
        row.append(bars,node('div','風味 '+note.flavor+' ｜ 口感 '+note.mouthfeel+' ｜ 餘韻 '+note.aftertaste));
        box.append(row);
    }
    box.append(node('small','每天只採計最新一杯合格盲測。AI 僅使用符合條件的快記平均強度與天數。'));
    return box;
}
