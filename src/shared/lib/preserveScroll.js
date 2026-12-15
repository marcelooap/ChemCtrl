import { useLayoutEffect } from "react";

const OVERFLOW_SCROLL = /(auto|scroll|overlay)/;

let installed = false;
let locked = false;
/** @type {{ el: Element, top: number, left: number }[]} */
let anchor = [];
/** @type {number} */
let scrollRaf = 0;
/** @type {Element | Document | null} */
let pendingScrollTarget = null;

function isScrollable(el) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) {
    return false;
  }
  const style = getComputedStyle(el);
  return (
    OVERFLOW_SCROLL.test(style.overflowY) ||
    OVERFLOW_SCROLL.test(style.overflowX) ||
    OVERFLOW_SCROLL.test(style.overflow)
  );
}

function resolveScrollElement(target) {
  if (!target) return null;
  if (target === document || target === document.documentElement) {
    return document.scrollingElement || document.documentElement;
  }
  if (target instanceof Element) return target;
  return null;
}

function upsertAnchorEntry(el, top, left) {
  if (!el) return;
  const idx = anchor.findIndex((item) => item.el === el);
  if (top === 0 && left === 0) {
    if (idx >= 0) anchor.splice(idx, 1);
    return;
  }
  const next = { el, top, left };
  if (idx >= 0) anchor[idx] = next;
  else anchor.push(next);
}

/**
 * Atualiza só o container que rolou (barato).
 * Evita querySelectorAll("body *") + getComputedStyle em cada wheel.
 */
function rememberScrolledElement(target) {
  if (locked) return;
  const el = resolveScrollElement(target);
  if (!el) return;
  upsertAnchorEntry(el, el.scrollTop || 0, el.scrollLeft || 0);
}

function onScrollCapture(event) {
  if (locked) return;
  pendingScrollTarget = event.target;
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const target = pendingScrollTarget;
    pendingScrollTarget = null;
    rememberScrolledElement(target);
  });
}

export function captureScrollPositions() {
  const entries = [];
  const root = document.scrollingElement;
  if (root && (root.scrollTop > 0 || root.scrollLeft > 0)) {
    entries.push({ el: root, top: root.scrollTop, left: root.scrollLeft });
  }
  for (const el of document.querySelectorAll("body *")) {
    if (!isScrollable(el)) continue;
    if (el.scrollTop === 0 && el.scrollLeft === 0) continue;
    entries.push({ el, top: el.scrollTop, left: el.scrollLeft });
  }
  return entries;
}

export function restoreScrollPositions(entries) {
  if (!entries?.length) return;
  for (const { el, top, left } of entries) {
    if (!el.isConnected) continue;
    if (el.scrollTop !== top) el.scrollTop = top;
    if (el.scrollLeft !== left) el.scrollLeft = left;
  }
}

export function scheduleScrollRestore(entries) {
  if (!entries?.length) return;
  const apply = () => restoreScrollPositions(entries);
  apply();
  requestAnimationFrame(apply);
  window.setTimeout(apply, 0);
  window.setTimeout(apply, 80);
  window.setTimeout(apply, 220);
}

function rememberAnchor() {
  if (locked) return;
  anchor = captureScrollPositions();
}

/** Mantém a âncora do scroll enquanto um diálogo está aberto. */
export function installScrollAnchor() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("pointerdown", rememberAnchor, true);
  document.addEventListener("keydown", rememberAnchor, true);
  // Scroll: atualização incremental (não reescanear o DOM inteiro a cada wheel).
  document.addEventListener("scroll", onScrollCapture, { capture: true, passive: true });
}

export function peekScrollAnchor() {
  return anchor.map((item) => ({ ...item }));
}

export function lockScrollAnchor() {
  if (!locked) {
    if (anchor.length === 0) anchor = captureScrollPositions();
    locked = true;
  }
}

export function restoreScrollAnchor() {
  const snap = anchor;
  const apply = () => restoreScrollPositions(snap);
  apply();
  requestAnimationFrame(apply);
  window.setTimeout(apply, 0);
  window.setTimeout(apply, 80);
  window.setTimeout(apply, 220);
  window.setTimeout(() => {
    locked = false;
    anchor = captureScrollPositions();
  }, 260);
}

/** Trava o scroll ao abrir um diálogo e devolve a posição ao fechar. */
export function usePreserveScrollWhileMounted() {
  useLayoutEffect(() => {
    lockScrollAnchor();
    return () => restoreScrollAnchor();
  }, []);
}
