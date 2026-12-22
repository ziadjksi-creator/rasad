import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';
import type { DecodeReply, DecodeRequest } from './decode.worker';
import { buzz, lookupMany, useLayer } from './bridge';
import { Camera, Flashlight, Loader2, Trash2, X } from './icons';

// One decoder for the app's life: started ahead of time, so the first scan does not wait for it
let decoder: Worker | null = null;
export function warmDecoder(): Worker {
  return (decoder ??= new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' }));
}

const APK_WITH_CAMERA = 9;
const APK_URL = 'https://github.com/ziadjksi-creator/rasad/releases/latest/download/rasad.apk';

export function Scanner({ onClose, onCode }: { onClose: () => void; onCode: (code: string) => void }) {
  useLayer(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'on' | 'denied' | 'old-apk'>('starting');
  const [many, setMany] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const manyRef = useRef(many);
  manyRef.current = many;
  const track = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const worker = warmDecoder();
    let candidate = '';
    let ignore = '';
    let frame = 0;

    /** The next camera frame, never the same one twice. */
    const nextFrame = (v: HTMLVideoElement): Promise<void> =>
      new Promise((done) => {
        if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(() => done());
        else setTimeout(done, 33);
      });
    const decode = (msg: DecodeRequest): Promise<DecodeReply> =>
      new Promise((done) => {
        worker.onmessage = (e: MessageEvent<DecodeReply>) => done(e.data);
        worker.postMessage(msg, [msg.image.data.buffer]);
      });

    const loop = async (v: HTMLVideoElement): Promise<void> => {
      while (!stopped) {
        await nextFrame(v);
        if (stopped || !v.videoWidth) continue;
        // Only the band inside the frame: faster, and never reads the neighbour's barcode.
        // Two quick passes on a small picture, then a careful one at full detail.
        const deep = ++frame % 3 === 0;
        const w = Math.round(v.videoWidth * 0.94);
        const h = Math.round(v.videoHeight * (deep ? 0.42 : 0.24));
        const scale = Math.min(1, (deep ? 1280 : 800) / w);
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        ctx.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
        const hit = await decode({ image: ctx.getImageData(0, 0, canvas.width, canvas.height), deep });
        if (stopped) return;
        let code = hit.text;
        if (!code) continue;
        // EAN-13/UPC-A carry a check digit and are accepted at once; short or free-form codes need a second equal read
        const checked = /^\d{12,13}$/.test(code) && /EAN-?13|UPC-?A/i.test(hit.format);
        if (/^0\d{12}$/.test(code)) code = code.slice(1); // UPC-A read as EAN-13
        const sure = checked || code === candidate;
        candidate = code;
        if (!sure || code === ignore) continue;
        ignore = code;
        buzz([40, 30, 40]);
        if (!manyRef.current) {
          stopped = true;
          onCode(code);
          return;
        }
        setCodes((c) => (c.includes(code) ? c : [code, ...c]));
      }
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        track.current = stream.getVideoTracks()[0];
        const can = (track.current.getCapabilities?.() || {}) as { torch?: boolean; focusMode?: string[]; zoom?: { min: number; max: number } };
        if (can.torch) setTorch(false);
        // Phones cannot focus on something held very close: a little zoom lets the code fill the frame from further away
        const tune: Record<string, unknown> = {};
        if (can.focusMode?.includes('continuous')) tune.focusMode = 'continuous';
        if (can.zoom && can.zoom.max >= 2) {
          tune.zoom = Math.max(can.zoom.min, 1.7);
          setZoom(1.7);
        }
        if (Object.keys(tune).length) void track.current.applyConstraints({ advanced: [tune as MediaTrackConstraintSet] }).catch(() => undefined);
        video.current!.srcObject = stream;
        await video.current!.play();
        setState('on');
        void loop(video.current!);
      } catch {
        const old = Capacitor.isNativePlatform() && Number((await NativeApp.getInfo()).build) < APK_WITH_CAMERA;
        if (!stopped) setState(old ? 'old-apk' : 'denied');
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const toggleTorch = (): void => {
    const on = !torch;
    void track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).then(() => setTorch(on)).catch(() => undefined);
  };

  const toggleZoom = (): void => {
    const z = zoom === 1 ? 1.7 : 1;
    void track.current?.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }).then(() => setZoom(z)).catch(() => undefined);
  };

  return (
    <div className="ph-scan" role="dialog" aria-label="مسح الباركود">
      <video ref={video} playsInline muted />
      <div className="ph-scan-top">
        <button type="button" aria-label="إغلاق الماسح" onClick={onClose}><X size={22} /></button>
        <div className="ph-seg">
          <button type="button" data-on={!many || undefined} onClick={() => setMany(false)}>صنف واحد</button>
          <button type="button" data-on={many || undefined} onClick={() => setMany(true)}>عدة أصناف</button>
        </div>
        {torch === null ? <span style={{ width: 44 }} /> : (
          <button type="button" aria-label="الكشاف" data-on={torch || undefined} onClick={toggleTorch}><Flashlight size={20} /></button>
        )}
      </div>

      {state === 'starting' && <div className="ph-scan-msg"><Loader2 className="ph-spin" /> جارٍ فتح الكاميرا</div>}
      {state === 'on' && <div className="ph-scan-frame"><i /></div>}
      {state === 'on' && zoom !== null && <button type="button" className="ph-zoom" aria-label="تقريب الكاميرا" onClick={toggleZoom}>{zoom === 1 ? '1×' : '1.7×'}</button>}
      {state === 'denied' && (
        <div className="ph-scan-msg"><Camera /> الكاميرا غير مسموحة. فعّل إذن الكاميرا للتطبيق من إعدادات الهاتف ثم افتح الماسح من جديد.</div>
      )}
      {state === 'old-apk' && (
        <div className="ph-scan-msg"><Camera /> الكاميرا تحتاج تثبيت النسخة الجديدة مرة واحدة. بياناتك تبقى كما هي.
          <a href={APK_URL} target="_blank" rel="noreferrer">تحميل النسخة الجديدة</a></div>
      )}

      <div className="ph-scan-bottom">
        {!many || codes.length === 0 ? (
          <p>{many ? 'مرّر الأصناف واحداً بعد الآخر' : 'ضع الباركود داخل الإطار'}</p>
        ) : (
          <>
            <ul>{codes.map((c) => (
              <li key={c}><span dir="ltr">{c}</span>
                <button type="button" aria-label={`حذف ${c}`} onClick={() => setCodes(codes.filter((x) => x !== c))}><Trash2 size={16} /></button></li>
            ))}</ul>
            <button type="button" className="ph-primary" onClick={() => { onClose(); void lookupMany(codes); }}>افحص {codes.length} باركود</button>
          </>
        )}
      </div>
    </div>
  );
}
