import { sitemap } from '../lib/public.mjs';
export default async function handler(req,res) {
    res.setHeader('Cache-Control','no-store');
    try {
        const body = await sitemap();
        res.setHeader('Content-Type','application/xml; charset=utf-8');
        res.status(200).end(body);
    } catch {
        res.status(503).end('Catalogue unavailable');
    }
}
