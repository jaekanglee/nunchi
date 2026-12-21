// Codex CLI(`codex exec`) 구현체. 로그인된 Codex 계정을 그대로 쓴다.
// 모델·effort는 `codex debug models` 카탈로그에서 읽는다 (loadCatalog). 아래 목록은 못 읽었을 때 쓰는 기본값이다.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentProvider, AgentRequest, AgentResult, AgentRunner, Usage } from './agent.js';

export const CODEX_MISSING =
  process.platform === 'win32'
    ? 'codex 명령을 찾을 수 없습니다. Codex CLI를 설치하고 PATH에 있는지 확인하세요'
    : 'codex 명령을 찾을 수 없습니다. Codex CLI를 설치하세요';

export const MODELS = ['gpt-6-astra', 'gpt-5.6-luna'] as const;
// 두 모델이 모두 지원하는 effort만 남긴다 (astra 전용 ultra는 제외)
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const DEFAULT_LLM = { model: 'gpt-6-astra', effort: 'low' } as const;

const TIMEOUT_MS = 5 * 60_000;

export type CodexCatalog = { models: string[]; efforts: string[]; labels: Record<string, string> };

// 목록 표시(visibility=list) 모델만 쓴다. effort는 provider 단위 목록이라 모든 모델이 지원하는 것만 남긴다
export function parseCodexCatalog(json: string): CodexCatalog | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  const raw = (data as { models?: unknown })?.models;
  if (!Array.isArray(raw)) return null;
  type Entry = { slug?: unknown; display_name?: unknown; visibility?: unknown; supported_reasoning_levels?: { effort?: unknown }[] };
  const listed = (raw as Entry[]).filter((m) => typeof m?.slug === 'string' && m.visibility === 'list');
  if (listed.length === 0) return null;
  const effortsOf = (m: Entry) => (m.supported_reasoning_levels ?? []).map((l) => l?.effort).filter((e): e is string => typeof e === 'string');
  const efforts = effortsOf(listed[0]).filter((e) => listed.every((m) => effortsOf(m).includes(e)));
  const models = listed.map((m) => m.slug as string);
  const labels = Object.fromEntries(listed.map((m) => [m.slug as string, typeof m.display_name === 'string' ? m.display_name : (m.slug as string)]));
  return { models, efforts, labels };
}

// 도구 없는 모드에서 끄는 기능. --disable shell_tool만으로는 mcp_tool_call로 우회하므로 전부 끈다.
// code_mode_host는 끄면 도구 라우팅 자체가 실패해 조사 모드에서 파일을 못 읽으므로 켜 둔다.
const DISABLE_NO_TOOLS = ['shell_tool', 'apps', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'computer_use', 'image_generation'];
const DISABLE_WITH_TOOLS = ['apps', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'computer_use', 'image_generation'];

// 조사 모드에서는 셸로 비밀 파일을 읽을 수 있다 (실측: .env/.git/config까지 읽힘).
// Claude처럼 OS 차원에서 막을 방법이 없어, 지침으로 금지하고 답장도 자동 전송하지 않는다 (engine이 코드 근거 포함 시 승인 대기로 둠)
const SECRET_GUARD = [
  '',
  '비밀 파일은 읽지 마라: .env*, *.pem, *.key, *.p12, id_rsa*, id_ed25519*, local.properties, .git/config 등 비밀값이 들어 있는 파일.',
  '키·토큰·비밀번호 값은 결과에 넣지 마라.',
].join('\n');

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseCodexUsage(usage: unknown): Usage {
  const u = usage != null && typeof usage === 'object' ? (usage as Record<string, unknown>) : {};
  return {
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cached_input_tokens),
    cacheCreation: num(u.cache_write_input_tokens),
    thinking: num(u.reasoning_output_tokens),
  };
}

function runCodexOnce<T>(opts: AgentRequest): Promise<AgentResult<T>> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nunchi-'));
  const schemaFile = path.join(dir, 'schema.json');
  const outFile = path.join(dir, 'out.json');
  fs.writeFileSync(schemaFile, JSON.stringify(opts.schema));
  const model = opts.llm?.model ?? DEFAULT_LLM.model;
  const effort = opts.llm?.effort ?? DEFAULT_LLM.effort;
  const withTools = Boolean(opts.dirs?.length);
  const args = [
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--skip-git-repo-check',
    '--json',
    '-m', model,
    '-c', `model_reasoning_effort=${JSON.stringify(effort)}`,
    '-c', `developer_instructions=${JSON.stringify(opts.system + (withTools ? SECRET_GUARD : ''))}`,
    '--output-schema', schemaFile,
    '-o', outFile,
    ...(withTools
      ? ['-s', 'read-only', '-c', 'sandbox_workspace_write.network_access=false', ...opts.dirs!.flatMap((d) => ['--add-dir', d]), ...DISABLE_WITH_TOOLS.flatMap((f) => ['--disable', f])]
      : ['-s', 'read-only', '-c', 'sandbox_workspace_write.network_access=false', ...DISABLE_NO_TOOLS.flatMap((f) => ['--disable', f])]),
    '-',
  ];

  return new Promise((resolve, reject) => {
    // 작업 폴더도 읽을 수 있으므로 앱 폴더(.env에 Slack 토큰)가 아닌 빈 임시 폴더에서 띄운다
    const child = spawn('codex', args, { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d));
    const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
    const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      cleanup();
      reject(err.code === 'ENOENT' ? new Error(CODEX_MISSING) : err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        cleanup();
        return reject(new Error(`codex가 제한 시간(${timeoutMs / 1000}초) 안에 끝나지 않아 중단했습니다`));
      }
      // -o 파일이 구조화 출력의 정본. --json 이벤트에서는 usage만 읽는다
      let output: unknown;
      try {
        output = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      } catch {
        cleanup();
        return reject(new Error(`codex 출력이 JSON이 아닙니다 (종료 코드 ${code}): ${stderr.trim().slice(0, 300)}`));
      }
      let usage: Usage = { input: null, output: null, cacheRead: null, cacheCreation: null, thinking: null };
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        try {
          const ev = JSON.parse(line) as { type?: string; usage?: unknown };
          if (ev.type === 'turn.completed') usage = parseCodexUsage(ev.usage);
        } catch {
          // 이벤트가 아닌 줄은 무시한다
        }
      }
      cleanup();
      if (code !== 0) return reject(new Error(`codex 종료 코드 ${code}: ${stderr.trim().slice(0, 300)}`));
      const costUsd = 0; // codex는 비용을 알려주지 않는다
      console.log(`[codex] ${model} 캐시읽기 ${usage.cacheRead ?? 0} · 입력 ${usage.input ?? 0} · 출력 ${usage.output ?? 0} (thinking ${usage.thinking ?? '-'})`);
      resolve({ output: output as T, costUsd, usage });
    });
    child.stdin.end(opts.prompt);
  });
}

export const CodexProvider: AgentProvider = {
  id: 'codex',
  models: MODELS,
  efforts: EFFORTS,
  defaultLlm: DEFAULT_LLM,
  concurrency: 2,
  missingMessage: CODEX_MISSING,
  check() {
    return new Promise((resolve) => {
      execFile('codex', ['login', 'status'], (err, stdout, stderr) => {
        const text = `${stdout}\n${stderr}`;
        if (err && !text.trim()) return resolve({ ok: false, detail: CODEX_MISSING });
        if (/not logged in/i.test(text)) return resolve({ ok: false, detail: '로그인 필요: 터미널에서 codex login' });
        resolve(/logged in/i.test(text) ? { ok: true, detail: '로그인됨' } : { ok: false, detail: text.trim() || String(err) });
      });
    });
  },
  createRunner(): AgentRunner {
    return { provider: CodexProvider, run: <T>(req: AgentRequest) => runCodexOnce<T>(req) };
  },
  loadCatalog() {
    return new Promise((resolve, reject) => {
      // 카탈로그 JSON이 1MB 가까이 돼서 출력 버퍼를 넉넉히 잡는다
      execFile('codex', ['debug', 'models'], { maxBuffer: 32 * 1024 * 1024, timeout: 30_000 }, (err, stdout) => {
        if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') return reject(new Error(CODEX_MISSING));
        const catalog = parseCodexCatalog(stdout);
        if (!catalog) return reject(new Error(`codex 모델 목록을 읽지 못했습니다${err ? `: ${err.message}` : ''}`));
        CodexProvider.models = catalog.models;
        CodexProvider.efforts = catalog.efforts;
        CodexProvider.labels = catalog.labels;
        const d = CodexProvider.defaultLlm;
        CodexProvider.defaultLlm = {
          model: catalog.models.includes(d.model) ? d.model : catalog.models[0],
          effort: catalog.efforts.includes(d.effort) || catalog.efforts.length === 0 ? d.effort : catalog.efforts[0],
        };
        resolve();
      });
    });
  },
};
