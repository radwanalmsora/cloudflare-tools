/* Shared client helpers for all Cloudflare Tools webviews. */
const vscode = acquireVsCodeApi();
let _id = 0; const _pending = {};
function rpc(cmd, args) {
  return new Promise((res, rej) => { const id = ++_id; _pending[id] = { res, rej }; vscode.postMessage({ id, cmd, args }); });
}
window.addEventListener('message', e => {
  const m = e.data; const p = m && _pending[m.id];
  if (!p) return; delete _pending[m.id];
  m.ok ? p.res(m.result) : p.rej(new Error(m.error));
});
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function toast(msg, err) {
  const d = document.createElement('div'); if (err) d.className = 'err'; d.textContent = msg;
  $('#toast').appendChild(d); setTimeout(() => d.remove(), err ? 9000 : 3500);
}
async function guard(fn) { try { return await fn(); } catch (e) { toast(e.message || String(e), true); } }
const A = {}; // action registry: <button data-act="name">
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && A[el.dataset.act]) { e.preventDefault(); guard(() => A[el.dataset.act](el, e)); }
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-chg]');
  if (el && A[el.dataset.chg]) guard(() => A[el.dataset.chg](el, e));
});
function fmtDate(s) { if (!s) return '—'; const d = new Date(s); return isNaN(d) ? s : d.toLocaleString(); }
function fmtBytes(n) { if (n == null) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + ' ' + u[i]; }
function statusTag(s) { const ok = ['active', 'on', 'success', 'ready'].includes(s); const bad = ['failure', 'failed', 'deactivated', 'error'].includes(s); return `<span class="tag ${ok ? 'ok' : bad ? 'bad' : 'warn'}">${esc(s)}</span>`; }

function fieldHtml(f, v) {
  const id = 'f_' + f.name; const val = v ?? f.value ?? '';
  let input;
  if (f.type === 'select') input = `<select name="${f.name}" id="${id}">${f.options.map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${esc(ol)}</option>`; }).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea name="${f.name}" id="${id}" placeholder="${esc(f.placeholder || '')}">${esc(val)}</textarea>`;
  else if (f.type === 'checkbox') return `<label><input type="checkbox" name="${f.name}" ${val ? 'checked' : ''}> ${esc(f.label)}</label>${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}`;
  else input = `<input type="${f.type === 'number' ? 'number' : 'text'}" name="${f.name}" id="${id}" value="${esc(val)}" placeholder="${esc(f.placeholder || '')}">`;
  return `<label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}`;
}
/** Modal form → Promise<object|null> */
function form(title, fields, init = {}, submit = 'Save') {
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'overlay';
    ov.innerHTML = `<div class="modal" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3><div class="fields">${fields.map(f => fieldHtml(f, init[f.name])).join('')}</div><div class="row end"><button class="secondary" data-m="cancel">Cancel</button><button data-m="ok">${esc(submit)}</button></div></div>`;
    document.body.appendChild(ov);
    const first = ov.querySelector('input,select,textarea'); if (first) first.focus();
    const close = v => { ov.remove(); resolve(v); };
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); });
    ov.addEventListener('click', e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      if (b.dataset.m === 'cancel') return close(null);
      const out = {};
      for (const f of fields) {
        const el = ov.querySelector(`[name="${f.name}"]`);
        out[f.name] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? (el.value === '' ? undefined : Number(el.value)) : el.value;
      }
      for (const f of fields) if (f.required && (out[f.name] === '' || out[f.name] === undefined)) { toast(f.label + ' is required', true); return; }
      close(out);
    });
  });
}
/** Generic zone-settings table. defs: [{id,label,help,type:'select'|'number',options}], data: {id:value} */
function settingsTable(el, defs, data, setCmd, zoneId) {
  el.innerHTML = `<table><tr><th>Setting</th><th>Value</th></tr>${defs.map(d => {
    const v = data[d.id];
    const control = v === undefined ? '<span class="dim">not available for this plan/zone</span>'
      : d.type === 'number' ? `<input type="number" value="${esc(v)}" data-chg="setting" data-id="${d.id}" style="width:110px">`
      : `<select data-chg="setting" data-id="${d.id}">${d.options.map(o => `<option ${String(o) === String(v) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    return `<tr><td><b>${esc(d.label)}</b><div class="dim">${esc(d.help || '')}</div></td><td>${control}</td></tr>`;
  }).join('')}</table>`;
  A.setting = async (c) => {
    const id = c.dataset.id; const value = c.type === 'number' ? Number(c.value) : c.value;
    await rpc(setCmd, { id, value }); toast(`${id} → ${value}`);
  };
}
function findingsHtml(list) {
  const label = { issue: 'Confirmed issue', recommendation: 'Recommendation', ok: 'OK' };
  return list.map(f => `<div class="find"><span class="k ${f.level}">${label[f.level]}</span>${esc(f.text)}</div>`).join('') || '<div class="dim">Nothing to report.</div>';
}
