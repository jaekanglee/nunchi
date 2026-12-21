// LLM provider 레지스트리. agent 설정으로 어느 구현체로 돌릴지 정한다
import type { AgentProvider } from './agent.js';
import { ClaudeProvider } from './claude.js';
import { CodexProvider } from './codex.js';

export const PROVIDERS: Record<string, AgentProvider> = {
  claude: ClaudeProvider,
  codex: CodexProvider,
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function providerById(id: string | undefined): AgentProvider {
  return (id && PROVIDERS[id]) || ClaudeProvider;
}
