import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export async function shareFile(filename: string, base64: string, mime: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const link = document.createElement('a');
    link.href = `data:${mime};base64,${base64}`;
    link.download = filename;
    link.click();
    return;
  }
  let uri: string;
  try {
    ({ uri } = await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache }));
  } catch {
    window.dispatchEvent(new CustomEvent('rasad:toast', { detail: { kind: 'err', text: 'تعذر حفظ الملف على الهاتف' } }));
    return;
  }
  try {
    await Share.share({ title: filename, files: [uri], dialogTitle: 'حفظ أو مشاركة الملف' });
  } catch {
    // User closed the share sheet
  }
}
