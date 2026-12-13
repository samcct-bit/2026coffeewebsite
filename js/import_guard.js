import { preparePayload } from './publication_model.js';

export function initialId(records, requested) {
    return requested ?? records[0]?.id;
}

function check(ok, message) {
    if (!ok) throw new Error(message);
}
const nonempty = s => typeof s === 'string' && !!s.trim();
const object = x => x && typeof x === 'object' && !Array.isArray(x);
function seconds(time) {
    check(typeof time === 'string' && /^\d{1,3}:[0-5]\d$/.test(time), '時間須為分:秒');
    const [m, s] = time.split(':').map(Number);
    return m * 60 + s;
}

function summary(row, file, date) {
    const n = row.batch_sequence;
    check(Number.isSafeInteger(n) && n > 0 && nonempty(row.process) && nonempty(row.roast_strategy), '摘要缺少批序、處理法或策略');
    check([row.weight_g, row.tp_temp_c, row.fc_temp_c, row.drop_temp_c].every(x => Number.isFinite(x) && x > 0)
        && Number.isFinite(row.dtr_percent) && row.dtr_percent >= 0 && row.dtr_percent <= 100, '重量、溫度或 DTR 無效');
    const tp = seconds(row.tp_time), fc = seconds(row.fc_time), drop = seconds(row.drop_time);
    check(tp > 0 && tp < fc && fc < drop && drop === row.total_time_s && drop - fc === row.development_time_s,
        '回溫、一爆、下豆或發展秒數不一致');
    const calculated = Number((100 * (drop - fc) / drop).toFixed(1));
    return {
        id: 'roast_' + date.replaceAll('-', '') + '_sca_' + String(n).padStart(2, '0'),
        roastDate: date, beanName: row.bean_name, process: row.process, chargeMassG: row.weight_g,
        tpTime: row.tp_time, tpTemp: row.tp_temp_c, fcTime: row.fc_time, fcTemp: row.fc_temp_c,
        dropTime: row.drop_time, dropTemp: row.drop_temp_c, dtrRatio: row.dtr_percent + '%',
        importSource: { file, row, calculatedDtr: calculated, delta: Number((calculated - row.dtr_percent).toFixed(2)) }
    };
}

function validate(record) {
    check(object(record), '須為批次物件');
    const { id, beanName, roastDate } = record;
    check(typeof id === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(id) && !/^__.*__$/.test(id), '批次 ID 無效');
    check(nonempty(beanName) && beanName.length <= 240, '豆名須為 1～240 字');
    check(typeof roastDate === 'string' && /^\d{4}-\d\d-\d\d$/.test(roastDate)
        && Number.isFinite(Date.parse(roastDate)) && new Date(roastDate).toISOString().startsWith(roastDate), '烘焙日期無效');
    for (const key of ['machine', 'origin', 'roastLevel', 'process']) {
        record[key] ??= '';
        check(typeof record[key] === 'string', key + ' 須為文字');
    }
    for (const key of ['rorDatapoints', 'timelineActions']) {
        const json = record[key + 'Json'];
        if (record[key] === undefined) record[key] = json === undefined ? [] : JSON.parse(json);
        check(Array.isArray(record[key]) && record[key].every(object), key + ' 須為物件陣列');
    }
    const payload = preparePayload(record);
    check(Object.keys(payload).length <= 100, '欄位超過 100 個');
    return payload;
}

export function previewImport(text, file, existing, date) {
    const raw = text.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1');
    const rows = JSON.parse(raw);
    check(Array.isArray(rows) && rows.length, '請提供非空的 JSON 陣列');
    const ids = new Set(), pending = [], lines = [];
    let skipped = 0, invalid = 0;
    rows.forEach((row, i) => {
        try {
            const isSummary = object(row) && ('batch_sequence' in row || 'bean_name' in row);
            check(!isSummary || !('id' in row), '摘要不可混用備份 ID');
            const rec = validate(isSummary ? summary(row, file, date) : row);
            check(!ids.has(rec.id), '檔內重複 ID ' + rec.id);
            ids.add(rec.id);
            const exists = existing.has(rec.id);
            if (exists) skipped++;
            else pending.push(rec);
            let line = (exists ? '跳過既有' : '新增草稿') + ' ' + rec.id + ' ' + rec.roastDate + ' ' + rec.beanName;
            if (isSummary) line += '｜DTR 原始 ' + rec.dtrRatio + '，重算 ' + rec.importSource.calculatedDtr + '%，差 ' + rec.importSource.delta + ' 個百分點';
            lines.push(line);
        } catch (err) {
            invalid++;
            lines.push('第 ' + (i + 1) + ' 筆無效：' + err.message);
        }
    });
    return { pending: invalid ? [] : pending, skipped, invalid, lines };
}

export async function insertDrafts(store, records) {
    const failed = [];
    for (const rec of records) {
        try {
            // 交易內須同時符合無公開版、無草稿版本，不能採用現有版本。
            await store.save(rec.id, rec, store.newContext(), 'import');
        } catch (err) {
            failed.push(rec.id + '：' + err.message);
        }
    }
    return failed;
}
