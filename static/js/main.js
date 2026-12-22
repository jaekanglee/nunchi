// 처음 켰을 때 준비가 안 됐으면 설정 화면부터
if (!FLOAT) loadSetup().then((s) => { if (!s.running && !(s.tokens && s.persona)) $('setup').hidden = false; });
api.onToast((text) => toast(text));
api.onSound(() => {
  chime.currentTime = 0;
  void chime.play().catch(() => {});
});
api.onChange(refresh);
refresh();
// SSH에서 ctl로 바꾼 설정도 화면에 반영되도록 주기적으로 새로 읽는다 (대화 상세는 Slack 호출이라 제외)
setInterval(async () => { state = await api.getState(); renderTop(); }, 30000);
