// 두벌식 키 입력을 [확정할 글자, 조합 중 글자]로 바꾼다. 다음 글자의 첫소리가 앞 글자 받침에 붙었다 떨어지는 것(가 → 간 → 가나)까지 따른다
const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
const JUNG = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const FIRST_VOWEL = { ㅘ: 'ㅗ', ㅙ: 'ㅗ', ㅚ: 'ㅗ', ㅝ: 'ㅜ', ㅞ: 'ㅜ', ㅟ: 'ㅜ', ㅢ: 'ㅡ' };
const FIRST_FINAL = { ㄳ: 'ㄱ', ㄵ: 'ㄴ', ㄶ: 'ㄴ', ㄺ: 'ㄹ', ㄻ: 'ㄹ', ㄼ: 'ㄹ', ㄽ: 'ㄹ', ㄾ: 'ㄹ', ㄿ: 'ㄹ', ㅀ: 'ㄹ', ㅄ: 'ㅂ' };
const join = (c, v, f = '') => String.fromCharCode(0xac00 + (CHO.indexOf(c) * 21 + JUNG.indexOf(v)) * 28 + JONG.indexOf(f));
const split = (ch) => { const n = ch.charCodeAt(0) - 0xac00; return [CHO[Math.floor(n / 588)], JUNG[Math.floor((n % 588) / 28)], JONG[n % 28]]; };

function keystrokes(text) {
  const out = [];
  let open = ''; // 아직 조합 중인 앞 글자
  for (const ch of text) {
    if (ch < '가' || ch > '힣') { out.push([open + ch, '']); open = ''; continue; }
    const [c, v, f] = split(ch);
    const [pc, pv, pf] = open ? split(open) : [];
    const borrowed = open && !pf && JONG.includes(c);
    out.push(borrowed ? ['', join(pc, pv, c)] : [open, c]);
    out.push([borrowed ? open : '', join(c, FIRST_VOWEL[v] ?? v)]);
    if (FIRST_VOWEL[v]) out.push(['', join(c, v)]);
    if (FIRST_FINAL[f]) out.push(['', join(c, v, FIRST_FINAL[f])]);
    if (f) out.push(['', join(c, v, f)]);
    open = ch;
  }
  if (open) out.push([open, '']);
  return out;
}
module.exports = { keystrokes };
