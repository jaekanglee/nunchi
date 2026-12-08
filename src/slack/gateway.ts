import { App, LogLevel } from '@slack/bolt';
import type { MessageEvent } from './router.js';

// User Token(xoxp)으로 Socket Mode에 연결한다. 이벤트는 "내 권한"으로 구독한 user event.
// 어떤 메시지를 처리할지는 engine이 router로 판단한다.
export async function startGateway(opts: {
  userToken: string;
  appToken: string;
  onMessage: (event: MessageEvent) => void;
}): Promise<{ app: App; myUserId: string; teamUrl: string; teamId: string; scopes: string[] }> {
  const app = new App({
    token: opts.userToken,
    appToken: opts.appToken,
    socketMode: true,
    logLevel: LogLevel.INFO,
    // 기본 ignoreSelf는 내 메시지를 버린다. 감시 스레드에서 "내가 직접 답함"을 알아야 하므로 끈다
    ignoreSelf: false,
  });

  const auth = await app.client.auth.test();
  const myUserId = auth.user_id as string;

  app.event('message', async ({ event }) => {
    opts.onMessage(event as unknown as MessageEvent);
  });

  await app.start();
  // 선택 권한(파일 첨부·리액션)이 실제로 붙었는지 화면이 알 수 있게 토큰의 권한 목록도 넘긴다
  return { app, myUserId, teamUrl: auth.url as string, teamId: auth.team_id as string, scopes: auth.response_metadata?.scopes ?? [] };
}
