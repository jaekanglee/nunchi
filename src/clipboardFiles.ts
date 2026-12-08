// Finder·탐색기에서 복사한 파일은 붙여넣기 이벤트에 경로가 오지 않아 OS 클립보드 형식에서 직접 읽는다.
import { fileURLToPath } from 'node:url';

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// macOS NSFilenamesPboardType: <array><string>경로</string>...</array> 형태의 plist
export function parseFilenamesPlist(xml: string): string[] {
  return [...xml.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => unescapeXml(m[1])).filter(Boolean);
}

// Linux text/uri-list, macOS public.file-url: 한 줄에 URI 하나, #은 주석
export function parseUriList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('file://'))
    .map((l) => fileURLToPath(l));
}
