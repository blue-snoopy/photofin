'use strict';
/* Photofin — a Jellyfin-style frontend for Immich. Vanilla JS, no build step. */

// ------------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const API = 'api/immich/';
const thumb = (id, size = 'thumbnail') => `${API}assets/${id}/thumbnail?size=${size}`;
const face = id => `${API}people/${id}/thumbnail`;
const portrait = id => `api/people/${id}/portrait`;
let CFG = null;
let cleanups = [];
const cache = { albums: null, asset: new Map() };

const P = {
  menu: 'M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z',
  search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6zm8-14v14h4V5z',
  shuffle: 'M10.6 9.2 5.4 4 4 5.4l5.2 5.2zM14.5 4l2 2L4 18.6 5.4 20 18 7.5l2 2V4zm.3 9.4-1.4 1.4 3.1 3.1L14.5 20H20v-5.5l-2 2z',
  heart: 'M12 21.4l-1.5-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.5 11.5z',
  album: 'M22 16V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2zm-11-4 2 2.7 3-3.7 4 5H8zM2 6v14a2 2 0 0 0 2 2h14v-2H4V6z',
  people: 'M16 11c1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3 1.3 3 3 3zm-8 0c1.7 0 3-1.3 3-3S9.7 5 8 5 5 6.3 5 8s1.3 3 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0c-.3 0-.6 0-1 .1 1.2.8 2 2 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z',
  place: 'M12 2a7 7 0 0 0-7 7c0 5.3 7 13 7 13s7-7.7 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z',
  calendar: 'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V9h14z',
  history: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2 4.9l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
  left: 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4-4.6-4.6z',
  right: 'M10 6 8.6 7.4l4.6 4.6-4.6 4.6L10 18l6-6z',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2zm0-8h-2V7h2z',
  download: 'M5 20h14v-2H5zm14-9h-4V3H9v8H5l7 7z',
  video: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z',
  camera: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.2 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3.2L15 2z',
  image: 'M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5z',
  logout: 'M10.1 15.6 11.5 17l5-5-5-5-1.4 1.4 2.6 2.6H3v2h9.7zM19 3H5a2 2 0 0 0-2 2v4h2V5h14v14H5v-4H3v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z',
  city: 'M15 11V5l-3-3-3 3v2H3v14h18V11zm-8 8H5v-2h2zm0-4H5v-2h2zm0-4H5V9h2zm6 8h-2v-2h2zm0-4h-2v-2h2zm0-4h-2V9h2zm0-4h-2V5h2zm6 12h-2v-2h2zm0-4h-2v-2h2z',
  eiffel: 'M11.5 1H12.5L12.8 5H13.6V6.4H13.1L13.9 10.6H15.2V12.2H14.3L17 21H14.7C14.1 18.8 13.2 17.6 12 17.6C10.8 17.6 9.9 18.8 9.3 21H7L9.7 12.2H8.8V10.6H10.1L10.9 6.4H10.4V5H11.2Z',
  merge: 'M17 20.41 18.41 19 15 15.59 13.59 17 17 20.41zM7.5 8H11v5.59L5.59 19 7 20.41l6-6V8h3.5L12 3.5 7.5 8z',
  external: 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2zM14 3v2h3.6l-9.8 9.8 1.4 1.4L19 6.4V10h2V3z',
  live: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-6a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z',
  fullscreen: 'M7 14H5v5h5v-2H7zm-2-4h2V7h3V5H5zm12 7h-3v2h5v-5h-2zM14 5v2h3v3h2V5z',
  text: 'M14 17H4v2h10zm6-8H4v2h16zM4 15h16v-2H4zM4 5v2h16V5z',
  settings: 'M19.4 13a7.8 7.8 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.8 7.8 0 0 0 0 2l-2.2 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  tune: 'M3 17v2h6v-2zM3 5v2h10V5zm10 16v-2h8v-2h-8v-2h-2v6zM7 9v2H3v2h4v2h2V9zm14 4v-2H11v2zm-6-4h2V7h4V5h-4V3h-2z',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  lock: 'M18 8h-1V6a5 5 0 0 0-10 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0z',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(API + path, opt);
  if (res.status === 401) { CFG.user = null; showLogin(); throw Object.assign(new Error('Signed out'), { status: 401 }); }
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = j.message || j.error || msg; if (Array.isArray(msg)) msg = msg.join(', '); } catch { }
    throw Object.assign(new Error(msg), { status: res.status });
  }
  return res.json();
}
async function pf(path) {
  const res = await fetch(path);
  if (res.status === 401) { CFG.user = null; showLogin(); throw Object.assign(new Error('Signed out'), { status: 401 }); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || res.statusText), { status: res.status });
  return j;
}
const soft = p => p.catch(e => { console.warn(e); return null; });
const errText = e => e.status === 403 ? `Immich refused this (${e.message}). If you signed in with an API key, it may be missing a permission.` : `Couldn't load: ${e.message}`;

// Immich "localDateTime" is wall-clock time stored as UTC, so format in UTC.
const fmt = (d, o) => d ? new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...o }).format(d) : '';
const fmtDay = d => fmt(d, { year: 'numeric', month: 'short', day: 'numeric' });
const fmtMonth = d => fmt(d, { year: 'numeric', month: 'long' });
const fmtFull = d => fmt(d, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const fmtTime = d => fmt(d, { hour: 'numeric', minute: '2-digit' });
const fmtRange = (a, b) => {
  if (!a) return '';
  const A = new Date(a), B = b ? new Date(b) : A;
  if (fmtDay(A) === fmtDay(B)) return fmtDay(A);
  if (A.getUTCFullYear() === B.getUTCFullYear()) return `${fmt(A, { month: 'short', day: 'numeric' })} – ${fmtDay(B)}`;
  return `${fmtDay(A)} – ${fmtDay(B)}`;
};
const plural = (n, w) => `${(n ?? 0).toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
function fmtDur(d) {
  if (d == null || d === '') return '';
  let s;
  if (typeof d === 'string') {
    const m = d.match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
    if (!m) return '';
    s = +m[1] * 3600 + +m[2] * 60 + +m[3];
  } else s = d / 1000;
  s = Math.round(s);
  if (!s) return '';
  const hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}
const fmtBytes = b => { if (!b) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(i ? 1 : 0)} ${u[i]}`; };
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; };
const toast = msg => { const t = h(`<div class="toast">${esc(msg)}</div>`); document.body.append(t); setTimeout(() => t.remove(), 3200); };
const immichLink = p => CFG.immichUrl ? CFG.immichUrl + p : null;

// Per-person preferences: saved on the server for the signed-in account
// (falls back to what this browser remembered before 0.2).
const LEGACY = { albumSort: ['pf.albumSort', v => v], placeSort: ['pf.placeSort', v => v], mapLandmarks: ['pf.mapLandmarks', v => v !== '0'], mapCities: ['pf.mapCities', v => v !== '0'], viewerInfo: ['pf.info', v => v === '1'] };
let prefTimer = null, prefPending = {};
function getPref(k, def) {
  const v = CFG?.prefs?.[k];
  if (v !== undefined && v !== null) return v;
  const l = LEGACY[k]; const raw = l && localStorage.getItem(l[0]);
  return raw !== null && raw !== undefined && l ? l[1](raw) : def;
}
function setPref(k, v) {
  if (!CFG.prefs) CFG.prefs = {};
  CFG.prefs[k] = v; prefPending[k] = v;
  clearTimeout(prefTimer);
  prefTimer = setTimeout(async () => {
    const body = prefPending; prefPending = {};
    try { const r = await fetch('api/prefs', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (r.ok) CFG.prefs = await r.json(); } catch { }
  }, 400);
}
async function sendJSON(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status });
  return j;
}

// A "lite" asset is all the grid and viewer need.
const lite = a => ({
  id: a.id, type: a.type, fav: a.isFavorite, live: a.livePhotoVideoId, dur: a.duration,
  date: new Date(a.localDateTime || a.fileCreatedAt), city: a.exifInfo?.city, name: a.originalFileName,
});
const liteCols = c => c.id.map((id, i) => ({
  id, type: c.isImage[i] ? 'IMAGE' : 'VIDEO', fav: c.isFavorite[i], live: c.livePhotoVideoId[i], dur: c.duration[i],
  date: new Date(new Date(c.fileCreatedAt[i]).getTime() + (c.localOffsetHours[i] || 0) * 3600e3), city: c.city?.[i],
  stack: +(c.stack?.[i]?.[1] || 0),
}));

async function searchMeta(filters, page, size = 200) {
  const r = await api('search/metadata', { visibility: 'timeline', ...filters, page, size });
  return { items: r.assets.items.map(lite), next: r.assets.nextPage ? +r.assets.nextPage : null, raw: r.assets.items };
}
async function getAlbums() {
  if (!cache.albums) cache.albums = await api('albums');
  return cache.albums;
}

// mark images as loaded (fade-in)
document.addEventListener('load', e => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);

// ------------------------------------------------------------------ building blocks
function card({ href, onclick, img, cls = 'square', title, sub, badge, badgeL, play, fav, ph = 'image' }) {
  const el = h(`<a class="card ${cls}" ${href ? `href="${esc(href)}"` : 'href="javascript:void 0"'}>
    <div class="img"><div class="ph">${icon(ph)}</div>${img ? `<img loading="lazy" alt="" src="${esc(img)}">` : ''}
      ${play ? `<div class="play"><span>${icon('play')}</span></div>` : ''}
      ${badge != null ? `<div class="badge">${esc(badge)}</div>` : ''}
      ${badgeL ? `<div class="badge dark l">${badgeL}</div>` : ''}
      ${fav ? `<div class="fav">${icon('heart')}</div>` : ''}
    </div>
    ${title != null ? `<div class="t">${esc(title)}</div>` : ''}${sub != null ? `<div class="s">${esc(sub)}</div>` : ''}</a>`);
  if (onclick) el.addEventListener('click', e => { e.preventDefault(); onclick(); });
  return el;
}

function row(title, cards, { href, sub } = {}) {
  if (!cards || !cards.length) return document.createComment('empty row');
  const sec = h(`<section class="section"><h2>${href ? `<a href="${esc(href)}">${esc(title)}${icon('right')}</a>` : esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</h2>
    <div class="rowwrap"><button class="nav l" aria-label="Scroll left">${icon('left')}</button><div class="row"></div><button class="nav r" aria-label="Scroll right">${icon('right')}</button></div></section>`);
  const r = $('.row', sec), l = $('.nav.l', sec), rt = $('.nav.r', sec);
  r.append(...cards);
  const upd = () => { l.disabled = r.scrollLeft < 8; rt.disabled = r.scrollLeft + r.clientWidth > r.scrollWidth - 8; };
  l.onclick = () => r.scrollBy({ left: -r.clientWidth * .85 });
  rt.onclick = () => r.scrollBy({ left: r.clientWidth * .85 });
  r.addEventListener('scroll', upd, { passive: true });
  requestAnimationFrame(upd);
  return sec;
}

function tile(it, onclick) {
  const el = h(`<div class="ph" tabindex="0" role="button" aria-label="${esc(it.type === 'VIDEO' ? 'Video' : 'Photo')} ${esc(fmtDay(it.date))}">
    <img loading="lazy" alt="" src="${thumb(it.id)}">
    ${it.type === 'VIDEO' ? `<span class="dur">${icon('play')}${fmtDur(it.dur)}</span>` : ''}
    ${it.live ? `<span class="live">${icon('live')}</span>` : ''}
    ${it.fav ? `<span class="heart">${icon('heart')}</span>` : ''}
    ${it.stack > 1 ? `<span class="stack" title="Stack of ${it.stack}">${it.stack}</span>` : ''}</div>`);
  el.addEventListener('click', onclick);
  el.addEventListener('keydown', e => { if (e.key === 'Enter') onclick(); });
  return el;
}

// Infinite photo grid. fetchPage(page) -> {items, next}
function photoGrid(fetchPage, { onFirst, viewerOpts } = {}) {
  const wrap = h('<div><div class="photos"></div><div class="loadmore"></div></div>');
  wrap.viewerOpts = viewerOpts;
  const grid = wrap.firstChild, more = wrap.lastChild;
  const items = [];
  let next = 1, busy = false, done = false, first = true;
  async function load() {
    if (busy || done) return [];
    busy = true;
    more.innerHTML = '<div class="spinner" style="margin:0"></div>';
    try {
      const r = await fetchPage(next);
      const start = items.length;
      items.push(...r.items);
      grid.append(...r.items.map((it, i) => tile(it, () => openViewer(items, start + i, { loadMore, ...viewerOpts?.() }))));
      next = r.next; if (!next) done = true;
      more.textContent = items.length ? '' : 'Nothing here yet.';
      if (first) { first = false; onFirst?.(r, items); }
      requestAnimationFrame(() => { if (!done && wrap.isConnected && more.getBoundingClientRect().top < innerHeight + 1400) load(); });
      return r.items;
    } catch (e) {
      if (e.status !== 401) more.textContent = errText(e);
      done = true; return [];
    } finally { busy = false; }
  }
  const loadMore = async () => (done ? null : load());
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) load(); }, { rootMargin: '1400px' });
  io.observe(more);
  cleanups.push(() => io.disconnect());
  wrap.items = items;
  wrap.loadMore = loadMore;
  return wrap;
}
const staticGrid = items => photoGrid(async () => ({ items, next: null }));

function setBackdrop(el, url, blur) {
  if (!url) return;
  const im = new Image();
  im.onload = () => { el.style.backgroundImage = `url("${url}")`; el.classList.add('ok'); };
  im.src = url;
  if (blur) el.classList.add('blur');
}

// Jellyfin-style item detail page
function detailPage({ backdrop, blur, poster, posterAr = '1', round, title, meta = [], overview, actions = [] }) {
  const el = h(`<div class="detail"><div class="backdrop"></div><div class="inner">
    <div class="hero"><div class="poster ${round ? 'round' : ''}" style="--ar:${posterAr}"></div>
      <div><h1>${esc(title)}</h1><div class="meta">${meta.filter(Boolean).join('')}</div><div class="actions"></div></div></div>
    ${overview ? `<p class="overview">${esc(overview)}</p>` : ''}<div class="body"></div></div></div>`);
  setBackdrop($('.backdrop', el), backdrop, blur);
  if (poster) $('.poster', el).style.backgroundImage = `url("${poster}")`;
  else $('.poster', el).remove();
  const act = $('.actions', el);
  for (const a of actions) {
    if (!a) continue;
    const b = h(a.href
      ? `<a class="btn ${a.round ? 'round' : ''}" href="${esc(a.href)}" target="_blank" rel="noopener" title="${esc(a.label)}">${icon(a.icon)}${a.round ? '' : esc(a.label)}</a>`
      : `<button class="btn ${a.primary ? 'primary' : ''} ${a.round ? 'round' : ''}" title="${esc(a.label)}">${icon(a.icon)}${a.round ? '' : esc(a.label)}</button>`);
    if (a.onclick) b.addEventListener('click', a.onclick);
    act.append(b);
  }
  el.body = $('.body', el);
  return el;
}
const metaTxt = t => t ? `<span>${esc(t)}</span>` : '';
const metaChip = t => t ? `<span class="chip">${esc(t)}</span>` : '';

// play / shuffle helpers for detail pages
function playActions(grid, randomFn) {
  return [
    { label: 'Play', icon: 'play', primary: true, onclick: async () => { if (!grid.items.length) await grid.loadMore(); if (grid.items.length) openViewer(grid.items, 0, { loadMore: grid.loadMore, slideshow: true, ...grid.viewerOpts?.() }); } },
    { label: 'Shuffle', icon: 'shuffle', onclick: async () => { const items = randomFn ? await randomFn() : shuffle(grid.items); if (items?.length) openViewer(items, 0, { slideshow: true }); } },
  ];
}
const randomOf = filters => async () => (await api('search/random', { visibility: 'timeline', size: 250, ...filters })).map(lite);

function peopleRow(assets, title, exclude) {
  const counts = new Map();
  for (const a of assets) for (const p of a.people || []) {
    if (!p.name || p.isHidden || p.id === exclude) continue;
    const c = counts.get(p.id) || { p, n: 0 }; c.n++; counts.set(p.id, c);
  }
  const top = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 30);
  return row(title, top.map(({ p, n }) => card({ cls: 'poster person', href: `#/person/${p.id}`, img: portrait(p.id), title: p.name, sub: plural(n, 'photo'), ph: 'people' })));
}

// ------------------------------------------------------------------ shell
const TABS = [['home', 'Home', 'home'], ['timeline', 'Timeline', 'calendar'], ['journey', 'Journey', 'history'], ['albums', 'Albums', 'album'], ['people', 'People', 'people'], ['places', 'Places', 'place'], ['favorites', 'Favorites', 'heart']];

const PLACE_SORTS = [['country', 'By country'], ['az', 'A–Z']];
const visibleTabs = () => TABS.filter(([k]) => !(CFG.hiddenTabs || []).includes(k));
function shell() {
  const app = $('#app');
  const initial = (CFG.user.name || '?').trim()[0]?.toUpperCase() || '?';
  app.innerHTML = `
    <header class="top">
      <button class="iconbtn" id="burger" aria-label="Menu">${icon('menu')}</button>
      <a class="brand" href="#/home"><img src="static/logo.png" alt=""><span>${esc(CFG.title || 'Photofin')}</span></a>
      <nav class="tabs">${visibleTabs().map(([k, l]) => `<a href="#/${k}" data-k="${k}">${l}${k === 'journey' ? '<sup class="beta">beta</sup>' : ''}</a>`).join('')}</nav>
      <div class="spacer"></div>
      <form class="searchbox hidden" id="searchform"><input id="q" type="search" placeholder="Search photos, people, places…" autocomplete="off"><button class="iconbtn" type="button" id="qclose" aria-label="Close search">×</button></form>
      <button class="iconbtn" id="searchbtn" aria-label="Search">${icon('search')}</button>
      <button class="iconbtn" id="userbtn" aria-label="Account"><span class="avatar">${CFG.user.id ? `<img alt="" src="${API}users/${CFG.user.id}/profile-image" onerror="this.remove()">` : ''}${esc(initial)}</span></button>
    </header>
    <div class="scrim hidden" id="scrim"></div>
    <nav class="drawer" id="drawer">
      <div class="brand"><img src="static/logo.png" alt="">${esc(CFG.title || 'Photofin')}</div>
      <h4>Library</h4>
      ${visibleTabs().map(([k, l, i]) => `<a href="#/${k}" data-k="${k}">${icon(i)}${l}</a>`).join('')}
      <h4>Account</h4>
      <a href="#/preferences" data-k="preferences">${icon('tune')}Preferences</a>
      ${CFG.user.isAdmin ? `<a href="#/settings" data-k="settings">${icon('settings')}Settings</a>` : ''}
      ${CFG.immichUrl ? `<a href="${esc(CFG.immichUrl)}" target="_blank" rel="noopener">${icon('external')}Open Immich</a>` : ''}
      <button id="drawerlogout">${icon('logout')}Sign out</button>
    </nav>
    <div class="menu hidden" id="usermenu">
      <div class="who"><b>${esc(CFG.user.name || 'Signed in')}</b><small>${esc(CFG.user.email || (CFG.user.kind === 'apikey' ? 'API key' : ''))}</small></div>
      <a href="#/preferences">${icon('tune')}Preferences</a>
      ${CFG.user.isAdmin ? `<a href="#/settings">${icon('settings')}Settings</a>` : ''}
      ${CFG.immichUrl ? `<a href="${esc(CFG.immichUrl)}" target="_blank" rel="noopener">${icon('external')}Open Immich</a>` : ''}
      <button id="logout">${icon('logout')}Sign out</button>
      <div class="who" style="border:0;border-top:1px solid var(--line);margin:.3rem 0 0;padding-top:.6rem"><small>Photofin ${esc(CFG.version)} · view-only</small></div>
    </div>
    <main id="main"></main>`;
  const drawer = $('#drawer'), scrim = $('#scrim'), menu = $('#usermenu');
  const closeAll = () => { drawer.classList.remove('open'); scrim.classList.add('hidden'); menu.classList.add('hidden'); };
  $('#burger').onclick = () => { drawer.classList.add('open'); scrim.classList.remove('hidden'); };
  scrim.onclick = closeAll;
  drawer.addEventListener('click', e => { if (e.target.closest('a')) closeAll(); });
  $('#userbtn').onclick = e => { e.stopPropagation(); menu.classList.toggle('hidden'); };
  document.addEventListener('click', e => { if (!e.target.closest('#usermenu') || e.target.closest('#usermenu a')) menu.classList.add('hidden'); });
  const logout = async () => { await fetch('api/logout', { method: 'POST' }); location.hash = ''; location.reload(); };
  $('#logout').onclick = logout; $('#drawerlogout').onclick = logout;
  const sf = $('#searchform'), q = $('#q');
  $('#searchbtn').onclick = () => { sf.classList.remove('hidden'); $('#searchbtn').classList.add('hidden'); q.focus(); };
  $('#qclose').onclick = () => { sf.classList.add('hidden'); $('#searchbtn').classList.remove('hidden'); };
  sf.onsubmit = e => { e.preventDefault(); if (q.value.trim()) location.hash = `#/search?q=${encodeURIComponent(q.value.trim())}`; };
  addEventListener('scroll', headerState, { passive: true });
}
function headerState() {
  const hd = $('header.top'); if (!hd) return;
  hd.classList.toggle('clear', !!$('#main .detail') && scrollY < 60);
}

// ------------------------------------------------------------------ router
const scrollMemory = new Map();
let currentKey = '';
async function route() {
  if (!CFG?.user) return;
  if (VIEW.el) closeViewer(true);
  scrollMemory.set(currentKey, scrollY);
  cleanups.forEach(f => f()); cleanups = [];
  const raw = location.hash.replace(/^#\/?/, '') || getPref('startPage', 'home');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').map(decodeURIComponent);
  const params = new URLSearchParams(qs || '');
  currentKey = raw;
  const main = $('#main');
  main.innerHTML = '<div class="spinner"></div>';
  main.className = '';
  $$('.tabs a, .drawer a[data-k]').forEach(a => a.classList.toggle('on', a.dataset.k === parts[0]));
  const pages = { settings: pageSettings, preferences: pagePreferences, journey: pageJourney, landmark: pageLandmark, home: pageHome, timeline: pageTimeline, albums: pageAlbums, album: pageAlbum, people: pagePeople, person: pagePerson, places: pagePlaces, place: pagePlace, favorites: pageFavorites, memory: pageMemory, search: pageSearch };
  const fn = pages[parts[0]] || pageHome;
  try {
    const el = await fn(parts.slice(1), params);
    if (currentKey !== raw) return; // navigated away meanwhile
    main.innerHTML = '';
    if (el.classList?.contains('detail')) main.className = 'flush';
    main.append(el);
    const y = scrollMemory.get(raw);
    scrollTo(0, y && history.state?.restore !== false ? y : 0);
  } catch (e) {
    if (e.status === 401) return;
    main.innerHTML = `<div class="page"><p class="empty">${esc(errText(e))}</p></div>`;
  }
  headerState();
}

// ------------------------------------------------------------------ pages
async function pageHome() {
  // Immich 3.x wants a plain local date (YYYY-MM-DD) for memories, not a timestamp.
  const d0 = new Date(), now = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
  const [albums, memories, explore, people, random, favs] = await Promise.all([
    soft(getAlbums()), soft(api(`memories?for=${encodeURIComponent(now)}`)), soft(api('search/explore')),
    soft(api('people?size=60&withHidden=false')), soft(api('search/random', { visibility: 'timeline', size: 30, withExif: true })),
    soft(searchMeta({ isFavorite: true, withExif: true }, 1, 30)),
  ]);
  const el = h('<div style="padding-top:1.2rem"></div>');
  const recent = explore?.find(f => f.fieldName === 'createdAt')?.items.map(i => i.data) || [];
  const cities = explore?.find(f => f.fieldName === 'exifInfo.city')?.items || [];
  const named = (people?.people || []).filter(p => p.name && !p.isHidden);
  const recentAlbums = [...(albums || [])].sort((a, b) => (b.lastModifiedAssetTimestamp || b.updatedAt || '').localeCompare(a.lastModifiedAssetTimestamp || a.updatedAt || ''));
  const favItems = favs?.items || [];

  const lib = (k, label, ic, cover) => card({ cls: 'library', href: `#/${k}`, img: cover, ph: ic });
  const libCards = [
    lib('timeline', 'Timeline', 'calendar', (recent[0] || random?.[0]) && thumb((recent[0] || random[0]).id, 'preview')),
    lib('albums', 'Albums', 'album', recentAlbums[0]?.albumThumbnailAssetId && thumb(recentAlbums[0].albumThumbnailAssetId, 'preview')),
    lib('people', 'People', 'people', random?.[1] && thumb(random[1].id, 'preview')),
    lib('places', 'Places', 'place', cities[0] && thumb(cities[0].data.id, 'preview')),
    lib('favorites', 'Favorites', 'heart', favItems[0] && thumb(favItems[0].id, 'preview')),
  ];
  const labels = ['Timeline', 'Albums', 'People', 'Places', 'Favorites'], icons = ['calendar', 'album', 'people', 'place', 'heart'];
  libCards.forEach((c, i) => $('.img', c).append(h(`<div class="lbl">${icon(icons[i])}${labels[i]}</div>`)));
  el.append(row('My Media', libCards));

  const mem = (memories || []).filter(m => m.assets?.length);
  const thisYear = new Date().getFullYear();
  el.append(row('On This Day', mem.map(m => {
    const yrs = m.data?.year ? thisYear - m.data.year : null;
    const t = m.type === 'birthday' ? `${m.data?.personName || 'Birthday'}` : (yrs ? `${yrs} year${yrs === 1 ? '' : 's'} ago` : 'Memory');
    return card({ cls: 'wide', href: `#/memory/${m.id}`, img: thumb(m.assets[0].id), title: t, sub: `${fmtDay(new Date(m.assets[0].localDateTime))} · ${plural(m.assets.length, 'item')}`, play: true });
  })));

  const rItems = recent.map(lite);
  el.append(row('Recently Added', rItems.map((it, i) => card({ cls: 'square', img: thumb(it.id), title: fmtDay(it.date), sub: it.city || (it.type === 'VIDEO' ? 'Video' : 'Photo'), badgeL: it.type === 'VIDEO' ? fmtDur(it.dur) || 'Video' : null, onclick: () => openViewer(rItems, i) })), { href: '#/timeline' }));

  el.append(row('Albums', recentAlbums.slice(0, 24).map(albumCard), { href: '#/albums' }));
  el.append(row('People', named.slice(0, 30).map(personCard), { href: '#/people' }));

  el.append(row('Favorites', favItems.map((it, i) => card({ cls: 'square', img: thumb(it.id), title: fmtDay(it.date), sub: it.city || '', fav: true, onclick: () => openViewer(favItems, i) })), { href: '#/favorites' }));

  const rnd = (random || []).map(lite);
  el.append(row('Rediscover', rnd.map((it, i) => card({ cls: 'wide', img: thumb(it.id), title: fmtDay(it.date), sub: it.city || fmt(it.date, { weekday: 'long' }), play: true, onclick: () => openViewer(rnd, i) }))));

  el.append(row('Places', cities.map(placeCard), { href: '#/places' }));
  if (!el.querySelector('section .card')) el.append(h('<p class="empty">Nothing to show yet.</p>'));
  return el;
}

const albumCard = a => card({ cls: 'square', href: `#/album/${a.id}`, img: a.albumThumbnailAssetId && thumb(a.albumThumbnailAssetId), title: a.albumName || 'Untitled', sub: [a.startDate && new Date(a.startDate).getUTCFullYear(), plural(a.assetCount, 'item')].filter(Boolean).join(' · '), ph: 'album' });
const personCard = p => card({ cls: 'poster person', href: `#/person/${p.id}`, img: portrait(p.id), title: p.name || 'Unnamed', sub: p.birthDate ? `Born ${new Date(p.birthDate).getUTCFullYear()}` : '', ph: 'people', fav: p.isFavorite });
function placeHref(c) {
  const a = c.data || c, x = a.exifInfo || {}, city = c.value || x.city;
  return `#/place/${encodeURIComponent(city)}?state=${encodeURIComponent(x.state || '')}&country=${encodeURIComponent(x.country || '')}`;
}
function placeCard(c) {
  const a = c.data || c, x = a.exifInfo || {};
  const city = c.value || x.city;
  return card({ cls: 'wide', href: placeHref(c), img: thumb(a.id), title: city, sub: [x.state, x.country].filter(Boolean).join(', '), ph: 'place' });
}

async function pageAlbums() {
  const albums = await getAlbums();
  const el = h(`<div class="page"><div class="pagehead"><h1>Albums</h1><span class="count">${plural(albums.length, 'album')}</span><div class="spacer"></div>
    <input class="filter" type="search" placeholder="Filter albums">
    <select aria-label="Sort"><option value="recent">Recently updated</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name</option><option value="size">Most items</option></select></div>
    <div class="grid"></div></div>`);
  const grid = $('.grid', el), sel = $('select', el), filt = $('.filter', el);
  sel.value = getPref('albumSort', 'recent');
  const sorters = {
    recent: (a, b) => (b.lastModifiedAssetTimestamp || '').localeCompare(a.lastModifiedAssetTimestamp || ''),
    newest: (a, b) => (b.endDate || '').localeCompare(a.endDate || ''),
    oldest: (a, b) => (a.startDate || '9').localeCompare(b.startDate || '9'),
    name: (a, b) => a.albumName.localeCompare(b.albumName, undefined, { numeric: true }),
    size: (a, b) => b.assetCount - a.assetCount,
  };
  const draw = () => {
    setPref('albumSort', sel.value);
    const f = filt.value.trim().toLowerCase();
    grid.replaceChildren(...albums.filter(a => !f || a.albumName.toLowerCase().includes(f)).sort(sorters[sel.value]).map(albumCard));
    if (!grid.children.length) grid.append(h('<p class="empty">No albums.</p>'));
  };
  sel.onchange = draw; filt.oninput = draw; draw();
  return el;
}

async function pageAlbum([id]) {
  const a = await api(`albums/${id}`);
  const filters = { albumIds: [id], order: a.order || 'desc', visibility: undefined };
  const me = CFG.user?.id;
  // Immich 3.x has no album.ownerId; the owner is in albumUsers with role 'owner'.
  const canEdit = me && (a.ownerId === me || a.albumUsers?.some(u => u.user?.id === me && (u.role === 'owner' || u.role === 'editor')));
  const cover = canEdit && {
    albumId: id, current: a.albumThumbnailAssetId,
    onSet: aid => { a.albumThumbnailAssetId = aid; const po = $('.poster', el); if (po) po.style.backgroundImage = `url("${thumb(aid)}")`; setBackdrop($('.backdrop', el), thumb(aid, 'preview')); cache.albums = null; },
  };
  const grid = photoGrid(p => searchMeta(filters, p), { viewerOpts: () => cover ? { cover } : {} });
  const el = detailPage({
    backdrop: a.albumThumbnailAssetId && thumb(a.albumThumbnailAssetId, 'preview'),
    poster: a.albumThumbnailAssetId && thumb(a.albumThumbnailAssetId), title: a.albumName || 'Untitled',
    meta: [metaTxt(fmtRange(a.startDate, a.endDate)), metaTxt(plural(a.assetCount, 'item')), a.shared ? metaChip('Shared') : '',
      a.albumUsers?.length ? metaTxt(`with ${a.albumUsers.map(u => u.user.name).join(', ')}`) : ''],
    overview: a.description,
    actions: [...playActions(grid, randomOf({ albumIds: [id], visibility: undefined })), immichLink(`/albums/${id}`) && { label: 'Open in Immich', icon: 'external', href: immichLink(`/albums/${id}`), round: true }],
  });
  if (canEdit) {
    renameable($('.hero h1', el), () => a.albumName || '', async name => {
      const r = await fetch(`api/albums/${id}/name`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      a.albumName = j.albumName ?? name;
      return a.albumName;
    }, 'album');
  }
  const peopleSlot = h('<div></div>');
  el.body.append(peopleSlot, h('<section class="section"><h2>Photos & videos</h2></section>'), grid);
  soft(searchMeta({ albumIds: [id], withPeople: true, visibility: undefined }, 1, 400)).then(r => r && peopleSlot.replaceWith(peopleRow(r.raw, 'People in this album')));
  return el;
}

async function pagePeople() {
  let all = [], page = 1;
  for (; ;) { const r = await api(`people?size=500&page=${page}&withHidden=false`); all.push(...r.people); if (!r.hasNextPage || page > 20) break; page++; }
  const el = h(`<div class="page"><div class="pagehead"><h1>People</h1><span class="count"></span><div class="spacer"></div>
    <input class="filter" type="search" placeholder="Filter people">
    ${CFG.albumMode ? '<input type="checkbox" id="unnamed" hidden>' : '<label style="display:flex;gap:.4rem;align-items:center;color:var(--dim)"><input type="checkbox" id="unnamed"> Include unnamed</label>'}</div>
    <div class="grid poster"></div></div>`);
  const grid = $('.grid', el), filt = $('.filter', el), un = $('#unnamed', el);
  const draw = () => {
    const f = filt.value.trim().toLowerCase();
    const list = all.filter(p => !p.isHidden && (un.checked || p.name) && (!f || (p.name || '').toLowerCase().includes(f)));
    $('.count', el).textContent = plural(list.length, 'person').replace('persons', 'people');
    grid.replaceChildren(...list.slice(0, 1500).map(p => p.name || CFG.albumMode ? personCard(p) : nameable(personCard(p), p, all)));
    if (!list.length) grid.append(h('<p class="empty">No people found. Name faces in Immich and they appear here.</p>'));
  };
  filt.oninput = draw; un.onchange = draw; draw();
  return el;
}

// Click a title to rename in place (Enter/blur saves, Esc cancels). save(name) -> saved name.
function renameable(t, current, save, what) {
  t.classList.add('renameable'); t.title = `Click to rename this ${what}`; t.tabIndex = 0;
  const start = () => {
    if ($('input', t)) return;
    const old = current();
    const inp = h('<input class="titleinput" type="text" maxlength="100" autocomplete="off" enterkeyhint="done">');
    inp.value = old; t.replaceChildren(inp); inp.focus(); inp.select();
    let done = false;
    const finish = async ok => {
      if (done) return; done = true;
      const name = inp.value.trim();
      if (!ok || !name || name === old) { t.textContent = old; return; }
      t.textContent = name; t.classList.add('saving');
      try { const saved = await save(name); t.textContent = saved; toast(`Renamed to ${saved}`); }
      catch (err) { t.textContent = old; toast(`Couldn't rename: ${err.message}`); }
      finally { t.classList.remove('saving'); }
    };
    inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
  };
  t.addEventListener('click', start);
  t.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target === t) { ev.preventDefault(); start(); } });
}

// Unnamed person card: click "Add a name" under the face to name them in place.
function nameable(el, p, all) {
  const t = $('.t', el);
  t.classList.add('addname'); t.textContent = 'Add a name'; t.title = 'Click to name this person';
  el.addEventListener('click', e => { if (e.target.closest('.t')) e.preventDefault(); }, true);
  t.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    if ($('input', t)) return;
    const inp = h('<input class="nameinput" type="text" maxlength="100" placeholder="Name" autocomplete="off" enterkeyhint="done">');
    t.replaceChildren(inp); inp.focus();
    let done = false;
    const finish = async save => {
      if (done) return; done = true;
      const name = inp.value.trim();
      if (!save || !name) { t.textContent = p.name || 'Add a name'; return; }
      const dupe = all.find(o => o.id !== p.id && !o.isHidden && (o.name || '').toLowerCase() === name.toLowerCase());
      if (dupe) {
        t.textContent = name;
        const choice = await mergePrompt(dupe, [p], { title: `There's already someone named ${dupe.name}`, sub: 'Is this the same person?', separate: true });
        if (choice === 'merged') { all.splice(all.indexOf(p), 1); el.remove(); toast(`Merged into ${dupe.name}`); return; }
        if (choice === 'cancel') { t.textContent = 'Add a name'; return; }
      }
      t.textContent = 'Saving…';
      try {
        const r = await fetch(`api/people/${p.id}/name`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || r.statusText);
        p.name = j.name ?? name;
        t.classList.remove('addname'); t.textContent = p.name; t.title = '';
        toast(`Named ${p.name}`);
      } catch (err) {
        t.textContent = 'Add a name';
        toast(`Couldn't save: ${err.message}`);
      }
    };
    inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); });
  });
  return el;
}

// ---- merging people (Immich keeps `keep`, deletes the merged entries; can't be undone)
function modal(inner, cls = '') {
  const m = h(`<div class="modal"><div class="box ${cls}">${inner}</div></div>`);
  document.body.append(m);
  document.body.style.overflow = 'hidden';
  m.close = () => { m.remove(); if (!VIEW.el && !$('.modal')) document.body.style.overflow = ''; };
  return m;
}
async function doMerge(keepId, ids) {
  const r = await fetch(`api/people/${keepId}/merge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  const bad = (Array.isArray(j) ? j : []).filter(x => !x.success);
  if (bad.length) throw new Error(`${bad.length} couldn't be merged (${bad[0].errorMessage || bad[0].error || 'unknown error'})`);
}
// Resolves 'merged' | 'separate' | 'cancel'
function mergePrompt(keep, merging, { title, sub, separate } = {}) {
  return new Promise(resolve => {
    const faceBox = (p, big) => `<div class="mface ${big ? 'big' : ''}"><img alt="" src="${face(p.id)}"><b>${esc(p.name || 'Unnamed')}</b><small data-stat="${p.id}">…</small></div>`;
    const m = modal(`<h2>${esc(title || `Merge into ${keep.name || 'this person'}?`)}</h2>
      <p class="msub">${esc(sub || 'All their faces move to one person.')}</p>
      <div class="mrow">${faceBox(keep, true)}<div class="marrow">${icon('left')}</div><div class="mlist">${merging.map(p => faceBox(p)).join('')}</div></div>
      <p class="mwarn">Merging can't be undone. ${merging.length === 1 ? 'The person on the right is' : `These ${merging.length} people are`} folded into ${esc(keep.name || 'the person on the left')}. No photos are changed or deleted.</p>
      <div class="merr"></div>
      <div class="mbtns"><button class="btn" data-c="cancel">Cancel</button>${separate ? '<button class="btn" data-c="separate">Keep separate</button>' : ''}<button class="btn primary" data-c="merge">${icon('merge')}Merge</button></div>`, 'confirm');
    for (const p of [keep, ...merging]) soft(api(`people/${p.id}/statistics`)).then(st => { const e = $(`[data-stat="${p.id}"]`, m); if (e) e.textContent = st ? plural(st.assets, 'photo') : ''; });
    const end = v => { m.close(); resolve(v); };
    m.addEventListener('click', async e => {
      if (e.target === m) return end('cancel');
      const c = e.target.closest('[data-c]')?.dataset.c;
      if (!c) return;
      if (c !== 'merge') return end(c);
      const b = e.target.closest('button'); b.disabled = true; b.lastChild.textContent = 'Merging…';
      try { await doMerge(keep.id, merging.map(p => p.id)); end('merged'); }
      catch (err) { $('.merr', m).textContent = `Couldn't merge: ${err.message}`; b.disabled = false; b.lastChild.textContent = 'Merge'; }
    });
    m.addEventListener('keydown', e => { if (e.key === 'Escape') end('cancel'); });
    $('[data-c=merge]', m).focus();
  });
}
async function openMergePicker(target) {
  const m = modal(`<h2>Merge with ${esc(target.name || 'this person')}</h2>
    <p class="msub">Pick the faces that are the same person. Most similar faces come first.</p>
    <input class="filter" type="search" placeholder="Filter by name" style="width:100%;margin-bottom:1rem">
    <div class="mpick"><div class="spinner"></div></div>
    <div class="mbtns"><button class="btn" data-c="cancel">Cancel</button><button class="btn primary" data-c="go" disabled>${icon('merge')}<span>Merge</span></button></div>`, 'picker');
  const sel = new Map();
  const go = $('[data-c=go]', m), pick = $('.mpick', m), filt = $('.filter', m);
  m.addEventListener('click', async e => {
    if (e.target === m || e.target.closest('[data-c=cancel]')) return m.close();
    if (e.target.closest('[data-c=go]')) {
      const res = await mergePrompt(target, [...sel.values()]);
      if (res === 'merged') { m.close(); toast(`Merged ${plural(sel.size, 'face group')} into ${target.name || 'this person'}`); route(); }
      return;
    }
    const tileEl = e.target.closest('.mtile'); if (!tileEl) return;
    const p = list.find(x => x.id === tileEl.dataset.id);
    if (sel.has(p.id)) sel.delete(p.id); else sel.set(p.id, p);
    tileEl.classList.toggle('sel', sel.has(p.id));
    go.disabled = !sel.size;
    $('span', go).textContent = sel.size ? `Merge ${sel.size}` : 'Merge';
  });
  m.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('.modal .confirm')) m.close(); });
  let list = [];
  try {
    const r = await soft(api(`people?closestPersonId=${target.id}&size=500&withHidden=false`)) || await api('people?size=500&withHidden=false');
    list = r.people.filter(p => p.id !== target.id && !p.isHidden);
  } catch (e) { pick.innerHTML = `<p class="empty">${esc(errText(e))}</p>`; return; }
  const draw = () => {
    const f = filt.value.trim().toLowerCase();
    const shown = list.filter(p => !f || (p.name || '').toLowerCase().includes(f));
    pick.innerHTML = shown.map(p => `<button class="mtile ${sel.has(p.id) ? 'sel' : ''}" data-id="${p.id}"><img loading="lazy" alt="" src="${face(p.id)}"><span>${esc(p.name || 'Unnamed')}</span></button>`).join('') || '<p class="empty">No one matches.</p>';
  };
  filt.oninput = draw; draw(); filt.focus();
}

async function pagePerson([id]) {
  const [p, stats, rnd] = await Promise.all([api(`people/${id}`), soft(api(`people/${id}/statistics`)), soft(api('search/random', { personIds: [id], size: 1, visibility: 'timeline' }))]);
  const grid = photoGrid(pg => searchMeta({ personIds: [id] }, pg));
  let age = '';
  if (p.birthDate) { const b = new Date(p.birthDate), n = new Date(); age = n.getFullYear() - b.getUTCFullYear() - ((n.getMonth() < b.getUTCMonth() || (n.getMonth() === b.getUTCMonth() && n.getDate() < b.getUTCDate())) ? 1 : 0); }
  const el = detailPage({
    backdrop: rnd?.[0] && thumb(rnd[0].id, 'preview'), blur: true, poster: portrait(id), posterAr: '2/3', title: p.name || 'Unnamed person',
    meta: [p.birthDate && metaTxt(`Born ${fmtDay(new Date(p.birthDate))}`), age !== '' && metaTxt(`Age ${age}`), stats && metaTxt(plural(stats.assets, 'photo')), p.isFavorite && metaChip('Favorite')],
    actions: [...playActions(grid, randomOf({ personIds: [id] })), !CFG.albumMode && { label: 'Merge with…', icon: 'merge', round: true, onclick: () => openMergePicker(p) },
      immichLink(`/people/${id}`) && { label: 'Open in Immich', icon: 'external', href: immichLink(`/people/${id}`), round: true }],
  });
  const slot = h('<div></div>');
  el.body.append(slot, h('<section class="section"><h2>Photos & videos</h2></section>'), grid);
  soft(searchMeta({ personIds: [id], withPeople: true }, 1, 400)).then(r => r && slot.replaceWith(peopleRow(r.raw, 'Often seen with', id)));
  return el;
}


// ---- Places world map (neon outline, Natural Earth projection; must match tools/build_map.py)
let WORLD = null;
function project(lon, lat, W) {
  const lam = lon * Math.PI / 180, phi = Math.max(lat, W.latMin) * Math.PI / 180, p2 = phi * phi, p4 = p2 * p2;
  const x = lam * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
  const y = phi * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
  return [(x + W.X0) * W.S, (W.Y0 - y) * W.S];
}
const cityKey = (c, s, k) => `${c}|${s || ''}|${k || ''}`;

async function worldMap(cities) {
  if (!WORLD) WORLD = await (await fetch('static/world.json')).json();
  const W = WORLD, NS = 'http://www.w3.org/2000/svg';
  const pts = cities.filter(c => c.exifInfo?.latitude != null).map(c => {
    const x = c.exifInfo, [px, py] = project(x.longitude, x.latitude, W);
    return { c, x: px, y: py, n: 0, key: cityKey(x.city, x.state, x.country), name: x.city, region: [x.state, x.country].filter(Boolean).join(', ') };
  });
  const layer = (cls, d) => `<path class="${cls}" d="${d}"/>`;
  const el = h(`<div class="worldmap">
    <svg xmlns="${NS}" preserveAspectRatio="none">
      <defs><radialGradient id="pfHaloLm"><stop offset="0" stop-color="#ffd27a" stop-opacity=".6"/><stop offset=".45" stop-color="#ffb02e" stop-opacity=".22"/><stop offset="1" stop-color="#ffb02e" stop-opacity="0"/></radialGradient><radialGradient id="pfHalo"><stop offset="0" stop-color="#5fd4ff" stop-opacity=".55"/><stop offset=".45" stop-color="#00a4dc" stop-opacity=".22"/><stop offset="1" stop-color="#00a4dc" stop-opacity="0"/></radialGradient></defs>
      <g class="glow3">${layer('coast', W.coast)}${layer('borders', W.borders)}</g>
      <g class="glow2">${layer('coast', W.coast)}${layer('borders', W.borders)}${layer('states', W.states)}</g>
      <g class="lines">${layer('coast', W.coast)}${layer('borders', W.borders)}${layer('states', W.states)}</g>
      <g class="halos"></g><g class="dots"></g><g class="labels"></g>
    </svg>
    <div class="maptip hidden"></div>
    <div class="mapctl"><button data-z="in" title="Zoom in">+</button><button data-z="out" title="Zoom out">−</button><button data-z="fit" title="Fit my places">${icon('place')}</button><button data-z="city" title="Hide cities">${icon('city')}</button><button data-z="lm" class="hidden" title="Show landmarks">${icon('eiffel')}</button></div>
    <div class="maphint">Pinch or ⌘/Ctrl-scroll to zoom · drag to move</div></div>`);
  const svg = $('svg', el), halos = $('.halos', el), dots = $('.dots', el), labels = $('.labels', el), tip = $('.maptip', el);
  for (const p of pts) {
    p.halo = document.createElementNS(NS, 'circle'); p.halo.setAttribute('fill', 'url(#pfHalo)');
    p.dot = document.createElementNS(NS, 'circle'); p.dot.setAttribute('class', 'dot'); p.dot.__p = p;
    for (const c of [p.halo, p.dot]) { c.setAttribute('cx', p.x.toFixed(2)); c.setAttribute('cy', p.y.toFixed(2)); }
    halos.append(p.halo); dots.append(p.dot);
  }
  const vb = { x: 0, y: W.y0, w: W.w, h: W.h - W.y0 };
  const size = () => ({ cw: svg.clientWidth || 1, ch: svg.clientHeight || 1 });
  const minW = W.w / 80, maxW = W.w * 1.05;
  const radius = p => 2.2 + 1.6 * Math.log10(1 + p.n);
  let selKey = null;
  let labelT;
  function apply() {
    const { cw, ch } = size();
    vb.h = vb.w * ch / cw;
    vb.x = Math.min(Math.max(vb.x, -vb.w * .4), W.w - vb.w * .6);
    vb.y = Math.min(Math.max(vb.y, W.y0 - vb.h * .4), W.h - vb.h * .6);
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    const upp = vb.w / cw; // user units per screen pixel
    for (const p of pts) { const r = radius(p) * upp * (p.key === selKey ? 1.7 : 1); p.dot.setAttribute('r', r); p.halo.setAttribute('r', r * 4.5); }
    clearTimeout(labelT); labelT = setTimeout(drawLabels, 120);
  }
  function drawLabels() {
    labels.replaceChildren();
    const { cw } = size(), upp = vb.w / cw;
    if (vb.w > W.w / 7) return;
    const boxes = [];
    const vis = pts.filter(p => !p.dim && !p.off && p.x > vb.x && p.x < vb.x + vb.w && p.y > vb.y && p.y < vb.y + vb.h).sort((a, b) => (b.lm ? 1e9 : 0) + b.n - (a.lm ? 1e9 : 0) - a.n);
    for (const p of vis.slice(0, 160)) {
      const sx = (p.x - vb.x) / upp, sy = (p.y - vb.y) / upp, wpx = p.name.length * 6.6 + 8;
      const b = [sx + 7, sy - 8, sx + 7 + wpx, sy + 8];
      if (boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
      boxes.push(b);
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', p.x + 7 * upp); t.setAttribute('y', p.y + 4 * upp); t.setAttribute('font-size', 11.5 * upp); t.setAttribute('stroke-width', 3 * upp);
      if (p.lm) t.setAttribute('class', 'lm');
      t.textContent = p.name; labels.append(t);
    }
  }
  function fit(list = pts.filter(p => !p.dim && !p.off)) {
    if (!list.length) { Object.assign(vb, { x: 0, y: W.y0, w: W.w }); return apply(); }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of list) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const { cw, ch } = size();
    let w = Math.max((x1 - x0) * 1.25, (y1 - y0) * 1.3 * cw / ch, W.w / 30);
    w = Math.min(w, maxW);
    Object.assign(vb, { w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - (w * ch / cw) / 2 });
    apply();
  }
  function zoomAt(f, mx, my) {
    const { cw, ch } = size();
    const ux = vb.x + mx / cw * vb.w, uy = vb.y + my / ch * vb.h;
    const nw = Math.min(Math.max(vb.w * f, minW), maxW);
    vb.x = ux - mx / cw * nw; vb.y = uy - my / ch * (nw * ch / cw); vb.w = nw;
    apply();
  }
  svg.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) { el.classList.add('hint'); clearTimeout(el._ht); el._ht = setTimeout(() => el.classList.remove('hint'), 1200); return; }
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAt(Math.exp(e.deltaY * .01), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const ptrs = new Map(); let moved = 0, pinch = null;
  let downDot = null;
  svg.addEventListener('pointerdown', e => { downDot = e.target.__p || null; svg.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; pinch = null; });
  svg.addEventListener('pointermove', e => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) return hover(e);
    const { cw } = size();
    if (ptrs.size === 1) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y; moved += Math.abs(dx) + Math.abs(dy);
      vb.x -= dx * vb.w / cw; vb.y -= dy * vb.w / cw; apply();
      el.classList.add('dragging'); tip.classList.add('hidden');
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [c, d] = [...ptrs.values()], d1 = Math.hypot(c.x - d.x, c.y - d.y);
      const r = svg.getBoundingClientRect();
      if (d0 && d1) zoomAt(d0 / d1, (c.x + d.x) / 2 - r.left, (c.y + d.y) / 2 - r.top);
      moved += 10; pinch = true; return;
    }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const up = e => {
    ptrs.delete(e.pointerId); el.classList.remove('dragging');
    if (moved < 6 && !pinch && e.type === 'pointerup') {
      const p = downDot; if (p) { if (el.onPick) { el.select(p.key); el.onPick(p); } else location.hash = p.lm ? `#/landmark/${p.lm.q}` : placeHref(p.c); }
    }
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('dblclick', e => { const r = svg.getBoundingClientRect(); zoomAt(.5, e.clientX - r.left, e.clientY - r.top); });
  svg.addEventListener('pointerleave', () => tip.classList.add('hidden'));
  function hover(e) {
    const p = e.target.__p;
    if (!p) { tip.classList.add('hidden'); return; }
    const r = el.getBoundingClientRect();
    tip.innerHTML = `<img alt="" src="${thumb(p.lm ? p.lm.cover : p.c.id)}"><div><b>${esc(p.name)}</b><small>${esc(p.region)}</small>${p.n ? `<small>${plural(p.n, 'photo')}</small>` : ''}</div>`;
    tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 250) + 'px';
    tip.style.top = Math.max(e.clientY - r.top - 70, 8) + 'px';
    tip.classList.remove('hidden');
  }
  $('.mapctl', el).addEventListener('click', e => {
    const z = e.target.closest('[data-z]')?.dataset.z; if (!z) return;
    const { cw, ch } = size();
    if (z === 'lm') { showLm(!lmOn); return; }
    if (z === 'city') { showCities(!cityOn); return; }
    if (z === 'fit') fit(); else zoomAt(z === 'in' ? .5 : 2, cw / 2, ch / 2);
  });
  const ro = new ResizeObserver(() => apply()); ro.observe(svg); cleanups.push(() => ro.disconnect());
  el.filter = f => {
    for (const p of pts) { p.dim = !!f && ![p.name, p.region].some(v => (v || '').toLowerCase().includes(f)); p.dot.classList.toggle('dim', p.dim); p.halo.style.display = p.dim || p.off ? 'none' : ''; }
    drawLabels();
  };
  el.fit = fit;
  let lmOn = getPref('mapLandmarks', true);
  const lmBtn = $('[data-z=lm]', el);
  function showLm(on) {
    if (lmOn !== on) setPref('mapLandmarks', on); lmOn = on;
    lmBtn.classList.toggle('on', on);
    lmBtn.title = on ? 'Hide landmarks' : 'Show landmarks';
    for (const p of pts) if (p.lm) {
      p.off = !on; p.dot.style.display = on ? '' : 'none'; p.halo.style.display = on && !p.dim ? '' : 'none';
      if (!on && p.key === selKey) selKey = null;
    }
    drawLabels();
    el.onLayers?.();
  }
  let cityOn = getPref('mapCities', true);
  const cityBtn = $('[data-z=city]', el);
  function showCities(on) {
    if (cityOn !== on) setPref('mapCities', on); cityOn = on;
    cityBtn.classList.toggle('onblue', on);
    cityBtn.title = on ? 'Hide cities' : 'Show cities';
    for (const p of pts) if (!p.lm) {
      p.off = !on; p.dot.style.display = on ? '' : 'none'; p.halo.style.display = on && !p.dim ? '' : 'none';
      if (!on && p.key === selKey) selKey = null;
    }
    drawLabels();
    el.onLayers?.();
  }
  Object.defineProperty(el, 'citiesOn', { get: () => cityOn });
  Object.defineProperty(el, 'landmarksOn', { get: () => lmOn && !lmBtn.classList.contains('hidden') });
  requestAnimationFrame(() => showCities(cityOn));
  el.addLandmarks = lms => {
    const withKids = new Set(lms.filter(l => l.parent).map(l => l.parent.q));
    for (const l of lms) {
      if (l.kind === 'resort' && withKids.has(l.q)) continue; // its parks are shown instead
      const [px, py] = project(l.lon, l.lat, W);
      const p = { lm: l, x: px, y: py, n: l.count, key: 'lm:' + l.q, name: l.name, region: [l.parent?.name, kindLabel(l.kind)].filter(Boolean).join(' · ') };
      p.halo = document.createElementNS(NS, 'circle'); p.halo.setAttribute('fill', 'url(#pfHaloLm)');
      p.dot = document.createElementNS(NS, 'circle'); p.dot.setAttribute('class', 'dot lm'); p.dot.__p = p;
      for (const c of [p.halo, p.dot]) { c.setAttribute('cx', px.toFixed(2)); c.setAttribute('cy', py.toFixed(2)); }
      pts.push(p); halos.append(p.halo); dots.append(p.dot);
    }
    if (lms.length) { lmBtn.classList.remove('hidden'); showLm(lmOn); }
    apply();
  };
  el.filterKeys = keys => {
    for (const p of pts) { p.dim = !keys.has(p.key); p.dot.classList.toggle('dim', p.dim); p.halo.style.display = p.dim || p.off ? 'none' : ''; }
    drawLabels();
  };
  el.select = key => {
    selKey = key;
    for (const p of pts) p.dot.classList.toggle('sel', p.key === key);
    const p = pts.find(q => q.key === key); if (p) { dots.append(p.dot); }
    apply();
  };
  requestAnimationFrame(() => fit());
  // photo counts per city make busier places glow bigger
  soft(api('map/markers')).then(ms => {
    if (!ms) return;
    const byKey = new Map(pts.map(p => [p.key, p]));
    for (const m of ms) { const p = byKey.get(cityKey(m.city, m.state, m.country)); if (p) p.n++; }
    pts.sort((a, b) => a.n - b.n).forEach(p => { halos.append(p.halo); dots.append(p.dot); });
    apply();
  });
  return el;
}

async function pagePlaces() {
  const cities = await api('search/cities');
  const el = h(`<div class="page"><div class="pagehead"><h1>Places</h1><span class="count">${plural(cities.length, 'place')}</span><div class="spacer"></div>
    <input class="filter" type="search" placeholder="Filter places">
    <select aria-label="Group">${PLACE_SORTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div><div class="mapslot"></div><div class="list"></div></div>`);
  const list = $('.list', el), filt = $('.filter', el), sel = $('select', el);
  let map = null, picked = null, pickedLm = null, lookalike = null, lmT = null, lms = null, lmAll = false;
  const lmMatch = f => (lms || []).filter(l => [l.name, l.parent?.name, kindLabel(l.kind)].some(v => (v || '').toLowerCase().includes(f)));
  const keyOf = c => cityKey(c.exifInfo?.city, c.exifInfo?.state, c.exifInfo?.country);
  const km = (a, b) => { const r = Math.PI / 180, x = a.exifInfo, y = b.exifInfo; const d = Math.sin((y.latitude - x.latitude) * r / 2) ** 2 + Math.cos(x.latitude * r) * Math.cos(y.latitude * r) * Math.sin((y.longitude - x.longitude) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(d)); };
  soft(worldMap(cities)).then(m => {
    if (!m) return $('.mapslot', el)?.remove(); map = m; $('.mapslot', el).replaceWith(m);
    m.onPick = p => { if (p.lm) { pickedLm = p.lm; picked = null; } else { picked = p.c; pickedLm = null; } draw(); $('.picked-sec', el)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    if (lms) m.addLandmarks(lms);
    m.onLayers = () => draw(); const f = filt.value.trim().toLowerCase(); if (f) { m.filter(f); m.fit(); } });
  soft(pf('api/landmarks')).then(r => { lms = r || []; map?.addLandmarks(lms); draw(); const f = filt.value.trim().toLowerCase(); if (f && map) map.filter(f); });
  sel.value = getPref('placeSort', 'country');
  const lmSection = (title, items, extra = '') => {
    const sec = h(`<div class="${extra}"><h2 style="font-size:1.25rem;margin:1.6rem 0 .8rem;display:flex;align-items:center;gap:.5rem">${title}</h2><div class="grid wide"></div></div>`);
    $('.grid', sec).append(...items);
    return sec;
  };
  const draw = () => {
    setPref('placeSort', sel.value);
    const f = filt.value.trim().toLowerCase();
    const shown = cities.filter(c => { const x = c.exifInfo || {}; return !f || [x.city, x.state, x.country].some(v => (v || '').toLowerCase().includes(f)); })
      .sort((a, b) => (a.exifInfo?.city || '').localeCompare(b.exifInfo?.city || ''));
    list.replaceChildren();
    let rest = shown;
    const citiesOff = map && !map.citiesOn;
    if (pickedLm && citiesOff) {
      // landmarks-only mode: show every photo taken at the clicked landmark
      const L = pickedLm;
      const sec = h(`<div class="picked-sec"><h2 style="font-size:1.35rem;margin:1.6rem 0 .3rem;display:flex;align-items:center;gap:.5rem">${icon('eiffel')}${esc(L.name)}<button class="iconbtn" title="Close" style="margin-left:auto">×</button></h2>
        <p style="color:var(--dim);margin:0 0 1rem">${esc([L.parent?.name || kindLabel(L.kind), plural(L.count, 'photo')].join(' · '))} · <a href="#/landmark/${esc(L.q)}" style="color:var(--accent)">Open landmark page ›</a></p>
        <div class="actions" style="margin-bottom:1.2rem"></div></div>`);
      const grid = landmarkGrid(L);
      for (const a of playActions(grid)) { const b = h(`<button class="btn ${a.primary ? 'primary' : ''}">${icon(a.icon)}${a.label}</button>`); b.onclick = a.onclick; $('.actions', sec).append(b); }
      $('button.iconbtn', sec).onclick = () => { pickedLm = null; map?.select(null); draw(); };
      sec.append(grid);
      list.append(sec);
      return;
    }
    if (citiesOff) { picked = null; rest = []; }
    if (pickedLm) {
      const L = pickedLm, group = L.kind === 'resort' ? [L, ...lms.filter(x => x.parent?.q === L.q)]
        : [L, ...lms.filter(x => x !== L && ((L.parent && (x.q === L.parent.q || x.parent?.q === L.parent.q))))];
      const sec = lmSection(`${icon('place')}${esc(L.name)}${group.length > 1 ? ` <span style="color:var(--dim);font-weight:400;font-size:.95rem">and ${esc(L.parent ? 'the rest of ' + L.parent.name : 'its parts')}</span>` : ''}<button class="iconbtn" title="Clear selection" style="margin-left:auto">×</button>`,
        group.map((x, i) => { const k = lmCard(x); if (!i) k.classList.add('picked'); return k; }), 'picked-sec');
      $('button', sec).onclick = () => { pickedLm = null; map?.select(null); draw(); };
      list.append(sec);
    }
    const lmShown = f ? lmMatch(f) : (lms || []);
    if (lmShown.length && !pickedLm) {
      const max = f || lmAll ? 60 : 8;
      const sec = lmSection(`★ Landmarks <span style="color:var(--dim);font-weight:400;font-size:.95rem">${lmShown.length}</span>${lmShown.length > max || lmAll ? `<a href="javascript:void 0" class="lmall" style="margin-left:auto;color:var(--accent);font-size:.95rem;font-weight:500">${lmAll ? 'Show fewer' : 'Show all'}</a>` : ''}`, lmShown.slice(0, max).map(lmCard));
      const a = $('.lmall', sec); if (a) a.onclick = () => { lmAll = !lmAll; draw(); };
      list.append(sec);
    }
    if (f && !shown.length && !citiesOff) {
      if (lmShown.length) return;
      if (lookalike?.q === f && lookalike.cities.length) {
        const sec = h(`<div><h2 style="font-size:1.25rem;margin:1.6rem 0 .3rem">Looks like “${esc(filt.value.trim())}”</h2>
          <p style="color:var(--dim);margin:0 0 1rem">No place is called that, so Photofin found where your matching photos were taken. <a href="#/search?q=${encodeURIComponent(filt.value.trim())}" style="color:var(--accent)">See the photos ›</a></p><div class="grid wide"></div></div>`);
        $('.grid', sec).append(...lookalike.cities.map(({ c, n }) => { const k = placeCard(c); $('.s', k).textContent = `${[c.exifInfo.state, c.exifInfo.country].filter(Boolean).join(', ')} · ${plural(n, 'matching photo')}`; return k; }));
        list.append(sec);
        return;
      }
      list.append(h(`<p class="empty">${lookalike?.q === f ? `No places found for “${esc(filt.value.trim())}”.` : 'Looking for photos that match…'}</p>`));
      return;
    }
    if (picked) {
      const pk = keyOf(picked);
      rest = shown.filter(c => keyOf(c) !== pk);
      const near = cities.filter(c => keyOf(c) !== pk && c.exifInfo?.latitude != null).map(c => [km(picked, c), c]).filter(([d]) => d < 80).sort((a, b) => a[0] - b[0]).slice(0, 7);
      const sec = h(`<div class="picked-sec"><h2 style="font-size:1.25rem;margin:1.6rem 0 .8rem;display:flex;align-items:center;gap:.5rem">${icon('place')}${esc(picked.exifInfo.city)}${near.length ? ' <span style="color:var(--dim);font-weight:400;font-size:.95rem">and nearby</span>' : ''}<button class="iconbtn" title="Clear selection" style="margin-left:auto">×</button></h2><div class="grid wide"></div></div>`);
      const pc = placeCard(picked); pc.classList.add('picked');
      $('.grid', sec).append(pc, ...near.map(([d, c]) => { const k = placeCard(c); $('.s', k).textContent = `${d < 1 ? '<1' : Math.round(d)} km away`; return k; }));
      $('button', sec).onclick = () => { picked = null; map?.select(null); draw(); };
      list.append(sec);
    }
    if (sel.value === 'az') { const g = h('<div class="grid wide"></div>'); g.append(...rest.map(placeCard)); list.append(g); }
    else {
      const by = new Map();
      for (const c of rest) { const k = c.exifInfo?.country || 'Unknown'; if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
      for (const [k, v] of [...by].sort((a, b) => b[1].length - a[1].length)) {
        list.append(h(`<h2 style="font-size:1.25rem;margin:1.6rem 0 .8rem">${esc(k)} <span style="color:var(--dim);font-weight:400;font-size:.95rem">${v.length}</span></h2>`));
        const g = h('<div class="grid wide"></div>'); g.append(...v.map(placeCard)); list.append(g);
      }
    }
    if (!shown.length && !citiesOff) list.append(h('<p class="empty">No places.</p>'));
    if (citiesOff && !list.children.length) list.append(h(`<p class="empty">${map.landmarksOn ? 'No landmarks match.' : 'Cities and landmarks are both hidden. Use the map buttons to show them.'}</p>`));
  };
  let refit;
  // No place name matches? Ask smart search where matching photos were taken ("disney world" → Horizon West).
  async function findLandmark(f) {
    const q = filt.value.trim();
    try {
      const r = await api('search/smart', { query: q, size: 40, withExif: true, visibility: 'timeline' });
      if (filt.value.trim().toLowerCase() !== f) return;
      const byKey = new Map(cities.map(c => [keyOf(c), c])), tally = new Map();
      for (const a of r.assets.items) {
        const x = a.exifInfo || {}; if (!x.city) continue;
        const k = cityKey(x.city, x.state, x.country); if (byKey.has(k)) tally.set(k, (tally.get(k) || 0) + 1);
      }
      const total = [...tally.values()].reduce((a, b) => a + b, 0);
      const found = [...tally].filter(([, n]) => n >= Math.max(2, total * .12)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => ({ c: byKey.get(k), n }));
      lookalike = { q: f, cities: found };
    } catch { lookalike = { q: f, cities: [] }; }
    draw();
    if (map) { map.filterKeys(new Set(lookalike.cities.map(x => keyOf(x.c)))); if (lookalike.cities.length) map.fit(); }
  }
  filt.oninput = () => {
    draw();
    const f = filt.value.trim().toLowerCase();
    clearTimeout(lmT);
    const nameHits = !f || lmMatch(f).length > 0 || cities.some(c => [c.exifInfo?.city, c.exifInfo?.state, c.exifInfo?.country].some(v => (v || '').toLowerCase().includes(f)));
    if (!nameHits && f.length >= 3) lmT = setTimeout(() => findLandmark(f), 450);
    if (map) { map.filter(f); clearTimeout(refit); if (nameHits) refit = setTimeout(() => map.fit(), 350); }
  };
  sel.onchange = draw; draw();
  return el;
}

const KINDS = { park: 'Theme park', resort: 'Resort', zoo: 'Zoo / aquarium', 'world heritage': 'World Heritage site' };
const kindLabel = k => KINDS[k] || (k ? k[0].toUpperCase() + k.slice(1) : '');
const lmCard = l => card({ cls: 'wide', href: `#/landmark/${l.q}`, img: thumb(l.cover), title: l.name, sub: [l.parent?.name || kindLabel(l.kind), plural(l.count, 'photo')].join(' · '), ph: 'place' });

// All photos inside a landmark's box, newest first, one timeline month per page.
function landmarkGrid(lm) {
  const qs = `visibility=timeline&withStacked=true&bbox=${encodeURIComponent(lm.bbox)}`;
  let buckets = null;
  return photoGrid(async page => {
    if (!buckets) buckets = await api(`timeline/buckets?${qs}`);
    const b = buckets[page - 1]; if (!b) return { items: [], next: null };
    const cols = await api(`timeline/bucket?${qs}&timeBucket=${encodeURIComponent(b.timeBucket)}`);
    return { items: liteCols(cols), next: page < buckets.length ? page + 1 : null };
  });
}

async function pageLandmark([q]) {
  const lm = await pf(`api/landmarks/${encodeURIComponent(q)}`);
  const scenic = await soft(api('search/smart', { query: lm.name, size: 40, type: 'IMAGE', withExif: true, visibility: 'timeline' }));
  const grid = landmarkGrid(lm);
  // backdrop: the photo taken there that looks most like the landmark's name, landscape preferred
  const [w, s, e, n] = lm.bbox.split(',').map(Number);
  const inside = (scenic?.assets?.items || []).filter(a => { const x = a.exifInfo || {}; return x.latitude >= s && x.latitude <= n && x.longitude >= w && x.longitude <= e; });
  const bd = inside.find(a => (a.width || 0) > (a.height || 0)) || inside[0];
  const el = detailPage({
    backdrop: thumb(bd ? bd.id : lm.cover, 'preview'), title: lm.name,
    meta: [metaChip(kindLabel(lm.kind)), lm.parent && `<a href="#/landmark/${esc(lm.parent.q)}" style="text-decoration:underline">${esc(lm.parent.name)}</a>`, metaTxt(plural(lm.count, 'photo'))],
    actions: [...playActions(grid), { label: 'About on Wikidata', icon: 'info', href: `https://www.wikidata.org/wiki/${encodeURIComponent(lm.q)}`, round: true }],
  });
  if (lm.children?.length) el.body.append(row(lm.kind === 'resort' ? 'Parks & places' : 'Inside', lm.children.map(lmCard)));
  el.body.append(h('<section class="section"><h2>Photos & videos</h2></section>'), grid);
  return el;
}

async function pagePlace([city], params) {
  const filters = { city };
  if (params.get('state')) filters.state = params.get('state');
  if (params.get('country')) filters.country = params.get('country');
  const grid = photoGrid(p => searchMeta(filters, p));
  // Backdrop: ask Immich's smart search (CLIP) for the most "city-like" photo taken there,
  // preferring landscape shots; fall back to the newest photo.
  const [scenic, first] = await Promise.all([
    soft(api('search/smart', { query: 'cityscape, skyline, downtown buildings, landmark', ...filters, type: 'IMAGE', size: 8, visibility: 'timeline' })),
    searchMeta(filters, 1, 1),
  ]);
  const cands = scenic?.assets?.items || [];
  const bd = cands.find(a => (a.width || 0) > (a.height || 0)) || cands[0] || first.items[0];
  const el = detailPage({
    backdrop: bd && thumb(bd.id, 'preview'), title: city,
    meta: [metaTxt([filters.state, filters.country].filter(Boolean).join(', '))],
    actions: playActions(grid, randomOf(filters)),
  });
  el.body.append(h('<section class="section"><h2>Photos & videos</h2></section>'), grid);
  return el;
}

async function pageFavorites() {
  const el = h('<div class="page"><div class="pagehead"><h1>Favorites</h1><div class="spacer"></div><div class="actions"></div></div></div>');
  const grid = photoGrid(p => searchMeta({ isFavorite: true }, p));
  for (const a of playActions(grid, randomOf({ isFavorite: true }))) {
    const b = h(`<button class="btn ${a.primary ? 'primary' : ''}">${icon(a.icon)}${a.label}</button>`); b.onclick = a.onclick; $('.actions', el).append(b);
  }
  el.append(grid);
  return el;
}

async function pageMemory([id]) {
  const m = await api(`memories/${id}`);
  const items = (m.assets || []).map(lite);
  const yrs = m.data?.year ? new Date().getFullYear() - m.data.year : null;
  const grid = staticGrid(items);
  const el = detailPage({
    backdrop: items[0] && thumb(items[0].id, 'preview'), poster: items[0] && thumb(items[0].id), posterAr: '16/9',
    title: m.type === 'birthday' ? `${m.data?.personName || ''} birthday` : (yrs ? `${yrs} year${yrs === 1 ? '' : 's'} ago` : 'Memory'),
    meta: [items[0] && metaTxt(fmtFull(items[0].date)), metaTxt(plural(items.length, 'item'))],
    actions: playActions(grid),
  });
  el.body.append(grid);
  return el;
}

async function pageSearch(_, params) {
  const q = params.get('q') || '';
  const qi = $('#q'); if (qi) qi.value = q;
  const ql = q.toLowerCase();
  const [people, albums, cities] = await Promise.all([soft(api(`search/person?name=${encodeURIComponent(q)}&withHidden=false`)), soft(getAlbums()), soft(api('search/cities'))]);
  const el = h(`<div style="padding-top:1.2rem"><div class="pagehead" style="padding:0 var(--pad)"><h1>“${esc(q)}”</h1></div></div>`);
  el.append(row('People', (people || []).filter(p => p.name).slice(0, 30).map(personCard)));
  el.append(row('Albums', (albums || []).filter(a => a.albumName.toLowerCase().includes(ql)).map(albumCard)));
  el.append(row('Places', (cities || []).filter(c => [c.exifInfo?.city, c.exifInfo?.state, c.exifInfo?.country].some(v => (v || '').toLowerCase().includes(ql))).map(placeCard)));
  const sec = h('<section class="section"><h2>Photos & videos <span class="sub">smart search</span></h2><div style="padding:0 var(--pad)"></div></section>');
  $('div', sec).append(photoGrid(async p => {
    const r = await api('search/smart', { query: q, page: p, size: 100, visibility: 'timeline' });
    return { items: r.assets.items.map(lite), next: r.assets.nextPage ? +r.assets.nextPage : null };
  }));
  el.append(sec);
  return el;
}

async function pageTimeline() {
  const buckets = await api('timeline/buckets?visibility=timeline&withStacked=true');
  const total = buckets.reduce((s, b) => s + b.count, 0);
  const el = h(`<div class="page withyears"><div class="pagehead"><h1>Timeline</h1><span class="count">${plural(total, 'item')}</span></div><div class="months"></div></div>`);
  const months = $('.months', el);
  if (!buckets.length) { months.append(h('<p class="empty">No photos yet.</p>')); return el; }
  const cellPx = (innerWidth <= 760 ? 6.5 : 10.5) * parseFloat(getComputedStyle(document.documentElement).fontSize);
  const width = Math.min(innerWidth, document.documentElement.clientWidth) - 2 * Math.max(16, innerWidth * .032) - (innerWidth > 760 ? 32 : 0);
  const cols = Math.max(1, Math.floor((width + 4) / (cellPx + 4))), cell = (width - (cols - 1) * 4) / cols;
  const loaded = new Map();
  async function loadBucket(i) {
    if (loaded.has(i)) return loaded.get(i);
    const p = api(`timeline/bucket?visibility=timeline&withStacked=true&timeBucket=${encodeURIComponent(buckets[i].timeBucket)}`).then(liteCols);
    loaded.set(i, p);
    return p;
  }
  const secs = buckets.map((b, i) => {
    const d = new Date(b.timeBucket.slice(0, 10) + 'T00:00:00Z');
    const s = h(`<section class="month" data-i="${i}" data-year="${d.getUTCFullYear()}"><h3>${esc(fmtMonth(d))}<small>${plural(b.count, 'item')}</small></h3>
      <div class="photos" style="min-height:${Math.ceil(b.count / cols) * (cell + 4)}px"></div></section>`);
    return s;
  });
  months.append(...secs);
  const io = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) {
      const s = e.target, i = +s.dataset.i; io.unobserve(s);
      loadBucket(i).then(items => {
        const g = $('.photos', s);
        g.append(...items.map((it, k) => tile(it, () => {
          const arr = [...items]; let nxt = i + 1;
          openViewer(arr, k, { loadMore: async () => { if (nxt >= buckets.length) return null; const more = await loadBucket(nxt++); arr.push(...more); return more; } });
        })));
        g.style.minHeight = '';
      }).catch(err => { if (err.status !== 401) $('.photos', s).replaceWith(h(`<p class="empty">${esc(errText(err))}</p>`)); });
    }
  }, { rootMargin: '1500px 0px' });
  secs.forEach(s => io.observe(s));
  cleanups.push(() => io.disconnect());
  // year jump bar
  const years = [...new Set(secs.map(s => s.dataset.year))];
  if (years.length > 1) {
    const bar = h(`<nav class="years">${years.map(y => `<a href="javascript:void 0" data-y="${y}">${y}</a>`).join('')}</nav>`);
    bar.addEventListener('click', e => { const y = e.target.dataset?.y; if (!y) return; const s = secs.find(x => x.dataset.year === y); scrollTo({ top: s.getBoundingClientRect().top + scrollY - 60 }); });
    el.append(bar);
  }
  return el;
}


// ------------------------------------------------------------------ Journey (beta): visual timeline
async function pageJourney() {
  const buckets = await api('timeline/buckets?visibility=timeline&withStacked=true');
  const el = h('<div class="page journey"><div class="pagehead"><h1>Journey</h1><span class="count"></span><sup class="beta" style="font-size:.8rem">beta</sup></div><div class="jchart"></div><div class="years-rows"></div></div>');
  if (!buckets.length) { el.append(h('<p class="empty">No photos yet.</p>')); return el; }
  const MON = (y, m) => new Date(Date.UTC(y, m, 1));
  const byMonth = new Map(buckets.map(b => [b.timeBucket.slice(0, 7), b]));
  const keys = [...byMonth.keys()].sort();
  const [y0, m0] = keys[0].split('-').map(Number), [y1, m1] = keys[keys.length - 1].split('-').map(Number);
  const months = [];
  for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1); m === 12 ? (y++, m = 1) : m++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    months.push({ k, y, m, n: byMonth.get(k)?.count || 0, b: byMonth.get(k) });
  }
  const total = months.reduce((a, x) => a + x.n, 0);
  $('.count', el).textContent = `${plural(total, 'item')} · ${y0}–${y1}`;
  // the chart starts after stray old dates (a few photos, then a gap of 3+ years), so it isn't squashed
  let start = 0, cum = 0, lastNz = -1;
  months.forEach((x, i) => { if (!x.n) return; if (lastNz >= 0 && i - lastNz > 36 && cum < total * .01) start = i; cum += x.n; lastNz = i; });
  const all = months;
  const cm = months.slice(start);
  const loaded = new Map();

  // --- horizontal scrubbable timeline: hover a period to see its photos, click a year to zoom in
  const startY = cm[0].y;
  const yearList = []; for (let y = startY; y <= y1; y++) yearList.push(y);
  const monthN = new Map(months.map(x => [x.k, x.n]));
  const yearN = y => { let t = 0; for (let m = 1; m <= 12; m++) t += monthN.get(`${y}-${String(m).padStart(2, '0')}`) || 0; return t; };
  const maxMonth = Math.max(...cm.map(x => x.n), 1);
  const tl = h(`<div class="jtl">
      <div class="jcrumb"><button class="jback hidden">‹ All years</button><span class="jlevel">All years</span><span class="jhint">Hover to preview · click a year to zoom in</span></div>
      <div class="jtrack" tabindex="0"></div>
      <div class="jpreview"><div class="jphead"><div><h2></h2><p></p></div><div class="actions"></div></div><div class="jcollage"></div></div>
    </div>`);
  $('.jchart', el).append(tl);
  const track = $('.jtrack', tl), prevH = $('.jphead h2', tl), prevP = $('.jphead p', tl), collage = $('.jcollage', tl), acts = $('.jphead .actions', tl);
  const back = $('.jback', tl), level = $('.jlevel', tl), hint = $('.jhint', tl);
  let segs = [], cur = -1, zoomYear = null, hoverT = null, token = 0;
  const sampleCache = new Map();
  const iso = (y, m, d = 1) => new Date(Date.UTC(y, m - 1, d)).toISOString();

  async function periodItems(p) {
    if (sampleCache.has(p.key)) return sampleCache.get(p.key);
    let pr;
    if (p.month) {
      const mm = months.find(x => x.k === p.key);
      pr = mm?.b ? loadMonth(mm) : Promise.resolve([]);
    } else {
      pr = api('search/random', { takenAfter: iso(p.y, 1), takenBefore: iso(p.y + 1, 1), size: 40, withExif: true, visibility: 'timeline' }).then(r => r.map(lite));
    }
    sampleCache.set(p.key, pr);
    return pr;
  }
  function pick(items, n) {
    const favs = items.filter(i => i.fav && i.type === 'IMAGE'), imgs = items.filter(i => !i.fav && i.type === 'IMAGE');
    const out = favs.slice(0, Math.ceil(n / 2));
    const rest = n - out.length, step = imgs.length / Math.max(rest, 1);
    for (let i = 0; i < rest && i * step < imgs.length; i++) out.push(imgs[Math.floor(i * step)]);
    if (out.length < n) out.push(...items.filter(i => !out.includes(i)).slice(0, n - out.length));
    return out.sort((a, b) => a.date - b.date);
  }
  async function preview(i) {
    const p = segs[i]; if (!p) return;
    const my = ++token;
    prevH.textContent = p.label;
    prevP.textContent = p.n ? plural(p.n, 'item') : 'No photos';
    acts.replaceChildren();
    if (!p.n) { collage.replaceChildren(h('<p class="empty" style="grid-column:1/-1">Nothing from this time.</p>')); return; }
    collage.classList.add('loading');
    let items;
    try { items = await periodItems(p); } catch (e) { if (my === token) collage.replaceChildren(h(`<p class="empty">${esc(errText(e))}</p>`)); return; }
    if (my !== token) return;
    collage.classList.remove('loading');
    const shown = pick(items, 11);
    const places = topCities(items).slice(0, 4).map(([c]) => c);
    prevP.textContent = [plural(p.n, 'item'), places.length ? `mostly ${places.join(', ')}` : ''].filter(Boolean).join(' · ');
    collage.replaceChildren(...shown.map((it, k) => {
      const t = h(`<button class="jc ${k === 0 ? 'big' : ''}" title="${esc(fmtDay(it.date))}"><img alt="" src="${thumb(it.id, k === 0 ? 'preview' : 'thumbnail')}">${it.type === 'VIDEO' ? `<span class="dur">${icon('play')}</span>` : ''}</button>`);
      t.onclick = () => openViewer(shown, k);
      return t;
    }));
    const play = h(`<button class="btn primary">${icon('play')}${p.month ? 'Play month' : 'Play year'}</button>`);
    play.onclick = async () => { const all = p.month ? items : (await api('search/random', { takenAfter: iso(p.y, 1), takenBefore: iso(p.y + 1, 1), size: 250, visibility: 'timeline' })).map(lite).sort((a, b) => a.date - b.date); openViewer(all, 0, { slideshow: true }); };
    acts.append(play);
    if (!p.month) { const z = h(`<button class="btn">${icon('calendar')}Zoom into ${p.y}</button>`); z.onclick = () => zoom(p.y); acts.append(z); }
  }
  function setCur(i, now) {
    if (i < 0 || i >= segs.length) return;
    cur = i;
    $$('.jseg', track).forEach((s, k) => s.classList.toggle('on', k === i));
    clearTimeout(hoverT);
    hoverT = setTimeout(() => preview(i), now ? 0 : 110);
  }
  function bars(vals, max) {
    return `<div class="jbars">${vals.map(v => `<i style="height:${v ? Math.max(6, Math.sqrt(v / max) * 100) : 0}%"></i>`).join('')}</div>`;
  }
  async function drawYears() {
    zoomYear = null; back.classList.add('hidden'); level.textContent = 'All years'; hint.textContent = 'Hover to preview · click a year to zoom in';
    segs = yearList.map(y => ({ key: `y${y}`, y, n: yearN(y), label: String(y) }));
    track.className = 'jtrack yrs';
    track.innerHTML = segs.map((p, i) => {
      const vals = []; for (let m = 1; m <= 12; m++) vals.push(monthN.get(`${p.y}-${String(m).padStart(2, '0')}`) || 0);
      const showLbl = segs.length <= 30 || p.y % 5 === 0 || i === 0 || i === segs.length - 1;
      return `<div class="jseg ${p.n ? '' : 'empty'}" data-i="${i}">${bars(vals, maxMonth)}<span class="lbl">${showLbl ? p.y : ''}</span></div>`;
    }).join('');
    const last = segs.map(s => s.n > 0).lastIndexOf(true);
    setCur(cur >= 0 && cur < segs.length && !segs[cur].month ? cur : last, true);
  }
  async function zoom(y) {
    zoomYear = y; back.classList.remove('hidden'); level.textContent = String(y); hint.textContent = 'Hover a month to preview · click to open it';
    segs = []; for (let m = 1; m <= 12; m++) { const k = `${y}-${String(m).padStart(2, '0')}`; segs.push({ key: k, y, m, month: true, n: monthN.get(k) || 0, label: fmtMonth(MON(y, m - 1)) }); }
    track.className = 'jtrack months';
    track.innerHTML = segs.map((p, i) => `<div class="jseg ${p.n ? '' : 'empty'}" data-i="${i}"><div class="jbars"></div><span class="lbl">${esc(fmt(MON(y, i), { month: 'short' }))}</span></div>`).join('');
    const first = segs.findIndex(s => s.n);
    setCur(first < 0 ? 0 : first, true);
    // daily bars, from each month's photos
    segs.forEach(async (p, i) => {
      if (!p.n) return;
      const items = await soft(periodItems(p)); if (!items || zoomYear !== y) return;
      const days = new Array(new Date(Date.UTC(y, p.m, 0)).getUTCDate()).fill(0);
      for (const it of items) days[it.date.getUTCDate() - 1]++;
      const seg = $(`.jseg[data-i="${i}"] .jbars`, track); if (seg) seg.outerHTML = bars(days, Math.max(...days, 1));
    });
  }
  back.onclick = () => { const y = zoomYear; cur = yearList.indexOf(y); drawYears(); };
  track.addEventListener('mouseover', e => { const s = e.target.closest('.jseg'); if (s) setCur(+s.dataset.i); });
  track.addEventListener('click', e => {
    const s = e.target.closest('.jseg'); if (!s) return;
    const p = segs[+s.dataset.i]; if (!p.n) return;
    if (!p.month) zoom(p.y);
    else periodItems(p).then(items => openViewer(items, 0));
  });
  track.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); setCur(Math.min(cur + 1, segs.length - 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setCur(Math.max(cur - 1, 0)); }
    else if (e.key === 'Enter') $(`.jseg[data-i="${cur}"]`, track)?.click();
    else if (e.key === 'Escape' && zoomYear) back.click();
  });
  requestAnimationFrame(drawYears);

  // --- one row per year; month cards fill in as the row scrolls into view
  const rows = $('.years-rows', el);
  rows.before(h('<h2 class="jrows-title">Year by year</h2>'));
  function loadMonth(x) {
    if (!loaded.has(x.k)) loaded.set(x.k, api(`timeline/bucket?visibility=timeline&withStacked=true&timeBucket=${encodeURIComponent(x.b.timeBucket)}`).then(liteCols));
    return loaded.get(x.k);
  }
  function topCities(items) { const c = new Map(); for (const it of items) if (it.city) c.set(it.city, (c.get(it.city) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1]); }
  const years = [...new Set(all.filter(x => x.n).map(x => x.y))].sort((a, b) => b - a);
  const io = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); fillYear(e.target); }
  }, { rootMargin: '600px 0px' });
  cleanups.push(() => io.disconnect());
  for (const y of years) {
    const ms = months.filter(x => x.y === y && x.n).reverse();
    const yn = ms.reduce((a, x) => a + x.n, 0);
    const cards = ms.map(x => {
      const c = card({ cls: 'wide jmonth', title: fmt(MON(x.y, x.m - 1), { month: 'long' }), sub: plural(x.n, 'item'), ph: 'calendar' });
      c.dataset.k = x.k;
      return c;
    });
    const sec = row(String(y), cards, { sub: plural(yn, 'item') });
    sec.dataset.year = y;
    sec.classList.add('jyear');
    $('h2', sec).append(h('<span class="jplaces"></span>'));
    sec._months = ms;
    rows.append(sec);
    io.observe(sec);
  }
  async function fillYear(sec) {
    const all = [];
    await Promise.all(sec._months.map(async x => {
      const c = $(`[data-k="${x.k}"]`, sec);
      try {
        const items = await loadMonth(x);
        all.push(...items);
        const imgs = items.filter(i => i.type === 'IMAGE');
        const pool = imgs.length ? imgs : items;
        const cover = pool.find(i => i.fav) || pool[Math.floor(pool.length / 2)];
        const box = $('.img', c);
        if (cover) box.append(h(`<img loading="lazy" alt="" src="${thumb(cover.id, 'preview')}">`));
        const favs = items.filter(i => i.fav).length;
        if (favs) box.append(h(`<div class="badge dark">♥ ${favs}</div>`));
        const city = topCities(items)[0]?.[0];
        $('.s', c).textContent = [plural(x.n, 'item'), city].filter(Boolean).join(' · ');
        c.addEventListener('click', e => { e.preventDefault(); openViewer(items, Math.max(0, items.indexOf(cover))); });
      } catch (err) { if (err.status !== 401) $('.s', c).textContent = 'Couldn’t load'; }
    }));
    const places = topCities(all).slice(0, 5).map(([c]) => c);
    if (places.length) $('.jplaces', sec).innerHTML = places.map(p => `<span class="chip">${esc(p)}</span>`).join('');
  }
  return el;
}

// ------------------------------------------------------------------ viewer
const VIEW = { el: null };
function openViewer(items, idx, { loadMore, slideshow = false, cover = null } = {}) {
  if (VIEW.el) closeViewer(true);
  Object.assign(VIEW, { items, idx, loadMore, cover, playing: false, timer: null, info: getPref('viewerInfo', false), idleT: null });
  const el = h(`<div class="viewer" role="dialog" aria-label="Photo viewer"><div class="stage">
      <div class="bar"><button class="iconbtn" data-a="close" aria-label="Close">${icon('back')}</button>
        <div class="title"><b></b><small></small></div><div class="spacer"></div>
        <button class="iconbtn hidden" data-a="live" title="Play live photo">${icon('live')}</button>
        <button class="iconbtn" data-a="play" title="Slideshow (space)">${icon('play')}</button>
        <button class="iconbtn" data-a="info" title="Info (i)">${icon('info')}</button>
        ${cover ? `<button class="iconbtn" data-a="cover" title="Set as album cover">${icon('image')}</button>` : ''}
        <a class="iconbtn" data-a="dl" title="Download original" download>${icon('download')}</a>
        ${CFG.immichUrl ? `<a class="iconbtn" data-a="immich" title="Open in Immich" target="_blank" rel="noopener">${icon('external')}</a>` : ''}
        <button class="iconbtn" data-a="fs" title="Full screen (f)">${icon('fullscreen')}</button></div>
      <button class="arrow l" data-a="prev" aria-label="Previous">${icon('left')}</button>
      <button class="arrow r" data-a="next" aria-label="Next">${icon('right')}</button>
      <div class="media"></div><div class="progress"><i></i></div></div>
    <aside class="info hidden"></aside></div>`);
  VIEW.el = el;
  document.body.append(el);
  document.body.style.overflow = 'hidden';
  history.pushState({ viewer: 1 }, '');
  el.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'close') closeViewer();
    else if (a === 'prev') step(-1);
    else if (a === 'next') step(1);
    else if (a === 'play') togglePlay();
    else if (a === 'info') toggleInfo();
    else if (a === 'fs') toggleFs();
    else if (a === 'live') playLive();
    else if (a === 'cover') setCover();
  });
  let tx = null, ty = null;
  const stage = $('.stage', el);
  stage.addEventListener('touchstart', e => { if (e.touches.length === 1) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; } }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty; tx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) closeViewer();
  });
  el.addEventListener('mousemove', wake);
  wake();
  if (VIEW.info) toggleInfo(true);
  show();
  if (slideshow) togglePlay(true);
}
async function setCover() {
  const it = VIEW.items[VIEW.idx], c = VIEW.cover;
  if (!it || !c || it.id === c.current) { if (it && c) toast('This is already the album cover'); return; }
  try {
    await sendJSON('POST', `api/albums/${c.albumId}/cover`, { assetId: it.id });
    c.current = it.id; c.onSet?.(it.id); toast('Album cover updated');
    $('[data-a=cover]', VIEW.el)?.classList.add('on');
  } catch (e) { toast(`Couldn't change the cover: ${e.message}`); }
}
function wake() {
  if (!VIEW.el) return;
  VIEW.el.classList.remove('idle');
  clearTimeout(VIEW.idleT);
  VIEW.idleT = setTimeout(() => VIEW.el?.classList.add('idle'), 2600);
}
function closeViewer(silent) {
  if (!VIEW.el) return;
  clearTimeout(VIEW.timer); clearTimeout(VIEW.idleT);
  VIEW.el.remove(); VIEW.el = null;
  document.body.style.overflow = '';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  if (!silent && history.state?.viewer) history.back();
}
addEventListener('popstate', () => { if (VIEW.el && !history.state?.viewer) closeViewer(true); });

async function step(d) {
  if (!VIEW.el) return;
  let n = VIEW.idx + d;
  if (n >= VIEW.items.length && VIEW.loadMore) { await VIEW.loadMore(); }
  if (n >= VIEW.items.length) { if (VIEW.playing) n = 0; else return; }
  if (n < 0) return;
  VIEW.idx = n;
  show();
}

function show() {
  const it = VIEW.items[VIEW.idx], el = VIEW.el;
  if (!it || !el) return;
  clearTimeout(VIEW.timer);
  $('.title b', el).textContent = `${fmtFull(it.date)}${it.type === 'IMAGE' || it.type === 'VIDEO' ? ' · ' + fmtTime(it.date) : ''}`;
  $('.title small', el).textContent = [it.city, `${VIEW.idx + 1} of ${VIEW.items.length}${VIEW.loadMore ? '+' : ''}`].filter(Boolean).join(' · ');
  $('[data-a=prev]', el).style.visibility = VIEW.idx > 0 ? '' : 'hidden';
  $('[data-a=dl]', el).href = `${API}assets/${it.id}/original`;
  const im = $('[data-a=immich]', el); if (im) im.href = immichLink(`/photos/${it.id}`);
  $('[data-a=live]', el).classList.toggle('hidden', !it.live);
  $('[data-a=cover]', el)?.classList.toggle('on', it.id === VIEW.cover?.current);
  const media = $('.media', el);
  let node;
  if (it.type === 'VIDEO') {
    node = h(`<video playsinline controls autoplay src="${API}assets/${it.id}/video/playback" poster="${thumb(it.id, 'preview')}"></video>`);
    node.addEventListener('ended', () => { if (VIEW.playing) step(1); });
    media.replaceChildren(node);
  } else {
    node = h(`<img alt="" class="fade" src="${thumb(it.id, 'preview')}">`);
    const old = media.firstElementChild;
    node.onload = () => { node.classList.remove('fade'); if (old && old.tagName === 'IMG') setTimeout(() => old.remove(), 450); else old?.remove(); };
    node.onerror = node.onload;
    if (old && old.tagName !== 'IMG') old.remove();
    media.append(node);
    while (media.children.length > 2) media.firstElementChild.remove();
  }
  // preload neighbours
  for (const k of [1, 2, -1]) { const n = VIEW.items[VIEW.idx + k]; if (n && n.type !== 'VIDEO') new Image().src = thumb(n.id, 'preview'); }
  if (VIEW.idx > VIEW.items.length - 5 && VIEW.loadMore) VIEW.loadMore();
  if (VIEW.playing) schedule(it);
  if (VIEW.info) renderInfo(it);
}

function schedule(it) {
  const bar = $('.progress i', VIEW.el);
  bar.classList.remove('run'); bar.style.transitionDuration = '0s'; void bar.offsetWidth;
  if (it.type === 'VIDEO') return; // advances on 'ended'
  const ms = getPref('slideshowSeconds', 5) * 1000;
  bar.style.transitionDuration = ms + 'ms'; bar.classList.add('run');
  VIEW.timer = setTimeout(() => step(1), ms);
}
function togglePlay(force) {
  VIEW.playing = force ?? !VIEW.playing;
  const b = $('[data-a=play]', VIEW.el);
  b.innerHTML = icon(VIEW.playing ? 'pause' : 'play');
  clearTimeout(VIEW.timer);
  const bar = $('.progress i', VIEW.el);
  if (VIEW.playing) { schedule(VIEW.items[VIEW.idx]); VIEW.el.classList.add('idle'); }
  else { bar.classList.remove('run'); bar.style.transitionDuration = '0s'; }
}
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  else VIEW.el.requestFullscreen?.().catch(() => { });
}
function playLive() {
  const it = VIEW.items[VIEW.idx]; if (!it?.live) return;
  const media = $('.media', VIEW.el);
  const v = h(`<video playsinline autoplay muted src="${API}assets/${it.live}/video/playback"></video>`);
  v.addEventListener('ended', () => { v.remove(); });
  media.append(v);
}
function toggleInfo(force) {
  VIEW.info = force ?? !VIEW.info;
  setPref('viewerInfo', VIEW.info);
  $('.info', VIEW.el).classList.toggle('hidden', !VIEW.info);
  if (VIEW.info) renderInfo(VIEW.items[VIEW.idx]);
}
async function renderInfo(it) {
  const box = $('.info', VIEW.el);
  box.innerHTML = '<div class="spinner"></div>';
  try {
    if (!cache.asset.has(it.id)) cache.asset.set(it.id, api(`assets/${it.id}`));
    const [a, inAlbums] = await Promise.all([cache.asset.get(it.id), soft(api(`albums?assetId=${it.id}`))]);
    if (VIEW.items[VIEW.idx]?.id !== it.id) return;
    const x = a.exifInfo || {};
    const d = new Date(a.localDateTime || a.fileCreatedAt);
    const line = (ic, main, sub) => main ? `<div class="line">${icon(ic)}<div>${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>` : '';
    const w = x.exifImageWidth || a.width, hh = x.exifImageHeight || a.height;
    const mp = w && hh ? `${(w * hh / 1e6).toFixed(1)} MP` : '';
    const settings = [x.fNumber && `ƒ/${x.fNumber}`, x.exposureTime && `${x.exposureTime}s`, x.focalLength && `${x.focalLength} mm`, x.iso && `ISO ${x.iso}`].filter(Boolean).join('  ·  ');
    const people = (a.people || []).filter(p => p.name && !p.isHidden);
    box.innerHTML = `
      ${x.description ? `<h3>Description</h3><div class="desc">${esc(x.description)}</div>` : ''}
      <h3>Details</h3>
      ${line('calendar', fmtFull(d), `${fmtTime(d)}${x.timeZone ? ' · ' + x.timeZone : ''}`)}
      ${line(a.type === 'VIDEO' ? 'video' : 'image', a.originalFileName, [mp, w && hh && `${w} × ${hh}`, fmtBytes(x.fileSizeInByte), a.type === 'VIDEO' && fmtDur(a.duration)].filter(Boolean).join(' · '))}
      ${line('camera', [x.make, x.model].filter(Boolean).join(' '), [x.lensModel, settings].filter(Boolean).join('\n'))}
      ${line('place', x.city || x.state || x.country ? [x.city, x.state].filter(Boolean).join(', ') : '', x.country)}
      ${people.length ? `<h3>People</h3><div class="people">${people.map(p => `<a href="#/person/${p.id}"><img loading="lazy" alt="" src="${face(p.id)}">${esc(p.name)}</a>`).join('')}</div>` : ''}
      ${inAlbums?.length ? `<h3>In albums</h3>${inAlbums.map(al => `<a class="line" href="#/album/${al.id}">${icon('album')}<div>${esc(al.albumName)}<small>${plural(al.assetCount, 'item')}</small></div></a>`).join('')}` : ''}`;
  } catch (e) { box.innerHTML = `<p class="empty">${esc(errText(e))}</p>`; }
}

addEventListener('keydown', e => {
  if (!VIEW.el) return;
  if (e.target.closest('input, textarea')) return;
  const k = e.key;
  if (k === 'ArrowRight') { step(1); wake(); }
  else if (k === 'ArrowLeft') { step(-1); wake(); }
  else if (k === 'Escape') { if (!document.fullscreenElement) closeViewer(); }
  else if (k === ' ') { e.preventDefault(); if (VIEW.items[VIEW.idx]?.type === 'VIDEO' && !VIEW.playing) { const v = $('video', VIEW.el); if (v) v.paused ? v.play() : v.pause(); } else togglePlay(); }
  else if (k === 'i') toggleInfo();
  else if (k === 'f') toggleFs();
  else return;
});

// ------------------------------------------------------------------ login
function showLogin(useKey = false) {
  if (VIEW.el) closeViewer(true);
  removeEventListener('scroll', headerState);
  const app = $('#app');
  if (!CFG.configured) return showSetup();
  app.innerHTML = `<div class="login"><form autocomplete="on">
    <div class="brand"><img src="static/logo.png" alt="">Photofin</div>
    <p class="tag">Sign in with your Immich account</p>
    ${useKey ? `<div class="field"><label for="k">API key</label><input id="k" type="password" autocomplete="off" required></div>`
      : `<div class="field"><label for="e">Email</label><input id="e" type="email" autocomplete="username" required></div>
         <div class="field"><label for="p">Password</label><input id="p" type="password" autocomplete="current-password" required></div>`}
    <div class="err"></div>
    <button class="btn primary" type="submit">Sign in</button>
    <a class="switch" href="javascript:void 0">${useKey ? 'Use email and password instead' : 'Use an API key instead'}</a>
    <p class="note">Photofin never changes or deletes your photos. It can only rename people and albums and change album covers.</p></form></div>`;
  const f = $('form', app);
  $('.switch', f).onclick = () => showLogin(!useKey);
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', f); btn.disabled = true; $('.err', f).textContent = '';
    const body = useKey ? { apiKey: $('#k').value } : { email: $('#e').value, password: $('#p').value };
    try {
      const r = await fetch('api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      await boot();
    } catch (err) { $('.err', f).textContent = err.message; btn.disabled = false; }
  };
  $('input', f).focus();
}

// ------------------------------------------------------------------ first-run setup
function showSetup(step = 1, st = {}) {
  removeEventListener('scroll', headerState);
  const app = $('#app');
  const dots = `<div class="steps">${[1, 2, 3].map(n => `<i class="${n === step ? 'on' : n < step ? 'done' : ''}"></i>`).join('')}</div>`;
  const head = (tag) => `<div class="brand"><img src="static/logo.png" alt="">Photofin</div>${dots}<p class="tag">${tag}</p>`;
  if (step === 1) {
    app.innerHTML = `<div class="login setup"><form autocomplete="off">${head('Welcome! Let’s connect Photofin to Immich.')}
      <div class="field"><label for="code">Setup code</label><input id="code" required placeholder="XXXX-XXXX" value="${esc(st.code || '')}" spellcheck="false">
        <small class="hint">Printed in the Photofin container log, for example with <code>docker logs photofin</code>.</small></div>
      <div class="field"><label for="url">Immich address</label><input id="url" required placeholder="http://immich-server:2283" value="${esc(st.url || '')}" spellcheck="false">
        <small class="hint">The address the Photofin <b>server</b> uses to reach Immich. Same Docker network: the Immich container name and port 2283.</small></div>
      <label class="check"><input type="checkbox" id="tls" ${st.verifyTls === false ? '' : 'checked'}> Check the TLS certificate <small>(turn off for self-signed HTTPS)</small></label>
      <div class="err"></div>
      <button class="btn primary" type="submit">Connect</button></form></div>`;
    const f = $('form', app);
    f.onsubmit = async e => {
      e.preventDefault();
      const btn = $('button', f); btn.disabled = true; $('.err', f).textContent = '';
      const next = { code: $('#code').value.trim(), url: $('#url').value.trim(), verifyTls: $('#tls').checked };
      try { const j = await sendJSON('POST', 'api/setup/check', next); showSetup(2, { ...next, version: j.version }); }
      catch (err) { $('.err', f).textContent = err.message; btn.disabled = false; }
    };
    $(st.code ? '#url' : '#code').focus();
  } else if (step === 2) {
    app.innerHTML = `<div class="login setup"><form autocomplete="on">${head(`Connected to Immich ${esc(st.version)}. Sign in with an Immich <b>admin</b> account.`)}
      <div class="field"><label for="e">Email</label><input id="e" type="email" autocomplete="username" required></div>
      <div class="field"><label for="p">Password</label><input id="p" type="password" autocomplete="current-password" required></div>
      <div class="err"></div>
      <button class="btn primary" type="submit">Sign in</button>
      <a class="switch" href="javascript:void 0">‹ Back</a>
      <p class="note">Immich admins can change Photofin’s settings later. Everyone else signs in with their own Immich account and sees only their own library.</p></form></div>`;
    const f = $('form', app);
    $('.switch', f).onclick = () => showSetup(1, st);
    f.onsubmit = async e => {
      e.preventDefault();
      const btn = $('button', f); btn.disabled = true; $('.err', f).textContent = '';
      try {
        await sendJSON('POST', 'api/setup/finish', { ...st, email: $('#e').value, password: $('#p').value });
        CFG = await (await fetch('api/config')).json();
        showSetup(3, st);
      } catch (err) {
        $('.err', f).textContent = err.message; btn.disabled = false;
        if (err.status === 409) setTimeout(boot, 1200);
      }
    };
    $('#e').focus();
  } else {
    app.innerHTML = `<div class="login setup"><form>${head('Last step: a few basics. You can change all of this later in Settings.')}
      <div class="field"><label for="title">Site name</label><input id="title" placeholder="Photofin" maxlength="80"></div>
      <div class="field"><label for="album">What to show</label><select id="album"><option value="">The whole library (each person sees their own)</option></select>
        <small class="hint">Or pick one album to make a site just for it, such as a “Family” album shared with relatives. <a href="https://github.com/blue-snoopy/photofin#album-mode" target="_blank" rel="noopener">About album mode</a></small></div>
      <div class="err"></div>
      <button class="btn primary" type="submit">Finish</button>
      <a class="switch" href="javascript:void 0">Skip for now</a></form></div>`;
    const f = $('form', app), sel = $('#album');
    sendJSON('GET', 'api/settings/albums').then(list => {
      sel.append(...list.map(a => h(`<option value="${esc(a.id)}">${esc(a.name || 'Untitled')} · ${plural(a.count, 'item')}${a.shared ? ' · shared' : ''}</option>`)));
    }).catch(() => { });
    $('.switch', f).onclick = () => { location.hash = ''; boot(); };
    f.onsubmit = async e => {
      e.preventDefault();
      const btn = $('button', f); btn.disabled = true;
      const body = {};
      if ($('#title').value.trim()) body.title = $('#title').value.trim();
      if (sel.value) body.album_id = sel.value;
      try { if (Object.keys(body).length) await sendJSON('PUT', 'api/settings', body); location.hash = ''; await boot(); }
      catch (err) { $('.err', f).textContent = err.message; btn.disabled = false; }
    };
    $('#title').focus();
  }
}

// ------------------------------------------------------------------ settings (Immich admins)
async function pageSettings() {
  const el = h('<div class="page settings"><div class="pagehead"><h1>Settings</h1><span class="count">Only Immich admins see this page</span></div></div>');
  let data;
  try { data = await sendJSON('GET', 'api/settings'); }
  catch (e) { el.append(h(`<p class="empty">${esc(e.status === 403 ? 'Only Immich admins can change Photofin’s settings.' : e.message)}</p>`)); return el; }
  const V = data.values, L = data.locked;
  const lockNote = k => L[k] ? `<span class="lock" title="Set by the ${esc(L[k])} environment variable">${icon('lock')}${esc(L[k])}</span>` : '';
  const dis = k => L[k] ? 'disabled' : '';
  const row = (k, label, control, hint = '') => `<div class="srow" data-k="${k}"><label for="s-${k}">${label}${lockNote(k)}</label><div>${control}${hint ? `<small class="hint">${hint}</small>` : ''}</div></div>`;
  const text = (k, ph = '') => `<input id="s-${k}" type="text" value="${esc(V[k] ?? '')}" placeholder="${esc(ph)}" ${dis(k)} spellcheck="false">`;
  const num = (k, min, max) => `<input id="s-${k}" type="number" min="${min}" max="${max}" value="${esc(V[k])}" ${dis(k)}>`;
  const chk = (k, label) => `<label class="check"><input id="s-${k}" type="checkbox" ${V[k] ? 'checked' : ''} ${dis(k)}> ${label}</label>`;
  const tabNames = Object.fromEntries(TABS.map(([k, l]) => [k, l]));
  const form = h(`<form class="sform" autocomplete="off">
    <section><h2>Immich server</h2>
      ${row('immich_url', 'Immich address', text('immich_url', 'http://immich-server:2283'), 'How the Photofin server reaches Immich. Changing it signs everyone out.')}
      ${row('immich_public_url', 'Public Immich address', text('immich_public_url', V.immich_url || 'https://photos.example.com'), 'Used for “Open in Immich” links. Leave empty to use the address above.')}
      ${row('verify_tls', 'Certificates', chk('verify_tls', 'Check Immich’s TLS certificate'))}
      <div class="srow"><span></span><div class="teststatus"><button type="button" class="btn small" id="testbtn">Test connection</button><span class="status ${data.immich.ok ? 'ok' : 'bad'}">${data.immich.ok ? `${icon('check')}Connected · Immich ${esc(data.immich.version)}` : esc(data.immich.error)}</span></div></div>
    </section>
    <section><h2>Site</h2>
      ${row('title', 'Site name', text('title', 'Photofin'))}
      <div class="srow" data-k="hidden_tabs"><label>Tabs</label><div class="tabchecks">
        <label class="check"><input type="checkbox" checked disabled> Home</label>
        ${data.hideableTabs.map(t => `<label class="check"><input type="checkbox" data-tab="${t}" ${V.hidden_tabs.includes(t) ? '' : 'checked'}> ${esc(tabNames[t] || t)}</label>`).join('')}
        <small class="hint">Hidden tabs disappear from the menu for everyone. Their pages still open from links.</small></div></div>
      ${row('session_days', 'Stay signed in for', num('session_days', 1, 365) + ' <span class="unit">days</span>')}
    </section>
    <section><h2>Album mode</h2>
      ${row('album_id', 'Show', `<select id="s-album_id" ${dis('album_id')}><option value="">The whole library (each person sees their own)</option></select>`, 'Pick one album to make a site just for it. Everyone who signs in must have that album shared with them in Immich. Naming and merging people is turned off.')}
      ${row('subalbum_prefix', 'Sub-album prefix', text('subalbum_prefix', 'Family · '), 'Also list albums whose names start with this, if all their photos are in the main album. The prefix is hidden from their names.')}
    </section>
    <section><h2>Landmarks</h2>
      ${row('landmarks', 'Landmarks', chk('landmarks', 'Match photos to famous places (Eiffel Tower, Walt Disney World…)'))}
      ${row('landmark_min_photos', 'Show a landmark from', num('landmark_min_photos', 1, 100) + ' <span class="unit">photos</span>')}
    </section>
    <section><h2>About</h2>
      <div class="srow"><label>Photofin</label><div>${esc(data.version)} · <a href="https://github.com/blue-snoopy/photofin" target="_blank" rel="noopener">GitHub</a></div></div>
      <div class="srow"><label>Immich</label><div>${data.immich.ok ? esc(data.immich.version) : 'not reachable'}</div></div>
      <div class="srow"><label>URL base</label><div>${data.urlBase ? `<code>${esc(data.urlBase)}</code>` : 'none'} <small class="hint">Set with <code>PHOTOFIN_URL_BASE</code> (needs a restart).</small></div></div>
    </section>
    <div class="savebar"><span class="err"></span><button class="btn primary" type="submit">Save</button></div>
  </form>`);
  el.append(form);
  const albumSel = $('#s-album_id', form);
  if (V.album_id) albumSel.append(h(`<option value="${esc(V.album_id)}" selected>Current album</option>`));
  sendJSON('GET', 'api/settings/albums').then(list => {
    $$('option:not([value=""])', albumSel).forEach(o => o.remove());
    let found = false;
    albumSel.append(...list.map(a => { found ||= a.id === V.album_id; return h(`<option value="${esc(a.id)}">${esc(a.name || 'Untitled')} · ${plural(a.count, 'item')}${a.shared ? ' · shared' : ''}</option>`); }));
    if (V.album_id && !found) albumSel.append(h(`<option value="${esc(V.album_id)}">Album ${esc(V.album_id.slice(0, 8))}… (not visible to you)</option>`));
    albumSel.value = V.album_id || '';
  }).catch(() => { });
  const status = $('.status', form);
  $('#testbtn', form).onclick = async () => {
    status.className = 'status'; status.textContent = 'Testing…';
    try { const j = await sendJSON('POST', 'api/settings/test', { url: $('#s-immich_url', form).value, verifyTls: $('#s-verify_tls', form).checked }); status.className = 'status ok'; status.innerHTML = `${icon('check')}Connected · Immich ${esc(j.version)}`; }
    catch (e) { status.className = 'status bad'; status.textContent = e.message; }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.savebar .err', form); err.textContent = '';
    const now = {
      immich_url: $('#s-immich_url', form).value.trim(), immich_public_url: $('#s-immich_public_url', form).value.trim(),
      verify_tls: $('#s-verify_tls', form).checked, title: $('#s-title', form).value.trim(),
      hidden_tabs: $$('[data-tab]', form).filter(c => !c.checked).map(c => c.dataset.tab),
      session_days: +$('#s-session_days', form).value, album_id: albumSel.value,
      subalbum_prefix: $('#s-subalbum_prefix', form).value, landmarks: $('#s-landmarks', form).checked,
      landmark_min_photos: +$('#s-landmark_min_photos', form).value,
    };
    const changes = {};
    for (const [k, v] of Object.entries(now)) if (!L[k] && JSON.stringify(v) !== JSON.stringify(V[k])) changes[k] = v;
    if (!Object.keys(changes).length) { toast('Nothing changed'); return; }
    if (changes.immich_url !== undefined && !confirm('Changing the Immich address signs everyone out, including you. Continue?')) return;
    const btn = $('.savebar .btn', form); btn.disabled = true;
    try {
      const j = await sendJSON('PUT', 'api/settings', changes);
      if (j.signedOut) { location.hash = ''; location.reload(); return; }
      toast('Settings saved');
      cache.albums = null;
      await boot();
    } catch (e2) { err.textContent = e2.message; btn.disabled = false; }
  };
  return el;
}

// ------------------------------------------------------------------ preferences (everyone)
async function pagePreferences() {
  const el = h(`<div class="page settings"><div class="pagehead"><h1>Preferences</h1><span class="count">Saved for your account on every device</span></div>
    <form class="sform" onsubmit="return false">
      <section><h2>General</h2>
        <div class="srow"><label for="p-start">Start page</label><div><select id="p-start">${visibleTabs().map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div></div>
      </section>
      <section><h2>Slideshow</h2>
        <div class="srow"><label for="p-speed">Show each photo for</label><div class="range"><input id="p-speed" type="range" min="2" max="30" step="1"><span class="unit"></span></div></div>
        <div class="srow"><label>Viewer</label><div><label class="check"><input id="p-info" type="checkbox"> Open with the info panel showing</label></div></div>
      </section>
      <section><h2>Places map</h2>
        <div class="srow"><label>Show on the map</label><div>
          <label class="check"><input id="p-cities" type="checkbox"> Cities</label>
          ${CFG.landmarks ? '<label class="check"><input id="p-lm" type="checkbox"> Landmarks</label>' : ''}</div></div>
        <div class="srow"><label for="p-psort">Group places</label><div><select id="p-psort"></select></div></div>
      </section>
    </form></div>`);
  const saved = () => toast('Saved');
  const start = $('#p-start', el);
  start.value = getPref('startPage', 'home'); if (!start.value) start.value = 'home';
  start.onchange = () => { setPref('startPage', start.value); saved(); };
  const sp = $('#p-speed', el), unit = $('.range .unit', el);
  sp.value = getPref('slideshowSeconds', 5); unit.textContent = `${sp.value} seconds`;
  sp.oninput = () => { unit.textContent = `${sp.value} seconds`; };
  sp.onchange = () => { setPref('slideshowSeconds', +sp.value); saved(); };
  const bind = (id, k, def) => { const c = $(id, el); if (!c) return; c.checked = getPref(k, def); c.onchange = () => { setPref(k, c.checked); saved(); }; };
  bind('#p-info', 'viewerInfo', false); bind('#p-cities', 'mapCities', true); bind('#p-lm', 'mapLandmarks', true);
  // reuse the Places page's grouping options so they always match
  const ps = $('#p-psort', el);
  ps.innerHTML = PLACE_SORTS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  ps.value = getPref('placeSort', 'country');
  ps.onchange = () => { setPref('placeSort', ps.value); saved(); };
  return el;
}

// ------------------------------------------------------------------ boot
async function boot() {
  CFG = await (await fetch('api/config')).json();
  if (CFG.title) document.title = CFG.title;
  if (!CFG.user) return showLogin();
  cache.albums = null;
  shell();
  route();
}
addEventListener('hashchange', route);
boot().catch(e => { $('#app').innerHTML = `<p class="empty">Photofin couldn't start: ${esc(e.message)}</p>`; });
