import { ArrowLeft, Ban, Camera, Check, Clock, Hourglass, KeyRound, List, LogOut, Minus, Plus, Printer, Settings, Ticket, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import logo from './logo.png';

const day = (t) => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS = { waiting: Hourglass, 'in use': Clock, used: Check, expired: Ban, cancelled: Ban };

export default function Admin() {
  const [state, setState] = useState(null);
  const [auth, setAuth] = useState(true);
  const [view, setView] = useState({ name: 'home' });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [prints, setPrints] = useState(1);
  const [showOld, setShowOld] = useState(false);
  const [sure, setSure] = useState(false);

  const load = useCallback(() => api('admin/state').then((s) => { setState(s); setAuth(true); }).catch((e) => { if (e.reason === 'login') setAuth(false); }), []);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  const send = (path, body = {}) => api(`admin/${path}`, body).then((r) => { load(); return r; }).catch((e) => setError(e.reason));

  if (!auth) {
    return (
      <main className="admin">
        <img className="mark" src={logo} alt="Replay" />
        <form onSubmit={(e) => { e.preventDefault(); setError(''); api('admin/login', { pin }).then(() => { setPin(''); load(); }).catch((x) => setError(x.reason)); }}>
          <label htmlFor="pin"><KeyRound size={20} />Staff PIN</label>
          <input id="pin" inputMode="numeric" type="password" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          <button className="a primary">Log in</button>
          {error && <p className="bad">{error}</p>}
          <p className="tip">Stay connected to the booth Wi-Fi, or turn mobile data off.</p>
        </form>
      </main>
    );
  }
  if (!state) return <main className="admin">Loading...</main>;

  const code = state.codes.find((c) => c.id === view.id);
  const list = state.codes.filter((c) => showOld || c.status !== 'expired');
  const back = <button className="a link" onClick={() => setView({ name: 'home' })}><ArrowLeft size={20} />Back</button>;

  return (
    <main className="admin">
      <img className="mark" src={logo} alt="Replay" />
      {state.problem && <div className="banner"><TriangleAlert size={22} />{state.problem}. Open the code below to print again or cancel.</div>}
      {state.problemJobs.map((j) => (
        <div className="row" key={j.id}>
          <button className="a primary" onClick={() => send(`jobs/${j.id}/again`)}><Printer size={20} />Print again</button>
          <button className="a" onClick={() => send(`jobs/${j.id}/cancel`)}><Ban size={20} />Cancel job</button>
        </div>
      ))}

      {view.name === 'home' && (
        <>
          <div className="stats">
            <div><Camera size={22} />Camera<b className={state.camera === 'ok' ? 'good' : 'bad'}>{state.camera === 'ok' ? 'Ready' : 'Not found'}</b></div>
            <div><Printer size={22} />Printer<b className={state.printer === 'ok' ? 'good' : 'bad'}>{state.printer === 'ok' ? 'Ready' : 'Check it'}</b></div>
            <div><Ticket size={22} />Paper left<b className={state.paper <= 5 ? 'bad' : 'good'}>{state.paper}</b></div>
          </div>
          <button className="a primary wide" onClick={() => setView({ name: 'new' })}><Plus size={22} />New code</button>
          {state.unsold.length < 10 && <div className="banner"><TriangleAlert size={22} />{state.unsold.length === 0 ? 'No listed codes left.' : `Only ${state.unsold.length} listed codes left.`} Open Code list to make 100 more.</div>}
          <button className="a wide" onClick={() => { setSure(false); setView({ name: 'list' }); }}><List size={22} />Code list ({state.unsold.length} unused)</button>
          <h3>Codes</h3>
          {list.length === 0 && <p>No codes yet.</p>}
          {list.map((c) => {
            const Icon = STATUS[c.status];
            return (
              <button key={c.id} className="item" onClick={() => setView({ name: 'detail', id: c.id })}>
                <b>{c.code}</b><span><Icon size={18} />{c.status}</span><small>{c.printsUsed}/{c.prints} prints</small>
              </button>
            );
          })}
          <button className="a link" onClick={() => setShowOld(!showOld)}>{showOld ? 'Hide expired' : 'Show expired'}</button>
          <button className="a" onClick={() => setView({ name: 'settings' })}><Settings size={20} />Settings</button>
          <button className="a link" onClick={() => send('logout').then(() => setAuth(false))}><LogOut size={20} />Log out</button>
        </>
      )}

      {view.name === 'list' && (
        <>
          {back}
          <h2>Code list</h2>
          <p>Write one code on each invoice. The codes last one week from when you make them. Keep this list out of sight.</p>
          <p>Prints per code</p>
          <div className="row">
            <button className="a" aria-label="Fewer" onClick={() => setPrints(Math.max(1, prints - 1))}><Minus size={20} /></button>
            <b className="num">{prints}</b>
            <button className="a" aria-label="More" onClick={() => setPrints(Math.min(10, prints + 1))}><Plus size={20} /></button>
          </div>
          <button className="a primary wide" onClick={() => send('batch', { count: 100, prints })}><Plus size={22} />Make 100 codes</button>
          {error && <p className="bad">{error}</p>}
          {state.unsold.length > 0 && (
            <>
              <p>{state.unsold.length} unused. First ones expire {day(state.unsold[0].validUntil)}.</p>
              <button className="a wide" onClick={() => window.print()}><Printer size={20} />Print this list</button>
              <ol className="codesheet">{state.unsold.map((c) => <li key={c.code}><b>{c.code}</b><small>{c.prints} {c.prints === 1 ? 'print' : 'prints'}</small></li>)}</ol>
              <button className="a link" onClick={() => { if (sure) { send('batch/cancel'); setSure(false); } else setSure(true); }}>{sure ? 'Tap again to cancel all unused codes' : 'Cancel all unused codes'}</button>
            </>
          )}
        </>
      )}

      {view.name === 'new' && (
        <>
          {back}
          <h2>New code</h2>
          <p>Valid for one week, or until its prints are used.</p>
          <p>Prints allowed</p>
          <div className="row">
            <button className="a" aria-label="Fewer" onClick={() => setPrints(Math.max(1, prints - 1))}><Minus size={20} /></button>
            <b className="num">{prints}</b>
            <button className="a" aria-label="More" onClick={() => setPrints(Math.min(10, prints + 1))}><Plus size={20} /></button>
          </div>
          <button className="a primary wide" onClick={() => send('codes', { prints }).then((c) => c && setView({ name: 'made', code: c }))}>Create</button>
        </>
      )}

      {view.name === 'made' && (
        <div className="made">
          <p>Read this out to the customer</p>
          <strong>{view.code.code}</strong>
          <p>Use by {day(view.code.validUntil)} · {view.code.prints} {view.code.prints === 1 ? 'print' : 'prints'}</p>
          <button className="a primary wide" onClick={() => setView({ name: 'new' })}>Another one</button>
          {back}
        </div>
      )}

      {view.name === 'detail' && code && (
        <>
          {back}
          <h2 className="num">{code.code}</h2>
          <p>{code.status} · {code.printsUsed} of {code.prints} prints used · until {day(code.validUntil)}</p>
          {code.status !== 'cancelled' && (
            <>
              <button className="a primary wide" onClick={() => send(`codes/${code.id}/add-print`)}><Plus size={20} />Add 1 print</button>
              <button className="a wide" onClick={() => send(`codes/${code.id}/cancel`)}><Ban size={20} />Cancel code</button>
            </>
          )}
        </>
      )}

      {view.name === 'settings' && (
        <>
          {back}
          <h2>Settings</h2>
          <form onSubmit={(e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.target));
            send('settings', { paper: Number(f.paper), footer: f.footer, pin: f.pin || undefined, ownerCode: f.ownerCode || undefined }).then((r) => r && setView({ name: 'home' }));
          }}>
            <label htmlFor="paper">Paper sheets loaded</label><input id="paper" name="paper" type="number" defaultValue={state.paper} />
            <label htmlFor="footer">Text printed under photos</label><input id="footer" name="footer" defaultValue={state.footer} />
            <label htmlFor="newpin">New PIN (leave empty to keep)</label><input id="newpin" name="pin" inputMode="numeric" maxLength={6} />
            <label htmlFor="owner">Owner code, never expires ({state.hasOwnerCode ? 'set' : 'not set'}; leave empty to keep)</label><input id="owner" name="ownerCode" inputMode="numeric" maxLength={6} autoComplete="off" />
            <button className="a primary">Save</button>
            {state.hasOwnerCode && <button type="button" className="a link" onClick={() => send('settings', { ownerCode: '' })}>Remove owner code</button>}
            {error && <p className="bad">{error}</p>}
          </form>
          <h3>Test failures (simulator only)</h3>
          <p>Camera</p>
          <div className="row">{['ok', 'hang', 'down'].map((v) => <button key={v} className={`a ${state.sim.camera === v ? 'primary' : ''}`} onClick={() => send('sim', { camera: v })}>{v}</button>)}</div>
          <p>Printer</p>
          <div className="row">{['ok', 'offline', 'nopaper'].map((v) => <button key={v} className={`a ${state.sim.printer === v ? 'primary' : ''}`} onClick={() => send('sim', { printer: v })}>{v}</button>)}</div>
        </>
      )}
    </main>
  );
}
