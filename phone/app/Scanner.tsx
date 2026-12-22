import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { buzz, lookup, lookupMany, useLayer } from './bridge';
import { Camera, Flashlight, Loader2, Trash2, X } from './icons';

prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasmUrl : prefix + p) } });
const OPTIONS: ReaderOptions = { formats: ['EAN-13', 'EAN-8', 'UPC-A', 'UPC-E', 'Code128'], tryHarder: true, maxNumberOfSymbols: 1 };
const APK_WITH_CAMERA = 9;
const APK_URL = 'https://github.com/ziadjksi-creator/rasad/releases/latest/download/rasad.apk';

export function Scanner({ onClose }: { onClose: () => void }) {
  useLayer(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'on' | 'denied' | 'old-apk'>('starting');
  const [many, setMany] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const [torch, setTorch] = useState<boolean | null>(null);
  const manyRef = useRef(many);
  manyRef.current = many;
  const track = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let candidate = '';
    let ignore = '';

    const loop = async (): Promise<void> => {
      const v = video.current;
      if (stopped || !v) return;
      if (v.readyState >= 2 && v.videoWidth > 0) {
        // Only the band inside the frame: faster, and never reads the neighbour's barcode
        const w = v.videoWidth;
        const h = Math.round(v.videoHeight * 0.45);
        const scale = Math.min(1, 1100 / w);
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        ctx.drawImage(v, 0, (v.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
        const found = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), OPTIONS).catch(() => []);
        let code = found[0]?.text.trim() || '';
        if (/^0\d{12}$/.test(code)) code = code.slice(1); // UPC-A read as EAN-13
        if (stopped) return;
        // Two equal reads in a row, so a blurred frame never yields a wrong number
        if (code && code === candidate && code !== ignore) {
          ignore = code;
          buzz([40, 30, 40]);
          if (!manyRef.current) {
            stopped = true;
            onClose();
            void lookup(code);
            return;
          }
          setCodes((c) => (c.includes(code) ? c : [code, ...c]));
        }
        candidate = code;
      }
      setTimeout(() => void loop(), 110);
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        track.current = stream.getVideoTracks()[0];
        if ((track.current.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false);
        video.current!.srcObject = stream;
        await video.current!.play();
        setState('on');
        void loop();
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
