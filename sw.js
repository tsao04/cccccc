'use strict';
const VERSION = '926f4fe12f03b8f7';
const APP_BUILD = '9957b99c16c27c5df3d1';
const ENTRY_PATHS = ['./','./index.html','./cccccc.html','./cccccc.thml'];
const ASSETS = [{"path":"./index.html","bytes":5095814,"sha256":"75ed0c086a22cded336801311e3c0dc6f283f25552d957f5f2eae12d90e4caf3"},{"path":"./manifest.webmanifest","bytes":747,"sha256":"40b22703b8673440d53f8b7b7b62eb375e142e80a4c7e47f11d340a800838914"},{"path":"./icons/apple-touch-icon.png","bytes":4789,"sha256":"e97ad917df78e334ab1275a0483a50003dff9a9508ca2122a70202f8bc0fdbd1"},{"path":"./icons/icon-192.png","bytes":5291,"sha256":"239fed223c3ba8642803bd77374b91f83093b7a2181810feaefc5cd1603c293d"},{"path":"./icons/icon-512.png","bytes":17589,"sha256":"706f709bc370c92dd0ccd5d516da1f93d5fe44b63419b612348dfcd3e0071b47"}];
const APP_MARKER = 'name="safety-offline-app" content="weinihao-safety-offline-v1"';
const scopeURL = new URL(self.registration.scope);
const PREFIX = 'weinihao-safety-offline:' + scopeURL.pathname + ':';
const CACHE = PREFIX + VERSION;
const RECEIPT = new URL('./__safety_cache_receipt__', scopeURL).href;
const TOTAL_BYTES = ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
const keyFor = asset => new URL(asset.path, scopeURL).href;
const byURL = new Map(ASSETS.map(asset => [keyFor(asset), asset]));
const indexKey = new URL('./index.html', scopeURL).href;
let downloadTask;
let progress = {type:'CCC_PROGRESS',version:VERSION,phase:'idle',loaded:0,total:TOTAL_BYTES,files:0,fileCount:ASSETS.length};

async function announce(values) {
  progress = {...progress, ...values};
  const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true}).catch(()=>[]);
  for (const client of clients) {
    if (new URL(client.url).pathname.startsWith(scopeURL.pathname)) {
      try {client.postMessage(progress);} catch {}
    }
  }
}

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
}

async function isComplete(cache, deep = false) {
  const receipt = await cache.match(RECEIPT);
  if (!receipt) return false;
  try { const record = await receipt.json(); if (record.version !== VERSION || record.build !== APP_BUILD) return false; }
  catch { return false; }
  for (const asset of ASSETS) {
    const response = await cache.match(keyFor(asset));
    if (!response) return false;
    if (deep && await digest(await response.arrayBuffer()) !== asset.sha256) return false;
  }
  return true;
}

function download() {
  if (downloadTask) return downloadTask;
  downloadTask = (async () => {
    const cache = await caches.open(CACHE);
    let loaded = 0, files = 0, lastNotice = 0;
    // A reopened page may not be controlled yet. Never discard an intact
    // offline release merely because it asks to prepare again without a network.
    if (await isComplete(cache,true)) {
      await announce({phase:'cached',loaded:TOTAL_BYTES,files:ASSETS.length,error:''});
      return;
    }
    await announce({phase:'downloading',loaded,files,error:''});
    try {
      const fetched = [];
      for (const asset of ASSETS) {
        const response = await fetch(new Request(keyFor(asset), {cache:'reload',credentials:'same-origin',redirect:'error'}));
        if (!response.ok || response.status !== 200 || response.type === 'opaque') throw Error('download');
        const chunks = [];
        let size = 0;
        if (response.body && response.body.getReader) {
          const reader = response.body.getReader();
          while (true) {
            const result = await reader.read();
            if (result.done) break;
            chunks.push(result.value);size += result.value.byteLength;loaded += result.value.byteLength;
            if (Date.now() - lastNotice > 120) {
              lastNotice = Date.now();
              await announce({phase:'downloading',loaded,files});
            }
          }
        } else {
          const bytes = new Uint8Array(await response.arrayBuffer());
          chunks.push(bytes);size = bytes.length;loaded += size;
        }
        const data = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {data.set(chunk,offset);offset += chunk.length;}
        if (size !== asset.bytes || await digest(data) !== asset.sha256) throw Error('version-mismatch');
        if (asset.path === './index.html' && !new TextDecoder().decode(data).includes(APP_MARKER)) throw Error('wrong-page');
        const headers = new Headers(response.headers);
        headers.delete('content-encoding');headers.set('content-length',String(size));
        fetched.push([keyFor(asset),new Response(data,{status:200,headers})]);
        files++;
        await announce({phase:'downloading',loaded,files});
      }
      await announce({phase:'verifying',loaded,files});
      // Only write a release after every downloaded byte has been verified.
      for (const [url,response] of fetched) await cache.put(url,response);
      await cache.put(RECEIPT,new Response(JSON.stringify({version:VERSION,build:APP_BUILD,savedAt:Date.now(),assets:ASSETS}),{headers:{'content-type':'application/json'}}));
      if (!(await isComplete(cache,true))) throw Error('storage');
      await announce({phase:'cached',loaded:TOTAL_BYTES,files:ASSETS.length,error:''});
    } catch (error) {
      await caches.delete(CACHE);
      await announce({phase:'error',error:error.name === 'QuotaExceededError' ? 'quota' : error.message,loaded,files});
      throw error;
    }
  })().finally(() => {downloadTask = null;});
  return downloadTask;
}

self.addEventListener('install', event => event.waitUntil(download()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  if (!(await isComplete(await caches.open(CACHE),true))) throw Error('Incomplete release');
  // Keep the latest complete previous release. A failed install never reaches
  // activation and never removes the active release's cache.
  const previous = [];
  for (const key of await caches.keys()) {
    if (!key.startsWith(PREFIX) || key === CACHE) continue;
    const cache = await caches.open(key), receipt = await cache.match(RECEIPT);
    if (!receipt) { await caches.delete(key); continue; }
    try {
      const record = await receipt.json();
      let complete = Array.isArray(record.assets) && record.assets.length > 0;
      for (const asset of record.assets || []) {
        const saved = await cache.match(keyFor(asset));
        if (!saved || await digest(await saved.arrayBuffer()) !== asset.sha256) { complete = false; break; }
      }
      if (complete) previous.push({key, savedAt:record.savedAt || 0});
      else await caches.delete(key);
    } catch { await caches.delete(key); }
  }
  previous.sort((a,b) => b.savedAt - a.savedAt);
  for (const record of previous.slice(1)) await caches.delete(record.key);
  await self.clients.claim();
  await announce({phase:'ready',loaded:TOTAL_BYTES,files:ASSETS.length});
})()));

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== scopeURL.origin) return;
  const isIndex = ENTRY_PATHS.some(path=>url.pathname === new URL(path,scopeURL).pathname);
  const canonical = isIndex ? indexKey : new URL(url.pathname,scopeURL.origin).href;
  if (!byURL.has(canonical)) return;
  event.respondWith((async () => {
    const saved = await (await caches.open(CACHE)).match(canonical);
    if (saved) return saved;
    // Recover an evicted asset only if its bytes match this exact release.
    // Unverified network fallbacks could otherwise combine different deployments.
    try {
      const asset=byURL.get(canonical),response=await fetch(new Request(canonical,{cache:'reload',credentials:'same-origin',redirect:'error'}));
      const data=new Uint8Array(await response.arrayBuffer());
      if(response.status===200&&response.type!=='opaque'&&data.length===asset.bytes&&await digest(data)===asset.sha256){
        const headers=new Headers(response.headers);headers.delete('content-encoding');headers.set('content-length',String(data.length));
        const recovered=new Response(data,{status:200,headers});
        await (await caches.open(CACHE)).put(canonical,recovered.clone());return recovered;
      }
    } catch {}
    return new Response('離線資料尚未完整保存，或網站版本已變更。請保持連網並重新開啟，等到「離線準備完成」後再斷線。',{status:503,headers:{'content-type':'text/plain;charset=utf-8'}});
  })());
});

self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  if (!['CCC_STATUS','CCC_REPAIR','CCC_ACTIVATE'].includes(type)) return;
  event.waitUntil((async () => {
    const port = event.ports && event.ports[0];
    try {
      if (type === 'CCC_REPAIR') {await download();await self.clients.claim();}
      const ready = await isComplete(await caches.open(CACHE),type !== 'CCC_STATUS' || !!event.data.deep);
      if (type === 'CCC_ACTIVATE' && ready) await self.skipWaiting();
      if (port) port.postMessage({type:'CCC_STATUS',ready,version:VERSION,build:APP_BUILD,entryPaths:ENTRY_PATHS,progress});
    } catch (error) {
      if (port) port.postMessage({type:'CCC_STATUS',ready:false,version:VERSION,error:String(error.message),progress});
    }
  })());
});
