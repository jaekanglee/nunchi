// ---- 키워드 입력 (담당 업무·프로젝트 키워드·그룹 멘션 공용) ----
// 쉼표·줄바꿈(Enter)으로 나눠 칩으로 넣고 ×나 Backspace로 뺀다. 붙여넣기도 나눠서 넣고, 바뀔 때마다 바로 저장한다.
// origin: 'auto'(자동으로 뽑은 값) | 'edited'(직접 고친 값, revert로 자동으로 되돌림) | null
const KEYWORD_SPLIT = /[,，、\n]+/;
const splitKeywords = (text, split = KEYWORD_SPLIT) => text.split(split).map((v) => v.trim()).filter(Boolean);
function keywordInput({ values, origin = null, autoNote = '', placeholder = '', split = KEYWORD_SPLIT, normalize = (v) => v, validate = () => true, save, revert }) {
  let items = [...values];
  const input = el('input', { placeholder });
  const box = el('div', { className: 'chips' });
  const note = el('small', { className: 'kwnote' });
  const draw = () => {
    box.classList.toggle('auto', origin === 'auto');
    box.replaceChildren(...items.map((v) => el('span', { className: 'chip' }, v,
      el('button', { type: 'button', textContent: '×', title: '빼기', onclick: () => commit(items.filter((x) => x !== v)) }))), input);
    input.placeholder = items.length ? '' : placeholder;
    const revertLink = el('a', { textContent: '자동으로 되돌리기', onclick: () => revert().catch((err) => toast(errText(err), 'err')) });
    note.replaceChildren(...(origin === 'auto' ? [`${autoNote} · `] : origin === 'edited' ? ['직접 고친 값 · ', revertLink, ' · '] : []), 'Enter나 쉼표로 추가, ×로 빼기');
  };
  async function commit(next, keepFocus = true) {
    const prev = [items, origin];
    items = next;
    origin = revert ? 'edited' : null;
    draw();
    if (keepFocus) input.focus();
    try { await save(items); toast('저장했습니다. 다음 메시지부터 적용됩니다'); }
    catch (err) { [items, origin] = prev; draw(); toast(errText(err), 'err'); }
  }
  function add(text = input.value, keepFocus = true) {
    const parts = splitKeywords(text, split).map(normalize);
    input.value = '';
    if (!parts.length) return;
    const bad = parts.filter((v) => !validate(v));
    if (bad.length) { input.value = parts.join(', '); return toast(`쓸 수 없는 값: ${bad.join(', ')}`, 'err'); }
    const seen = new Set(items.map((v) => v.toLowerCase()));
    const fresh = parts.filter((v) => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
    if (fresh.length) commit([...items, ...fresh], keepFocus);
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') setTimeout(() => add()); // 한글 조합 중 Enter는 조합이 끝나야 글자가 들어가서 한 박자 뒤에
    else if (e.key === ',' && !e.isComposing) { e.preventDefault(); add(); }
    else if (e.key === 'Backspace' && !input.value && items.length) commit(items.slice(0, -1));
  };
  // 한 줄 입력칸은 붙여넣은 줄바꿈을 지워 버려서("S1\nS2" → S1S2), 나눌 것이 있으면 직접 나눠 넣는다
  input.onpaste = (e) => {
    const text = (e.clipboardData?.getData('text') ?? '').replace(/\r\n?/g, '\n');
    if (!split.test(text)) return;
    e.preventDefault();
    add(input.value + text);
  };
  input.oninput = () => { if (split.test(input.value)) add(); }; // 조합 중에 친 쉼표
  input.onblur = () => add(input.value, false);
  box.onclick = (e) => { if (e.target === box) input.focus(); };
  draw();
  return el('div', { className: 'kwfield' }, box, note);
}
