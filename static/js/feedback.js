// ---- 크기 조절 ----
// handle을 드래그하면 CSS 변수(cssVar)를 바꾸고, 다음 실행 때도 쓰게 저장한다. 더블클릭하면 기본값
const savedSize = (cssVar) => Number(localStorage.getItem(`size${cssVar}`)) || null;
function applySize(cssVar, px) { document.documentElement.style.setProperty(cssVar, `${px}px`); }
function makeResizer(handle, cssVar, fallback, min, widthAt, maxFn) {
  handle.onpointerdown = (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging'); document.body.classList.add('resizing');
    handle.onpointermove = (ev) => {
      const px = Math.round(Math.min(Math.max(widthAt(ev.clientX), min), Math.max(min, maxFn())));
      applySize(cssVar, px); localStorage.setItem(`size${cssVar}`, px);
    };
    handle.onpointerup = () => {
      handle.onpointermove = null;
      handle.classList.remove('dragging'); document.body.classList.remove('resizing');
    };
  };
  handle.ondblclick = () => { applySize(cssVar, fallback); localStorage.removeItem(`size${cssVar}`); };
}
for (const v of ['--side-w', '--sum-w']) if (savedSize(v)) applySize(v, savedSize(v));

// ---- 공통 로딩 ----
// 진행 중인 작업이 하나라도 있으면 상단 진행 바를 보인다
let busyCount = 0;
const busy = (d) => { busyCount = Math.max(0, busyCount + d); $('progress').hidden = busyCount === 0; };
const errText = (err) => String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const spinner = () => el('span', { className: 'spinner' });
let toastTimer;
function toast(text, kind = '') {
  $('toast').className = `toast ${kind}`; $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').hidden = true), kind === 'err' ? 5000 : 1800);
}
// 버튼을 "스피너 + label" 로딩 상태로 바꾸고 fn을 실행한다. 실패는 빨간 토스트로 알리고 다시 던진다
async function withLoading(btn, label, fn) {
  const before = [...btn.childNodes];
  btn.disabled = true; btn.classList.add('loading'); btn.replaceChildren(spinner(), label);
  busy(1);
  try { return await fn(); }
  catch (err) { toast(errText(err), 'err'); throw err; }
  finally { busy(-1); btn.disabled = false; btn.classList.remove('loading'); btn.replaceChildren(...before); }
}
// 결과를 따로 처리할 필요 없는 버튼용 (실패는 토스트로 이미 알림)
const act = (btn, label, fn) => withLoading(btn, label, fn).catch(() => {});
// 엔진이 알려준 진행 중 상태로 그리는 버튼 (화면을 다시 그려도 유지된다)
const loadingButton = (label, cls = 'btn') => el('button', { className: `${cls} loading`, disabled: true }, spinner(), label);
const isBusy = (kind, key) => state.timers?.[kind]?.includes(key);
