import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { toast } from './toast';

async function toBase64(blob: Blob): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

/** Android WebView cannot download blobs: write the file and open the share sheet instead. */
export async function shareBlob(filename: string, blob: Blob): Promise<void> {
  let uri: string;
  try {
    ({ uri } = await Filesystem.writeFile({ path: filename, data: await toBase64(blob), directory: Directory.Cache }));
  } catch {
    toast('تعذر حفظ الملف على الهاتف');
    return;
  }
  // Rejects when the user just closes the sheet
  await Share.share({ title: filename, files: [uri], dialogTitle: 'حفظ أو مشاركة الملف' }).catch(() => undefined);
}

export const canShare = (): boolean => Capacitor.isNativePlatform();
