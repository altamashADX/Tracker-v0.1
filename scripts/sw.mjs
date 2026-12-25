// Writes a service worker that precaches every built file, so the app opens with no network.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const walk = d => readdirSync(d).flatMap(f => statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]);
const files = walk('dist').filter(f => !f.endsWith('sw.js'));
const hash = createHash('sha256');
files.forEach(f => hash.update(readFileSync(f)));
const version = 'tracker-' + hash.digest('hex').slice(0, 10);
const urls = ['./', ...files.map(f => './' + f.slice(5))];
writeFileSync('dist/sw.js', `const V=${JSON.stringify(version)},U=${JSON.stringify(urls)};
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(U)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
e.respondWith(caches.match(e.request,{ignoreSearch:true,ignoreVary:true}).then(r=>r||fetch(e.request)));});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(c=>c[0]?c[0].focus():self.clients.openWindow('./')));});
`);
console.log('service worker', version, urls.length, 'files');
