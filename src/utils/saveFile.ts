import * as XLSX from 'xlsx';
import { IS_MOBILE_APP } from '../platform';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Browser: normal download. Phone: open the share sheet (save to files, WhatsApp, Drive...). */
export function saveWorkbook(wb: XLSX.WorkBook, filename: string): void {
  if (IS_MOBILE_APP) {
    const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string;
    void import('../mobile/share').then((m) => m.shareFile(filename, base64, XLSX_MIME));
    return;
  }
  XLSX.writeFile(wb, filename);
}

export function saveTextFile(content: string, filename: string): void {
  if (IS_MOBILE_APP) {
    const bytes = new TextEncoder().encode(content);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    void import('../mobile/share').then((m) => m.shareFile(filename, btoa(bin), 'text/csv'));
    return;
  }
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
