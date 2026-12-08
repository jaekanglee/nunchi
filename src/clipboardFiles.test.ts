import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFilenamesPlist, parseUriList } from './clipboardFiles.js';

test('macOS Finder 복사(NSFilenamesPboardType plist)에서 경로들을 꺼낸다', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
	<string>/Users/me/Desktop/보고서 &amp; 정리.pdf</string>
	<string>/Users/me/a.png</string>
</array>
</plist>`;
  assert.deepEqual(parseFilenamesPlist(xml), ['/Users/me/Desktop/보고서 & 정리.pdf', '/Users/me/a.png']);
  assert.deepEqual(parseFilenamesPlist(''), []);
});

test('text/uri-list·public.file-url에서 file:// 경로만 꺼낸다', () => {
  assert.deepEqual(parseUriList('# 주석\r\nfile:///home/me/%EB%B3%B4%EA%B3%A0%EC%84%9C.txt\r\nhttps://example.com\r\nfile:///tmp/a%20b.png'), [
    '/home/me/보고서.txt',
    '/tmp/a b.png',
  ]);
  assert.deepEqual(parseUriList('그냥 글자'), []);
});
