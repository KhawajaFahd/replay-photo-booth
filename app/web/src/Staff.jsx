import { Camera, Delete, LogOut, Power, Printer, RefreshCw, Ticket, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { adjusted, drawTestSheet, toJpeg } from './sheet.js';

export default function Staff({ onClose }) {
  const [pin, setPin] = useState('');
  const [state, setState] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(action, body = {}, withPin = pin) {
    const blob = body instanceof Blob;
    setBusy(true);
    try {
      const res = await fetch(`/api/kiosk/staff/${action}`, {
        method: 'POST', headers: { 'x-booth': '1', 'x-pin': withPin, 'content-type': blob ? 'image/jpeg' : 'application/json' },
        body: blob ? body : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.reason ?? 'Something went wrong');
      return data;
    } catch (e) { setMessage(e.message); return null; } finally { setBusy(false); }
  }
  const apply = async (action, body) => { setMessage(''); const d = await call(action, body); if (d?.codes) setState(d); return d; };

  // Closes itself if left open.
  useEffect(() => { const t = setTimeout(onClose, 120_000); return () => clearTimeout(t); }, [state, pin, message]); // eslint-disable-line

  async function press(d) {
    const next = (pin + d).slice(0, 6);
    setPin(next); setMessage('');
    if (next.length < 6) return;
    const data = await call('state', {}, next);
    if (data) setState(data); else setPin('');
  }

  if (!state) {
    return (
      <div className="staff">
        <div className="top"><h2>Staff PIN {'•'.repeat(pin.length)}</h2><button className="a" onClick={onClose}><X />Close</button></div>
        <p className="bad">{message}</p>
        <div className="keys">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <button key={n} onClick={() => press(n)}>{n}</button>)}
          <span /><button onClick={() => press(0)}>0</button><button aria-label="Delete" onClick={() => setPin(pin.slice(0, -1))}><Delete size={40} /></button>
        </div>
      </div>
    );
  }

  const testPrint = async () => {
    setMessage('Printing test sheet...');
    const d = await call('test-print', await toJpeg(adjusted(drawTestSheet(state.sheetSize), state.adjust)));
    if (d) setMessage(d.message);
  };
  const newCode = async (prints) => {
    const c = await call('code', { prints });
    if (c) { await apply('state'); setMessage(`New code: ${c.code} (${prints} print${prints > 1 ? 's' : ''}, valid one week)`); }
  };

  return (
    <div className="staff">
      <div className="top"><h2>Staff menu</h2><button className="a primary" onClick={onClose}><X />Back to booth</button></div>
      {message && <p className="banner">{message}</p>}
      {state.problem && <p className="bad">{state.problem}</p>}
      {state.update && (
        <div className="row">
          <span>Version {state.update.version} · {state.update.status}</span>
          <button className="a" disabled={busy} onClick={() => apply('update')}><RefreshCw />{state.update.ready ? 'Install now' : 'Check for update'}</button>
        </div>
      )}
      {state.problemJobs.map((j) => (
        <div className="row" key={j.id}>
          <button className="a primary" onClick={() => apply('job', { id: j.id, action: 'again' })}><Printer />Print again</button>
          <button className="a" onClick={() => apply('job', { id: j.id, action: 'cancel' })}><X />Cancel job</button>
        </div>
      ))}
      {state.swipeLock !== null && (
        <div className="row">
          <span>{state.swipeLock ? 'Edge swipes are locked (restart the tablet once after locking)' : 'Customers can swipe out of the booth'}</span>
          <button className="a" disabled={busy} onClick={() => apply('swipe-lock', { on: !state.swipeLock })}>{state.swipeLock ? 'Unlock swipes' : 'Lock swipes'}</button>
        </div>
      )}
      <div className="grid">
        <section>
          <h3><Camera /> Camera: {state.camera === 'ok' ? 'Ready' : 'Not found'}</h3>
          <select value={state.cameraMode} onChange={(e) => apply('config', { cameraMode: e.target.value })}>
            <option value="digicam">Nikon (digiCamControl)</option><option value="sim">Test mode (tablet webcam)</option>
          </select>
          <input defaultValue={state.digicamExe} onBlur={(e) => apply('config', { digicamExe: e.target.value })} aria-label="digiCamControl location" />
          <button className="a" disabled={busy} onClick={() => apply('restart-camera')}><RefreshCw />Restart camera software</button>
        </section>
        <section>
          <h3><Printer /> Printer: {state.printer === 'ok' ? 'Ready' : 'Check it'}</h3>
          <select value={state.printerMode} onChange={(e) => apply('config', { printerMode: e.target.value })}>
            <option value="windows">Real printer</option><option value="sim">Test mode (no paper)</option>
          </select>
          <select value={state.printerName} onChange={(e) => apply('config', { printerName: e.target.value })}>
            <option value="">Choose a printer</option>
            {state.printers.map((p) => <option key={p}>{p}</option>)}
          </select>
          <select aria-label="Paper size" value={state.sheetSize} onChange={(e) => apply('config', { sheetSize: e.target.value })}>
            <option value="5.5x8">Paper 5.5×8 in (14×20 cm)</option><option value="5x7">Paper 5×7 in (13×18 cm)</option><option value="4x6">Paper 4×6 in (10×15 cm)</option>
          </select>
          <p>Line up the print: {state.adjust.x} mm right, {state.adjust.y} mm down, size {state.adjust.scale}%</p>
          <div className="row">
            {[['Move left', 'x', -2], ['Move right', 'x', 2], ['Move up', 'y', -2], ['Move down', 'y', 2], ['Smaller', 'scale', -2], ['Bigger', 'scale', 2]].map(([label, key, step]) => (
              <button key={label} className="a" disabled={busy} onClick={() => apply('config', { adjust: { ...state.adjust, [key]: state.adjust[key] + step } })}>{label}</button>
            ))}
          </div>
          <button className="a" disabled={busy} onClick={testPrint}><Printer />Test print</button>
          <div className="row">
            <span>Paper: {state.paper}</span>
            <button className="a" onClick={() => apply('settings', { paper: state.paper + 20 })}>+20</button>
            <button className="a" onClick={() => apply('settings', { paper: 0 })}>Set 0</button>
          </div>
        </section>
        <section>
          <h3><Ticket /> Quick code</h3>
          <div className="row">
            <button className="a primary" onClick={() => newCode(1)}>1 print</button>
            <button className="a primary" onClick={() => newCode(2)}>2 prints</button>
          </div>
          <button className="a" onClick={() => apply('exit')}><Power />Close the booth app</button>
        </section>
        <section>
          <h3><LogOut /> Admin on your phone</h3>
          <img src={state.qr} alt="QR code for the admin page" />
          <p>{state.adminUrl}</p>
        </section>
      </div>
    </div>
  );
}
