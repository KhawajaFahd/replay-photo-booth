import { ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, BellRing, Camera, CameraOff, Check, ChevronDown, Contrast, ChevronUp, CircleAlert, CircleCheck, Delete, Hand, Images, LoaderCircle, LogOut, Minus, Plus, Printer, RefreshCw, RotateCcw, Sun, Ticket, Timer, TriangleAlert, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import logo from './logo.png';
import { adjusted, clearImages, drawSheet, layoutFor, toJpeg } from './sheet.js';
import Staff from './Staff.jsx';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let audio;
function beep(freq = 880, ms = 140) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; g.gain.value = 0.15; o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + ms / 1000);
  } catch { /* no sound device */ }
}

const Btn = ({ icon: Icon, children, kind = 'primary', ...p }) => (
  <button className={`btn ${kind}`} {...p}>{Icon && <Icon size={36} />}{children && <span>{children}</span>}</button>
);
const Back = ({ onClick }) => <button className="btn ghost back" onClick={onClick}><ArrowLeft size={32} /><span>Back</span></button>;

// Back arrow plus a cross that goes to the home page.
const Nav = ({ onBack, onHome }) => (
  <div className="nav">
    <button className="btn ghost back" onClick={onBack}><ArrowLeft size={32} /><span>Back</span></button>
    <button className="btn ghost back" aria-label="Home" onClick={onHome}><X size={36} /></button>
  </div>
);

// 1 photo gets two retakes and a choice of three; 3 and 6 photos can retake, swap and move photos.
const LAYOUTS = [1, 3, 6];

const NAMES = { 1: '1 photo', 3: '3 photos', 6: '6 photos (3 twice)' };

function Sheet({ layout, photos, footer, size, mono, className = '', onPick, picked, canvasRef }) {
  const own = useRef(null);
  const ref = canvasRef ?? own;
  const key = JSON.stringify([layout, photos, footer, size, mono]);
  useEffect(() => { drawSheet(ref.current, layout, photos, footer, { size, mono }); }, [key]); // eslint-disable-line
  const L = layoutFor(layout, size);
  return (
    <div className={`sheet ${L.w > L.h ? 'wide' : 'tall'} ${className}`} style={{ aspectRatio: `${L.w} / ${L.h}` }}>
      <canvas ref={ref} />
      {onPick && L.slots.map(([x, y, w, h, n], i) => (
        <button key={i} aria-label={`Photo ${n + 1}`} className={`hit ${picked === n ? 'picked' : ''}`} onClick={() => onPick(n)}
          style={{ left: `${(x / L.w) * 100}%`, top: `${(y / L.h) * 100}%`, width: `${(w / L.w) * 100}%`, height: `${(h / L.h) * 100}%` }} />
      ))}
    </div>
  );
}

function Code({ onDone, onBack }) {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The newest number shows for half a second, then turns into a dot.
  const [peek, setPeek] = useState(-1);
  const peekTimer = useRef(null);
  useEffect(() => () => clearTimeout(peekTimer.current), []);
  const press = async (d) => {
    if (busy) return;
    setError('');
    const next = (digits + d).slice(0, 6);
    setDigits(next);
    clearTimeout(peekTimer.current);
    setPeek(next.length - 1);
    peekTimer.current = setTimeout(() => setPeek(-1), 500);
    if (next.length < 6) return;
    setBusy(true);
    try { onDone(await api('kiosk/enter', { code: next })); } catch (e) {
      setError({ bad: "That code isn't right. Try again.", expired: 'This code has expired.', used: 'All prints on this code are used.',
        cancelled: 'Code not active. Ask at the counter.', locked: `Too many tries. Wait ${e.wait} seconds.`,
        camera: "We're fixing the camera. Please tell the counter.", printer: 'Printer needs attention. Please tell the counter.' }[e.reason] ?? 'Something went wrong. Please call staff.');
      setDigits(''); setBusy(false);
    }
  };
  return (
    <div className="screen split">
      <Back onClick={onBack} />
      <div className="col">
        <h1>Enter your code</h1>
        <p>6 numbers, from the counter</p>
        <div className={`boxes ${error ? 'shake' : ''}`}>{[0, 1, 2, 3, 4, 5].map((i) => <b key={i}>{digits[i] ? (i === peek ? digits[i] : '●') : ''}</b>)}</div>
        {error && <p className="error"><CircleAlert size={32} />{error}</p>}
      </div>
      <div className="keys">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <button key={n} onClick={() => press(String(n))}>{n}</button>)}
        <span /><button onClick={() => press('0')}>0</button>
        <button aria-label="Delete" onClick={() => { setPeek(-1); setDigits(digits.slice(0, -1)); }}><Delete size={40} /></button>
      </div>
    </div>
  );
}

// Help menu for anyone working the booth: no PIN, just these two fixes.
function Help({ onClose }) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => { const t = setTimeout(onClose, 60_000); return () => clearTimeout(t); }, [message, onClose]);
  async function run(what) {
    setBusy(what); setMessage('');
    try {
      if (what === 'print') {
        const r = await api('kiosk/help/cancel-print', {});
        setMessage(r.cancelled || r.fromQueue ? 'Stuck print cancelled. The guest gets that print back on their code.' : 'No stuck print found.');
      } else if (what === 'again') {
        const r = await api('kiosk/help/print-again', {});
        setMessage(r.reason === 'paper' ? 'Paper is finished. Add paper first, then press Print again.'
          : r.reprinted ? 'Printing the same picture again. Make sure the tray is pulled out.' : 'No stuck print found.');
      } else {
        const r = await api('kiosk/help/restart-camera', {});
        setMessage(r.camera === 'ok' ? 'Camera restarted and ready.' : 'Camera software restarted, but the camera is not answering. Check the cable and that the camera is on.');
      }
    } catch { setMessage('That did not work. Try again, or call the owner.'); }
    setBusy('');
  }
  return (
    <div className="overlay help">
      <div className="panel">
        <h1>Booth help</h1>
        <Btn kind="dark" icon={busy === 'again' ? LoaderCircle : Printer} disabled={!!busy} onClick={() => run('again')}>Print again</Btn>
        <Btn kind="dark" icon={busy === 'print' ? LoaderCircle : X} disabled={!!busy} onClick={() => run('print')}>Cancel stuck print</Btn>
        <Btn kind="dark" icon={busy === 'camera' ? LoaderCircle : RefreshCw} disabled={!!busy} onClick={() => run('camera')}>{busy === 'camera' ? 'Restarting camera...' : 'Restart camera'}</Btn>
        {message && <p role="status">{message}</p>}
        <Btn kind="quiet" icon={X} disabled={!!busy} onClick={onClose}>Close</Btn>
      </div>
    </div>
  );
}

// While the printer works, the picture appears on screen from top to bottom, like it is being printed.
const PRINT_SECONDS = 45;
function PrintOut({ image, tall, onFinish, onProblem }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), PRINT_SECONDS * 1000);
    // Watch the printer meanwhile, so a jam or empty tray shows at once.
    const check = setInterval(() => api('kiosk/health').then((h) => { if (h.printer !== 'ok') onProblem(); }).catch(() => {}), 5000);
    return () => { clearTimeout(t); clearInterval(check); };
  }, [onProblem]);
  // Once printed, back to the start page after 10 seconds if nobody taps Finish.
  const [left, setLeft] = useState(10);
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(t);
  }, [ready]);
  useEffect(() => { if (ready && left <= 0) onFinish(); }, [ready, left, onFinish]);
  return (
    <div className={`screen printout ${ready ? 'ready' : ''}`}>
      <div className="tray"><Printer size={44} /><h1>Please make sure the printer tray is pulled out</h1></div>
      <div className="paper" style={{ '--secs': `${PRINT_SECONDS}s` }}>
        <img src={image} alt="Your print" />
        <div className="head" />
      </div>
      <aside>
        {ready ? <><CircleCheck size={72} /><h2>Your print is ready</h2><p>Take it from the printer tray.</p><p className="goback">Back to the start in {Math.max(0, left)} s</p></>
          : <><h2>Your print is coming out</h2><p>About {PRINT_SECONDS} seconds. Leave the paper until it stops.</p></>}
        <Btn kind={ready ? 'primary' : 'secondary'} icon={LogOut} onClick={onFinish}>Finish</Btn>
      </aside>
    </div>
  );
}

// The timer never goes below 8 seconds.
const MIN_SECONDS = 8;

function Wheel({ value, onChange }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; if (Math.round(el.scrollTop / 96) + MIN_SECONDS !== value) el.scrollTo({ top: (value - MIN_SECONDS) * 96 }); }, [value]);
  return (
    <div className="wheelbox">
      <button aria-label="Less" className="btn ghost" onClick={() => onChange(Math.max(MIN_SECONDS, value - 1))}><ChevronUp size={40} /></button>
      <div className="wheel" ref={ref} onScroll={(e) => { const v = Math.min(59, Math.max(MIN_SECONDS, Math.round(e.target.scrollTop / 96) + MIN_SECONDS)); if (v !== value) onChange(v); }}>
        <i />{Array.from({ length: 60 - MIN_SECONDS }, (_, i) => <div key={i} className={i + MIN_SECONDS === value ? 'on' : ''}>{i + MIN_SECONDS}</div>)}<i />
      </div>
      <button aria-label="More" className="btn ghost" onClick={() => onChange(Math.min(59, value + 1))}><ChevronDown size={40} /></button>
    </div>
  );
}

// Live view from the Nikon: one JPEG at a time, as fast as they arrive.
function NikonPreview({ onFrame, light }) {
  const [n, setN] = useState(0);
  const [frozen, setFrozen] = useState(true);
  const last = useRef(0);
  const timer = useRef(null);
  const next = (ms) => { clearTimeout(timer.current); timer.current = setTimeout(() => setN((v) => v + 1), ms); };
  useEffect(() => {
    const watch = setInterval(() => setFrozen(Date.now() - last.current > 3000), 1000);
    return () => { clearInterval(watch); clearTimeout(timer.current); api('kiosk/preview-stop', {}).catch(() => {}); };
  }, []);
  return (
    <>
      <img className="live" alt="" style={{ filter: `brightness(${light})` }} src={`/api/kiosk/preview.jpg?n=${n}`}
        onLoad={() => { last.current = Date.now(); setFrozen(false); onFrame(); next(70); }} onError={() => next(500)} />
      {frozen && <div className="reconnect">Reconnecting camera...</div>}
    </>
  );
}

// Largest box of the printed photo's shape inside the 1080x720 preview area.
function previewBox(layout, size, tall) {
  const [, , w, h] = layoutFor(layout, size).slots[0];
  const [ax, ay, aw, ah] = tall ? [40, 150, 880, 840] : [40, 144, 1080, 720];
  const k = Math.min(aw / w, ah / h);
  return { width: w * k, height: h * k, left: ax + (aw - w * k) / 2, top: ay + (ah - h * k) / 2 };
}

export default function Kiosk() {
  const [screen, setScreen] = useState('welcome');
  const [s, setS] = useState(null);
  const [footer, setFooter] = useState('Replay');
  const [size, setSize] = useState('5.5x8');
  const [mono, setMono] = useState(false);
  const [adjust, setAdjust] = useState();
  const [layout, setLayout] = useState(null);
  const [seconds, setSeconds] = useState(10);
  const [count, setCount] = useState(null);
  const [shot, setShot] = useState({ n: 1, message: '', frozen: null });
  const [picked, setPicked] = useState(null);
  const [light, setLight] = useState(() => Number(localStorage.getItem('booth_light')) || 1); // live preview brightness only
  const [problem, setProblem] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [still, setStill] = useState(false);
  const [scale, setScale] = useState(1);
  const [tall, setTall] = useState(false);
  const [stream, setStream] = useState(null);
  const [mode, setMode] = useState('sim');
  const [liveReady, setLiveReady] = useState(false);
  const [staff, setStaff] = useState(false);
  const [help, setHelp] = useState(false);
  const [printImage, setPrintImage] = useState(null);
  const helpTaps = useRef([]);
  const hold = useRef(null);
  const taps = useRef([]);
  const run = useRef(0); // bumping this cancels a countdown in progress
  const sheet = useRef(null);
  const frames = useRef(0); // live view pictures received from the Nikon
  const framesAtShot = useRef(0);
  const video = useRef(null);

  const dim = (step) => setLight((v) => { const n = Math.min(1.3, Math.max(0.3, Math.round((v + step) * 10) / 10)); localStorage.setItem('booth_light', n); return n; });

  const home = useCallback(() => { run.current++; clearImages(); setS(null); setScreen('welcome'); setPicked(null); setConfirm(null); setStill(false); setProblem(null); setMono(false); }, []);

  useEffect(() => {
    const fit = () => {
      const t = innerHeight > innerWidth;
      setTall(t);
      setScale(t ? Math.min(innerWidth / 960, innerHeight / 1440) : Math.min(innerWidth / 1440, innerHeight / 960));
    };
    fit(); addEventListener('resize', fit); return () => removeEventListener('resize', fit);
  }, []);
  useEffect(() => { api('kiosk/health').then((h) => { setFooter(h.footer); setMode(h.cameraMode); setSize(h.sheetSize); setAdjust(h.adjust); }).catch(() => {}); }, [screen, staff]);

  // Simulated camera: the webcam. The Nikon adapter replaces this preview and capture.
  const needCamera = screen === 'ready' || screen === 'shoot';
  useEffect(() => {
    if (!needCamera) { setLiveReady(false); return; }
    if (mode !== 'sim') return;
    let live, gone = false;
    navigator.mediaDevices.getUserMedia({ video: { width: 1920, height: 1280 } })
      .then((m) => { live = m; if (gone) m.getTracks().forEach((t) => t.stop()); else setStream(m); })
      .catch(() => setProblem('camera'));
    return () => { gone = true; live?.getTracks().forEach((t) => t.stop()); setStream(null); };
  }, [needCamera, mode]);
  useEffect(() => { if (video.current && stream) video.current.srcObject = stream; }, [stream, screen]);

  function grab() {
    if (mode !== 'sim') return new Blob([]); // the server fires the Nikon
    const v = video.current;
    if (!v?.videoWidth) throw Object.assign(new Error('camera'), { reason: 'camera' });
    const c = document.createElement('canvas');
    const w = Math.min(v.videoWidth, v.videoHeight * 1.5), h = w / 1.5;
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, w, h); // not mirrored
    return toJpeg(c);
  }

  // Walk-away guard. Never runs during a countdown or a print.
  const idleMs = { code: 45e3, layout: 45e3, timer: 45e3, ready: 90e3, arrange: 90e3 }[screen];
  useEffect(() => {
    if (!idleMs) return;
    let t = setTimeout(() => setStill(true), idleMs);
    const reset = () => { clearTimeout(t); t = setTimeout(() => setStill(true), idleMs); };
    addEventListener('pointerdown', reset);
    return () => { clearTimeout(t); removeEventListener('pointerdown', reset); };
  }, [screen, idleMs, still]);
  useEffect(() => { if (!still) return; const t = setTimeout(home, 15e3); return () => clearTimeout(t); }, [still, home]);
  const printerProblem = useCallback(() => setProblem('printer'), []);

  function fail(e) {
    if (e.reason === 'cancelled') return home();
    setProblem(e.reason === 'printer' ? 'printer' : e.reason === 'camera' || e.reason === 'timeout' ? 'camera' : 'other');
  }

  function cornerDown() {
    clearTimeout(hold.current);
    const t = Date.now();
    taps.current = [...taps.current.filter((x) => t - x < 3000), t];
    if (taps.current.length >= 5) { taps.current = []; setStaff(true); return; }
    hold.current = setTimeout(() => setStaff(true), 3000);
  }

  // New photos start back at the layout choice.
  function pickLayout(v) { setLayout(null); setPicked(null); setS(v); setScreen('layout'); }

  function entered(next) {
    setS(next); setSeconds(Math.max(MIN_SECONDS, next.countdown)); setLayout(next.layout);
    setScreen({ layout: 'layout', ready: 'ready', arrange: 'arrange', printed: 'again' }[next.resume]);
  }

  async function countdown(from, mine) {
    for (let i = from; i > 0; i--) {
      if (run.current !== mine) return false;
      setCount(i); if (i <= 3) beep();
      await wait(1000);
    }
    setCount(null);
    return run.current === mine;
  }

  async function takeOne(session, slot, secs, mine) {
    const n = session.slots.length === 1 ? session.photos.length + 1 : slot + 1; // which photo this is
    setShot({ n, message: '', frozen: null });
    if (!(await countdown(secs, mine))) return null;
    for (let attempt = 0; ; attempt++) {
      try {
        const frame = await grab();
        beep(1500, 90);
        const next = await api(`kiosk/session/${session.id}/capture?slot=${slot}`, frame);
        framesAtShot.current = frames.current;
        if (run.current !== mine) return null;
        setS(next); setShot({ n, message: 'Nice one!', frozen: next.slots[slot].url });
        await wait(2000);
        return next;
      } catch (e) {
        if (attempt || e.reason !== 'timeout') throw e;
        setShot({ n, message: 'One moment...', frozen: null });
        if (!(await countdown(3, mine))) return null;
      }
    }
  }

  // After a photo the Nikon takes a few seconds to show live view again. Hold the next
  // countdown until live pictures are coming in again, so guests can see themselves.
  async function waitForLive(mine) {
    if (mode === 'sim') return true;
    setShot((v) => ({ ...v, message: 'Next photo in a moment...' }));
    for (const end = Date.now() + 20_000; Date.now() < end; await wait(100)) {
      if (run.current !== mine) return false;
      if (frames.current - framesAtShot.current >= 5) break;
    }
    if (run.current !== mine) return false;
    setShot((v) => ({ ...v, frozen: null, message: '' }));
    await wait(1000); // a moment to get back in place
    return run.current === mine;
  }

  // 1 photo: takes the photo or a retake. 3 or 6: takes the missing photos, or retakes one.
  async function shootAll(retakeSlot) {
    const mine = ++run.current;
    setPicked(null); setScreen('shoot');
    await wait(700); // let the preview start
    let session = s;
    try {
      const todo = session.slots.length === 1 ? [0] : retakeSlot !== undefined ? [retakeSlot] : session.slots.map((_, i) => i).filter((i) => !session.slots[i]);
      for (const [n, slot] of todo.entries()) {
        if (n > 0 && !(await waitForLive(mine))) return;
        session = await takeOne(session, slot, Math.max(MIN_SECONDS, seconds), mine);
        if (!session) return;
      }
      setScreen('arrange');
    } catch (e) { if (run.current === mine) { setScreen(session.photos.length && (retakeSlot !== undefined || session.slots.length === 1) ? 'arrange' : 'ready'); fail(e); } }
  }

  const act = (path, body) => api(`kiosk/session/${s.id}${path}`, body).then((next) => { setS(next); return next; });
  const printPhotos = s?.layout ? s.order.map((i) => s.slots[i]?.url ?? null) : [];

  async function print(n) {
    setScreen('printing');
    try {
      await drawSheet(sheet.current, s.layout, printPhotos, footer, { size, mono });
      const shown = await toJpeg(sheet.current); // as the guest saw it, before the printer's colour tweaks
      const jpeg = await toJpeg(adjusted(sheet.current, adjust));
      let next = s;
      for (let i = 0; i < n; i++) next = await api(`kiosk/session/${s.id}/print?key=${crypto.randomUUID()}`, jpeg);
      setS(next);
      setPrintImage((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(shown); });
      const h = await api('kiosk/health');
      if (h.printer !== 'ok') { setProblem('printer'); setScreen('arrange'); } else setScreen('done');
    } catch (e) { setScreen('arrange'); fail(e); }
  }

  function tap(pos) {
    if (picked === null || picked === pos) return setPicked(picked === pos ? null : pos);
    const order = [...s.order];
    [order[pos], order[picked]] = [order[picked], order[pos]];
    setPicked(null); act('', { order }).catch(fail);
  }

  const one = s?.layout === 1; // the 1 photo flow
  const pickedSlot = picked === null || !s ? null : s.slots[s.order[picked]];
  const taken = s?.photos.length ?? 0;
  const after = Math.max(0, 2 - taken); // retakes left once the photo being taken is done
  const left = Math.max(0, 3 - taken); // retakes left on the review screen
  const retakes = (n) => `${n} ${n === 1 ? 'retake' : 'retakes'} left`;

  return (
    <div className={`viewport ${['ready', 'shoot'].includes(screen) ? 'deep' : ''}`}>
      <div className={`stage ${tall ? 'tall' : ''}`} style={{ '--w': tall ? '960px' : '1440px', '--h': tall ? '1440px' : '960px', transform: `scale(${scale})` }}>
        {screen === 'welcome' && (
          <button className="screen welcome" onClick={() => { beep(600, 60); setScreen('code'); }}>
            <img src={logo} alt="Replay" />
            <h1>Replay Photo Booth</h1>
            <span className="btn primary big"><Camera size={40} />Tap to start</span>
            <p><Ticket size={28} />Get your code at the counter</p>
          </button>
        )}

        {screen === 'code' && <Code onDone={entered} onBack={home} />}

        {screen === 'layout' && s && (
          <div className="screen">
            <Back onClick={home} />
            <header><h1>Pick your print</h1><p>You have {s.printsLeft} {s.printsLeft === 1 ? 'print' : 'prints'}</p></header>
            <div className={`cards ${LAYOUTS.length === 1 ? 'solo' : ''}`}>
              {LAYOUTS.map((n) => (
                <button key={n} className={`card ${layout === n ? 'on' : ''}`} onClick={() => setLayout(n)}>
                  <Sheet layout={n} photos={[]} footer={footer} size={size} />
                  <b>{NAMES[n]}</b>
                  {layout === n && <Check size={40} />}
                </button>
              ))}
            </div>
            <div className="main"><Btn icon={ArrowRight} disabled={!layout} onClick={() => act('', { layout }).then(() => setScreen('timer')).catch(fail)}>Next</Btn></div>
          </div>
        )}

        {screen === 'timer' && s && (
          <div className="screen">
            <Nav onBack={() => (one && taken ? setScreen('arrange') : setScreen('layout'))} onHome={() => setConfirm('home')} />
            <header>
              <h1><Timer size={52} /> Seconds before each photo</h1>
              {one && (
                <p className={`tinfo ${after === 0 ? 'warn' : ''}`}>
                  {taken ? 'Retake: ' : ''}Photo {taken + 1} of 3 · {after === 0 ? 'last photo, no retakes after this one' : `${retakes(after)} after this one`}
                </p>
              )}
            </header>
            <div className="timerrow">
              <Wheel value={seconds} onChange={setSeconds} />
              <div className="presets">{[8, 10, 15, 30].map((n) => <button key={n} className={seconds === n ? 'on' : ''} onClick={() => setSeconds(n)}>{n} s</button>)}</div>
            </div>
            <div className="main"><Btn icon={ArrowRight} onClick={() => act('', { countdown: seconds }).then(() => setScreen('ready')).catch(fail)}>Next</Btn></div>
          </div>
        )}

        {needCamera && s && (
          <div className="screen camera">
            {screen === 'ready' ? <Nav onBack={() => setScreen(!one && s.slots.every(Boolean) ? 'arrange' : 'timer')} onHome={() => setConfirm('home')} />
              : <button className="btn ghost back" onClick={() => setConfirm('stop')}><X size={32} /><span>Stop</span></button>}
            <div className="preview" style={previewBox(s.layout, size, tall)}>
              {mode === 'sim' ? <video ref={video} style={{ filter: `brightness(${light})` }} autoPlay playsInline muted /> : <NikonPreview light={light} onFrame={() => { frames.current++; setLiveReady(true); }} />}
              {shot.frozen && screen === 'shoot' && <img src={shot.frozen} alt="" />}
              {!shot.frozen && <div className="note">Just a preview. You look much better in the real photo!</div>}
              {screen === 'shoot' && count !== null && <div className="count">{count}</div>}
              {screen === 'ready' && (
                <div className="bright">
                  <button aria-label="Darker" onClick={() => dim(-0.1)}><Minus size={40} /></button>
                  <Sun size={44} /><span>{Math.round(light * 100)}%</span>
                  <button aria-label="Brighter" onClick={() => dim(0.1)}><Plus size={40} /></button>
                </div>
              )}
            </div>
            <aside>
              {screen === 'ready' ? (
                <>
                  <h1>Get in the frame</h1>
                  {one ? <p>Photo {taken + 1} of 3 · {seconds} {seconds === 1 ? 'second' : 'seconds'} timer</p>
                    : <p>{s.slots.length} photos, {seconds} {seconds === 1 ? 'second' : 'seconds'} each</p>}
                  {one && after === 0 && <p className="warn">Last photo. No retakes after this one.</p>}
                  <Btn icon={Camera} disabled={mode === 'sim' ? !stream : !liveReady} onClick={() => shootAll()}>Start</Btn>
                </>
              ) : (
                <>
                  <h2>{one ? `Photo ${shot.n} of 3` : `${shot.n} of ${s.slots.length}`}</h2>
                  <h1>{shot.message || (count !== null && count <= 3 ? 'Look at the camera' : 'Get ready')}</h1>
                  <ArrowUp size={120} className="latte" />
                </>
              )}
            </aside>
          </div>
        )}

        {screen === 'arrange' && s?.layout === 1 && (
          <div className="screen">
            <Nav onBack={() => setConfirm('home')} onHome={() => setConfirm('home')} />
            <header>
              <h1>{left === 0 ? "That's your last photo" : 'Happy with your photo?'}</h1>
              <p className={left === 0 ? 'warn' : ''}>
                {left === 0 ? "Print this one, or pick another below. You won't get another retry." : `Print it, or take it again · ${retakes(left)}`}
              </p>
            </header>
            <div className="arrange"><Sheet layout={s.layout} photos={printPhotos} footer={footer} size={size} mono={mono} /></div>
            {s.photos.length > 1 && (
              <div className="strip" aria-label="Your photos">
                {s.photos.map((p) => (
                  <button key={p.id} className={p.chosen ? 'on' : ''} aria-label={`Use photo ${p.n}`} onClick={() => act('/choose', { shot: p.id }).catch(fail)}>
                    <img src={p.url} alt="" /><span>Photo {p.n}</span>{p.chosen && <Check size={34} />}
                  </button>
                ))}
              </div>
            )}
            <div className="actions">
              <Btn kind="secondary" icon={Contrast} onClick={() => setMono(!mono)}>{mono ? 'Colour' : 'Black & white'}</Btn>
              {left > 0 && <Btn kind="secondary" icon={RotateCcw} onClick={() => setScreen('timer')}>Retake ({retakes(left)})</Btn>}
            </div>
            <div className="main">
              <Btn icon={Printer} disabled={!s.printsLeft} onClick={() => setConfirm('print')}>Print</Btn>
            </div>
          </div>
        )}

        {screen === 'arrange' && s?.layout > 1 && (
          <div className="screen">
            <Nav onBack={() => setConfirm('layout')} onHome={() => setConfirm('home')} />
            <header>
              <h1>{picked === null ? 'Tap a photo to retake or move it' : 'Now tap another to swap'}</h1>
              <p>{s.printsLeft} {s.printsLeft === 1 ? 'print' : 'prints'} left on your code</p>
            </header>
            <div className="arrange"><Sheet layout={s.layout} photos={printPhotos} footer={footer} size={size} mono={mono} onPick={tap} picked={picked} /></div>
            <div className="actions">
              {!pickedSlot && (
                <>
                  <Btn kind="secondary" icon={Contrast} onClick={() => setMono(!mono)}>{mono ? 'Colour' : 'Black & white'}</Btn>
                  <Btn kind="secondary" icon={RotateCcw} disabled={!s.retakesLeft} onClick={() => act('/retakeAll', {}).then(() => shootAll()).catch(fail)}>Retake all</Btn>
                </>
              )}
              {pickedSlot && (
                <>
                  <Btn kind="secondary" icon={RotateCcw} disabled={pickedSlot.retaken || !s.retakesLeft} onClick={() => shootAll(s.order[picked])}>
                    {pickedSlot.retaken ? 'Retaken' : `Retake (${s.retakesLeft} left)`}
                  </Btn>
                  {pickedSlot.oldUrl && <Btn kind="secondary" icon={Undo2} onClick={() => act('/useOld', { slot: s.order[picked] }).then(() => setPicked(null)).catch(fail)}>Use old one</Btn>}
                  <span className="hint"><ArrowLeftRight size={28} />Tap another to swap</span>
                </>
              )}
            </div>
            <div className="main">
              <Btn icon={Printer} disabled={!s.printsLeft} onClick={() => setConfirm('print')}>Print</Btn>
            </div>
          </div>
        )}

        {screen === 'again' && s && (
          <div className="screen center">
            <h1>Welcome back</h1>
            <p>You have {s.printsLeft} {s.printsLeft === 1 ? 'print' : 'prints'} left</p>
            <Btn icon={Images} onClick={() => setScreen('arrange')}>Same photos</Btn>
            <Btn kind="secondary" icon={Camera} onClick={() => act('/newPhotos', {}).then(pickLayout).catch(fail)}>New photos</Btn>
          </div>
        )}

        {screen === 'printing' && <div className="screen center"><LoaderCircle size={140} className="spin" /><h1>Sending your print...</h1></div>}

        {screen === 'done' && s && printImage && <PrintOut image={printImage} tall={tall} onFinish={home} onProblem={printerProblem} />}

        {/* staff menu: hold the top-right corner for 3 seconds, or tap it 5 times */}
        {!['shoot', 'printing'].includes(screen) && !staff && (
          <button className="corner" aria-label="Staff menu" onContextMenu={(e) => e.preventDefault()}
            onPointerDown={cornerDown} onPointerUp={() => clearTimeout(hold.current)} />
        )}
        {staff && <Staff onClose={() => { setStaff(false); home(); }} />}

        {/* help menu: tap the top-left corner (just under Back) 5 times quickly; no PIN */}
        {screen !== 'shoot' && !staff && !help && (
          <button className="corner left" aria-label="Booth help" onContextMenu={(e) => e.preventDefault()} onPointerDown={() => {
            const t = Date.now();
            helpTaps.current = [...helpTaps.current.filter((x) => t - x < 3000), t];
            if (helpTaps.current.length >= 5) { helpTaps.current = []; setHelp(true); }
          }} />
        )}
        {help && <Help onClose={() => { setHelp(false); setProblem(null); }} />}

        {/* canvas used to build the file sent to the printer */}
        <canvas ref={sheet} hidden />

        {problem && (
          <div className="overlay">
            <div className="panel">
              {problem === 'camera' ? <CameraOff size={96} /> : problem === 'printer' ? <BellRing size={96} /> : <TriangleAlert size={96} />}
              <h1>{problem === 'camera' ? 'Camera problem' : problem === 'printer' ? 'Printer needs attention' : 'Something went wrong'}</h1>
              <p>Your code is safe. Please call staff.</p>
              <Btn kind="dark" onClick={() => (problem === 'printer' ? home() : setProblem(null))}>OK</Btn>
            </div>
          </div>
        )}
        {confirm && (
          <div className="overlay">
            <div className="panel">
              <h1>{{ print: 'Print now?', stop: 'Stop taking photos?', home: 'Go to the start page?', layout: 'Choose a different layout?' }[confirm]}</h1>
              {confirm === 'home' && <p>Your code stays valid. Enter it again to carry on.</p>}
              {confirm === 'layout' && <p>Your photos will be thrown away and you take them again.</p>}
              {confirm === 'print' && one && left === 0 && <p>This is your last photo.</p>}
              <Btn kind="dark" icon={{ print: Printer, stop: X, home: LogOut, layout: ArrowLeft }[confirm]} onClick={() => {
                setConfirm(null);
                if (confirm === 'print') print(1);
                else if (confirm === 'home') home();
                else if (confirm === 'layout') act('/newPhotos', {}).then(pickLayout).catch(fail);
                else { run.current++; setCount(null); setShot({ n: 1, message: '', frozen: null }); setScreen('ready'); }
              }}>{{ print: 'Print', stop: 'Stop', home: 'Go to start', layout: 'Choose layout' }[confirm]}</Btn>
              <Btn kind="quiet" onClick={() => setConfirm(null)}>Go back</Btn>
            </div>
          </div>
        )}
        {still && (
          <div className="overlay">
            <div className="panel"><Hand size={96} /><h1>Still there?</h1><Btn kind="dark" onClick={() => setStill(false)}>I'm here</Btn></div>
          </div>
        )}
      </div>
    </div>
  );
}
