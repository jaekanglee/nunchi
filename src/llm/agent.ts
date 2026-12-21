// LLM 호출 포트. 판단·초안·요약·조사는 이 인터페이스만 본다. 구현은 provider별로 옆에 둔다 (지금은 Claude CLI)
export type Llm = { model: string; effort: string };

export type AgentRequest = {
  system: string;
  prompt: string;
  schema: object;
  llm?: Partial<Llm>;
  timeoutMs?: number; // 이 시간 안에 안 끝나면 중단하고 실패로 본다
  dirs?: string[]; // 코드를 읽을 프로젝트 폴더. 없으면 도구 없이 호출
};

// 없는 필드는 null로 둔다(DB에도 NULL로 저장)
export type Usage = {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheCreation: number | null;
  thinking: number | null;
};

export type AgentResult<T> = { output: T; costUsd: number; usage: Usage };

export interface AgentRunner {
  run<T>(req: AgentRequest): Promise<AgentResult<T>>;
  // 이 Runner를 만든 provider. 동시성 상한 같은 실행 정보는 여기서 읽는다
  readonly provider: AgentProvider;
}

export type AgentProvider = {
  id: string; // 'claude' | 'codex' | 'gemini' ...
  models: readonly string[]; // 선택 가능한 모델 목록
  efforts: readonly string[]; // 지원하는 effort 목록 (없으면 빈 배열)
  labels?: Record<string, string>; // 모델 ID → 화면에 보일 이름 (없으면 화면 기본값)
  defaultLlm: Llm;
  concurrency: number; // 동시 실행 상한 (프로세스 무게 기준)
  missingMessage: string; // 실행 파일을 못 찾을 때 안내 문구
  check(): Promise<{ ok: boolean; detail: string }>;
  createRunner(): AgentRunner;
  // CLI에서 모델 목록을 다시 읽어 models·efforts·labels를 바꾼다. 못 읽으면 reject하고 그대로 둔다
  loadCatalog?(): Promise<void>;
};

// 대화별 설정이 있으면 그것, 없으면 전역 기본값
export function resolveLlm(override: { model: string | null; effort: string | null } | undefined, global: Llm): Llm {
  return { model: override?.model ?? global.model, effort: override?.effort ?? global.effort };
}
