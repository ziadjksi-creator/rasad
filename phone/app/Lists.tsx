/** A list for each client, and the backup that carries all of them to another phone. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '../engine/projects';
import { ask } from '../net';
import { toast } from '../toast';
import { api, buzz, changed, num, saveFile, useChanged, useLayer } from './bridge';
import { Check, Download, Loader2, Pencil, Plus, Trash2, Upload } from './icons';

interface All { current: string; list: Project[] }
export function ListsScreen({ onClose, onSwitched }: { onClose: () => void; onSwitched: () => void }) {
  useLayer(onClose);
  const [all, setAll] = useState<All | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const [drop, setDrop] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => void api<All>('/api/projects').then(setAll).catch((e: Error) => toast(e.message)), []);
  useEffect(load, [load]);
  useChanged(load);
  const act = async (what: string, body: object, moved = false): Promise<void> => {
    buzz();
    setBusy(what);
    try {
      const r = await api<All>('/api/projects', body);
      setAll(r);
      setEdit(null);
      setDrop(null);
      if (moved) { changed(); onSwitched(); toast(`أنت الآن في "${r.list.find((p) => p.id === r.current)?.name}"`); }
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  };
  const save = async (): Promise<void> => {
    setBusy('save');
    try {
      const r = await ask('GET', '/api/backup');
      if (!r.blob) throw new Error((r.body as { error?: string })?.error || 'تعذر حفظ النسخة');
      await saveFile(`rasad-backup-${new Date().toLocaleDateString('en-CA')}.gz`, r.blob);
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  };
  const bring = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    setBusy('bring');
    try {
      const { lists } = await api<{ lists: number }>('/api/backup', f);
      toast(`رجعت ${num(lists)} قائمة من النسخة، افتح التي تريدها`);
      load();
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <div className="screen" role="region" aria-label="القوائم والعملاء">
      <div className="top">القوائم والعملاء</div>
      <p className="note intro">لكل عميل قائمة وحدها بأسعارها ومتابعتها وتقريرها. منتجات المتاجر مشتركة ولا تنزل مرة أخرى.</p>
      <ul className="lists">{all?.list.map((p) => (
        <li key={p.id} data-on={p.id === all.current || undefined}>
          {edit?.id === p.id ? <form onSubmit={(e) => { e.preventDefault(); void act('edit', { do: 'rename', ...edit }); }}><input className="field" autoFocus value={edit.name} maxLength={50} aria-label="اسم القائمة" onChange={(e) => setEdit({ id: p.id, name: e.target.value })} /><button type="submit" disabled={busy !== null}>حفظ</button></form> : <>
            <button type="button" className="open" disabled={busy !== null || p.id === all.current} onClick={() => void act(p.id, { id: p.id }, true)}><b>{p.name}</b><small>{num(p.total)} صنف{p.id === all.current ? '، مفتوحة الآن' : ''}</small></button>
            {busy === p.id ? <Loader2 size={20} className="spin" /> : p.id === all.current && <Check size={20} />}
            <button type="button" aria-label={`تعديل اسم ${p.name}`} disabled={busy !== null} onClick={() => setEdit({ id: p.id, name: p.name })}><Pencil size={17} /></button>
            {p.id !== all.current && <button type="button" aria-label={`حذف ${p.name}`} disabled={busy !== null} onClick={() => setDrop(p.id)}><Trash2 size={17} /></button>}
          </>}
          {drop === p.id && <div className="ask"><span>تُحذف "{p.name}" بأسعارها ومتابعتها، ولا يمكن الرجوع.</span><button type="button" onClick={() => void act('drop', { do: 'drop', id: p.id })}>احذفها</button><button type="button" onClick={() => setDrop(null)}>رجوع</button></div>}
        </li>
      ))}</ul>
      <section className="card">
        <h3>قائمة جديدة</h3>
        <form className="type" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void act('new', { do: 'new', name }, true).then(() => setName('')); }}>
          <input value={name} maxLength={50} placeholder="اسم العميل" aria-label="اسم العميل" onChange={(e) => setName(e.target.value)} />
          <button type="submit" disabled={busy !== null || !name.trim()}>{busy === 'new' ? <Loader2 size={19} className="spin" /> : <Plus size={19} />}أضف</button>
        </form>
      </section>
      <section className="card">
        <h3>النسخة الاحتياطية</h3>
        <p>ملف واحد فيه كل القوائم بأسعارها. احفظه خارج الهاتف، لأن حذف التطبيق يحذف بياناتك. فيه تكلفتك وأسعارك، فلا ترسله لأحد.</p>
        <button type="button" className="main" disabled={busy !== null} onClick={() => void save()}>{busy === 'save' ? <Loader2 size={18} className="spin" /> : <Download size={18} />}احفظ نسخة</button>
        <input ref={file} type="file" hidden aria-label="ملف النسخة الاحتياطية" onChange={(e) => { void bring(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className="plain" disabled={busy !== null} onClick={() => file.current?.click()}>{busy === 'bring' ? <Loader2 size={17} className="spin" /> : <Upload size={17} />}استرجع من نسخة</button>
      </section>
    </div>
  );
}
