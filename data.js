// Storage layer. Live mode uses Firebase (Google sign-in + Firestore). Demo mode keeps data in this browser only.
// Both expose the same small API: db.collection(name).onSnapshot(ok, err), db.doc("col/id").set/update/delete.
window.makeBackend = async function (cfg) {
  if (cfg.firebase) return liveBackend(cfg.firebase);
  return demoBackend(cfg);
};

async function liveBackend(fbCfg) {
  const V = '10.12.2', base = 'https://www.gstatic.com/firebasejs/' + V + '/';
  const [{ initializeApp }, A, F] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  const app = initializeApp(fbCfg), au = A.getAuth(app), fs = F.getFirestore(app);
  const clean = o => JSON.parse(JSON.stringify(o));
  const db = {
    collection: p => ({ onSnapshot: (ok, err) => F.onSnapshot(F.collection(fs, p),
      s => ok({ docs: s.docs.map(d => ({ id: d.id, data: () => d.data() })) }), err) }),
    doc: p => ({
      set: o => F.setDoc(F.doc(fs, p), clean(o)),
      update: o => F.updateDoc(F.doc(fs, p), clean(o)),
      delete: () => F.deleteDoc(F.doc(fs, p))
    })
  };
  return {
    mode: 'live', db,
    signInEmail: (e, p) => A.signInWithEmailAndPassword(au, e, p),
    resetPassword: e => A.sendPasswordResetEmail(au, e),
    signOut: () => A.signOut(au),
    onAuth: cb => A.onAuthStateChanged(au, u => cb(u ? { uid: u.uid, email: u.email } : null))
  };
}

function demoBackend() {
  const KEY = 'qarar-hub-demo', ch = 'BroadcastChannel' in window ? new BroadcastChannel(KEY) : null;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} if (ch) ch.postMessage(1); };
  const subs = {};
  const emit = col => (subs[col] || []).forEach(f => f());
  const snap = col => ({ docs: Object.entries(load()[col] || {}).map(([id, v]) => ({ id, data: () => JSON.parse(JSON.stringify(v)) })) });
  if (ch) ch.onmessage = () => Object.keys(subs).forEach(emit);
  window.addEventListener('storage', e => { if (e.key === KEY) Object.keys(subs).forEach(emit); });
  const split = p => { const i = p.indexOf('/'); return [p.slice(0, i), p.slice(i + 1)]; };
  const mut = (p, fn) => { const [c, id] = split(p); const d = load(); d[c] = d[c] || {}; fn(d[c], id); save(d); emit(c); return Promise.resolve(); };
  const db = {
    collection: c => ({ onSnapshot: ok => { (subs[c] = subs[c] || []).push(() => ok(snap(c))); setTimeout(() => ok(snap(c)), 0); } }),
    doc: p => ({
      set: o => mut(p, (col, id) => { col[id] = JSON.parse(JSON.stringify(o)); }),
      update: o => mut(p, (col, id) => { col[id] = Object.assign({}, col[id] || {}, JSON.parse(JSON.stringify(o))); }),
      delete: () => mut(p, (col, id) => { delete col[id]; })
    })
  };
  let cb = null;
  const cur = () => { try { return sessionStorage.getItem(KEY + '-who'); } catch (e) { return null; } };
  const fire = () => cb && cb(cur() ? { uid: 'demo-' + cur(), email: cur() + '@demo', who: cur() } : null);
  return {
    mode: 'demo', db,
    signInEmail: () => Promise.resolve(), resetPassword: () => Promise.resolve(),
    signInAs: id => { try { sessionStorage.setItem(KEY + '-who', id); } catch (e) {} fire(); },
    signOut: () => { try { sessionStorage.removeItem(KEY + '-who'); } catch (e) {} fire(); },
    onAuth: f => { cb = f; fire(); }
  };
}
