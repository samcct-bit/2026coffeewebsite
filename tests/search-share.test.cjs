const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('crawler receives safe canonical, matching art, structured data and only the displayed fields', async()=>{
    const {render} = await import('../api/bean.js');
    const hostile = '</script><img src=x> & "$&';
    const html = render({id:'a&b',beanName:hostile,flavorTop:'草莓',privateNote:'DO_NOT_SHARE',
        publicationReview:{sensoryBasis:'cupped'},sensoryProfile:{method:'solo',status:'single',flavor:'玫瑰',mouthfeel:'圓潤',aftertaste:'紅茶'}});
    assert.match(html,/rel="canonical" href="https:\/\/2026coffeewebsite.vercel.app\/bean.html\?id=a%26b"/);
    assert.match(html,/og:image" content="[^"]+\/rose.jpg"/);
    assert.doesNotMatch(html,/DO_NOT_SHARE|<img src=x>|firebasejs|local-source|local-read/);
    const schema = JSON.parse(html.match(/application\/ld\+json">(.+?)<\/script>/)[1]);
    assert.ok(schema.name.startsWith(hostile));
    assert.match(schema.description,/本批杯測.*玫瑰/);
    assert.doesNotMatch(schema.description,/草莓/);
    new vm.Script(html.match(/<script type="module">([\s\S]+?)<\/script>/)[1]);
    for (const key of ['house','rose','berry','strawberry','grape','honey','nut','tea','cocoa','peach','lemon','floral','citrus']) {
        const bytes=fs.readFileSync('share/'+key+'.jpg');
        const start=bytes.indexOf(Buffer.from([255,192]));
        assert.ok(start>0);
        assert.equal(bytes.readUInt16BE(start+5),630);
        assert.equal(bytes.readUInt16BE(start+7),1200);
    }
});

test('shelf rules apply to crawlers, old QR links and paginated sitemap, failures do not publish content',async t=>{
    const {default:handler}=await import('../api/bean.js');
    const {sitemap}=await import('../lib/public.mjs');
    const doc=(name,fields)=>({name,fields});
    const bean={beanName:{stringValue:'測試豆'}};
    const shelf={listed:{booleanValue:false}};
    let offline=false;
    t.mock.method(global,'fetch',async url=>{
        if (offline) return new Response('',{status:503});
        const {pathname,searchParams}=new URL(url);
        const part=decodeURIComponent(pathname.split('/').pop());
        if (part==='coffee_roasts') return Response.json(searchParams.has('pageToken') ?
            {documents:[doc('ok',{beanName:{stringValue:'第二頁'}})]} :
            {documents:[doc('hidden',bean)],nextPageToken:'second'});
        if (part==='coffee_catalogue') return Response.json({documents:[doc('g-測試豆',shelf)]});
        if (part==='hidden') return Response.json(doc(part,bean));
        if (part==='g-測試豆') return Response.json(doc(part,shelf));
        return new Response('',{status:404});
    });
    const res={setHeader(){},status(n){this.code=n;return this},end(s){this.body=s}};
    for (const id of ['hidden','missing','../other','roast_1785567096800',undefined,['a','b']]) {
        await handler({query:{id}},res);
        assert.equal(res.code,404);
        assert.match(res.body,/noindex/);
        assert.doesNotMatch(res.body,/測試豆|og:image/);
    }
    await handler({query:{id:'mozart'}},res);
    assert.equal(res.code,200);
    const xml=await sitemap();
    assert.match(xml,/id=ok</);
    assert.doesNotMatch(xml,/id=hidden</);
    offline=true;
    await handler({query:{id:'mozart'}},res);
    assert.equal(res.code,503);
    assert.doesNotMatch(res.body,/莫札特/);
});
