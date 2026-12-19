import { getBlob, putBlob } from '../db/storage';

export interface HtmlStorageSnapshot {
  local: Record<string, string>;
  idb: Record<string, Record<string, Array<{ key: string; value: unknown }>>>;
}

const LOCAL_PREFIX = 'fsfm_html_store:';
const IDB_BLOB_PREFIX = 'html-idb:';
const LOCAL_BLOB_PREFIX = 'html-local:';
const MAX_LOCALSTORAGE_BYTES = 1.5 * 1024 * 1024;

function serializeValueForTransport(val: unknown): unknown {
  if (val === undefined) return { __fsfmType: 'undefined' };
  if (val instanceof Date) return { __fsfmType: 'date', v: val.getTime() };
  if (val instanceof Uint8Array) {
    return { __fsfmType: 'u8', v: Array.from(val) };
  }
  if (val instanceof ArrayBuffer) {
    return { __fsfmType: 'ab', v: Array.from(new Uint8Array(val)) };
  }
  if (Array.isArray(val)) return val.map(serializeValueForTransport);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>)) {
      out[k] = serializeValueForTransport((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

export function loadInitialHtmlLocalSync(storeKey: string): Record<string, string> {
  if (!storeKey) return {};
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${storeKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clean: Record<string, string> = {};
      for (const k of Object.keys(parsed)) {
        clean[k] = String(parsed[k]);
      }
      return clean;
    }
  } catch {
    // ignore corrupt entries
  }
  return {};
}

export async function loadHtmlStorageSnapshot(storeKey: string): Promise<HtmlStorageSnapshot> {
  const local = loadInitialHtmlLocalSync(storeKey);
  if (!storeKey) return { local, idb: {} };

  // Check IndexedDB backup for large localStorage saves (>1.5MB)
  try {
    const localBlob = await getBlob(`${LOCAL_BLOB_PREFIX}${storeKey}`);
    if (localBlob) {
      const parsed = JSON.parse(await localBlob.text());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const k of Object.keys(parsed)) {
          if (!Object.prototype.hasOwnProperty.call(local, k)) {
            local[k] = String(parsed[k]);
          }
        }
      }
    }
  } catch {
    // ignore
  }

  let idb: HtmlStorageSnapshot['idb'] = {};
  try {
    const idbBlob = await getBlob(`${IDB_BLOB_PREFIX}${storeKey}`);
    if (idbBlob) {
      const parsed = JSON.parse(await idbBlob.text());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        idb = parsed;
      }
    }
  } catch {
    idb = {};
  }

  return { local, idb };
}

export function persistHtmlLocal(storeKey: string, data: Record<string, unknown>): void {
  if (!storeKey) return;
  try {
    const clean: Record<string, string> = {};
    for (const k of Object.keys(data)) {
      clean[k] = String(data[k]);
    }
    const serialized = JSON.stringify(clean);
    if (serialized.length <= MAX_LOCALSTORAGE_BYTES) {
      try {
        localStorage.setItem(`${LOCAL_PREFIX}${storeKey}`, serialized);
      } catch {
        // Quota exceeded in localStorage; fall back to IndexedDB below
      }
    }
    // Always mirror to IndexedDB asynchronously so large game saves never get dropped
    void putBlob(
      `${LOCAL_BLOB_PREFIX}${storeKey}`,
      new Blob([serialized], { type: 'application/json' })
    ).catch(() => {});
  } catch {
    // ignore serialization errors
  }
}

export function persistHtmlIdb(storeKey: string, data: unknown): void {
  if (!storeKey || !data || typeof data !== 'object') return;
  try {
    const serialized = JSON.stringify(serializeValueForTransport(data));
    void putBlob(
      `${IDB_BLOB_PREFIX}${storeKey}`,
      new Blob([serialized], { type: 'application/json' })
    ).catch(() => {});
  } catch {
    // ignore serialization errors
  }
}

function safeJsonForInlineScript(value: unknown): string {
  try {
    return JSON.stringify(value)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  } catch {
    return '{}';
  }
}

/**
 * Injects isolated storage polyfills (Proxy-backed localStorage & sessionStorage,
 * in-memory document.cookie, safe history.pushState/replaceState, and a
 * postMessage-persisted IndexedDB shim) into an HTML document rendered inside
 * a sandboxed iframe WITHOUT allow-same-origin.
 */
export function buildHtmlWithStorageShim(
  html: string,
  snapshot: HtmlStorageSnapshot
): string {
  const initialLocalJson = safeJsonForInlineScript(snapshot.local || {});
  const initialIdbJson = safeJsonForInlineScript(snapshot.idb || {});

  const shim = `<script>(function(){
'use strict';
function cloneSer(v){
  if(v&&typeof v==='object'){
    if(v.__fsfmType==='undefined') return undefined;
    if(v.__fsfmType==='date') return new Date(v.v);
    if(v.__fsfmType==='u8') return new Uint8Array(v.v);
    if(v.__fsfmType==='ab') return new Uint8Array(v.v).buffer;
    if(Array.isArray(v)) return v.map(cloneSer);
    var o={};
    for(var k in v){ if(Object.prototype.hasOwnProperty.call(v,k)) o[k]=cloneSer(v[k]); }
    return o;
  }
  return v;
}
function encSer(v){
  if(v===undefined) return {__fsfmType:'undefined'};
  if(v instanceof Date) return {__fsfmType:'date',v:v.getTime()};
  if(v instanceof Uint8Array) return {__fsfmType:'u8',v:Array.prototype.slice.call(v)};
  if(v instanceof ArrayBuffer) return {__fsfmType:'ab',v:Array.prototype.slice.call(new Uint8Array(v))};
  if(Array.isArray(v)) return v.map(encSer);
  if(v&&typeof v==='object'){
    var o={};
    var ks=Object.keys(v);
    for(var i=0;i<ks.length;i++){ o[ks[i]]=encSer(v[ks[i]]); }
    return o;
  }
  return v;
}
function post(payload){
  try{ parent.postMessage(payload,'*'); }catch(_){}
}
function makeStorage(seed, persist){
  var data = Object.create(null);
  if(seed && typeof seed === 'object'){
    var sk = Object.keys(seed);
    for(var i=0;i<sk.length;i++){ data[sk[i]] = String(seed[sk[i]]); }
  }
  var saveTimer = null;
  function flush(){
    if(!persist) return;
    if(saveTimer) return;
    saveTimer = setTimeout(function(){
      saveTimer = null;
      var plain = {};
      var ks = Object.keys(data);
      for(var i=0;i<ks.length;i++){ plain[ks[i]] = data[ks[i]]; }
      post({__fsfmStore:true, action:'saveLocal', data:plain});
    }, 0);
  }
  function flushImmediate(){
    if(!persist) return;
    if(saveTimer){ clearTimeout(saveTimer); saveTimer = null; }
    var plain = {};
    var ks = Object.keys(data);
    for(var i=0;i<ks.length;i++){ plain[ks[i]] = data[ks[i]]; }
    post({__fsfmStore:true, action:'saveLocal', data:plain});
  }
  var methods = {
    getItem: function(k){ k=String(k); return Object.prototype.hasOwnProperty.call(data,k) ? data[k] : null; },
    setItem: function(k,v){ data[String(k)] = String(v); flushImmediate(); },
    removeItem: function(k){ delete data[String(k)]; flushImmediate(); },
    clear: function(){ data = Object.create(null); flushImmediate(); },
    key: function(i){ var ks = Object.keys(data); return (i>=0 && i<ks.length) ? ks[i] : null; }
  };
  var target = {};
  var proxy = new Proxy(target, {
    get: function(_t, prop){
      if(prop === 'length') return Object.keys(data).length;
      if(Object.prototype.hasOwnProperty.call(methods, prop)) return methods[prop];
      if(typeof prop === 'symbol') return undefined;
      if(prop === 'toJSON'){ return function(){ var o={}; var ks=Object.keys(data); for(var i=0;i<ks.length;i++) o[ks[i]]=data[ks[i]]; return o; }; }
      return Object.prototype.hasOwnProperty.call(data, prop) ? data[prop] : undefined;
    },
    set: function(_t, prop, value){
      if(typeof prop === 'symbol') return true;
      if(Object.prototype.hasOwnProperty.call(methods, prop) || prop === 'length') return false;
      data[String(prop)] = String(value);
      flushImmediate();
      return true;
    },
    deleteProperty: function(_t, prop){
      if(typeof prop === 'string' && Object.prototype.hasOwnProperty.call(data, prop)){
        delete data[prop];
        flush();
      }
      return true;
    },
    has: function(_t, prop){
      return prop === 'length' || Object.prototype.hasOwnProperty.call(methods, prop) || (typeof prop === 'string' && Object.prototype.hasOwnProperty.call(data, prop));
    },
    ownKeys: function(){
      return Object.keys(data);
    },
    getOwnPropertyDescriptor: function(_t, prop){
      if(typeof prop === 'string' && Object.prototype.hasOwnProperty.call(data, prop)){
        return { configurable:true, enumerable:true, writable:true, value:data[prop] };
      }
      return undefined;
    }
  });
  return proxy;
}
function defineStorage(name, value){
  try{ Object.defineProperty(window, name, { value:value, configurable:true, enumerable:true }); }catch(_){}
  try{ if(typeof Window!=='undefined' && Window.prototype){ Object.defineProperty(Window.prototype, name, { get:function(){ return value; }, configurable:true, enumerable:true }); } }catch(_){}
}
var ls = makeStorage(${initialLocalJson}, true);
var ss = makeStorage({}, false);
defineStorage('localStorage', ls);
defineStorage('sessionStorage', ss);

// In-memory document.cookie shim so opaque origins never throw SecurityError
try{
  var cookieJar = Object.create(null);
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: function(){
      return Object.keys(cookieJar).map(function(k){ return k + '=' + cookieJar[k]; }).join('; ');
    },
    set: function(str){
      var part = String(str||'').split(';')[0];
      var eq = part.indexOf('=');
      if(eq > 0){
        var ck = part.slice(0, eq).trim();
        var cv = part.slice(eq + 1).trim();
        if(/max-age\\s*=\\s*0/i.test(String(str||''))) delete cookieJar[ck];
        else cookieJar[ck] = cv;
      }
    }
  });
}catch(_){}

// Safe history.pushState / replaceState wrappers
try{
  var origPush = history.pushState.bind(history);
  var origReplace = history.replaceState.bind(history);
  history.pushState = function(){ try{ return origPush.apply(history, arguments); }catch(_){} };
  history.replaceState = function(){ try{ return origReplace.apply(history, arguments); }catch(_){} };
}catch(_){}

// Compact postMessage-persisted IndexedDB shim
try{
  var idbState = {};
  var rawIdb = cloneSer(${initialIdbJson});
  if(rawIdb && typeof rawIdb === 'object'){ idbState = rawIdb; }
  var idbSaveTimer = null;
  function flushIdb(){
    if(idbSaveTimer) return;
    idbSaveTimer = setTimeout(function(){
      idbSaveTimer = null;
      post({__fsfmStore:true, action:'saveIdb', data:encSer(idbState)});
    }, 20);
  }
  function makeStringList(arr){
    var list = arr.slice();
    list.contains = function(s){ return list.indexOf(s) !== -1; };
    list.item = function(i){ return (i>=0 && i<list.length) ? list[i] : null; };
    return list;
  }
  function makeReq(exec){
    var req = { result:undefined, error:null, source:null, transaction:null, readyState:'pending', onsuccess:null, onerror:null, onupgradeneeded:null, onblocked:null };
    setTimeout(function(){ exec(req); }, 0);
    return req;
  }
  function getByKeyPath(val, keyPath){
    if(!keyPath || !val || typeof val !== 'object') return undefined;
    if(Array.isArray(keyPath)) return keyPath.map(function(p){ return getByKeyPath(val, p); });
    var parts = String(keyPath).split('.');
    var cur = val;
    for(var i=0;i<parts.length;i++){
      if(cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }
  function keyMatch(a, b){
    if(a === b) return true;
    try{ return JSON.stringify(a) === JSON.stringify(b); }catch(_){ return String(a) === String(b); }
  }
  function makeDb(name){
    if(!idbState[name]) idbState[name] = { __meta:{ version:1, stores:{} }, stores:{} };
    var dbRec = idbState[name];
    if(!dbRec.__meta) dbRec.__meta = { version:1, stores:{} };
    if(!dbRec.stores) dbRec.stores = {};
    var db = {
      name: name,
      get version(){ return dbRec.__meta.version || 1; },
      get objectStoreNames(){ return makeStringList(Object.keys(dbRec.stores)); },
      close: function(){},
      createObjectStore: function(storeName, opts){
        if(!dbRec.stores[storeName]) dbRec.stores[storeName] = [];
        dbRec.__meta.stores[storeName] = { keyPath: opts && opts.keyPath ? opts.keyPath : null, autoIncrement: !!(opts && opts.autoIncrement), nextKey: 1, indexes: {} };
        flushIdb();
        return makeStore(db, storeName, null);
      },
      deleteObjectStore: function(storeName){
        delete dbRec.stores[storeName];
        delete dbRec.__meta.stores[storeName];
        flushIdb();
      },
      transaction: function(storeNames, mode){
        var names = Array.isArray(storeNames) ? storeNames : [storeNames];
        var tx = {
          db: db,
          mode: mode || 'readonly',
          objectStoreNames: makeStringList(names),
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort: function(){ if(typeof tx.onabort === 'function') tx.onabort({target:tx}); },
          commit: function(){},
          objectStore: function(sn){ return makeStore(db, sn, tx); }
        };
        setTimeout(function(){ if(typeof tx.oncomplete === 'function') tx.oncomplete({target:tx}); }, 15);
        return tx;
      }
    };
    return db;
  }
  function makeStore(db, storeName, tx){
    var dbRec = idbState[db.name];
    if(!dbRec.stores[storeName]) dbRec.stores[storeName] = [];
    if(!dbRec.__meta.stores[storeName]) dbRec.__meta.stores[storeName] = { keyPath:null, autoIncrement:false, nextKey:1, indexes:{} };
    var meta = dbRec.__meta.stores[storeName];
    var rows = dbRec.stores[storeName];
    function findIdx(key){
      for(var i=0;i<rows.length;i++){ if(keyMatch(rows[i].key, key)) return i; }
      return -1;
    }
    var store = {
      name: storeName,
      keyPath: meta.keyPath,
      autoIncrement: meta.autoIncrement,
      transaction: tx,
      get indexNames(){ return makeStringList(Object.keys(meta.indexes || {})); },
      put: function(val, key){
        return makeReq(function(req){
          var k = key !== undefined ? key : getByKeyPath(val, meta.keyPath);
          if(k === undefined && meta.autoIncrement){ k = meta.nextKey++; }
          if(k === undefined){ k = 'k' + Date.now() + Math.random().toString(36).slice(2,6); }
          var idx = findIdx(k);
          if(idx >= 0) rows[idx] = { key:k, value:val };
          else rows.push({ key:k, value:val });
          flushIdb();
          req.result = k; req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      add: function(val, key){ return store.put(val, key); },
      get: function(key){
        return makeReq(function(req){
          var idx = findIdx(key);
          req.result = idx >= 0 ? cloneSer(rows[idx].value) : undefined;
          req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      getAll: function(_q, count){
        return makeReq(function(req){
          var out = rows.map(function(r){ return cloneSer(r.value); });
          if(typeof count === 'number') out = out.slice(0, count);
          req.result = out; req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      getAllKeys: function(_q, count){
        return makeReq(function(req){
          var out = rows.map(function(r){ return r.key; });
          if(typeof count === 'number') out = out.slice(0, count);
          req.result = out; req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      delete: function(key){
        return makeReq(function(req){
          var idx = findIdx(key);
          if(idx >= 0) rows.splice(idx, 1);
          flushIdb();
          req.result = undefined; req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      clear: function(){
        return makeReq(function(req){
          rows.length = 0;
          flushIdb();
          req.result = undefined; req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      count: function(){
        return makeReq(function(req){
          req.result = rows.length; req.readyState = 'done';
          if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
        });
      },
      openCursor: function(){
        return makeReq(function(req){
          var i = 0;
          function emit(){
            if(i >= rows.length){
              req.result = null; req.readyState = 'done';
              if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
              return;
            }
            var row = rows[i];
            var cur = {
              key: row.key,
              primaryKey: row.key,
              value: cloneSer(row.value),
              continue: function(){ i++; setTimeout(emit, 0); },
              delete: function(){ rows.splice(i, 1); flushIdb(); return store.delete(row.key); },
              update: function(nv){ row.value = nv; flushIdb(); return store.put(nv, row.key); }
            };
            req.result = cur; req.readyState = 'done';
            if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
          }
          emit();
        });
      },
      createIndex: function(idxName, kp, opts){
        meta.indexes[idxName] = { keyPath: kp, unique: !!(opts && opts.unique) };
        flushIdb();
        return store.index(idxName);
      },
      deleteIndex: function(idxName){ delete meta.indexes[idxName]; flushIdb(); },
      index: function(idxName){
        var im = meta.indexes[idxName] || { keyPath:null };
        return {
          name: idxName,
          keyPath: im.keyPath,
          get: function(k){
            return makeReq(function(req){
              var found = undefined;
              for(var i=0;i<rows.length;i++){
                if(keyMatch(getByKeyPath(rows[i].value, im.keyPath), k)){ found = cloneSer(rows[i].value); break; }
              }
              req.result = found; req.readyState = 'done';
              if(typeof req.onsuccess === 'function') req.onsuccess({target:req});
            });
          },
          getAll: function(){ return store.getAll(); },
          count: function(){ return store.count(); },
          openCursor: function(){ return store.openCursor(); }
        };
      }
    };
    return store;
  }
  var idbPoly = {
    open: function(name, version){
      var req = { result:undefined, error:null, source:null, transaction:null, readyState:'pending', onsuccess:null, onerror:null, onupgradeneeded:null, onblocked:null };
      setTimeout(function(){
        var existed = !!idbState[name];
        var oldVer = existed ? (idbState[name].__meta && idbState[name].__meta.version || 1) : 0;
        var nextVer = (typeof version === 'number' && version > 0) ? version : (oldVer || 1);
        var db = makeDb(name);
        req.result = db;
        req.readyState = 'done';
        if(!existed || nextVer > oldVer){
          idbState[name].__meta.version = nextVer;
          flushIdb();
          if(typeof req.onupgradeneeded === 'function'){
            req.onupgradeneeded({ target:req, oldVersion:oldVer, newVersion:nextVer });
          }
        }
        if(typeof req.onsuccess === 'function') req.onsuccess({ target:req });
      }, 0);
      return req;
    },
    deleteDatabase: function(name){
      return makeReq(function(req){
        delete idbState[name];
        flushIdb();
        req.result = undefined; req.readyState = 'done';
        if(typeof req.onsuccess === 'function') req.onsuccess({ target:req });
      });
    },
    databases: function(){
      return Promise.resolve(Object.keys(idbState).map(function(n){ return { name:n, version:(idbState[n].__meta && idbState[n].__meta.version) || 1 }; }));
    }
  };
  var needsPoly = false;
  try{
    if(!window.indexedDB){ needsPoly = true; }
    else { var _t = window.indexedDB; void _t; }
  }catch(_){ needsPoly = true; }
  if(needsPoly){
    try{ Object.defineProperty(window, 'indexedDB', { value:idbPoly, configurable:true }); }catch(_){}
    try{ if(typeof Window!=='undefined' && Window.prototype){ Object.defineProperty(Window.prototype, 'indexedDB', { get:function(){ return idbPoly; }, configurable:true }); } }catch(_){}
  } else {
    // Even if window.indexedDB getter succeeds, open() throws SecurityError in opaque origins
    try{
      var origOpen = window.indexedDB.open.bind(window.indexedDB);
      var testReq = origOpen('__fsfm_probe__', 1);
      if(testReq && typeof testReq.onerror === 'object'){
        testReq.onerror = function(){};
      }
    }catch(_){
      try{ Object.defineProperty(window, 'indexedDB', { value:idbPoly, configurable:true }); }catch(_){}
      try{ if(typeof Window!=='undefined' && Window.prototype){ Object.defineProperty(Window.prototype, 'indexedDB', { get:function(){ return idbPoly; }, configurable:true }); } }catch(_){}
    }
  }
}catch(_){}

post({__fsfmStore:true, action:'ready'});
})();</script>`;

  if (/<head[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${shim}`);
  }
  if (/<!doctype[^>]*>/i.test(html)) {
    return html.replace(/<!doctype[^>]*>/i, (m) => `${m}${shim}`);
  }
  return `${shim}${html}`;
}
