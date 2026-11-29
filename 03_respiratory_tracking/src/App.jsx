import { useCallback, useEffect, useRef, useState } from 'react';
import { PATHS } from './config.js';
import * as P from './params.js';
import { useCamera } from './hooks/useCamera.js';
import { useFrameLoop } from './hooks/useFrameLoop.js';
import { createMethodB } from './methods/methodB.js';
import { RateDisplay, SampleBuffer, analyze } from './signal/signalProc.js';
import { SignalChart } from './components/SignalChart.jsx';
import { BreathPacer } from './components/BreathPacer.jsx';
import { clearOverlay, drawMethodA, drawMethodB } from './components/overlay.js';

const TRACKING_TEXT = {
  ok: 'Bahu terlacak',
  'no-pose': 'Tubuh tidak terdeteksi',
  'shoulder-hidden': 'Bahu tidak terlihat',
  'no-face': 'Hadap ke kamera agar bahu bisa ditemukan',
  calibrating: 'Mencari posisi bahu… diam sebentar',
  'roi-outside': 'Bahu di luar frame, mundur sedikit',
  lost: 'Tracking hilang, mencari ulang otomatis…',
};

const RATE_TEXT = {
  ok: 'OK',
  motion: 'Gerakan terdeteksi – angka ditahan',
  'poor-tracking': 'Bahu sering hilang – angka ditahan',
  unstable: 'Sinyal tidak stabil – angka ditahan',
};

export default function App() {
  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const workCanvasRef = useRef(null);         // canvas tersembunyi untuk membaca piksel (Metode A)
  const camera = useCamera(videoRef, { width: P.CAMERA_WIDTH, height: P.CAMERA_HEIGHT });

  const [method, setMethod] = useState('B');
  const methodRef = useRef(method);
  methodRef.current = method;

  // Error saat memproses frame ditampilkan di layar (pemrosesan tetap berjalan).
  const [frameError, setFrameError] = useState(null);

  // ---------------------------------------------------------------------------
  // Metode B (MediaPipe) dimuat saat halaman dibuka.
  // Metode A (OpenCV.js, ±10 MB) dimuat dan dijalankan di Web Worker (thread terpisah)
  // saat pertama kali dipilih, supaya halaman tetap responsif.
  // ---------------------------------------------------------------------------
  const trackersRef = useRef({ A: null, B: null });   // A = { worker, busy }, B = MethodB
  const [loading, setLoading] = useState({ A: 'idle', B: 'loading' });
  const setLoad = (key, state) => setLoading((s) => ({ ...s, [key]: state }));

  useEffect(() => {
    let cancelled = false;
    createMethodB(PATHS.mediapipeWasm, PATHS.poseModel)
      .then((tracker) => {
        if (cancelled) { tracker.close(); return; }
        trackersRef.current.B = tracker;
        setLoad('B', 'ready');
      })
      .catch((err) => { console.error(err); if (!cancelled) setLoad('B', 'error'); });

    return () => {
      cancelled = true;
      trackersRef.current.A?.worker.terminate();
      trackersRef.current.B?.close();
      trackersRef.current = { A: null, B: null };
    };
  }, []);

  // ---------------------------------------------------------------------------
  // State sinyal (di ref, bukan state React, karena berubah tiap frame)
  // ---------------------------------------------------------------------------
  const sig = useRef({
    buffer: new SampleBuffer(P.BUFFER_SECONDS),
    rate: new RateDisplay(),          // dengan preprocessing (angka utama)
    rateRaw: new RateDisplay(),       // tanpa preprocessing (pembanding)
    analysis: null,
    lastAnalysisMs: 0,
    lastFrameMs: null,
    rows: [],                         // rekaman untuk CSV
    startMs: null,
    tracking: null,
    frames: 0,
    procMs: 0,
  });

  const resetSignal = useCallback(() => {
    const s = sig.current;
    s.buffer.clear();
    s.rate.reset();
    s.rateRaw.reset();
    s.analysis = null;
  }, []);

  const [pacerBpm, setPacerBpm] = useState(null);
  const pacerRef = useRef(pacerBpm);
  pacerRef.current = pacerBpm;

  // ---------------------------------------------------------------------------
  // Hasil tracking satu frame -> sinyal -> laju napas (alur sama dengan run_local.py)
  // ---------------------------------------------------------------------------
  const handleResult = useCallback((result, frameMs, procMs) => {
    const s = sig.current;
    const overlay = overlayRef.current;
    if (methodRef.current === 'A') drawMethodA(overlay, result);
    else drawMethodB(overlay, result);
    s.procMs += procMs;
    s.frames += 1;
    // Metode A mengkalibrasi ulang otomatis -> posisi mulai dari nol lagi, sinyal lama dibuang.
    if (result.status === 'calibrating' && s.tracking === 'lost') resetSignal();
    s.tracking = result.status;

    // Sinyal mentah: dibalik karena sumbu y gambar mengarah ke bawah.
    const signal = result.status === 'ok' ? -result.shoulderY : null;
    if (signal !== null) s.buffer.add(frameMs, signal);

    // Tiap 1 detik: hitung laju napas dengan dan tanpa preprocessing (data yang sama).
    if (s.buffer.durationSeconds() >= P.MIN_DATA_SECONDS
        && frameMs - s.lastAnalysisMs >= P.ANALYSIS_EVERY_SECONDS * 1000) {
      const { times, values } = s.buffer.lastSeconds(P.CHART_SECONDS);
      s.analysis = analyze(times, values);
      s.rate.update(s.analysis);
      const raw = analyze(times, values, new Set());
      s.rateRaw.add(raw.bpmPeaks ?? raw.bpmFft);
      s.lastAnalysisMs = frameMs;
    }

    s.rows.push({
      t_ms: Math.round((frameMs - s.startMs) * 10) / 10,
      method: methodRef.current,
      tracking: result.status,
      shoulder_y: result.shoulderY,
      signal,
      bpm_display: s.rate.bpm,
      bpm_no_preprocessing: s.rateRaw.bpm,
      rate_status: s.analysis?.status ?? null,
      target_bpm: pacerRef.current,
    });
  }, [resetSignal]);
  const handleResultRef = useRef(handleResult);
  handleResultRef.current = handleResult;

  // Tahap pemuatan Metode A yang sedang berjalan (ditampilkan di status).
  const [loadStepA, setLoadStepA] = useState({ step: '', since: 0 });

  const ensureMethodA = () => {
    if (trackersRef.current.A) return;
    setLoad('A', 'loading');
    setLoadStepA({ step: 'membuat worker', since: performance.now() });
    const worker = new Worker(new URL('./workers/methodAWorker.js', import.meta.url), { type: 'module' });
    const methodA = { worker, busy: false };
    trackersRef.current.A = methodA;

    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        setLoadStepA((s) => ({ ...s, step: data.step }));
      } else if (data.type === 'ready') {
        setLoad('A', 'ready');
      } else if (data.type === 'result') {
        methodA.busy = false;
        if (methodRef.current === 'A') handleResultRef.current(data.result, data.time, data.procMs);
      } else if (data.type === 'error') {
        methodA.busy = false;
        console.error('Metode A:', data.message);
        if (data.stage === 'init') {
          worker.terminate();
          trackersRef.current.A = null;          // boleh dicoba lagi
          setLoad('A', 'error');
        } else {
          setFrameError(data.message);
        }
      }
    };
    worker.onerror = (event) => {
      console.error('Worker Metode A gagal:', event.message ?? event);
      setFrameError(`Worker gagal dijalankan: ${event.message ?? 'lihat Console'}`);
      setLoad('A', 'error');
    };
    worker.postMessage({
      type: 'init',
      opencvUrl: new URL(PATHS.opencv, window.location.href).href,
      haarUrl: new URL(PATHS.haarCascade, window.location.href).href,
    });
  };

  // ---------------------------------------------------------------------------
  // Tiap frame video baru
  // ---------------------------------------------------------------------------
  const onFrame = useCallback((nowMs) => {
    const s = sig.current;
    const video = videoRef.current;
    const overlay = overlayRef.current;
    s.startMs ??= nowMs;

    // Ukuran frame kerja: lebar 640, rasio mengikuti kamera.
    const workW = P.CAMERA_WIDTH;
    const workH = Math.round((workW * video.videoHeight) / video.videoWidth);
    if (overlay.width !== workW || overlay.height !== workH) {
      overlay.width = workW;
      overlay.height = workH;
    }

    // Jeda panjang (misalnya tab disembunyikan) memutus sinyal.
    if (s.lastFrameMs !== null && nowMs - s.lastFrameMs > P.MAX_FRAME_GAP_SECONDS * 1000) resetSignal();
    s.lastFrameMs = nowMs;

    if (methodRef.current === 'A') {
      // Kirim piksel ke worker. Kalau worker masih sibuk dengan frame sebelumnya,
      // frame ini dilewati (tidak menumpuk antrean).
      const methodA = trackersRef.current.A;
      if (!methodA || methodA.busy) return;
      const work = workCanvasRef.current;
      work.width = workW;
      work.height = workH;
      const ctx = work.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, workW, workH);
      const pixels = ctx.getImageData(0, 0, workW, workH);
      methodA.busy = true;
      methodA.worker.postMessage(
        { type: 'frame', time: nowMs, width: workW, height: workH, buffer: pixels.data.buffer },
        [pixels.data.buffer],
      );
    } else {
      const tracker = trackersRef.current.B;
      if (!tracker) return;
      const t0 = performance.now();
      const result = tracker.process(video, nowMs);
      handleResult(result, nowMs, performance.now() - t0);
    }
  }, [resetSignal, handleResult]);

  const running = camera.status === 'running';
  const ready = loading[method] === 'ready';
  const onFrameError = useCallback((err) => {
    console.error(err);
    setFrameError(String(err?.message ?? err));
  }, []);
  useFrameLoop(videoRef, running && ready, onFrame, onFrameError);

  // ---------------------------------------------------------------------------
  // Ringkasan untuk tampilan, diperbarui 4x per detik
  // ---------------------------------------------------------------------------
  const [view, setView] = useState({});
  useEffect(() => {
    let since = performance.now();
    const id = setInterval(() => {
      const s = sig.current;
      const now = performance.now();
      setView({
        fps: s.frames / ((now - since) / 1000),
        procMs: s.frames ? s.procMs / s.frames : 0,
        tracking: s.tracking,
        collected: s.buffer.durationSeconds(),
        analysis: s.analysis,
        bpm: s.rate.bpm,
        bpmRaw: s.rateRaw.bpm,
      });
      s.frames = 0;
      s.procMs = 0;
      since = now;
    }, 250);
    return () => clearInterval(id);
  }, []);

  // ---------------------------------------------------------------------------
  // Aksi pengguna
  // ---------------------------------------------------------------------------
  const sendToMethodA = (message) => trackersRef.current.A?.worker.postMessage(message);

  const switchMethod = (m) => {
    if (m === method) return;
    setFrameError(null);
    setMethod(m);
    resetSignal();                       // skala sinyal A dan B berbeda, jangan dicampur
    sig.current.tracking = null;
    if (m === 'A') {
      ensureMethodA();
      sendToMethodA({ type: 'recalibrate' });
    }
    if (overlayRef.current) clearOverlay(overlayRef.current);
  };

  const recalibrate = () => {
    sendToMethodA({ type: 'recalibrate' });
    resetSignal();
  };

  const moveRoi = (down, side) => {
    sendToMethodA({ type: 'moveRoi', down, side });
    resetSignal();
  };

  const downloadCsv = () => {
    const rows = sig.current.rows;
    if (!rows.length) return;
    const columns = Object.keys(rows[0]);
    const lines = [columns.join(','), ...rows.map((r) => columns.map((c) => r[c] ?? '').join(','))];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekaman_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // ---------------------------------------------------------------------------
  // Data grafik
  // ---------------------------------------------------------------------------
  const rawChartData = useCallback(() => {
    const { times, values } = sig.current.buffer.lastSeconds(P.CHART_SECONDS);
    if (times.length < 2) return null;
    const last = times[times.length - 1];
    return { times: times.map((t) => (t - last) / 1000), values };
  }, []);

  const filteredChartData = useCallback(() => {
    const a = sig.current.analysis;
    if (!a) return null;
    return { times: Array.from(a.times), values: Array.from(a.filtered), peakTimes: a.peakTimes, window: a.window };
  }, []);

  // ---------------------------------------------------------------------------
  // Tampilan
  // ---------------------------------------------------------------------------
  const analysis = view.analysis;
  const held = analysis && analysis.bpm === null;
  const collecting = running && ready && (view.collected ?? 0) < P.MIN_DATA_SECONDS;

  // Status + warnanya: idle (abu), wait (biru), ok (hijau), held (oranye), error (merah).
  let statusText = 'Kamera belum menyala';
  let statusTone = 'idle';
  if (running && frameError) {
    statusText = `Error Metode ${method}: ${frameError}`;
    statusTone = 'error';
  } else if (running && loading[method] === 'error') {
    statusText = `Model Metode ${method} gagal dimuat (lihat Console, F12)`;
    statusTone = 'error';
  } else if (running && !ready) {
    const seconds = Math.floor((performance.now() - loadStepA.since) / 1000);
    statusText = method === 'A'
      ? `Memuat Metode A: ${loadStepA.step || 'mulai'}… (${seconds} dtk)`
      : 'Memuat model pose…';
    statusTone = 'wait';
  } else if (collecting) {
    statusText = `Mengumpulkan data · ${Math.floor(view.collected ?? 0)}/${P.MIN_DATA_SECONDS} dtk`;
    statusTone = 'wait';
  } else if (running && analysis) {
    statusText = RATE_TEXT[analysis.status];
    statusTone = analysis.status === 'ok' ? 'ok' : 'held';
  }

  const fmt = (v) => (v === null || v === undefined ? '--' : v.toFixed(1));
  const trackingOk = view.tracking === 'ok';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12h4l2-5 4 10 2-5h6" />
            </svg>
          </span>
          <div>
            <h1>Respiratory Tracking</h1>
            <p className="subtitle">Laju napas dari gerak bahu · Tugas 3 IF25-40305</p>
          </div>
        </div>
        <div className="topbar-right">
          <LoadBadge label="Metode A · OpenCV.js" state={loading.A} />
          <LoadBadge label="Metode B · MediaPipe" state={loading.B} />
          <span className="privacy" title="Video diproses langsung di browser Anda dan tidak pernah dikirim ke server mana pun.">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            Diproses di browser, tanpa server
          </span>
        </div>
      </header>

      <main className="dash">
        {/* ---------------- Kiri: video + kontrol ---------------- */}
        <section className="card dash-left">
          <div className="video-wrap">
            <video ref={videoRef} playsInline muted />
            <canvas ref={overlayRef} className="overlay" />
            <canvas ref={workCanvasRef} hidden />

            {!running && (
              <div className="video-placeholder">
                <ol className="intro-steps">
                  <li>Klik <b>Mulai Kamera</b> dan izinkan akses kamera.</li>
                  <li>Duduk tegak ±60–100 cm; kedua bahu dan wajah terlihat; cahaya dari depan.</li>
                  <li>Diam dan bernapas biasa; angka muncul setelah ±15 detik.</li>
                  <li>Opsional: nyalakan <b>pemandu napas</b> untuk menguji napas lambat atau cepat.</li>
                </ol>
                <button className="primary big" onClick={camera.start} disabled={camera.status === 'requesting'}>
                  {camera.status === 'requesting' ? 'Meminta izin kamera…' : 'Mulai Kamera'}
                </button>
                {camera.error && <p className="error">{camera.error}</p>}
              </div>
            )}

            {running && (
              <>
                <div className="hud hud-top-left">
                  <span className="chip dark">{method === 'A' ? 'Metode A · klasik' : 'Metode B · pose'}</span>
                  {view.tracking && (
                    <span className={`chip dark ${trackingOk ? 'good' : 'warn'}`}>
                      <span className="dot" />{TRACKING_TEXT[view.tracking]}
                    </span>
                  )}
                </div>
                <div className="hud hud-bottom-left">
                  <span className="chip dark mono">{(view.fps ?? 0).toFixed(0)} fps · {(view.procMs ?? 0).toFixed(0)} ms</span>
                </div>
              </>
            )}
            {running && pacerBpm && <BreathPacer bpm={pacerBpm} />}
          </div>

          <div className="toolbar">
            <div className="tool">
              <span className="tool-label">Metode</span>
              <div className="segmented" role="group" aria-label="Metode tracking">
                <button className={method === 'A' ? 'active' : ''} onClick={() => switchMethod('A')}
                  title="Haar + optical flow, tanpa deep learning">A · Klasik</button>
                <button className={method === 'B' ? 'active' : ''} onClick={() => switchMethod('B')}
                  disabled={loading.B === 'error'} title="MediaPipe Pose, landmark bahu 11 dan 12">B · Pose</button>
              </div>
            </div>
            <div className="tool">
              <span className="tool-label">Pemandu napas</span>
              <div className="segmented">
                {P.PACER_RATES.map((r) => (
                  <button key={r} className={pacerBpm === r ? 'active' : ''} onClick={() => setPacerBpm(r)}>{r}</button>
                ))}
                <button className={pacerBpm === null ? 'active' : ''} onClick={() => setPacerBpm(null)}>Mati</button>
              </div>
            </div>
            <div className="tool tool-actions">
              <button onClick={resetSignal} disabled={!running}>Reset</button>
              <button onClick={downloadCsv} disabled={!running}>CSV</button>
            </div>
          </div>

          {method === 'A' && running && (
            <details className="advanced">
              <summary>Pengaturan lanjutan Metode A</summary>
              <div className="toolbar">
                <span className="tool-label">ROI bahu</span>
                <button onClick={recalibrate}>Cari ulang bahu</button>
                <button onClick={() => moveRoi(-0.1, 0)} aria-label="ROI ke atas">▲</button>
                <button onClick={() => moveRoi(0.1, 0)} aria-label="ROI ke bawah">▼</button>
                <button onClick={() => moveRoi(0, -0.1)}>Ke dalam</button>
                <button onClick={() => moveRoi(0, 0.1)}>Ke luar</button>
              </div>
            </details>
          )}
        </section>

        {/* ---------------- Kanan: angka + grafik ---------------- */}
        <section className="dash-right">
          <div className={`card bpm-card tone-${statusTone}`}>
            <div className="bpm-row">
              <div>
                <span className="card-label">Laju napas</span>
                <div className="bpm">
                  <span className="bpm-value">{view.bpm ? view.bpm.toFixed(0) : '--'}</span>
                  <span className="bpm-unit">napas/menit</span>
                </div>
              </div>
              <span className={`status-chip tone-${statusTone}`}><span className="dot" />{statusText}</span>
            </div>
            {collecting && (
              <div className="progress" aria-hidden="true">
                <div style={{ width: `${Math.min(100, ((view.collected ?? 0) / P.MIN_DATA_SECONDS) * 100)}%` }} />
              </div>
            )}
            <p className="hint">Duduk tegak · bahu &amp; wajah terlihat · cahaya dari depan · diam saat mengukur</p>
          </div>

          <div className="stats">
            <Stat label="Tanpa preprocessing" value={fmt(view.bpmRaw)} hint="data sama" />
            <Stat label="FPS proses" value={running ? (view.fps ?? 0).toFixed(0) : '–'} hint="frame per detik" />
            <Stat label="Sumber" value={analysis?.source ?? '–'} hint="puncak / FFT" />
            <Stat label="Waktu proses" value={running ? (view.procMs ?? 0).toFixed(1) : '–'} hint="ms per frame" />
          </div>

          <div className="card charts">
            <SignalChart getData={rawChartData} seconds={P.CHART_SECONDS} color="var(--muted)"
              title="Sinyal mentah · s(t) = −posisi bahu" />
            <SignalChart getData={filteredChartData} seconds={P.CHART_SECONDS}
              title="Setelah preprocessing · detrend + band-pass 0.1–0.7 Hz  (● puncak, arsir = jendela analisis)" />
          </div>
        </section>
      </main>
    </div>
  );
}

function Stat({ label, value, hint, tone }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-hint">{hint}</span>
    </div>
  );
}

function LoadBadge({ label, state }) {
  const text = { idle: 'dimuat saat dipilih', loading: 'memuat…', ready: 'siap', error: 'gagal' }[state];
  return <span className={`badge ${state}`}><span className="dot" />{label}: {text}</span>;
}
