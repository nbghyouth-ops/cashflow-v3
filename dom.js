// src/assets/ui/dom.js
// Builder DOM aman (hanya textContent, hanya textContent & DOM API aman, tanpa inline style).

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') {
      node.className = String(v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        node.dataset[dk] = String(dv);
      }
    } else if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const append = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) {
      c.forEach(append);
    } else if (typeof c === 'string' || typeof c === 'number' || typeof c === 'bigint') {
      node.appendChild(document.createTextNode(String(c)));
    } else {
      node.appendChild(c);
    }
  };
  children.forEach(append);
  return node;
}

export function clearEl(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function showToast(message, { isError = false, durationMs = 3500 } = {}) {
  const region = document.getElementById('cfm-toast-region');
  if (!region) return;
  const item = h('div', {
    className: isError ? 'cfm-toast is-error' : 'cfm-toast',
    role: 'status',
  }, message);
  region.appendChild(item);
  setTimeout(() => {
    if (item.parentNode) item.parentNode.removeChild(item);
  }, durationMs);
}
