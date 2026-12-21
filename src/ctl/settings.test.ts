import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RISK_PRESETS, SETTINGS, parseDirs, parseGroups, parseKeywordMap, thresholdsFrom, validateSetting, validEffortsFor, validModelsFor } from './settings.js';
import { DEFAULT_THRESHOLDS } from '../responder/policy.js';

test('허용된 키·값만 통과', () => {
  assert.equal(validateSetting('sendMode', 'auto'), null);
  assert.equal(validateSetting('paused', 'on'), null);
  assert.equal(validateSetting('model', 'claude-opus-5-5'), null);
  assert.match(validateSetting('sendMode', 'yolo')!, /쓸 수 없는 값/);
  assert.match(validateSetting('foo', 'on')!, /알 수 없는 설정/);
});

test('agent provider: claude/codex만, 모델·effort는 provider별로만 허용', () => {
  assert.equal(SETTINGS.agent.fallback, 'claude');
  assert.equal(validateSetting('agent', 'codex'), null);
  assert.equal(validateSetting('agent', 'codex', 'codex'), null);
  assert.match(validateSetting('agent', 'gpt')!, /쓸 수 없는 값/);
  assert.deepEqual([...validModelsFor('codex')], ['gpt-6-astra', 'gpt-5.6-luna']);
  assert.ok(validEffortsFor('codex').includes('xhigh'));
  assert.equal(validateSetting('model', 'gpt-6-astra', 'codex'), null);
  assert.match(validateSetting('model', 'claude-sonnet-5-5', 'codex')!, /쓸 수 없는 값/);
  assert.match(validateSetting('model', 'gpt-6-astra', 'claude')!, /쓸 수 없는 값/);
  assert.equal(validateSetting('judgeModel', 'off', 'codex'), null);
  assert.equal(validateSetting('draftEffort', 'xhigh', 'codex'), null);
  assert.match(validateSetting('draftEffort', 'xhigh', 'claude')!, /쓸 수 없는 값/);
});

test('그룹 멘션 설정: S로 시작하는 ID 목록 또는 none', () => {
  assert.equal(validateSetting('mentionGroups', 'S0GROUP0001'), null);
  assert.equal(validateSetting('mentionGroups', 'S0GROUP0001,S0GROUP0002'), null);
  assert.equal(validateSetting('mentionGroups', 'none'), null);
  assert.match(validateSetting('mentionGroups', 'U123')!, /쓸 수 없는 값/);
  assert.deepEqual(parseGroups('S1,S2'), ['S1', 'S2']);
  assert.deepEqual(parseGroups('none'), []);
});

test('타이밍 설정: 범위 안의 정수 초만', () => {
  assert.equal(validateSetting('urgentDelaySec', '10'), null);
  assert.equal(validateSetting('autoSendMinSec', '0'), null);
  assert.match(validateSetting('urgentDelaySec', '1')!, /3~600/);
  assert.match(validateSetting('batchDelaySec', '1.5')!, /정수/);
  assert.match(validateSetting('autoSendMaxSec', '99999')!, /0~3600/);
});

test('자동 전송 기준 설정', () => {
  assert.equal(validateSetting('autoCategories', '인사/잡담,정보질문'), null);
  assert.equal(validateSetting('autoCategories', 'none'), null);
  assert.match(validateSetting('autoCategories', '민감')!, /쓸 수 없는 값/);
  assert.equal(validateSetting('autoMinConfidence', '75'), null);
  assert.match(validateSetting('autoMinConfidence', '0.8')!, /정수\(%\)/);
  assert.match(validateSetting('escalateRisk', '0')!, /1~100/);
  const get = (k: string) => SETTINGS[k].fallback;
  assert.deepEqual(thresholdsFrom(get), DEFAULT_THRESHOLDS);
});

test('코드 탐색 모델: 기본은 Haiku, 모델 목록 안에서만', () => {
  assert.equal(SETTINGS.codeModel.fallback, 'claude-haiku-5-5');
  assert.equal(validateSetting('codeModel', 'claude-sonnet-5-5'), null);
  assert.match(validateSetting('codeModel', 'off')!, /쓸 수 없는 값/);
});

test('프로젝트 폴더: 줄마다 절대 경로 하나, 없으면 none', () => {
  assert.equal(validateSetting('projectDirs', 'none'), null);
  assert.equal(validateSetting('projectDirs', '/Users/me/rider-app'), null);
  assert.equal(validateSetting('projectDirs', '/Users/me/rider app\n/Users/me/server'), null);
  assert.equal(validateSetting('projectDirs', 'C:\\work\\rider-app'), null);
  assert.match(validateSetting('projectDirs', 'rider-app')!, /쓸 수 없는 값/);
  assert.match(validateSetting('projectDirs', '/a\n\n/b')!, /쓸 수 없는 값/);
  assert.match(validateSetting('projectDirs', '')!, /쓸 수 없는 값/);
  assert.deepEqual(parseDirs('/a\n/b c'), ['/a', '/b c']);
  assert.deepEqual(parseDirs('none'), []);
});

test('내 지침: 여러 줄 2000자까지, 공백으로 시작하면 안 되고, 없으면 none', () => {
  assert.equal(SETTINGS.myGuide.fallback, 'none');
  assert.equal(validateSetting('myGuide', '배포 일정은 확답하지 않는다\n\n- 금요일 오후 질문은 월요일로'), null);
  assert.equal(validateSetting('myGuide', 'a'.repeat(2000)), null);
  assert.match(validateSetting('myGuide', 'a'.repeat(2001))!, /쓸 수 없는 값/);
  assert.match(validateSetting('myGuide', ' 앞 공백')!, /쓸 수 없는 값/);
});

test('프로젝트 키워드: 폴더 경로별 키워드 목록(JSON), 키워드는 40자 이내', () => {
  assert.equal(SETTINGS.projectKeywords.fallback, '{}');
  assert.equal(validateSetting('projectKeywords', '{}'), null);
  assert.equal(validateSetting('projectKeywords', JSON.stringify({ '/Users/me/shop': ['쇼핑몰', 'shop-api'], 'C:\\work\\x': [] })), null);
  assert.match(validateSetting('projectKeywords', '{깨짐')!, /쓸 수 없는 값/);
  assert.match(validateSetting('projectKeywords', '[]')!, /쓸 수 없는 값/);
  assert.match(validateSetting('projectKeywords', JSON.stringify({ shop: ['a'] }))!, /쓸 수 없는 값/);
  assert.match(validateSetting('projectKeywords', JSON.stringify({ '/a': [' '] }))!, /쓸 수 없는 값/);
  assert.match(validateSetting('projectKeywords', JSON.stringify({ '/a': ['a'.repeat(41)] }))!, /쓸 수 없는 값/);
  assert.deepEqual(parseKeywordMap('{"\/a":["x"]}'), { '/a': ['x'] });
  assert.deepEqual(parseKeywordMap('{깨짐'), {});
});

test('자동 전송할 대화 종류: 기본은 DM·그룹 DM·채널 스레드 모두, 목록 안에서만', () => {
  assert.equal(SETTINGS.autoTargets.fallback, 'dm,group_dm,channel');
  assert.equal(validateSetting('autoTargets', 'channel'), null);
  assert.equal(validateSetting('autoTargets', 'none'), null);
  assert.match(validateSetting('autoTargets', 'dm,email')!, /쓸 수 없는 값/);
});

test('자동 전송 프리셋: 보통은 기본값, 값은 설정 범위 안, 신중→적극으로 느슨해짐', () => {
  assert.deepEqual(RISK_PRESETS.map((p) => p.label), ['신중', '보통', '적극']);
  const [careful, normal, bold] = RISK_PRESETS;
  for (const [k, v] of Object.entries(normal.values)) assert.equal(v, SETTINGS[k].fallback, k);
  for (const p of RISK_PRESETS) {
    for (const [k, v] of Object.entries(p.values)) assert.equal(validateSetting(k, v), null, `${p.label} ${k}`);
    assert.ok(Number(p.values.autoMaxRisk) <= Number(p.values.escalateRisk), p.label);
  }
  for (const [a, b] of [[careful, normal], [normal, bold]]) {
    assert.ok(Number(a.values.autoMaxRisk) < Number(b.values.autoMaxRisk));
    assert.ok(Number(a.values.escalateRisk) < Number(b.values.escalateRisk));
    assert.ok(Number(a.values.autoMinConfidence) > Number(b.values.autoMinConfidence));
  }
});

test('자동 퇴근 시각: HH:MM(24시간) 또는 none', () => {
  for (const v of ['19:00', '00:00', '23:59', 'none']) assert.equal(validateSetting('autoOffAt', v), null, v);
  for (const v of ['25:00', '7:00', '19:60', '']) assert.ok(validateSetting('autoOffAt', v), v);
});

test('알림 소리: on(소리) 또는 off(무음), 기본은 소리', () => {
  assert.equal(SETTINGS.notifySound.fallback, 'on');
  assert.equal(validateSetting('notifySound', 'off'), null);
  assert.match(validateSetting('notifySound', 'loud')!, /쓸 수 없는 값/);
});
