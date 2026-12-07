// Local file helpers: the user's own data is saved with a download link and read with a file input.
// Nothing is uploaded anywhere.
import { LIMITS } from '../storage/project';

export function downloadText(name: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeName(s: string): string {
  return (s.normalize('NFKD').replace(/[^\p{L}\p{N}._ -]+/gu, '').trim().replace(/\s+/g, '_') || 'project').slice(0, 80);
}

export async function readTextFile(file: File, maxBytes = LIMITS.fileBytes * 1.4): Promise<string> {
  if (file.size > maxBytes) throw new Error(`file too large (${Math.round(file.size / 1024)} KiB)`);
  return file.text();
}
