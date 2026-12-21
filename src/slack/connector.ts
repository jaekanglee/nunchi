// Slack 연결 시도를 관리한다. 연결은 시간 제한 없이 멈출 수 있어서(닿지 않는 서버 주소) 사용자가 다시 연결을 누른다.
// 이벤트는 지금 쓰는 연결(live) 하나만 받는다. 새 연결이 붙기 전까지는 이전 연결이 받아 메시지를 놓치지 않고,
// 늦게 붙은 옛 시도는 끊고 버려서 같은 메시지를 두 번 처리(자동 전송 두 번)하지 않는다.
export function createConnector<G>(open: (isLive: () => boolean) => Promise<G>, stop: (g: G) => Promise<unknown>) {
  let attempt = 0; // 가장 최근 시도 번호
  let live = 0; // 지금 이벤트를 받는 연결의 시도 번호 (0이면 없음)
  let connecting = false; // 가장 최근 시도가 아직 안 끝났는지
  let current: G | undefined;

  const quietStop = (g: G) => void stop(g).catch((err) => console.error('[slack] 연결 종료 실패', err));

  return {
    // 붙은 연결을 돌려준다. 더 나중 시도에 밀렸으면 undefined
    async connect(): Promise<G | undefined> {
      const my = ++attempt;
      connecting = true;
      try {
        const g = await open(() => live === my);
        if (my !== attempt) {
          quietStop(g);
          return undefined;
        }
        const old = current;
        current = g;
        live = my;
        if (old !== undefined) quietStop(old);
        return g;
      } finally {
        if (my === attempt) connecting = false;
      }
    },
    get connecting(): boolean {
      return connecting;
    },
  };
}
