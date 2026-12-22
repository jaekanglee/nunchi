---
version: 1
name: Nunchi
description: "Slack 답장 초안을 빠르게 훑고 처리하는 데스크톱 앱의 디자인 시스템"
tokens: "static/tokens.css"

colors:
  bg: { light: "#fcfcfc", dark: "#000000" }
  surface: { light: "#ffffff", dark: "#141414" }
  surface-sunken: { light: "#f3f3f3", dark: "#222222" }
  selected: { light: "#e8e8e8", dark: "#2e2e2e" }
  border: { light: "#e2e2e2", dark: "#333333" }
  border-strong: { light: "#767676", dark: "#767676" }
  text: { light: "#000000", dark: "#ffffff" }
  text-muted: { light: "#4b4b4b", dark: "#b8b8b8" }
  text-subtle: { light: "#636363", dark: "#999999" }
  action: { light: "#000000", dark: "#ffffff" }
  action-hover: { light: "#333333", dark: "#e2e2e2" }
  on-action: { light: "#ffffff", dark: "#000000" }
  accent: { light: "#0000ee", dark: "#8ab0ff" }
  on-accent: { light: "#ffffff", dark: "#000000" }
  danger: { light: "#c5192d", dark: "#ff8f8f" }
  danger-soft: { light: "#fdeced", dark: "#3b1518" }
  danger-solid: { light: "#c5192d", dark: "#c5192d" }
  on-danger: { light: "#ffffff", dark: "#ffffff" }
  success: { light: "#0b6b3a", dark: "#5fd39a" }
  success-soft: { light: "#e4f5eb", dark: "#10301f" }
  warning: { light: "#7a5200", dark: "#f1c35b" }
  warning-soft: { light: "#fff3d6", dark: "#362a0e" }

typography:
  display: { fontSize: 28px, fontWeight: 700, lineHeight: 1.22 }
  heading: { fontSize: 20px, fontWeight: 700, lineHeight: 1.4 }
  title: { fontSize: 16px, fontWeight: 700, lineHeight: 1.5 }
  body: { fontSize: 14px, fontWeight: 400, lineHeight: 1.5 }
  small: { fontSize: 13px, fontWeight: 400, lineHeight: 1.5 }
  caption: { fontSize: 12px, fontWeight: 400, lineHeight: 1.5 }

spacing: [2, 4, 8, 12, 16, 20, 24, 48]
radius: { sm: 4px, md: 8px, lg: 20px, pill: 9999px }
control-height: { sm: 28px, md: 32px, lg: 48px }
motion: { duration-fast: 200ms, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
---

# Nunchi 디자인 시스템

Uber의 흑백 중심 디자인을 참고해 데스크톱 업무 앱에 맞게 고친 규칙이다. 값의 정본은 [`static/tokens.css`](static/tokens.css)이고, 이 문서는 그 값을 언제 쓰는지 적는다. 위 색 값이 `tokens.css`와 다르면 테스트가 실패한다.

## 원칙

1. **흑백이 기본이다.** 위계는 굵기, 크기, 면으로 만든다. 색은 뜻이 있을 때만 쓴다.
2. **주요 행동은 가장 진한 면이다.** 라이트에서는 검정, 다크에서는 흰색 버튼이다.
3. **평평하게 둔다.** 그림자와 그라데이션은 쓰지 않는다.
4. **대화가 화면의 주인공이다.** 가끔 쓰는 설정과 부가정보는 한 줄로 접어 두고 필요할 때 펼친다.
5. **한눈에 많이 보여야 한다.** 대화 목록을 훑는 앱이라 본문은 14px, 버튼은 32px이다.

## 색

| 토큰 | 쓰는 곳 |
|---|---|
| `bg` / `surface` / `surface-sunken` | 화면 바탕 / 카드와 사이드바 / 보조 버튼, 말풍선, 요약 |
| `selected` | 선택한 행, 보조 버튼 hover |
| `border` / `border-strong` | 구분선과 카드 / 입력칸 |
| `text` / `text-muted` / `text-subtle` | 본문 / 보조 설명 / 시각과 힌트 |
| `action` / `on-action` | 주요 버튼, 켜진 탭, 초안 상태, 내 말풍선 / 그 위 글자 |
| `accent` / `on-accent` | 링크, 포커스, 안 읽은 수, 진행 바 / 그 위 글자 |
| `danger` | 직접 확인, 내 답 필요, 오류 |
| `success` | 연결됨, 요약됨, 답함 |
| `warning` | 끊김, 새 메시지, 자동 전송 보류 |

- `accent`를 버튼 배경으로 쓰지 않는다.
- `-soft`는 상태 배지와 안내 상자의 배경이다. `danger-solid`는 바로 봐야 하는 것에만 쓴다.
- 상태는 색만으로 알리지 않고 글자를 함께 쓴다.
- 글자와 배경의 대비는 두 테마 모두 4.5:1 이상이다. 테스트가 검사한다.

### 테마

OS 설정을 따른다. 의미 토큰은 `light-dark()`로 두 값을 함께 갖는다. 상단 바는 `color-scheme: dark`를 걸어 라이트에서도 검정이다. 한 영역만 뒤집을 때도 색을 새로 정하지 말고 이 방법을 쓴다.

## 글자

시스템 한글 글꼴을 쓴다. UberMove는 Uber 전용 글꼴이라 쓰지 않는다. 화면 제목은 `display`, 영역 제목은 `heading`, 카드 제목은 `title`이다. 12px보다 작은 글자는 쓰지 않는다.

## 간격과 모서리

- 간격은 `--space-*`에서 고른다. 신호등 버튼 자리처럼 위치를 맞추는 값만 예외다.
- 모서리는 배지 `sm`, 버튼·입력칸·카드 `md`, 말풍선 `lg`, 탭·개수·연결 상태 `pill`이다.

## 컴포넌트

| 컴포넌트 | 규칙 |
|---|---|
| 버튼 `.btn` | 보조 버튼은 `surface-sunken` 면이고 테두리가 없다. `.primary`는 `action`, `.ghost`는 배경이 없다 |
| 입력칸 | `border-strong` 1px 테두리, `md` 모서리 |
| 탭 `.tabs` | 알약 모양. 켜진 탭은 `action` |
| 목록 행 `.item` | 채널·DM 이름, 대화, 처리 필요가 함께 쓰는 바탕(안쪽 여백, hover, 선택). 행마다 다시 만들지 않는다 |
| 배지 `.badge` | 상태와 숫자는 모두 `badge(뜻, 글자)`로 만든다. 새 배지 클래스를 만들지 않고 뜻(`neutral` `strong` `action` `success` `warning` `danger` `alert` `pending`)을 고른다 |
| 대화·처리 필요 행 `.watch` | 3단으로 둔다: 제목·시각 → 마지막 글 → 상태와 부가정보. 배지는 상태 하나만 쓰고 나머지는 흐린 글자. 머리글에 있는 채널명은 되풀이하지 않는다. 안 읽었으면 제목 앞에 `accent` 점을 붙이고 제목을 굵게, 읽었으면 흐리게. 선택하면 `selected` 면 |
| 답장 칸 `.composer` | 대화마다 하나만 둔다. 초안은 이 칸에 채우고, 초안 정보 `.draft-bar`는 그 위 한 줄로 접는다. 대화 화면의 `.primary` 버튼은 여기 보내기 하나뿐이다 |
| 말풍선 `.msg` | 상대는 `surface-sunken`, 내 메시지는 `action` 면에 오른쪽 정렬. 같은 사람이 5분 안에 이어 쓰면 이름을 한 번만 쓴다. 시각은 시·분만, 날짜는 구분선 `.line`에 쓴다 |
| 요약 `.summary` | 제목 아래 한 줄. 펼치면 할 일과 요점. 안에 상자를 더 만들지 않는다 |

## 포커스와 움직임

- 키보드 포커스는 `accent` 2px 테두리다. 다른 표시 없이 `outline`을 없애지 않는다.
- 상태 변화는 `duration-fast`로 짧게 한다. 움직임 줄이기 설정이면 전환을 끈다.

## 고칠 때

1. 화면(`static/styles/`, `static/js/`, `static/index.html`)에는 `--color-*` 의미 토큰만 쓴다. 공용 컴포넌트는 `static/styles/components.css`에 있다. 색상값과 `--gray-*` 같은 원시 토큰을 직접 쓰면 테스트가 실패한다.
2. 색을 바꾸면 `static/tokens.css`와 이 문서의 `colors`를 함께 고친다.
3. `npm test`를 돌리고(답장 칸을 고쳤으면 `npm run test:ui`도), 라이트와 다크를 모두 눈으로 확인한다.
