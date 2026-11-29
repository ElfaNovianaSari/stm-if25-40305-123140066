import { useEffect, useRef } from 'react';
import { PACER_INHALE_FRACTION } from '../params.js';

/** Lingkaran pemandu napas: membesar saat TARIK, mengecil saat BUANG (sama dengan run_local.py). */
export function BreathPacer({ bpm }) {
  const circleRef = useRef(null);
  const labelRef = useRef(null);

  useEffect(() => {
    const start = performance.now();
    let frame = 0;
    const tick = () => {
      const cycle = 60000 / bpm;
      const progress = ((performance.now() - start) % cycle) / cycle;
      const inhaling = progress < PACER_INHALE_FRACTION;
      const phase = inhaling
        ? progress / PACER_INHALE_FRACTION
        : (progress - PACER_INHALE_FRACTION) / (1 - PACER_INHALE_FRACTION);
      const size = inhaling ? (1 - Math.cos(Math.PI * phase)) / 2 : (1 + Math.cos(Math.PI * phase)) / 2;

      circleRef.current.style.transform = `scale(${0.3 + 0.7 * size})`;
      circleRef.current.className = `pacer-circle ${inhaling ? 'inhale' : 'exhale'}`;
      labelRef.current.textContent = inhaling ? 'TARIK' : 'BUANG';
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [bpm]);

  return (
    <div className="pacer" aria-hidden="true">
      <div className="pacer-ring">
        <div ref={circleRef} className="pacer-circle" />
        <span ref={labelRef} className="pacer-label" />
      </div>
      <span className="pacer-caption">pemandu {bpm}/menit</span>
    </div>
  );
}
