---
name: clone-site
description: Faithful website/web app cloning methodology. Use when the user wants to recreate a target site's design, animations, and interactions. Extracts CSS/animations as values from the guarded `rdea capture` outputs (hydrated DOM, computed styles, assets, screenshots) rather than reverse-engineering from screenshots; the original is never opened in an unguarded browser or DevTools. Frame-by-frame analysis is used only for VALIDATION, never for extraction. Trigger on "clone this site", "recreate this UI", "/clone-site", or similar requests with a target URL.
---

# Clone Site — 범용 클론 코딩 방법론

원본 사이트를 충실하게 재현하기 위한 4단계 파이프라인.
픽셀에서 역공학하지 말고, `rdea capture` 가 가드를 거쳐 받아 둔 산출물에서 값을 직접 읽은 다음 프레임 비교로 미세 조정한다.

> **원본에는 rdea 명령(가드: GET/HEAD만, 허용 호스트만)으로만 요청한다.** Chrome DevTools MCP, 직접 띄운 브라우저, curl 로
> 원본을 열지 않는다 — 그 경로는 가드를 거치지 않는다. DevTools·브라우저는 **로컬 클론(localhost)** 을 확인할 때만 쓴다.

## 🔑 핵심 원칙

> **프레임 분석은 추출 도구가 아니라 검증 도구다.**

추출은 결정적(deterministic)이어야 한다 — 캡처된 DOM, CSS, 계산된 스타일, 애니메이션 기록,
받아 둔 번들의 라이브러리 설정값에서 직접 읽는다. 스크린샷 → 추측은 마지막 수단.

## 사전 조건

- rdea 설치 (`~/rdea`, 루트 README). 에이전트는 `node ~/rdea/tool/bin/rdea.mjs` 로 부른다 (별칭 `rdea` 는 비대화형 셸에 없다).
- 대상 폴더: `cd ~/rdea && rdea init <url>` → `~/rdea/targets/<번호>-<이름>/`. 모든 산출물은 이 폴더 안에 둔다.
- 원본 산출물: 대상 폴더에서 `rdea capture`. 아래 Phase 1-2 는 이 출력만 읽는다 (원본에 다시 요청하지 않음).
- (선택) Chrome DevTools MCP: **로컬 클론(`http://localhost:<포트>/`) 확인 전용.** 원본 URL 에는 쓰지 않는다.

## 로그인 게이트(인증) 사이트 클론 — 표준 재사용 워크플로우

비로그인 시 홈으로 리다이렉트되거나 401 나는 페이지(앱 대시보드 등)는 사용자 세션이 필요하다. **사용자 친화 + 재사용 가능** 표준:

1. 사용자가 명령 한 줄 실행 (메인 Chrome 안 꺼도 됨 — 전용 영구 프로필):
   ```
   ! bash ~/.clone-auth/launch-chrome.sh <login-gated-url>
   ```
   `~/.clone-auth/launch-chrome.sh` 는 영구 프로필(`~/.clone-auth/profile`)의 디버그 Chrome을 포트 9222로 띄운다. 영구라서 **한 번 로그인하면 다음 클론부터는 로그인 생략**.
2. 사용자가 그 창에서 로그인 → 타겟 페이지 진입 → "됐어". 이 창은 사용자 본인의 로그인용이다. 에이전트는 이 창에서 값을 뽑지 않고(DevTools 금지), 추출은 3번의 `rdea capture-authed --consent` 로만 한다.
3. 에이전트가 CDP로 attach해 추출 (rdea 체크아웃(기본 `~/rdea`)의 `rdea` 명령, 대상 폴더에서 실행). 사용자 세션으로 실행되므로 **실행마다 사용자 동의**를 받고 `--consent` 를 붙인다:
   ```
   rdea capture-authed --consent [--route /] [--cdp 9222] [--target <대상 폴더>]
   ```
   → 설정의 모든 breakpoints 에서 DOM·텍스트·스타일·자산·스크린샷 + 재사용용 `storageState.json` 을 `<대상>/.auth/capture-authed/` 에 저장. 이 실행이 연 탭만 가드(GET/HEAD만, 허용 목록 호스트만)가 걸린다. 옵션 전체는 `rdea capture-authed --help`.

**보안/경계 (필수):**
- `storageState.json` 과 추출 DOM 은 **세션 토큰 + 개인/계정 데이터**를 포함 → 반드시 **gitignore된 `.auth/` 경로**에만, 절대 커밋·로그·외부전송(vault 포함) 금지.
- 인증 페이지의 실데이터(이름·로그·내부 식별자)는 §3a 경계대로 **generic 플레이스홀더로 치환**해 빌드. 구조/스타일만 충실 재현, 실데이터 ship 금지.
- 본인 계정만. 캡처 후 세션 회전/로그아웃 권장.

**CDP 세션 degraded 시 폴백 (실전 교훈):** 탐색/캡처를 반복하면 attach된 Chrome에 페이지가 쌓이거나(자동 close 누락) 사용자 본인 탭이 무거워 `connectOverCDP`가 핸드셰이크에서 타임아웃할 수 있다. 이때: (1) 내가 연 leftover 페이지만 CDP `/json/close/<id>`로 정리(**사용자 탭은 보존**), (2) 그래도 안 되면 **저장된 `storageState.json`을 가드된 헤드리스 컨텍스트에 주입** — 사용자 Chrome을 전혀 안 건드리고 인증 상태 재사용. storageState에 타깃 도메인 세션 쿠키(__session__ 등)가 있으면 동작. 이게 storageState를 매 캡처마다 저장하는 이유. rdea 에서 `--storageState <파일>` 을 받는 명령은 `interaction-crawler`, `dynamic-fidelity`, `extract-webgl-shader`, `extract-webgl-uniforms` 뿐이다. 전체 캡처(`rdea capture`)에는 storageState 옵션이 없다 — 이 폴백으로 페이지 전체를 캡처하는 rdea 명령은 없다. 직접 브라우저를 띄우는 스크립트로 대신하지 않는다 (모든 브라우저 실행은 가드를 거친다).
- 비밀번호/쿠키를 채팅으로 복붙받지 말 것 — attach 방식이 기본(복붙 0). 쿠키 JSON(Cookie-Editor export, httpOnly 포함)은 대안.

## 작업 시작 시 확인할 것

1. 타겟 URL
2. 클론 범위 (단일 페이지 / 전체 사이트 / 특정 인터랙션만)
3. 본인 프로젝트 스택 (React+Tailwind? Next.js+Framer Motion? etc.)
4. 기존 추출 자료 유무

---

## Phase 1: 정찰 (Recon)

**목표:** 어떤 도구로 만들어졌는지 파악 → 추출 전략 결정. 전부 `rdea capture` 산출물에서 읽는다.

아래 `HD` = `source/public-artifacts/hydrated-dom/<bp>/<slug>/` (full 티어 작업 하나, 예: `desktop/home`).

### 체크리스트

1. **빌더 감지**
   - `<meta name="generator">`: `HD/head.json` (`metas`), 또는 서빙된 HTML `source/site-level/served-html/<slug>.html`
   - 도메인/번들에 `framer`, `webflow`, `wix` 보이면 즉시 분류: `HD/network.json` (`responses`), `source/public-artifacts/resource-manifest.json`
   - Next.js: 서빙된 HTML 의 `__NEXT_DATA__` / `self.__next_f` (`HD/classifier.json` `libraries.next_flight`)
   - Nuxt: 서빙된 HTML 의 `window.__NUXT__`

2. **애니메이션 라이브러리 감지**
   - `HD/classifier.json` `libraries` (framer_root, three, lenis, jquery, swiper 등), `webgl_canvases`, `lottie`, `videos`
   - 번들 파일명과 내용: `HD/network.json`, 받은 스크립트 `source/assets/<호스트>/...` 에서
     `gsap|lenis|three|motion|barba|locomotive|tween|anime|scroll` 검색

3. **결과 기록**: `<대상>/recon.md`

### 추출 전략 결정 트리

| 빌더/스택 | 추출 우선순위 (출처) |
|----------|-------------|
| Framer | DOM + CSS + appear/애니메이션 기록 (`HD/dom.html`, `HD/cssom.css`, `HD/framer-animations.json`, `HD/inline-transforms.json`) |
| Webflow | DOM + CSS + IX2 interactions JSON (서빙된 HTML·받은 번들 `source/assets/` 안의 IX2 데이터) |
| GSAP + ScrollTrigger | 받은 번들(`source/assets/`)의 `ScrollTrigger.create`/`gsap.to` 설정값 + `rdea extract-animations` (가드 경유 `getAnimations()`·계속 움직이는 요소 기록) |
| Three.js / WebGL | `rdea extract-webgl-shader` / `rdea extract-webgl-uniforms` (가드 경유) + `HD/canvas-detail.json` + 프레임 분석 보조 |
| Lottie | 캡처가 받은 JSON (`HD/assets.json`, `source/assets/`) |
| 일반 React/Vue | 스타일시트 + 애니메이션 기록 (`HD/cssom.css`, `HD/stylesheets.json`, `rdea extract-animations`) |

---

## Phase 2: 추출 (Extract)

**목표:** 모든 디자인 토큰·스타일·애니메이션 파라미터를 *값으로* 확보.
원본에 브라우저를 직접 열어 스크립트를 돌리지 않는다. `rdea capture` 가 가드된 브라우저에서 settle 뒤에 이미 뽑아 둔
파일을 읽는다. 캡처에 없는 것만 가드 경유 `rdea` 레인 명령으로 받는다 (출력은 대상 폴더 안).

`HD` = `source/public-artifacts/hydrated-dom/<bp>/<slug>/`. full 티어 작업에만 전체 파일이 있다 (cheap 티어는
`dom.html`, `dom-light.html`, `text-content.json`, `box-table.json`, `assets.json`, `head.json`, `links.json`,
`network.json`, `time-dependent.json`, `viewport-evidence.json`, `shadow-pierce-proof.json`, `job-meta.json` 만).

### 2.1 스타일 전수 덤프

- `HD/cssom.css` — 읽을 수 있는 모든 스타일시트 규칙 (시트·루트별 주석 포함, shadow root 포함)
- `HD/stylesheets.json` — `<link>` 시트, 인라인 `<style>`, adopted stylesheet 목록
- `HD/hover-rules.json` — `:hover` 규칙과 hover 가능한 요소

### 2.2 핵심 컴포넌트별 computed styles

헤더 / 카드 / 버튼 / 섹션 / 폼 등 각각:
- `HD/computed-styles-tree.json` — 요소 트리의 계산된 스타일 (`tree`), 디자인 토큰 (`tokens`), 오버레이
- `HD/box-table.json` — 요소별 위치·크기
- `HD/summary.json` — 섹션 순서·높이 (`section_order`, `section_heights`), `design_tokens`
- `HD/text-content.json` — 텍스트 행과 위치
- `HD/dom.html` (shadow 포함) / `HD/dom-light.html` — hydrate 된 DOM

### 2.3 애니메이션 스냅샷

- `HD/framer-animations.json` — 로드 시점·스크롤 한 바퀴 뒤·settle 뒤에 돌던 애니메이션 (`at_load`, `after_scroll_pass`, `after_settle_running`, appear 초기값)
- `HD/inline-transforms.json`, `HD/settled-state.json` (`runningAnimations`, `pinned` 등 settle 이 멈춘 것)
- 로드 단계·스크롤 25/50/75/100 %·실제 포인터 hover 마다의 `getAnimations()`, keyframes, transition 규칙, 계속 움직이는 요소:
  `rdea extract-animations --side live` → `source/public-artifacts/specs/entrance-anims.json`
- 클릭·hover 로만 드러나는 상태 (모달, 메뉴): `rdea extract-state-space --side live`, `rdea state-harvest --side live`

### 2.4 라이브러리 설정값 직접 추출

캡처가 받은 번들(`source/assets/<호스트>/...`, 목록은 `source/public-artifacts/resource-manifest.json`)에서 찾는다.

**GSAP / ScrollTrigger:** 번들에서 `ScrollTrigger.create(`, `scrollTrigger:`, `gsap.to(`/`from(`/`timeline(` 의 설정 객체
(`start`, `end`, `scrub`, `pin`, 대상 tween 값)를 그대로 옮긴다. 런타임 값이 필요하면 `rdea extract-animations` 의 기록을 쓴다.

**Lenis:** 번들에서 `new Lenis({...})` 검색해서 옵션 그대로 복사

**Framer Motion:** `HD/framer-animations.json` 의 appear·animation 값과 `HD/inline-transforms.json`, 번들의
`initial`/`animate`/`exit`/`variants`/`transition` 객체

**Three.js:** `rdea extract-webgl-shader --side live` (vertex/fragment 소스, uniform 이름) + `rdea extract-webgl-uniforms --side live`
(uniform 값) → `source/public-artifacts/shader/`. `HD/canvas-detail.json` 으로 캔버스 크기·컨텍스트 확인

### 2.5 자산 수집

- 폰트: `HD/fonts.json` (`font_face_rules`, 실제 쓰인 글꼴) + 파일은 `source/assets/`
- 이미지/비디오/스크립트: `rdea capture` 의 download-assets 단계가 `source/assets/<호스트>/...` 에 받는다.
  목록·출처·해시는 `source/public-artifacts/resource-manifest.json`, 작업별 목록은 `HD/assets.json`
- Lottie JSON: `HD/classifier.json` `lottie` + `HD/assets.json`
- Inline SVG: `HD/inline-svgs.json` (`markup`)
- 원본 화면: `HD/fullpage.png` (full 티어). 추출 근거가 아니라 확인용

---

## Phase 3: 재구성 (Reconstruct)

**목표:** 추출한 값으로 정직하게 재현

### 순서

1. **DOM 골격** — 같은 시맨틱 트리. 클래스명은 본인 컨벤션으로 OK
2. **CSS 적용** — 추출한 스타일을 본인 시스템(Tailwind/styled-components/CSS modules)에 이식. 디자인 토큰화 권장 (color/spacing/font-size → 변수)
3. **애니메이션** — 원본이 쓴 라이브러리 그대로. GSAP→GSAP, Framer Motion→Framer Motion. 다르면 미세 timing이 안 맞음
4. **반응형** — 원본 미디어 쿼리 / breakpoint 동일 적용

### ❌ 안 해야 할 것

- 처음부터 "더 좋게" 만들기 → 1:1 먼저, 리팩토링은 그 다음
- 라이브러리 교체로 흉내 (GSAP → CSS animation 등)
- DOM 구조 무시하고 본인 스타일로 시작
- 정적 스타일 잡기 전에 애니메이션부터

---

## Phase 4: 검증 (Validate)

**여기서 비로소 프레임 비교가 가치를 발휘한다.**

### 4.1 정적 비교

같은 viewport에서 원본·클론 나란히. 원본 쪽은 `rdea capture` 의 `HD/fullpage.png`, 클론 쪽은 `rdea capture-local` 이 찍는다:
- 설정 `breakpoints` 마다 (init 기본 390/1440; 원본 CSS 의 실제 경계를 잰 뒤 band 안쪽 폭을 추가)
- `rdea capture-local --out verification/local-capture/loop-NNN` → `rdea score <그 폴더>` (픽셀 레인 A + 기하/텍스트 레인 B)
- 원본끼리 상한: `rdea capture --out verification/ceiling-load-2 --tier full` → `rdea ceiling --second verification/ceiling-load-2`
- 스크롤 위치별 쌍: `rdea scroll-probe`. 시각 검토: `rdea report <폴더>`, `rdea visual-compare`
- 클론(localhost)은 DevTools·브라우저로 직접 열어 확인해도 된다

### 4.2 애니메이션 프레임 비교

동일 트리거 → 동일 시점 캡처 (원본 쪽은 가드 경유 `rdea transition-probe` / `trajectory-probe` / `motion-curves` / `xcurve-probe`):
- 0ms / 중간 / 끝 3프레임만 봐도 timing/easing 차이 잡힘
- 차이 나는 구간만 keyframes/easing 미세 조정
- **여기가 유일한 프레임 분석 정당 구간**

### 4.3 산출물

`<대상>/verification/` (점수는 `rdea score` 의 `scorecard.json`, 보고서는 `rdea report`) + 사람이 쓰는 `validation-report.md`:
- 픽셀 diff 결과
- 남은 차이 목록
- 의도적 차이 기록

---

## 산출물 구조 (권장)

```
targets/<번호>-<이름>/                          # rdea init 이 만든 대상 폴더
├─ rdea.config.json
├─ recon.md                                     # Phase 1 (직접 씀)
├─ source/                                      # rdea capture 출력 (원본, 가드 경유)
│  ├─ route-scope.json                          # 라우트·티어
│  ├─ site-level/served-html/<slug>.html        # 서빙된 HTML
│  ├─ assets/<호스트>/...                        # Phase 2.5 자산 (폰트·이미지·스크립트)
│  └─ public-artifacts/
│     ├─ resource-manifest.json                 # 자산 목록
│     ├─ route-graph.json, discovery/
│     ├─ hydrated-dom/<bp>/<slug>/              # Phase 2.1-2.3 (cssom.css, computed-styles-tree.json, framer-animations.json, fullpage.png ...)
│     ├─ specs/entrance-anims.json              # rdea extract-animations
│     └─ shader/                                # rdea extract-webgl-*
├─ site/                                        # Phase 3 클론
└─ verification/                                # Phase 4 (local-capture/, ceiling.json, validation-report.md)
```

---

## 안티패턴 (피할 것)

- ❌ 스크린샷부터 찍고 픽셀 보면서 CSS 추측
- ❌ 원본 라이브러리 안 쓰고 자작 애니메이션으로 흉내
- ❌ DOM 구조 무시하고 본인 스타일로 시작
- ❌ "대충 비슷하면 됨" — 1차 목표는 1:1
- ❌ 정적 스타일 잡기 전에 애니메이션부터
- ❌ Canvas/WebGL 아닌데 프레임 분석으로 추출
- ❌ **Static pair만으로 시작하기** — 상태/모션 측정 레인을 처음부터 같이 만들지 않으면 점수가 의미를 잃음
- ❌ **`ceiling_score` 를 고정 상수로 두기** — 실제 도달 가능한 상한이 얼마인지 모른 채로 normalized_score 를 신뢰하면 안 됨
- ❌ **`interaction-matrix.json` 후보 목록만 채우고 pre/post 캡처는 null로 두기** — 목록은 증거가 아님
- ❌ **`structural_height_ratio` 하나로 콘텐츠 부재 측정** — 선형 곱셈 패널티는 너무 관대함. scaffold가 80%로 측정되는 함정
- ❌ **Cropped overlap 점수를 풀페이지 점수로 신뢰** — 로컬이 라이브의 1/5 길이라도 상단이 맞으면 점수 높음. 누락된 섹션을 측정하지 않음
- ❌ **Motion/state lane 점수가 "발생 여부" 만 보고 의미 매칭은 보지 않음** — WAAPI 60개 매치 ≠ motion 재현. 탭 클릭 시 픽셀 변화 ≠ 같은 콘텐츠로 변화
- ❌ **추출은 했는데 빌드에서 안 씀** — `computed-styles-tree.json`에 `border-radius: 28.02px` 있는데 generic tailwind 클래스로 근사. "generic SaaS equivalent"를 수치값에 적용하는 함정. **추출값 있으면 verbatim 사용 강제**, 텍스트/카피만 generic 대체
- ❌ **Study tier 와 promotion tier boundary 혼동** — `templates/<target>/` 은 study, 라이브 CDN 자산 직접 참조 OK. registry promotion 시점에 자체 등가물로 교체. 처음부터 자체 자산 만드는 건 과도하게 보수적

## 회귀 사례 (학습용)

이 저장소(rdea)에서 초기 대상 → 이후 대상 사이에 발생한 측정 회귀:

| 지표 레이어 | 초기 대상 (정점) | v3 (회귀) |
|------------|-------------|----------|
| weighted_score | 97.74 | 85.31 |
| normalized_score | 99.00 (실제 ceiling 98.73 대비) | 92.73 (가짜 ceiling 92 고정) |
| 동적 프레임 쌍 | 27개 | 0 |
| Interaction pre/post 캡처 | 채워짐 | 전부 null |
| Exact mirror lane | 구축됨 | 미구축 |

**원인:** Static pair만으로 시작 → "동적/상태 측정"이 "Recommended"였던 게이트 문서가 통과시켜버림 → 32 루프 돌리는 동안 측정 자체가 정점 회차보다 후퇴.

**교훈:** 처음부터 (1) ceiling lane, (2) dynamic/state pair, (3) motion evidence 세 가지를 게이트로 묶어두지 않으면, 후속 회차가 자연 회귀한다.

## 측정 인플레이션 사례 (Round 3)

v3 회귀(Round 1-2) 보강된 게이트로 v4 scaffold 만든 후 두 번째 학습:

| | v4 loop-001 (scaffold) | 사람 시각 추정 |
|---|---|---|
| weighted_score | 83.56 | ~10 |
| normalized_score | 85.88 | — |
| 섹션 수 | 3 (라이브 5) | 명백히 부족 |
| 실제 이미지 | 0 (라이브 다수) | 즉시 인지 |
| 라우트 | 1 (라이브 2+) | 데모 페이지 부재 |

**원인:** static-pair cropped overlap + 선형 height_ratio 패널티 + motion/state 의미 매칭 부재.
**해결:** 게이트 §8 (Content coverage) 신설 — section_count_parity, section_density_avg, asset_count_parity, multi_route_parity 분리 측정 + hard rule (< 0.5 인 sub-metric 있으면 review-ready 차단).

**Round 1-3 공통 패턴:** 방법론은 *존재하는 것*만 측정함. 사람은 *부재한 것*을 한 번에 봄. 매 라운드마다 새로운 absence dimension을 기계에 가르치는 것.

## 측정 인플레이션 사례 (Round 4) — Extraction without consumption

v4 loop-003/004 가 §3a 추출 산출물 (`framer-animations.json`, `computed-styles-tree.json`, `inline-transforms.json` 등 9개) 을 만들었지만, 빌드에서 일부만 활용:

| 추출 (산출물에 있음) | 빌드 (v4에 들어간 것) | 갭 |
|---|---|---|
| `border-radius: 28.02px` (Feature Card) | tailwind 근사 | 수치 drift |
| 5-stop active-tab box-shadow | 1-2 stop 단순화 | depth 손실 |
| Image-stack opacity 0/1 토글 + translateX(-50%) | 텍스트만 탭 | 패턴 손실 |
| 6-spoke radial scale/translate matrices | flat 2×3 grid | layout 손실 |
| `framerusercontent.com/...png` (public CDN, study tier 허용) | 자체 SVG 근사 | boundary 오해 |

**원인:** "generic SaaS equivalent" 가 수치값/구조 패턴에까지 적용됨. 게이트 §3a 의 generic 룰은 **브랜드 텍스트 + promotion tier 자산** 에만 적용해야 함.

**해결:** 게이트에 "Build discipline" 섹션 신설 — 추출값 있으면 **verbatim 사용 강제**, 일탈 시 METHOD_LOG에 사유 명시. + "Asset reference tiering" — study tier 는 라이브 CDN 자산 직참 OK.

**Round 1-4 패턴:** 매 라운드마다 *측정 → 빌드 사이* 의 갭이 새로 드러남. R4 의 lesson — *추출은 필요조건일 뿐, 충분조건은 빌드 discipline*.

## State-space + binary maturity (Round 5)

**5a. 기본 DOM 만 추출 = 절반 메소드.** 클릭/호버/스크롤/모달로만 드러나는 콘텐츠가 visible UI 의 일부. 안 추출하면 정의상 빌드 불가능.

**해결:** §3d State-space lane 신설 — 단일 consolidated 추출기 + sub-protocol (click/hover/scroll/modal/form). 각 protocol 마다 다른 trigger + settling time + selector source, but 같은 캡처 골격 공유.

**5b. 부분 충실도 = 검증 아님.** weighted 81/100 같은 점수는 **진척 milestone**이지 메소드 검증이 아님. 부분 클론은 utility 0:
- registry promote → 잘못된 패턴 ship
- 참조용 → drift 인코딩
- 학습 자료 → 부정확한 버전 학습

**해결:** Methodology graduation criterion 이진 명문화. 모든 static/state/scroll pair uncapped ≥ 99 + visual-diff-inspection 빈 영역 0 + 모든 breakpoint + multi_route = 1.0. 그 전엔 "in progress", 아닌 "validated".

**Round 1-5 메타 패턴:**
- R1-3: 측정 lane 추가 (방법론이 무엇을 보는지)
- R4: 빌드 discipline (추출값을 어떻게 쓸지)
- **R5: surface area 확장 + 성숙도 기준 이진화** (얼마나 봐야 검증인지)

매 round 마다 사용자가 직관으로 다음 갭 짚어줌 → 데이터로 검증 → 메소드 보강. 사용자의 "100% 동일이 유일한 메소드 maturity 지표" 가 R5b 의 진입점.

## 최종 도착지: 완전 자동 풀-루프 (north star)

**이 메소드론의 최종 목적지 = 사람 손이 안 닿는 자동 루프.** 사용자 입력 = 타겟 URL 한 줄, 사용자 출력 = graduated 100% 시각 동일 클론 + 최종 review.

중간의 user-checkpoint (Phase 2 gap synthesis review, post-loop continue/graduate 결정) 는 **interim safety mechanism**, 영구 게이트 아님. 명시적 removal 조건 있음:
- Synthesis checkpoint 제거: synthesizer 에이전트가 사람이 작성한 gap-list 와 ≥95% 일치 (≥3 타겟에서)
- Continue checkpoint 제거: graduation criterion 자동 평가가 사람 판단과 일치 (≥5 연속 loop)

**모든 새 게이트/lane/rule 은 "결국 자동 실행 가능" 으로 설계.** 영구적 사람 판단 요구하는 규칙 = red flag (추출이 부족하거나 기준이 mechanical 화 안 됨).

이 north star 가 메소드 진화의 방향 — 매 round 가 이쪽으로 한 발씩.

## Fine-grained parallel extraction (Round 6)

R5 가 "consolidated extractor + strategy 함수" 로 명세했는데, 사용자가 "리소스 종류별로 별개 에이전트 병렬" 을 제안. **테스트 먼저 박은 결과:**

| | Consolidated (β-6) | Parallel (4 agents) |
|---|---|---|
| Wall time | 196s | **61.9s (3.17× 빠름)** |
| Modal trigger 발견 | 1 | **3 (+2 — Hero/FAQ "Watch" CTA)** |
| 실패율 | 동일 (selector-stale 27건) | 동일 |
| Rate limit | 0 | 0 |

**Speed + depth 둘 다 향상.** 단독 책임 = 자기 도메인 더 깊게 탐색.

**룰:** 각 인터랙션 타입 = 별개 스크립트 + 별개 에이전트 (≤5 동시), 별개 디렉토리, 별개 포트. shared scaffolding 은 module import 아니라 copy (각 agent context 분리).

**메타 lesson:** 메소드 룰은 데이터 검증 후 commit. 머리로 만든 디자인 1회 테스트에 패배함.

## Stage exit criteria (provisional)

각 loop 의 5 Stage (Extract/Analyze/Build/Measure/Report) 마다 **기계 체크 가능한 boolean exit 기준**. auto-progression 이 이걸 보고 다음 Stage 진행 판정.

원칙 3가지:
1. 모든 기준 = 기계 체크 boolean (사람/에이전트 판단 금지)
2. 타겟 무관 표현 ("9 artifacts" ❌ → "extractor manifest 가 선언한 산출물 전부 존재" ✅)
3. soft 품질 기준 → hard proxy (예: "HIGH confidence" ❌ → "deferral 표현 grep 0건 + 필드 전부 채워짐" ✅)

**Stage exit ≠ loop done ≠ graduation** — 셋은 독립. Stage exit = 그 단계가 일을 함. Loop done = 5 Stage 다 exit. Graduation = 측정이 100% + 사람 눈 확인.

상태: PROVISIONAL — 대상 한 타겟에서 도출. 2번째 (구조 다른) 타겟에서 작동 확인되면 universal 로 lock.

## 프로젝트별 게이트 (rdea)

이 SKILL은 범용 워크플로우. rdea 저장소(체크아웃 기본 위치 `~/rdea`) 안에서 작업할 때는
저장소 안 게이트 문서가 정식 권위 (경로는 rdea 체크아웃 기준):

- `docs/clone-ralph-gate.md` — 완성 게이트, 증거 레인 7개
- `docs/clone-methodology.md` — 재사용 자산 추출 메서드
- `docs/universal-site-clone-harness.md` — 범용 하네스 + 초기 대상 두 곳의 교훈

rdea 안에서 클론 작업할 때는 이 게이트 문서가 SKILL을 덮어쓴다.
SKILL은 rdea 밖 임시 클론 작업이나 학습용 참조.

검증 레인과 캡처는 `rdea` 명령으로 실행한다 (`rdea --help`, 명령별 `rdea <명령> --help`). 예전 스킬 스크립트는 삭제됐고, 가드를 거치는 rdea 명령으로 바뀌었다:
`discover-routes` → `rdea capture` 의 1단계(`--steps discover`), `gate-audit.py` → `rdea audit`,
`capture-authed`·`self-verify`·`interaction-crawler`·`interaction-parity`·`xcurve-probe`·`transition-probe`·`trajectory-probe`·`scroll-probe`·`visual-compare`·`extract-state-space`·`extract-state-graph`·`dynamic-fidelity`·`extract-webgl-shader`·`extract-webgl-uniforms` → 같은 이름의 `rdea` 명령.

---

## 라이브러리 cheatsheet

### GSAP
원본 값은 받은 번들에서 (`ScrollTrigger.create`, `gsap.timeline`). 아래 콘솔 호출은 **로컬 클론에서** 같은 설정이 들어갔는지 확인할 때만:
```js
gsap.globalTimeline.getChildren()
ScrollTrigger.getAll()
```

### Lenis
보통 옵션: `duration: 1.2, easing: t => Math.min(1, 1.001 - Math.pow(2, -10*t))`

### Framer Motion
원본 값은 `HD/framer-animations.json` 과 번들의 variants/transition. React DevTools 는 **로컬 클론의** props 확인용

### Three.js
유일하게 프레임 분석이 보조 수단으로 정당화되는 경우.
쉐이더 추출(`rdea extract-webgl-shader`) + 렌더 결과 프레임 비교 병행.

---

## 검증된 사례

- **WebGL 위주 대상** — 프레임 분석 보조가 효과적이었음
- **일반 웹 스택 대상** — DOM/CSS 값 추출이 우선 (지금은 `rdea capture` 산출물에서)

## 호출 방법

- 사용자가 `/clone-site <url>` 입력
- "이 사이트 클론하고 싶어", "이거 똑같이 만들어줘" 같은 요청 + URL
