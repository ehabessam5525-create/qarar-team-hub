'use strict';
/* QARAR team hub. Shared data lives in the page database (one document per item). */

const CFG = window.QARAR_CONFIG;
const PEOPLE = CFG.people;
const TEAM = PEOPLE.filter(p => p.id !== 'supervisor');
const P_STATES = [['decide', 'Under decision'], ['doing', 'In progress'], ['done', 'Done'], ['archive', 'Archive']];
const T_STATES = [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']];
const N_TYPES = ['Note', 'Idea', 'Question', 'Meeting', 'Problem'];
const TABS = [['main', 'Main'], ['tasks', 'Tasks'], ['decisions', 'Decisions'], ['problems', 'Problems'],
  ['notes', 'Notes'], ['pdfs', 'PDFs'], ['team', 'Team'], ['chat', 'Chat']];

const $ = id => document.getElementById(id);
const S = { progress: [], tasks: [], decisions: [], notes: [], pdfs: [], members: [], comments: [], chat: [], presence: [], reads: [] };
let db = null, backend = null, authUser = null, myUid = null, myWho = null, membersLoaded = false;
let tab = 'main', room = 'group', noteFilter = 'All', pendingPhoto = undefined, deferredInstall = null;
const BEAT_MS = 60000, ONLINE_MS = 130000;

const personOf = id => PEOPLE.find(p => p.id === id);
const short = id => { const n = nameOf(id); return n.startsWith('Eng.') ? n : n.split(' ')[0]; };
const nameOf = id => (personOf(id) || { name: 'Someone' }).name;
const me = () => S.members.find(m => m.id === myUid) || (myWho ? { id: myUid, who: myWho } : null);
const isSup = () => myWho === 'supervisor';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = ts => ts ? new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
const fmtT = ts => ts ? new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in (props || {})) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
}
const clear = el => { while (el.firstChild) el.removeChild(el.firstChild); };
const safeUrl = u => /^https:\/\//i.test(u) || (u || '').startsWith('/_blob/');

function banner(msg) { const b = $('banner'); b.hidden = !msg; b.textContent = msg || ''; }

/* ---------- data ---------- */
function put(col, obj) {
  if (!db) { banner('Live data is not available.'); return Promise.resolve(); }
  const id = obj.id || uid(); const rest = Object.assign({}, obj); delete rest.id;
  if (!rest.ts) rest.ts = Date.now();
  return db.doc(col + '/' + id).set(rest).catch(e => banner('Could not save: ' + (e && e.message || 'no permission.')));
}
function upd(col, id, patch) {
  if (!db) return Promise.resolve();
  return db.doc(col + '/' + id).update(patch).catch(e => banner('Could not save: ' + (e && e.message || 'no permission.')));
}
function del(col, id, what) {
  return ask('Delete ' + (what || 'this item') + '? This cannot be undone.').then(ok => ok && db && db.doc(col + '/' + id).delete().catch(e => banner('Could not delete: ' + (e && e.message || 'no permission.'))));
}
function ask(msg) {
  return new Promise(res => {
    const d = $('dConfirm'); $('confirmMsg').textContent = msg;
    d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true });
    d.returnValue = 'no'; d.showModal();
  });
}
function needMe() {
  if (me()) return true;
  banner('Sign in first.'); return false;
}

/* ---------- shared item pieces ---------- */
function statusBar(col, item, states) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': 'Status' }, states.map(([k, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(item.status === k), onclick: () => item.status !== k && upd(col, item.id, { status: k }) }, label)));
}
function commentsOf(id) { return S.comments.filter(c => c.target === id).sort((a, b) => a.ts - b.ts); }
function commentBlock(item) {
  return commentsOf(item.id).map(c => h('div', { class: 'bubble' },
    h('b', null, 'Supervisor · ' + fmt(c.ts)), h('span', null, c.text),
    isSup() ? h('div', null, h('button', { class: 'link danger', type: 'button', onclick: () => del('comments', c.id, 'this comment') }, 'Delete comment')) : null));
}
function actions(col, item, what, title) {
  return h('div', { class: 'acts' },
    isSup() ? h('button', { class: 'link', type: 'button', onclick: () => openComment(item.id, title || item.title) }, 'Comment') : null,
    h('button', { class: 'link danger', type: 'button', onclick: () => del(col, item.id, what) }, 'Delete'));
}
function meta(item) { return h('div', { class: 'meta' }, nameOf(item.by) + ' · ' + fmt(item.ts)); }

/* ---------- main: progress board ---------- */
function progressCard(it) {
  return h('div', { class: 'item' }, h('h5', null, it.title), it.desc ? h('p', null, it.desc) : null, meta(it),
    statusBar('progress', it, P_STATES), commentBlock(it), actions('progress', it, 'this item'));
}
function renderBoard() {
  const b = $('pBoard'); clear(b);
  P_STATES.forEach(([k, label]) => {
    const items = S.progress.filter(p => p.status === k).sort((a, c) => c.ts - a.ts);
    b.append(h('div', { class: 'col', 'data-s': k }, h('h4', null, label, h('span', null, String(items.length))),
      items.length ? items.map(progressCard) : h('p', { class: 'empty' }, 'Nothing here yet.')));
  });
}

/* ---------- main: summary ---------- */
function sumCard(title, big, lines, go) {
  return h('div', { class: 'card sum' }, h('h4', null, title), big != null ? h('div', { class: 'big' }, String(big)) : null,
    lines && lines.length ? h('ul', null, lines.map(l => h('li', null, l))) : null,
    h('button', { class: 'btn small go', type: 'button', onclick: () => setTab(go) }, 'Open ' + title));
}
function renderSummary() {
  const s = $('summary'); clear(s);
  const open = S.tasks.filter(t => t.status !== 'done');
  const probs = S.notes.filter(n => n.type === 'Problem');
  const openProbs = probs.filter(n => !n.solved);
  const latestD = [...S.decisions].sort((a, b) => b.ts - a.ts).slice(0, 3).map(d => d.title);
  const latestC = [...S.comments].sort((a, b) => b.ts - a.ts).slice(0, 3).map(c => c.targetTitle + ': ' + c.text);
  s.append(
    sumCard('Tasks', open.length, [S.tasks.filter(t => t.status === 'doing').length + ' doing', S.tasks.filter(t => t.status === 'done').length + ' done'], 'tasks'),
    sumCard('Decisions', S.decisions.length, latestD, 'decisions'),
    sumCard('Problems', openProbs.length, openProbs.slice(0, 2).map(p => p.title), 'problems'),
    sumCard('Notes', S.notes.length, [], 'notes'),
    sumCard('PDFs', S.pdfs.length, [...S.pdfs].sort((a, b) => b.ts - a.ts).slice(0, 2).map(p => p.title), 'pdfs'),
    h('div', { class: 'card sum' }, h('h4', null, 'Supervisor feedback'), latestC.length ? h('ul', null, latestC.map(l => h('li', null, l))) : h('p', { class: 'empty' }, 'No comments yet.'))
  );
}

/* ---------- tasks ---------- */
function renderTasks() {
  const f = $('tFilter').value || 'all';
  const b = $('tBoard'); clear(b);
  T_STATES.forEach(([k, label]) => {
    const items = S.tasks.filter(t => t.status === k && (f === 'all' || t.who === f)).sort((a, c) => (a.due || '9').localeCompare(c.due || '9'));
    b.append(h('div', { class: 'col', 'data-s': k }, h('h4', null, label, h('span', null, String(items.length))),
      items.length ? items.map(t => h('div', { class: 'item' }, h('h5', null, t.title),
        h('div', { class: 'meta' }, 'For ' + nameOf(t.who) + (t.due ? ' · due ' + t.due : '')), meta(t),
        statusBar('tasks', t, T_STATES), commentBlock(t), actions('tasks', t, 'this task'))) : h('p', { class: 'empty' }, 'Nothing here yet.')));
  });
}

/* ---------- decisions ---------- */
function renderDecisions() {
  const l = $('dList'); clear(l);
  const items = [...S.decisions].sort((a, b) => b.ts - a.ts);
  if (!items.length) l.append(h('p', { class: 'empty' }, 'No decisions yet.'));
  items.forEach(d => l.append(h('div', { class: 'item' }, h('h5', null, d.title), d.why ? h('p', null, 'Why: ' + d.why) : null, meta(d), commentBlock(d), actions('decisions', d, 'this decision'))));
}

/* ---------- problems + notes ---------- */
function problemCard(n) {
  return h('div', { class: 'item' }, h('div', { class: 'acts' }, h('span', { class: 'tag ' + (n.severity || 'Medium') }, n.severity || 'Medium'), n.solved ? h('span', { class: 'tag solved' }, 'Solved') : null),
    h('h5', null, n.title), n.text ? h('p', null, n.text) : null, meta(n), commentBlock(n),
    h('div', { class: 'acts' }, h('button', { class: 'btn small', type: 'button', onclick: () => upd('notes', n.id, { solved: !n.solved }) }, n.solved ? 'Reopen' : 'Mark solved'),
      isSup() ? h('button', { class: 'link', type: 'button', onclick: () => openComment(n.id, n.title) }, 'Comment') : null,
      h('button', { class: 'link danger', type: 'button', onclick: () => del('notes', n.id, 'this problem') }, 'Delete')));
}
function renderProblems() {
  const l = $('prList'); clear(l);
  const items = S.notes.filter(n => n.type === 'Problem').sort((a, b) => (Number(!!a.solved) - Number(!!b.solved)) || b.ts - a.ts);
  if (!items.length) l.append(h('p', { class: 'empty' }, 'No problems. Good.'));
  items.forEach(n => l.append(problemCard(n)));
}
function renderNotes() {
  const f = $('nFilters'); clear(f);
  ['All', ...N_TYPES].forEach(t => f.append(h('button', { type: 'button', 'aria-pressed': String(noteFilter === t), onclick: () => { noteFilter = t; renderNotes(); } }, t)));
  const q = $('nSearch').value.toLowerCase();
  const l = $('nList'); clear(l);
  const items = S.notes.filter(n => (noteFilter === 'All' || n.type === noteFilter) && ((n.title || '') + ' ' + (n.text || '')).toLowerCase().includes(q)).sort((a, b) => b.ts - a.ts);
  if (!items.length) l.append(h('p', { class: 'empty' }, 'No notes here yet.'));
  items.forEach(n => l.append(h('div', { class: 'item' }, h('div', { class: 'acts' }, h('span', { class: 'tag ' + n.type }, n.type)), h('h5', null, n.title),
    n.text ? h('p', null, n.text) : null, meta(n), commentBlock(n), actions('notes', n, 'this note'))));
}

/* ---------- pdfs ---------- */
function renderPdfs() {
  const l = $('pdfList'); clear(l);
  const items = [...S.pdfs].sort((a, b) => b.ts - a.ts);
  if (!items.length) l.append(h('p', { class: 'empty' }, 'No PDFs yet.'));
  items.forEach(p => {
    const url = p.url;
    l.append(h('div', { class: 'item' }, h('div', { class: 'acts' }, h('span', { class: 'tag' }, 'Link')), h('h5', null, p.title), meta(p),
      safeUrl(url) ? h('a', { class: 'btn small', href: url, target: '_blank', rel: 'noopener noreferrer', style: 'align-self:flex-start;text-decoration:none' }, 'Open') : null,
      commentBlock(p), h('div', { class: 'acts' }, isSup() ? h('button', { class: 'link', type: 'button', onclick: () => openComment(p.id, p.title) }, 'Comment') : null,
        h('button', { class: 'link danger', type: 'button', onclick: async () => { const ok = await ask('Delete "' + p.title + '"?'); if (!ok) return; db.doc('pdfs/' + p.id).delete(); } }, 'Delete'))));
  });
}

/* ---------- presence, photos, read receipts ---------- */
function presenceOf(who) {
  const p = S.presence.filter(x => x.who === who).sort((a, b) => b.ts - a.ts)[0];
  if (!p) return { state: 'offline' };
  if (Date.now() - p.ts < ONLINE_MS) return { state: p.hidden ? 'away' : 'online', ts: p.ts };
  return { state: 'offline', ts: p.ts };
}
function ago(ts) {
  if (!ts) return 'not seen yet';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const hr = Math.round(m / 60); if (hr < 24) return hr + ' h ago';
  return fmt(ts);
}
function dot(who) {
  const p = presenceOf(who);
  return h('span', { class: 'dot ' + p.state, title: p.state === 'online' ? 'Online now' : p.state === 'away' ? 'Away' : 'Last seen ' + ago(p.ts), role: 'img', 'aria-label': p.state });
}
function avatar(p, m, size) {
  const st = 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * .42) + 'px;';
  if (m && m.photo) return h('img', { class: 'avatar', src: m.photo, alt: p.name, style: st });
  return h('div', { class: 'avatar', style: st + 'background:' + p.color }, p.name[0]);
}
function beat() {
  if (!myUid || !db) return;
  put('presence', { id: myUid, who: myWho, hidden: document.hidden, ts: Date.now() });
}
const safeKey = k => 'r_' + String(k).replace(/\W/g, '_');
function readTs(readerUid, key) { const r = S.reads.find(x => x.id === readerUid); return (r && r.r && r.r[safeKey(key)]) || 0; }
function markRead(key, ts) {
  if (!myUid || !db || !ts || readTs(myUid, key) >= ts) return;
  const cur = S.reads.find(x => x.id === myUid);
  const r = Object.assign({}, (cur && cur.r) || {}); r[safeKey(key)] = ts;
  if (cur) cur.r = r; else S.reads.push({ id: myUid, who: myWho, r });
  put('reads', { id: myUid, who: myWho, r, ts: Date.now() });
}
function unreadIn(key) {
  const last = readTs(myUid, key);
  return S.chat.filter(x => x.room === key && x.from !== myWho && x.ts > last).length;
}
function totalUnread() {
  if (!myWho) return 0;
  return unreadIn('group') + PEOPLE.filter(p => p.id !== myWho).reduce((n, p) => n + unreadIn(roomKey(p.id)), 0);
}
function resizePhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = 192, c = document.createElement('canvas'); c.width = c.height = s;
      const k = Math.max(s / img.width, s / img.height), w = img.width * k, hh = img.height * k;
      c.getContext('2d').drawImage(img, (s - w) / 2, (s - hh) / 2, w, hh);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => rej(new Error('Not an image')); img.src = url;
  });
}

/* ---------- team ---------- */
function renderTeam() {
  const g = $('teamGrid'); clear(g);
  PEOPLE.forEach(p => {
    const m = S.members.find(x => x.who === p.id);
    const mine = m && m.id === myUid;
    const card = h('div', { class: 'card person' + (m ? '' : ' off') },
      h('div', { class: 'who' }, avatar(p, m, 52),
        h('div', null, h('h4', null, p.name, ' ', dot(p.id)), h('div', { class: 'meta' }, p.role + (m && m.status ? ' · ' + m.status : '')),
          h('div', { class: 'meta' }, presenceOf(p.id).state === 'online' ? 'Online now' : presenceOf(p.id).state === 'away' ? 'Away' : 'Last seen ' + ago(presenceOf(p.id).ts)))),
      m ? [m.bio ? h('p', null, m.bio) : h('p', { class: 'empty' }, 'No bio yet.'),
        (m.skills || '').trim() ? h('div', { class: 'skills' }, m.skills.split(',').map(s => s.trim()).filter(Boolean).map(s => h('span', { class: 'tag' }, s))) : null,
        m.focus ? h('div', { class: 'meta' }, 'Working on: ' + m.focus) : null] : h('p', { class: 'empty' }, 'Has not joined yet.'),
      h('div', { class: 'acts' },
        mine ? h('button', { class: 'btn small', type: 'button', onclick: openProfile }, 'Edit my profile') : null,
        (m && !mine) ? h('button', { class: 'btn small', type: 'button', onclick: () => { room = p.id; setTab('chat'); } }, 'Message') : null,
        p.id === 'supervisor' ? h('span', { class: 'tag solved' }, 'Can comment on everything') : null));
    g.append(card);
  });
}

/* ---------- chat ---------- */
function roomKey(other) { return other === 'group' ? 'group' : [me().who, other].sort().join('|'); }
function renderChat() {
  const rooms = $('rooms'); clear(rooms);
  const m = me();
  const badge = n => n ? h('b', { class: 'ub' }, String(n)) : null;
  rooms.append(h('button', { type: 'button', 'aria-pressed': String(room === 'group'), onclick: () => { room = 'group'; renderChat(); } }, 'Team chat', m ? badge(unreadIn('group')) : null));
  if (m) PEOPLE.filter(p => p.id !== m.who).forEach(p => rooms.append(h('button', { type: 'button', 'aria-pressed': String(room === p.id), onclick: () => { room = p.id; renderChat(); } },
    dot(p.id), ' ', short(p.id), badge(unreadIn(roomKey(p.id))))));
  $('roomTitle').textContent = room === 'group' ? 'Team chat' : 'Private chat with ' + nameOf(room);
  const box = $('msgs'); const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  clear(box);
  if (!m) { box.append(h('p', { class: 'empty' }, 'Sign in to chat.')); return; }
  const key = roomKey(room);
  const msgs = S.chat.filter(x => x.room === key).sort((a, b) => a.ts - b.ts);
  if (!msgs.length) box.append(h('p', { class: 'empty' }, 'No messages yet. Say hi.'));
  const lastMine = [...msgs].reverse().find(x => x.from === m.who);
  msgs.forEach(x => {
    let seen = null;
    if (x === lastMine) {
      const readers = S.reads.filter(r => r.who !== m.who && (r.r || {})[safeKey(key)] >= x.ts).map(r => short(r.who));
      seen = h('div', { class: 'meta seen' }, readers.length ? 'Seen by ' + [...new Set(readers)].join(', ') : 'Sent');
    }
    box.append(h('div', { class: 'msg' + (x.from === m.who ? ' mine' : '') },
      h('div', { class: 'meta' }, h('span', null, nameOf(x.from)), h('span', null, fmt(x.ts) + ' ' + fmtT(x.ts))),
      h('p', null, x.text), seen,
      x.from === m.who ? h('button', { class: 'link danger', type: 'button', onclick: () => del('chat', x.id, 'this message') }, 'Delete') : null));
  });
  if (stick) box.scrollTop = box.scrollHeight;
  if (tab === 'chat' && !document.hidden && msgs.length) markRead(key, msgs[msgs.length - 1].ts);
}

/* ---------- header, tabs ---------- */
function renderNav() {
  const nav = $('nav'); clear(nav);
  const counts = { tasks: S.tasks.filter(t => t.status !== 'done').length, problems: S.notes.filter(n => n.type === 'Problem' && !n.solved).length, notes: S.notes.length, pdfs: S.pdfs.length, decisions: S.decisions.length, chat: totalUnread() };
  TABS.forEach(([k, label]) => nav.append(h('button', { type: 'button', 'aria-current': String(tab === k), onclick: () => setTab(k) }, label, counts[k] ? h('b', null, String(counts[k])) : null)));
}
function renderWho() {
  const b = $('whoBtn'); clear(b);
  if (!myWho) { b.hidden = true; $('online').textContent = ''; return; }
  b.hidden = false;
  b.append(avatar(personOf(myWho), me(), 26), ' ', short(myWho) + (isSup() ? ' (Supervisor)' : ''));
  b.onclick = openProfile;
  const on = PEOPLE.filter(p => presenceOf(p.id).state === 'online').map(p => short(p.id));
  $('online').textContent = on.length ? 'Online now: ' + on.join(', ') : '';
}
function setTab(k) {
  tab = k; TABS.forEach(([t]) => { $('tab-' + t).hidden = t !== k; });
  try { history.replaceState(null, '', '#' + k); } catch (e) {}
  renderNav(); if (k === 'chat') renderChat(); window.scrollTo(0, 0);
}
function renderAll() {
  renderWho(); renderNav(); renderBoard(); renderSummary(); renderTasks(); renderDecisions(); renderProblems(); renderNotes(); renderPdfs(); renderTeam(); renderChat();
}

/* ---------- dialogs ---------- */
let commentTarget = null;
function openComment(id, title) { commentTarget = { id, title }; $('commentOn').textContent = 'On: ' + title; $('commentText').value = ''; $('dComment').showModal(); }
function refreshPhotoPreview() {
  const m = me(); const box = $('pfPreview'); clear(box);
  const photo = pendingPhoto === undefined ? (m && m.photo) : pendingPhoto;
  box.append(photo ? h('img', { class: 'avatar', src: photo, alt: 'Profile photo', style: 'width:64px;height:64px' }) : avatar(personOf(myWho), null, 64));
}
function openProfile() {
  const m = me(); if (!m) return;
  $('pfBio').value = m.bio || ''; $('pfSkills').value = m.skills || ''; $('pfFocus').value = m.focus || ''; $('pfStatus').value = m.status || 'Available';
  pendingPhoto = undefined; refreshPhotoPreview(); $('dProfile').showModal();
}

/* ---------- wiring ---------- */
function wire() {
  $('commentCancel').onclick = () => $('dComment').close();
  $('commentForm').onsubmit = e => { e.preventDefault(); const t = $('commentText').value.trim(); if (!t || !commentTarget) return;
    put('comments', { target: commentTarget.id, targetTitle: commentTarget.title, text: t }); $('dComment').close(); };
  $('profileCancel').onclick = () => $('dProfile').close();
  $('pfPhoto').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { pendingPhoto = await resizePhoto(f); refreshPhotoPreview(); } catch (err) { banner('Choose an image file.'); } };
  $('pfRemove').onclick = () => { pendingPhoto = null; refreshPhotoPreview(); };
  $('profileForm').onsubmit = e => { e.preventDefault(); const extra = pendingPhoto === undefined ? {} : { photo: pendingPhoto }; upd('members', myUid, Object.assign({ bio: $('pfBio').value.trim(), skills: $('pfSkills').value.trim(), focus: $('pfFocus').value.trim(), status: $('pfStatus').value }, extra)); $('dProfile').close(); };

  $('pForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; put('progress', { title: $('pTitle').value.trim(), desc: $('pDesc').value.trim(), status: 'decide', by: me().who }); e.target.reset(); };
  $('tForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; put('tasks', { title: $('tTitle').value.trim(), who: $('tWho').value, due: $('tDue').value, status: 'todo', by: me().who }); e.target.reset(); };
  $('tFilter').onchange = renderTasks;
  $('dForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; put('decisions', { title: $('dTitle').value.trim(), why: $('dWhy').value.trim(), by: me().who }); e.target.reset(); };
  $('prForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; put('notes', { title: $('prTitle').value.trim(), text: $('prText').value.trim(), type: 'Problem', severity: $('prSev').value, solved: false, by: me().who }); e.target.reset(); $('prSev').value = 'Medium'; };
  $('nForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; const type = $('nType').value; put('notes', { title: $('nTitle').value.trim(), text: $('nText').value.trim(), type, severity: type === 'Problem' ? 'Medium' : null, solved: false, by: me().who });
    e.target.reset(); if (type === 'Problem') banner('Saved. It now also shows on the Problems page.'); };
  $('nSearch').oninput = renderNotes;
  $('pdfForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; const url = $('pdfUrl').value.trim(); if (!/^https:\/\//i.test(url)) { $('pdfMsg').textContent = 'The link must start with https://'; return; }
    put('pdfs', { title: $('pdfTitle').value.trim(), url, by: me().who }); e.target.reset(); $('pdfMsg').textContent = ''; };
  $('chatForm').onsubmit = e => { e.preventDefault(); if (!needMe()) return; const t = $('chatText').value.trim(); if (!t) return;
    put('chat', { room: roomKey(room), from: me().who, text: t }); $('chatText').value = ''; };
  $('chatText').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chatForm').requestSubmit(); } };

  $('tWho').append(...TEAM.map(p => h('option', { value: p.id }, p.name)));
  $('tFilter').append(h('option', { value: 'all' }, 'Everyone'), ...TEAM.map(p => h('option', { value: p.id }, p.name)));
  $('nType').append(...N_TYPES.map(t => h('option', null, t)));
}

/* ---------- start ---------- */
function sub(key, path) {
  db.collection(path).onSnapshot(snap => {
    S[key] = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    if (key === 'members' && myUid && !S.members.some(m => m.id === myUid)) {
      put('members', { id: myUid, who: myWho, status: 'Available', bio: '', skills: '', focus: '' });
    }
    renderAll();
  }, () => banner('Could not load live data. Check the Firebase rules and your sign-in.'));
}
function authMsg(e) {
  const c = (e && e.code) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return 'Wrong email or password.';
  if (/too-many-requests/.test(c)) return 'Too many tries. Wait a few minutes and try again.';
  if (/network/.test(c)) return 'No connection. Check the internet.';
  return 'Sign-in failed: ' + (e && e.message || e);
}
function personByEmail(email) { return PEOPLE.find(p => (p.email || '').toLowerCase() === (email || '').toLowerCase()); }
function showGate(msg) { $('gate').hidden = false; $('gateMsg').textContent = msg || ''; }

async function onAuth(u) {
  authUser = u;
  if (!u) { myUid = null; myWho = null; showGate(''); return; }
  const p = u.who ? personOf(u.who) : personByEmail(u.email);
  if (!p) { myUid = null; myWho = null; showGate('This account (' + u.email + ') is not on the team list. Sign out and use your team email.'); $('signOut').hidden = false; return; }
  myUid = u.uid; myWho = p.id; $('gate').hidden = true;
  if (!db) db = backend.db;
  if (!window.__subbed) {
    window.__subbed = true;
    ['progress', 'tasks', 'decisions', 'notes', 'pdfs', 'members', 'comments', 'chat', 'presence', 'reads'].forEach(k => sub(k, k));
    beat(); setInterval(beat, BEAT_MS); setInterval(() => { renderWho(); renderTeam(); renderChat(); }, 20000);
    document.addEventListener('visibilitychange', () => { beat(); if (!document.hidden) renderChat(); });
  }
  renderAll();
}

async function start() {
  wire();
  const t = (location.hash || '#main').slice(1); tab = TABS.some(x => x[0] === t) ? t : 'main';
  setTab(tab); renderAll();
  window.addEventListener('hashchange', () => { const x = (location.hash || '#main').slice(1); if (TABS.some(v => v[0] === x) && x !== tab) setTab(x); });
  try { backend = await window.makeBackend(CFG); } catch (e) { showGate('Could not start: ' + (e && e.message || e)); return; }
  if (backend.mode === 'demo') banner('Demo mode: nothing is shared. Add your Firebase settings in config.js to go live.');
  $('loginForm').onsubmit = e => { e.preventDefault(); showGate('Signing in...');
    backend.signInEmail($('loginEmail').value.trim(), $('loginPass').value).catch(err => { $('loginPass').value = ''; showGate(authMsg(err)); }); };
  $('forgot').onclick = () => { const em = $('loginEmail').value.trim(); if (!em) { showGate('Type your email first, then press Forgot password.'); return; }
    backend.resetPassword(em).then(() => showGate('If this email is on the team, a reset link was sent.')).catch(err => showGate(authMsg(err))); };
  $('signOut').onclick = () => backend.signOut();
  $('signOut2').onclick = () => backend.signOut();
  $('demoPick').hidden = backend.mode !== 'demo';
  if (backend.mode === 'demo') {
    $('demoWho').append(...PEOPLE.map(p => h('option', { value: p.id }, p.name)));
    $('demoGo').onclick = () => backend.signInAs($('demoWho').value);
    $('loginForm').hidden = true;
  }
  backend.onAuth(onAuth);
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; $('installBtn').hidden = false; });
$('installBtn').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) {} deferredInstall = null; $('installBtn').hidden = true; };
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
