// Shared by the catalogue, individual roast pages and printed labels.
(globalThis.window || globalThis).CoffeeMenu = (() => {
    const groups = {
        花香: ['#eadabc', /茉莉|橙花|檸檬花|玫瑰|百合|白花|桂花|紫羅蘭|花香/g],
        莓果: ['#c17982', /黑醋栗|黑莓|草莓|藍莓|覆盆[莓子]|蔓越莓|莓果|野莓|櫻桃/g],
        柑橘: ['#e5a052', /柑橘|葡萄柚|柳橙|檸檬(?!花)|橘子|佛手柑|黃柑|香橙/g],
        甜感: ['#c89862', /蜂蜜|焦糖|黑糖|蔗糖|楓糖|蜜糖|太妃糖|甘蔗|甜感|甘甜/g],
        可可: ['#a78266', /可可|巧克力|黑巧/g],
        核果: ['#eda485', /水蜜桃|蜜桃|白桃|黃桃|烏梅|紅李|黑李|杏桃|李子/g],
        茶韻: ['#a0b68d', /紅茶|白茶|綠茶|烏龍|高山茶|茶感|茶香|茶韻/g],
        葡萄: ['#bb95cf', /葡萄(?!柚)/g],
        堅果: ['#cd9e76', /榛果|堅果|杏仁|核桃|腰果|花生/g]
    };
    const families = {花香:'floral', 莓果:'berry', 柑橘:'citrus', 可可:'cocoa',
        核果:'peach', 茶韻:'tea', 葡萄:'grape', 堅果:'nut'};
    const special = {玫瑰:'rose', 草莓:'strawberry', 檸檬:'lemon', 蜂蜜:'honey', 蜜糖:'honey'};
    const origins = {'衣索比亞':'ETHIOPIA','肯亞':'KENYA','哥斯大黎加':'COSTA RICA','哥倫比亞':'COLOMBIA','巴拿馬':'PANAMA','瓜地馬拉':'GUATEMALA','泰國':'THAILAND','巴西':'BRAZIL','台灣':'TAIWAN','印尼':'INDONESIA','盧安達':'RWANDA'};
    function describe(bean) {
        const source = [bean.name,bean.origin,bean.englishName].join(' ').toUpperCase();
        const country = Object.keys(origins).find(k => source.includes(k) || source.includes(origins[k])) || bean.origin || '未提供';
        const hits = new Set(), terms = new Set(), secondary = [];
        let art = 'seal', artName = '';
        for (const line of bean.flavors) {
            const list = [];
            for (const [key,[,pattern]] of Object.entries(groups)) {
                for (const match of String(line).matchAll(pattern)) {
                    hits.add(key);
                    list.push({word:match[0],index:match.index,key});
                }
            }
            list.sort((a,b)=>a.index-b.index);
            const motif = list.find(item => special[item.word] || families[item.key]);
            if (!artName && motif) {
                art = special[motif.word] || families[motif.key];
                artName = special[motif.word] ? motif.word : motif.key;
            }
            if (list.length) terms.add(list[0].word);
            secondary.push(...list.slice(1).map(item=>item.word));
        }
        const words = [...new Set([...terms,...secondary])];
        const notes = words.slice(0,3).join('・');
        const title = bean.name.replace(/^Kenya AA Ndari Estate 72hr Washed$/i,'肯亞 Ndari 莊園 AA')
            .replace(/^Ethiopia Guji Gesha G1 Washed$/i,'衣索比亞 古吉藝伎 G1 水洗');
        return {country,region:origins[country] || 'MICRO LOT',hits,art,artName,notes,title};
    }
    const el = id => document.getElementById(id);
    function init(state,render) {
        const expand = open => {
            el('extra').hidden = !open;
            el('filter').setAttribute('aria-expanded', String(open));
            el('flavors').classList.toggle('all',open);
        };
        const search = () => {
            location.hash = 'selection-portal';
            el('q').closest('label').classList.add('shown');
            el('q').focus();
        };
        el('find').onclick = search;
        el('filter').onclick = () => expand(el('extra').hidden);
        el('menu').onclick = () => {
            const open = el('navigation').classList.toggle('open');
            el('menu').setAttribute('aria-expanded',String(open));
        };
        el('navigation').onclick = event => {
            if (event.target.hash === '#brewing') el('brewing').open = true;
            if(el('navigation').classList.contains('open')) el('menu').click();
        };
        const update = () => {
            state.limit = 6;
            render();
        };
        for (const id of ['origin','roast','sort','q']) {
            el(id).oninput = () => { state[id] = el(id).value.trim().toLowerCase(); update(); };
        }
        document.querySelectorAll('.clear').forEach(btn=>btn.onclick=()=>{
            state.origin = state.roast = el('origin').value = el('roast').value = 'all';
            state.sort = el('sort').value = 'default';
            state.q = state.flavor = el('q').value = '';
            update();
        });
        el('more').onclick = () => { state.limit += 6; render(); };
        const labels = ['',...Object.keys(groups)];
        for (const name of labels) {
            const button = document.createElement('button');
            button.textContent = name ? name + '系' : '全部';
            button.dataset.flavor = name;
            if(name) button.style.setProperty('--dot',groups[name][0]);
            button.onclick = () => { state.flavor = name; update(); };
            el('flavors').appendChild(button);
        }
        const count = document.createElement('b');
        count.id = 'count';
        count.setAttribute('aria-live','polite');
        el('flavors').appendChild(count);
        if (location.hash === '#search') search();
        if (location.hash === '#brewing') el('brewing').open = true;
        window.addEventListener('hashchange',()=>{if(location.hash==='#brewing') el('brewing').open=true;});
    }
    // The menu replaces its published records on refresh. Reuse analysis across filter changes.
    const descriptions=new WeakMap();
    function results(beans,state) {
        const list = beans.map(bean=>{
            if(!descriptions.has(bean))descriptions.set(bean,describe(bean));
            return {...bean,...descriptions.get(bean)};
        });
        for(const [id,key] of [['origin','country'],['roast','roast']]) {
            const options = [...new Set(list.map(b=>b[key]).filter(Boolean))];
            const select = el(id);
            if (select.dataset.options === JSON.stringify(options)) continue;
            select.dataset.options = JSON.stringify(options);
            select.options.length = 1;
            for (const option of options) select.add(new Option(option,option.toLowerCase()));
            select.value = state[id];
            if(!select.value) state[id] = select.value = 'all';
        }
        const matches = list.filter(b=>(state.origin==='all'||b.country.toLowerCase()===state.origin)
            && (state.roast==='all'||b.roast===state.roast)
            && (!state.flavor || b.hits.has(state.flavor))
            && [b.title,b.region,b.country,b.origin,b.variety,b.process,b.name,b.englishName,...b.flavors].join(' ').toLowerCase().includes(state.q));
        const rank = b=>b.rank || (b.notes ? 100 : 101);
        const day = b=>String(b.roastDate||'').replaceAll('.','-');
        const recent = b => b.batches?.[0]?.roastDate ? day(b.batches[0]) : day(b);
        const newest = (a,b)=>recent(b).localeCompare(recent(a)) || a.id.localeCompare(b.id);
        matches.sort(state.sort==='recent' ? newest : (a,b)=>rank(a)-rank(b) || newest(a,b));
        for(const button of el('flavors').querySelectorAll('button')) {
            const selected = button.dataset.flavor===state.flavor;
            button.classList.toggle('active',selected);
            button.setAttribute('aria-pressed',String(selected));
        }
        el('filter').classList.toggle('active',state.origin!=='all'||state.roast!=='all'||state.sort!=='default');
        el('count').textContent = '共 '+matches.length+' 款';
        el('more').hidden = matches.length<=state.limit;
        el('more').textContent = '更多豆款　'+Math.min(matches.length,state.limit)+' / '+matches.length+'　↓';
        el('no-results').hidden = matches.length!==0;
        return matches.slice(0,state.limit);
    }
    return {describe,init,results};
})();
