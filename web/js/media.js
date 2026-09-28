// Optional local media pack: award animations, per-dart hit animations and an attract loop.
// Packs are built on the machine with scripts/import_media.py and served from /media/.
// Without a pack (or with it switched off) the game uses its built-in effects.
import { net } from './net.js';
import { store } from './store.js';

const BASE = '/media/';
const MAX_MS = 9000; // never let one animation hold the screen longer than this

let pack = null;
let queue = [];
let current = null;

// Only plain relative paths inside the pack folder.
function url(p) {
  return typeof p === 'string' && /^[A-Za-z0-9_\-./]+$/.test(p) && !p.includes('..') ? BASE + p : null;
}

const layer = () => document.getElementById('layer-media');

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function playSound(src) {
  if (!src || !store.settings.sfx) return null;
  const a = new Audio(src);
  a.volume = store.settings.volume ?? 0.8;
  a.play().catch(() => {});
  return a;
}

// Fit a <video> over the element matching its anchor selector. Selectors (not elements) are
// kept because the game screen re-renders its boxes, and the window may be resized mid-clip.
function place(v) {
  const a = v.dataset.anchor && document.querySelector(v.dataset.anchor);
  if (!a) return;
  const r = a.getBoundingClientRect();
  v.style.left = `${r.left + r.width / 2}px`;
  v.style.top = `${r.top + r.height / 2}px`;
  v.style.height = `${r.height * 0.96}px`;
  v.style.maxWidth = `${r.width * 0.96}px`;
}

window.addEventListener('resize', () => layer() && layer().querySelectorAll('video.anchored').forEach(place));

// A <video> fitted inside an on-screen element (Temp Score box, a player's score box...).
function fittedVideo(src, anchor, cls) {
  const v = document.createElement('video');
  v.className = cls + (anchor ? ' anchored' : '');
  if (anchor) {
    v.dataset.anchor = anchor;
    place(v);
  }
  v.src = src;
  v.muted = true;
  v.autoplay = true;
  v.playsInline = true;
  v.addEventListener('ended', () => v.remove());
  v.addEventListener('error', () => v.remove());
  layer().appendChild(v);
  return v;
}

function finish() {
  if (!current) return;
  clearTimeout(current.timer);
  if (current.audio) current.audio.pause();
  current.el.remove();
  current = null;
  next();
}

function next() {
  const entry = queue.shift();
  if (!entry) return;
  const video = url(entry.video), banner = url(entry.banner), sound = url(entry.sound);
  const el = document.createElement('div');
  el.className = 'fx';
  el.innerHTML =
    (video ? `<video class="fx-video" src="${video}" autoplay muted playsinline></video>` : '') +
    (banner ? `<img class="fx-banner${video ? '' : ' solo'}" src="${banner}" alt="">` : '');
  layer().appendChild(el);
  current = { el, audio: playSound(sound), timer: null };
  const v = el.querySelector('video');
  if (v) {
    v.addEventListener('ended', finish);
    v.addEventListener('error', finish);
  }
  current.timer = setTimeout(finish, v ? MAX_MS : 1700);
}

export const media = {
  async load() {
    pack = null;
    if (!net.online) return;
    try {
      const r = await fetch(BASE + 'pack.json', { cache: 'no-cache' });
      if (r.ok) {
        const p = await r.json();
        if (p && typeof p === 'object') pack = p;
      }
      if (pack) this.applySkin();
    } catch {
      /* no pack installed */
    }
  },

  get installed() { return !!pack; },
  get name() { return pack ? String(pack.name || 'Media pack') : ''; },

  enabled() { return !!pack && store.settings.mediaPack !== false; },

  // Award / event animations (ids from engine/awards.js plus bust, win, gotcha, halved).
  has(event) {
    const list = this.enabled() && pack.events && pack.events[event];
    return Array.isArray(list) && list.length > 0;
  },

  // Returns the chosen clip entry (truthy), so callers can add a sound when it has none.
  play(event) {
    if (!this.has(event)) return null;
    const entry = pick(pack.events[event]);
    queue.push(entry);
    this.hideHit();
    if (!current) next();
    return entry;
  },

  // Arcade-layout skin from the pack: display fonts as CSS variables.
  applySkin() {
    const fonts = (pack.ui && pack.ui.fonts) || {};
    let css = '';
    for (const role of ['display', 'score', 'ticker']) {
      const src = url(fonts[role]);
      if (src) css += `@font-face{font-family:"Pack-${role}";src:url("${src}");font-display:swap}\n:root{--font-${role}:"Pack-${role}"}\n`;
    }
    let el = document.getElementById('pack-skin');
    if (!el) {
      el = document.createElement('style');
      el.id = 'pack-skin';
      document.head.appendChild(el);
    }
    el.textContent = this.enabled() ? css : '';
  },

  // A random game background from the pack (or null for the built-in starfield).
  background() {
    const list = this.enabled() && pack.ui && Array.isArray(pack.ui.backgrounds) ? pack.ui.backgrounds.map(url).filter(Boolean) : [];
    return list.length ? pick(list) : null;
  },

  // Quick animation for a single dart, e.g. T20. Fitted inside the element matching the `anchor`
  // selector (the arcade layout's Temp Score box, as on the G3), otherwise mid-screen.
  // Replaced by the next dart.
  // Returns the <video> element so the caller can react when it ends.
  hit(code, anchor = null) {
    const entry = this.enabled() && store.settings.hitAnims !== false && pack.hits && pack.hits[code];
    const src = entry && url(entry.video);
    if (!src || current) return false;
    this.hideHit();
    const v = fittedVideo(src, anchor, 'fx-hit');
    playSound(url(entry.sound));
    return v;
  },

  // An event clip played inside an element (by selector) instead of full-screen, e.g. Gotcha's
  // 3-2-1 countdown in the victim's score box. Returns the <video>, or null without a clip.
  playIn(event, anchor) {
    if (!this.has(event) || !anchor) return null;
    const entry = pick(pack.events[event]);
    const src = url(entry.video);
    if (!src) return null;
    const v = fittedVideo(src, anchor, 'fx-box');
    playSound(url(entry.sound));
    return v;
  },

  // Re-fit anchored clips after the screen re-renders.
  reposition() {
    layer().querySelectorAll('video.anchored').forEach(place);
  },

  hideHit() {
    layer().querySelectorAll('.fx-hit').forEach((v) => v.remove());
  },

  // Drop queued animations (turn changed); let nothing linger into the next player's turn.
  clear() {
    queue = [];
    this.hideHit();
    layer().querySelectorAll('.fx-box').forEach((v) => v.remove());
    if (current) {
      const c = current;
      current = null;
      clearTimeout(c.timer);
      if (c.audio) c.audio.pause();
      c.el.remove();
    }
  },

  // Menu preview art: the first pack still whose file name contains one of the keywords.
  art(keywords = []) {
    if (!this.enabled() || !Array.isArray(pack.attract)) return null;
    for (const k of keywords) {
      const it = pack.attract.find((x) => typeof x.image === 'string' && x.image.toLowerCase().includes(k));
      if (it) return url(it.image);
    }
    return null;
  },

  attractItems() {
    if (!this.enabled() || !Array.isArray(pack.attract)) return [];
    return pack.attract
      .map((it) => ({ video: url(it.video), image: url(it.image), seconds: Math.min(Math.max(Number(it.seconds) || 8, 2), 60) }))
      .filter((it) => it.video || it.image);
  },
};
