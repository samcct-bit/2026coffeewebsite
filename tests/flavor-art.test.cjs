const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const window = {};
vm.runInNewContext(fs.readFileSync('js/selection.js','utf8'), {window});
const view = (...flavors) => window.CoffeeMenu.describe({name:'玫瑰莊園', flavors});

test('catalogue motifs follow flavor text in tasting order', () => {
    const cases = {茉莉:'floral', 玫瑰:'rose', 黑莓:'berry', 草莓:'strawberry',
        葡萄柚:'citrus', 黃檸檬:'lemon', 烏龍茶:'tea', 榛果:'nut', 可可:'cocoa',
        蜂蜜:'honey', 水蜜桃:'peach', 紫葡萄:'grape', 檸檬花:'floral'};
    for (const [word,key] of Object.entries(cases)) assert.equal(view(word).art,key,word);
    assert.equal(view('甜感、回甘').art,'seal');
    assert.equal(view('柔滑','巧克力、紅茶','玫瑰').art,'cocoa');
    assert.equal(view('葡萄柚').hits.has('葡萄'),false);
});
