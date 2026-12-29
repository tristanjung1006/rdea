# rdea (M4)

클론 검증 하니스. 실제 클론 작업에서 쓰던 캡처·settle·채점 파이프라인을 설정 기반 패키지로 옮긴 것이다.
측정 로직(settle, shoot, pairscore, score-local 레인 A/B, extract-dom 수집, 가드 규칙)은 그대로이고, 사이트 전용 값은 설정 키로 옮겼다(아래 "설정").

## 설치 (처음 한 번)

```bash
curl -fsSL https://raw.githubusercontent.com/tristanjung1006/rdea/main/tool/install.sh | bash
alias rdea='node ~/rdea/tool/bin/rdea.mjs'
```

`install.sh`는 `tool/`만 부분 클론(LFS 미수신)한 뒤 `rdea setup`에 넘긴다. `rdea setup`은 두 번 실행해도 바뀌는 것이 없다.
설치와 `rdea setup`은 터미널에서 실행한다 (Codex 샌드박스 안에서는 `~/.gitconfig`·`.git` 쓰기가 막혀 실패, 측정됨).
alias는 대화형 셸에만 있다. 에이전트는 `node ~/rdea/tool/bin/rdea.mjs <명령>`으로 부른다. Codex에서 캡처·채점을 하려면
`codex --sandbox danger-full-access`가 필요하다 (workspace-write에서는 네트워크가 막히고 Chromium이 `bootstrap_check_in ... Permission denied`로
뜨지 못함, 측정됨). 샌드박스를 풀어도 원본에는 가드가 GET/HEAD만, 허용 호스트로만 보낸다.
처음에는 도구·스킬·문서만 받는다. 이 공개 저장소에는 클론한 사이트가 없고, 자기 저장소에 커밋한 대상은 `rdea get`으로 하나씩 받는다.
`git lfs pull`은 쓰지 않는다 (부분 클론에서 멈춤).

| 명령 | 하는 일 |
|---|---|
| `rdea setup [--dir ~/rdea]` | 이미 있으면 현재 브랜치를 `git pull --ff-only` (커밋 안 한 변경, detached HEAD, fast-forward 불가면 거부. reset/stash 안 함. sparse 폴더와 get 대상 유지). 없으면: 도구 확인 → 부분 클론 → sparse(tool skills docs gallery) → `git lfs install --local` + 갤러리 미디어 → 루트 `npm ci`(이미 맞으면 건너뜀) → headless chromium(실행되면 건너뜀). rdea가 아닌 기존 폴더는 `<폴더>.bak-<시각>`으로 옮긴다 |
| `rdea get <번호> [--full]` | `targets/<id>/site` + site 안 심볼릭 링크가 가리키는 폴더(예: `public/_a -> source/assets`)를 받고 미디어를 채운다. 크기·시간·남은 포인터(0이어야 함) 출력. `--full`은 대상 전체 |
| `rdea gallery [--refresh [--only ..]] [--serve]` | 사이트 썸네일 그리드 한 페이지(썸네일 + 사이트 이름, 누르면 원본 사이트가 새 탭으로). 원본 URL이 없으면 "URL 없음". 기본 출력 `~/.cache/rdea/gallery/`(저장소 밖). `--refresh`는 원본 URL마다 라이브 1번 로드해 첫 화면(1440x900)을 새로 찍는다: gallery 가드 모드(모든 호스트, GET/HEAD만, 이 명령 전용), 한 사이트씩 2초 이상 간격, 실패하면 이전 썸네일 유지. 원본 URL이 바뀐 대상은 `gallery/url-overrides.json`(날짜, 이전 URL, 사유)에 적는다 |
| `rdea save <번호> [--yes]` | `targets/<id>` 변경만 검사 → 1 GB 배치마다 커밋 1개 + 푸시. `--yes` 없으면 목록만. LFS가 아닌 바이너리, verification/에 다시 넣는 캡처 산출물, 2 GB 초과 파일은 거부(종료 코드 4). remote가 공개 저장소이거나 비공개인지 확인되지 않으면 커밋 전에 거부(R4, 종료 코드 4, 끄는 옵션 없음) |

에이전트 스킬: `tool/plugin/rdea/skills/rdea` (설치 확인, 갤러리, 기존 클론 참고, 새 클론은 `tool/plugin/rdea/skills/clone-site` 방법론으로 안내, 저장). 방법론 스킬 `clone-site` 는 같은 플러그인 안에 있다. Claude Code는 `--plugin-dir` 로, Codex는 `~/.agents/skills/` 링크로 연결한다 (루트 README "에이전트에 연결하기"). 예전 경로 `skills/clone-site` 는 새 위치를 가리키는 심볼릭 링크로 남겨 두었다.

## 실행

의존성은 저장소 루트 `node_modules`(playwright 1.60.0, pngjs)를 쓴다. 따로 설치하지 않는다.

```bash
node tool/bin/rdea.mjs --help
node tool/bin/rdea.mjs <명령> --help
```

## 첫 클론 순서

```bash
cd ~/rdea && rdea init https://example.com/        # -> ~/rdea/targets/<다음 번호>-example/
cd ~/rdea/targets/<번호>-example
rdea capture                                       # 원본 캡처 (가드 경유) -> source/
#   site/ 에 클론을 만들고 local_url 포트로 띄운다 (BUILD_STAMP, generated/manifest.json, 빌드 meta: capture-local --help)
rdea capture-local --out verification/local-capture/loop-001
rdea capture --out verification/ceiling-load-2 --tier full   # (선택) 원본 두 번째 로드
rdea ceiling --second verification/ceiling-load-2            # (선택) -> verification/ceiling.json
rdea score verification/local-capture/loop-001               # ceiling 없으면 weighted_score 기록 후 종료 코드 3
rdea report verification/local-capture/loop-001              # <실행 폴더>/report/*.html 파일 생성 (--serve 는 선택)
```

## 명령

| 명령 | 하는 일 | 네트워크 |
|---|---|---|
| `rdea init <url> [--dir 폴더]` | 대상 폴더 생성: `rdea.config.json`(사전 확인 경로 `/`), `README.md`, 빈 `source/ site/ verification/`. 위치: rdea 저장소 안에서 실행하면(sparse `~/rdea` 포함) `<저장소>/targets/<다음 번호>-<이름>` (번호 = 커밋된 `targets/` 목록과 작업 폴더의 `targets/` 중 최대 + 1), 저장소 밖이면 `./targets/<다음 번호>-<이름>`(./targets 가 있을 때) 또는 `./<이름>`(번호 없음, `rdea save` 불가). `--dir` 이 우선 | 없음 |
| `rdea check-config` | 설정과 허용 호스트 검증 | 없음 |
| `rdea route-graph` | discover 결과로 route-graph / route-scope 재생성 (build-route-graph만) | 없음 |
| `rdea capture [--only slug,..] [--out 폴더]` | discover-routes → build-route-graph → extract-dom → download-assets. `routes`가 직접 쓴 배열이면 build-route-graph는 건너뜀. full 티어 작업이 0개인 실행은 WARNING (원본 PNG 없음, 종료 코드는 그대로). `--out <폴더>`: extract 단계만 그 폴더(대상 안)에 = 같은 작업의 두 번째 원본 로드 (ceiling 입력; 원본 캡처·route-scope 는 그대로) | 원본 (가드 경유) |
| `rdea capture-local [--only ..] [--out 폴더]` | 로컬 클론 캡처 (localhost 밖 요청은 전부 차단). (M4.10) 캡처 단언: 외부 요청 0 (설정 `local_capture.external_exceptions` 호스트만 예외) + 같은 작업 원본 캡처 대비 텍스트 길이·문서 높이 ≥ 0.95. 실패 → run.json `usable:false` + `reasons`, 종료 코드 6. `score` 도 같은 단언을 다시 본다 | localhost만 |
| `rdea score <로컬 실행 폴더> [--only bp/slug,..]` | 레인 A(픽셀) + 레인 B(기하/텍스트) 채점. 점수표를 쓴 실행마다 `verification/SCORES.md` 에 한 줄(시각, 실행 폴더, 범위 = 전체 또는 `--only` 값, weighted, ceiling, normalized, 통과 쌍/전체, 종료 코드)을 자동으로 추가한다 (gitignore 아님, `rdea save` 로 올라감). ceiling 이 없거나 불완전하면 `weighted_score` 를 기록한 뒤 `normalized_score: null`, 종료 코드 3 (아래 "score의 normalized_score") | 없음 |
| `rdea report <실행 폴더> [--only bp/slug,..] [--serve]` | 채점 결과 HTML 파일을 `<실행 폴더>/report/` 에 쓴다 (`--serve` 는 선택): 목록 `index.html`(모든 작업의 점수·링크) + 작업별 페이지(기준/로컬 비교 슬라이더, pair score, 레인 B, 차이 영역). `--only`는 그 작업들만 페이지 생성. `--serve`는 127.0.0.1 임시 포트로 띄우고 URL만 출력 (브라우저는 열지 않음) | 없음 (127.0.0.1만) |
| `rdea ceiling --second <폴더,..>` / `--recheck` | 원본 재현성 상한: 원본 캡처 PNG를 디스크에 있는 두 번째 라이브 로드 PNG(`rdea capture --out <폴더>`로 만든다)와 비교 → `verification/ceiling.json`. 완전성(기대 = full 티어 작업 x bps) 미달이면 종료 코드 1. `--recheck`는 기존 파일만 다시 계산 (score의 normalized_score) | 없음 |
| `rdea audit` | 게이트 무결성 감사 D1-D14: 차원마다 PASS / FAIL / NOT_RUN 과 찾은 파일 | 없음 |

### 검증 레인 (M4, `tool/lib/lanes/`, 예전 clone-site 스킬 스크립트를 가드 경유로 이식)

원본은 설정 `reference_url`(가드 컨텍스트), 클론은 설정 `local_url`(localhost 전용 컨텍스트)이다. 뷰포트는 설정 `breakpoints`(`--bp`), 출력은 대상 폴더 안이다. 명령별 옵션은 `rdea <명령> --help`.

(M4.2) 측정하는 페이지(원본·클론 어느 쪽이든)의 문서 응답이 HTTP 4xx/5xx면 레인은 실패한다: 종료 코드 6, 한국어 이유, 출력 폴더에 `HTTP-FAIL.<레인>.json`(`usable:false`). 같은 레인을 다시 실행하면 그 표시는 지워진다. `interaction-parity`는 입력 레저 폴더에 크롤러의 표시가 있으면 비교하지 않고 6으로 끝난다. 오류 페이지를 일부러 재는 경우에만 `--allow-status 404`(정확한 코드, 쉼표 구분)를 붙인다. `capture`/`capture-local`도 문서 상태가 라우트의 기대값(보통 200, `kind: "404-document"` 라우트는 404)과 다르면 종료 코드 6이다.

| 명령 | 하는 일 | audit |
|---|---|---|
| `rdea self-verify [--routes ..] [--bp ..]` | 요소마다 같은 트리거: 효과/끝 상태/움직임/hover 차이 → `source/public-artifacts/self-verify-<bp>/gap-report.json`. (M4.7) HOVER 에 속성 단위 필드 추가: 요소+자손의 계산된 스타일 14개를 쉼·hover 에서 비교 (`HOVER-PROPS`), 픽셀 HOVER 불리언은 그대로. (M4.10) 움직임은 에너지 구간으로 판정. (M4.11) 프레임 간격 > 50 ms 면 한 번 재시도, 같은 쪽이 또 멈추면 STALL 발견 | D5 D6 D8 D10 D13 |
| `rdea interaction-crawler --side live\|local` | 라우트+상태 BFS, 상호작용 원장 → `interaction-crawl/<side>-<bp>/`. 시작 페이지가 4xx/5xx면 실패(6), 크롤 중 만난 4xx/5xx 페이지는 `http_findings`(url, status, found_from)에 기록만 | |
| `rdea interaction-parity` | 두 원장 비교 (오프라인) → `interaction-parity-<bp>/parity-report.json` | |
| `rdea xcurve-probe --route .. --trigger ..` | 클릭 뒤 요소 x(t) (rAF) → `verification/trajectory/xcurve-<이름>.json` | D7 |
| `rdea motion-curves --side live\|local --rep N` / `--score` | 패밀리(설정 `motion_curves.families` 또는 `--families`)마다 트리거 뒤 하위 트리 전체의 위치·크기·불투명도·색 곡선을 페이지 프레임 시계로 기록, floor(원본 rep0/rep1)·self(클론 rep0/rep1)·50 ms 자가 시험으로 채점 → `verification/trajectory/motion-curves/`. rep 0 기록이 그 쪽의 이전 rep 을 지우고 세션을 열며, rep1 은 같은 세션(60분 안)에서만 기록·채점된다. 판정 허용치(2 px, 0.05, 50 ms)는 **잠정값**(로컬 시험 사이트 1곳에서만 확인). (M4.9) 원본 rep1 이 없으면(바닥값 없음) 모든 패밀리 NOT_MEASURED, 판정 없음. (M4.6) `--rest-state`: 대기 뒤 roots 의 인라인 style.cssText·계산된 will-change 를 원본과 바이트 비교, 다르면 GAP (fill:forwards 끝 값은 못 봄) | D7 |
| `rdea state-harvest --side live\|local [--route /]` / `--parity` | 한 경로에서 버튼류(링크·폼 제출 제외)를 실제 마우스로 hover·클릭해 영역을 찾고, 영역마다 상태 그래프(클릭·hover 표, 상태별 스크린샷)를 닫고, DOM 이 바뀌는 링크 hover 를 기록 → `source/state-space/<side>/<bp>/`. `--parity` 는 두 표를 비교해 클론에 없는 원본 간선을 모두 적고 상태 스크린샷을 pairscore → `verification/state-space/state-parity-<경로>-<bp>.json`. 루트는 설정 `state_roots`(live/local CSS 선택자). 영역마다 상한 `--max-states 40`·`--max-loads 3`·`--region-max-s 180`; 상한에 걸린 영역은 비교에서 GAP. (M4.5) 걷기 전 입력 없이 1.5 s 간격으로 두 번 읽어 바뀌면 UNSTABLE: 걷지 않고, 양쪽 다면 VERDICT NOT_MEASURED (PASS 아님). 영역 = 클릭한 컨트롤과 바뀐 노드의 공통 조상 (state_root 안). (M4.6) GET 아닌 요청을 시도한 뒤 그 로드에서 기록한 상태·간선은 NOT_MEASURED (AFTER-NON-GET 줄). CSS `:hover` 만으로 된 효과와 전환 시간 차이는 이 레인이 보지 못한다(상태가 아니므로; 시간은 motion-curves) | - |
| `rdea transition-probe` / `trajectory-probe` | 트리거 뒤 고정 시각 / 연속 프레임 → `verification/trajectory/` | D7 |
| `rdea scroll-probe [--side live\|local \| --ceiling \| --score]` | 스크롤 가능 범위의 0–100 % 체크포인트 8개에서 뷰포트 쌍을 찍고 pairscore(≥ 99) + 짝지은 요소 사각형 기하(M4.6, 허용치는 ceiling 에서, 잠정) + 원본 대 원본 ceiling, 두 쪽 높이·멈춘 scrollY 가 다르면 측정 실패 → `verification/scroll-pairs/` (M4.5, 이전 대상의 scrollpair 계약) | - |
| `rdea scroll-check [--route ..\|--from-crawl]` | (M4.7) 휠 스크롤 동역학: 한 칸 곡선(휠 이벤트 시계, 프레임마다 scrollY, 40..800 ms) + 세 칸 누적 끝 위치, 원본 2회 + 클론 1회 → `verification/scroll-check/`. 부드러운 스크롤 여부는 측정으로 정한다(0 과 끝 위치 사이 프레임 3개 이상); 라이브러리 클래스 검사(이전 방식)로 되돌리지 않는다 — 의도된 선택, M4.8 에서 재확인 | - |
| `rdea canvas-check [--route ..\|--from-crawl]` | (M4.7) `<canvas>` 마다 쉼·hover 8x8 평균색 거리 + hover 반응, 허용치는 원본 2회 거리에서 → `verification/canvas-check/` | - |
| `rdea extract-animations [--side ..] [--route ..\|--from-crawl]` | (M4.9, P7) CSS @keyframes·transition/animation 규칙, `getAnimations()` 로드·스크롤 단계·실제 포인터 hover, R30 계속 움직이는 요소(축별 속도·방향·주기·진폭, JS 루프 표시) → `source/public-artifacts/specs/entrance-anims.json` ("<side>:<bp>" 별 병합) | D9 |
| `rdea visual-compare` | 비전 판정용 쌍 스크린샷 | |
| `rdea extract-state-space` / `extract-state-graph` | 상태 변형 목록 / 상태 그래프. (M4.8) extract-state-space 에 실제 포인터 hover 단계, 가장 높은 내부 스크롤러 단계(지점마다 기준 위치로 되돌림), 단계별 회계(captured + failures + not_triggered == 발견, 어긋나면 종료 코드 1) | |
| `rdea dynamic-fidelity --find ..` | 포인터 기울기 곡선 비교 (tilt만 구현) | |
| `rdea extract-webgl-shader` / `extract-webgl-uniforms` | GLSL 소스, uniform 이름/값 → `source/public-artifacts/shader/` | D9 |
| `rdea capture-authed --consent` | 로그인한 디버그 Chrome(127.0.0.1 포트만)에 붙어 캡처. **사용자 세션으로 실행: 매번 사용자 동의 필요**. 이 실행이 연 탭만 GET/HEAD, 허용 목록 호스트만(호스트 이름 정확 일치, 포트 무관; 막힌 수는 실행 로그 `aborted_host`) | |

#### 어떤 레인이 어떤 결함을 잡나 (로컬 시험에서 실제로 본 것만)

시험 사이트: 로컬 시험 사이트 원본과, 결함을 일부러 심은 클론 사본 (M4.2–M4.5). "잡음" = 그 레인이 GAP/차이를 보고함, "못 잡음" = 그 결함이 있는데 PASS 또는 차이 0. 표에 없는 레인·결함 조합은 **미검증**.

| 결함 종류 (심은 것) | 잡음 (시험) | 못 잡음 (시험) | 미검증 |
|---|---|---|---|
| CSS `:hover` (링크 카드의 hover 배경 제거) | `self-verify` HOVER live=true local=false 3건 (M4.4 전체 레인), M4.7 부터 HOVER-PROPS background-color 도; `motion-curves` card_hover GAP (M4.3, M4.4) | `state-harvest` PASS (M4.4, M4.5: 링크는 누르지 않고 DOM 이 바뀌는 hover 만 봄); `interaction-parity` 효과 차이 0 (M4.4 전체 레인) | 그 밖의 레인 |
| DOM 이 바뀌는 hover/클릭 상태 (탭 안 중첩 아코디언 동작 제거, 링크 JS hover 제거) | `state-harvest` GAP: 15/26 간선, 원본 6 상태 대 클론 3, 링크 hover 영역 없음 (M4.4, M4.5) | - | `self-verify`, `interaction-crawler`/`parity`, `extract-state-space`/`graph` (이 페이지에서 안 돌림) |
| 애니메이션 시간·곡선 (토글 pill 300 → 120 ms) | `motion-curves` yearly GAP (M4.3, M4.4); `self-verify` Yearly MOTION 0 프레임 대 5 프레임 (M4.8; 이전에는 EFFECT noop/state 로 잡힘), M4.10 부터 에너지 구간 210.6 대 82.9 ms (30/30); `xcurve-probe` 곡선이 다름 (판정 없음, 숫자만; M4.4 전체 레인) | `state-harvest` PASS (끝 상태가 같음; M4.4, M4.5) | `transition-probe`/`trajectory-probe` (프레임만, 판정 없음) |
| 포인터 연동 변형 (tilt 8 → 6) | `dynamic-fidelity` Δ 1.56° (판정 없음, 숫자만; M4.4 전체 레인) | - | 그 밖의 레인 |
| 스크롤 연동 움직임 (패럴랙스 비율 0.3 → 0.2) | `scroll-probe` 픽셀 GAP cp030 98.8 (M4.5, M4.6), 기하 GAP 22 / 46 px (M4.6); 같은 페이지끼리 둘 다 PASS | - | `visual-compare`, `motion-curves` wheel |
| 더 작은 스크롤 연동 차이 (0.3 → 0.27) | `scroll-probe` 기하 GAP 6 / 14 px, 허용 1 px (M4.6) | `scroll-probe` 픽셀만으로는 PASS 8/8 (99.51, 99.37; M4.6) | 그 밖의 레인 |
| 쉼 상태 인라인 스타일 (끝 transform 1 px, 여분 will-change) | `motion-curves --rest-state` REST GAP 3건 (M4.6) | 같은 페이지 `scroll-probe` 픽셀 99.21 PASS, 기하 1 px PASS; `motion-curves` 곡선 pos 1 px (허용 2) (M4.6) | 그 밖의 레인 |
| WAAPI `fill:forwards` 끝 값 1 px | - | `motion-curves --rest-state` (인라인 스타일이 아님: 구조상 못 봄, M4.6) | 곡선·기하로 잡히는지 미검증 (1 px 라 허용치 아래일 것으로 보임, 판정 안 함) |
| WebGL (uniform `u_color` 바뀜) | `extract-webgl-uniforms` 값이 다르게 기록됨 [0.9,0.3,0.2] 대 [0.2,0.3,0.9] (판정 없음; M4.4 전체 레인); `scroll-probe` GAP cp000–cp030 96.78 (M4.5 전체 레인, `/` 에서 쉬는 상태로 보이는 유일한 차이) | `extract-webgl-shader` 소스 같음 (정상: 바뀐 것은 uniform) | - |
| 정적 픽셀·기하 (전체 페이지 쌍) | - | - | `capture`/`capture-local`/`score` 에 심은 픽셀 결함으로는 미검증 (동등성 시험은 같은 결과를 내는지만 봄) |
| 측정 페이지 HTTP 4xx/5xx (서버 루트 잘못) | 모든 레인 종료 코드 6 + 표시 파일, capture/capture-local 6 (M4.2–M4.5); audit 은 표시 파일이 있는 차원을 FAIL (M4.3), D2 는 `usable:false` 를 FAIL (M4.4) | - | - |
| hover 가 양쪽에 다 있지만 속성이 조금 다름 (box-shadow 알파 0.20/0.28, 색 20/26) | `self-verify` HOVER-PROPS (M4.7) | `self-verify` 픽셀 HOVER 불리언 (양쪽 다 바뀌므로 같음, M4.7) | 그 밖의 레인 |
| 휠 부드러운 스크롤 곡선 (easeOutCubic → easeOutQuad, 600 ms) | `scroll-check` 곡선 15 px > 8 (M4.7) | `scroll-probe` 100 (즉시 scrollTo 라 휠 처리기가 안 돎); `motion-curves` wheel 자가 시험 실패 (M4.7) | 그 밖의 레인 |
| 캔버스 쉼 상태 색 (+16) / hover 반응 (반경 60 → 30) | `canvas-check` 쉼 16 > 10, hover 반응 2.98 대 11.92 (M4.7) | `scroll-probe` /canvas 픽셀 99.37 PASS (M4.7) | `extract-webgl-*` (2D 캔버스라 해당 없음) |
| 타이머·자동 재생 | `state-harvest` UNSTABLE → NOT_MEASURED (M4.5, M4.6; 1.5 s 를 나누어떨어지는 주기는 놓칠 수 있음, 미검증) | 이전 `state-harvest` 는 3 상태 순환 타이머에서 PASS (M4.5 HEAD 비교) | 그 밖의 레인 |
| GET 아닌 요청 뒤 상태 (원본은 가드가 막고 클론은 응답) | `state-harvest` 그 뒤 상태·간선을 NOT_MEASURED 로 뺌 (M4.6; 이전에는 같은 페이지끼리도 GAP 95.89, M4.5) | - | 그 밖의 레인 |
| 클래스·속성만 바뀌는 클릭 상태 (아코디언 `aria-expanded`, 모바일 메뉴) — 같은 페이지끼리 | `self-verify` (M4.8) DOM 변화로 state 결정: 같은 페이지 60회 x 양쪽에서 FAQ state 120/120, 거짓 EFFECT 갭 0 | 이전 규칙(innerHTML 길이): 같은 60회에서 13/120 쪽이 state 로 뒤집혀 거짓 EFFECT 갭 9 (M4.8) | - |
| 포인터 전용 hover (`pointerenter` 처리기 제거) | `extract-state-space` hover 단계: 원본 HOVER-VARIANT 2, 클론 1 (M4.8; 한쪽 레인이라 판정 없음, 숫자만) | 합성 mouseover/mouseenter (두 타일 모두 안 바뀜); 이전 도구의 hover (div 타일을 후보로 못 찾음, 0개) (M4.8) | `self-verify`, `state-harvest` |
| 같은 페이지끼리 클릭 움직임 (Products 드롭다운 250 ms, 프레임 에너지가 8 근처) | `self-verify` (M4.10) 에너지 구간 규칙: 같은 페이지 60쌍(유휴 40 + 부하 20)에서 Products 거짓 MOTION 0. 단 Yearly 는 유휴 40쌍 중 1쌍 거짓 MOTION (한쪽 구간 417.1 ms, 프레임 정지로 추정 = 가설; 두 규칙 모두 걸림, M4.10) | 이전 규칙(에너지 > 8 프레임 3개 이상): 같은 60쌍에서 거짓 MOTION 5 (M4.10) | 시간이 같고 이동 거리만 다른 움직임 (에너지 구간·지속 시간이 같음; 사각지대, 심어서 시험하지 않음) |
| 클릭 중 주 스레드 정지 (Yearly 클릭 100 ms 뒤 180 ms 바쁜 대기) | `self-verify` (M4.11) 한 번만 정지: 5/5 재시도, 갭 0; 매번 정지: 3/3 STALL 발견 (local 181–189 ms); M4.12 (기준 100 ms) 에서도 같음 (5/5, 3/3) | M4.10 까지: 정지가 움직임 중에 걸리면 거짓 MOTION (2/2) | M4.11(50 ms): 50–60 ms 끊김 연속으로 거짓 STALL 1/40. M4.12(100 ms, 지속 시간 규칙은 양쪽 구간 > 0 일 때만): STALL 0/40, Save draft 지속 시간 판정 안 함; 대신 기준 아래 89.5 ms 정지가 재시도 없이 구간을 줄여 거짓 MOTION 1/30, 재시도 뒤 36.5 ms 끊김으로 지속 시간 규칙 거짓 MOTION 1/40 (Products) |
| 클론이 외부 호스트를 요청 / 섹션 누락 (텍스트 또는 높이) | `capture-local` 과 `score` 캡처 단언 FAIL, 종료 코드 6, D2 FAIL (M4.10); 예외 목록에 넣으면 PASS; 캡처 뒤 job-meta 를 고친 실행은 `score` 가 FAIL | 텍스트만 보면 높이 누락을 못 잡고(높이 0.4261, 텍스트 1.0), 높이만 보면 FAQ 누락을 못 잡음(높이 0.9697, 텍스트 0.6856) (M4.10) | - |
| 내부 스크롤러의 스크롤 처리기 제거 | `extract-state-space` 내부 스크롤러 단계: 원본 dom_changed 4/4, 클론 0/4 (M4.8; 숫자만) | - | 그 밖의 레인 |
| 애니메이션 목록 (결함이 아니라 값 추출: keyframes 2, transition 규칙, WAAPI 회전, rAF 마키·흔들림, 스크롤 드러남) | `extract-animations` 모두 값까지 맞게 기록: 마키 -120 px/s 주기 2000.6 ms, 흔들림 주기 999.9 ms 진폭 10, 회전 180°/s, 드러남 CSSTransition 500 ms (M4.9) | 이전 도구 A: 마키·흔들림 값 없음(개수만), 스크롤 단계에 무한 반복이 섞임; 이전 도구 B: 흔들림·회전 0 px/s, 드러남을 마키로 셈, 스크롤 단계에서 드러남을 못 봄 (M4.9) | 클론과 비교하는 판정 없음 (한쪽 기록 레인) |

공통 옵션은 `--target <대상 폴더>`(기본: 현재 폴더)와 `--overlay <json>`(대상 파일을 고치지 않고 설정 덮어쓰기; 기본값은 `<대상>/verification/rdea-overlay.json`이 있으면 그것)이다.

## 설정

- 새 대상: `<대상>/rdea.config.json`. 이전 형식(`verification/capture-config.json`)도 그대로 읽는다.
- 허용 호스트: `network_guard.allow_hosts`. 없으면 `verification/allow-hosts.json`.
- 필수 키: `target`, `reference_url`, `local_url` 또는 `local_port`, `breakpoints`(또는 `viewports`), `settle_contract`, 허용 호스트.
- `routes`: 없거나 `"auto"`면 build-route-graph가 만든 `source/route-scope.json`을 쓴다 (`rdea init` 기본값). 배열이면 직접 쓴 목록. 분류 규칙은 `route_graph`.
- 시작 라우트(`reference_url`의 경로, `entry_url`이 있으면 그 경로도)는 분류와 상관없이 항상 full 티어다 (`route-scope.json`에 `entry_route: true`). 다른 페이지가 링크하지 않는 한 페이지 사이트의 홈도 스크린샷을 찍는다. 다른 라우트의 티어 규칙은 아래 그대로.
- `network_guard.preflight_path`: 캡처 전 사전 확인으로 GET 하는 경로. 기본 `/`(원본 첫 페이지; 2026-12-14 전에는 `/robots.txt`). 200이 아니면 종료 코드 6.
  원본의 `/` 가 허용 목록 밖 호스트로 리다이렉트하면 capture 는 사전 확인에서 멈춘다 (가드가 그 홉을 보내지 않음, 종료 코드 6). 그 호스트가 같은 사이트인지 확인한 뒤에만 `allow_hosts` 에 추가한다.
- `route_graph` 키(기본값은 `lib/config.mjs`의 `resolveRouteGraph`): `apps`·`default_app`·`app_names`(앱 판정), `form_path_re`·`auth_path_re`, `soft_404`·`soft_404_bps`,
  `app_rules.<앱>`(`distinct_paths`, `families`, `page_class`, `form`, `record_framer_fields`), `full_classes`·`full_if_discoverable_apps`(full 티어), `documents`(404 문서),
  `external_roles`, `templates_file`, `closure_note`, `representatives_order`. 기본값: 앱 하나(`site`), 패밀리·폼·인증 규칙 없음, 404 문서 하나
  (`/__rdea-nonexistent-404-probe`, 기대 404, 측정 안 함).
- 사이트 전용 값은 설정 키로 옮겼다: `controls`, `discovery.sampled_posts`, `local_build_check`, `local_capture.job_limit_ms_by_slug`, `extract.platform_notes`, `network_guard.selftest_extra_urls`, `network_guard.connectivity_probe_url`, `network_guard.preflight_path`, `route_graph`.

## 네트워크 가드

- 라이브 브라우저는 `launchBrowser()`로만 띄운다. 이 함수가 `browser.newContext()`/`newPage()`를 막는다.
- 라이브 컨텍스트는 `newGuardedContext()`로만 만든다: GET/HEAD만, 호스트 정확 일치, 경로 범위·거부 접두사, 추적 파라미터 거부, `/admin` 거부, 429/5xx 차단기, 서비스워커·웹소켓·비콘 차단, 첫 탐색 전 자가 시험.
- 로컬 컨텍스트는 `newLocalContext({ base })`만 쓴다. base는 localhost여야 하고, base 밖으로 나가는 요청은 전부 차단·기록된다.
- (M4.1) 이 두 함수가 만든 컨텍스트와 그 안의 모든 페이지(새 탭·팝업 포함)에서는 레인이 `route()`를 걸어도 가드를 건너뛸 수 없다: 핸들러의 `route.continue()`는 `fallback()`으로 바뀌어 가드가 마지막에 판정하고, `route.fetch()`는 요청을 차단한 뒤 오류, `routeWebSocket()`·`routeFromHAR()`·컨텍스트 `unrouteAll()`·핸들러 없는 `unroute()`는 거부된다.
- 타임아웃 분류용 연결 확인 요청도 가드(liveFetch)를 거친다. 그 URL의 호스트가 허용 목록에 없으면 요청하지 않고 `unknown (probe skipped: host not allowlisted)`으로 분류한다.
- (P12) 라이브 컨텍스트의 모든 요청은 가드의 루프백 프록시(`lib/guard-proxy.mjs`, 127.0.0.1, 포트는 OS가 고름)를 지난다. route 처리기는
  리다이렉트의 첫 요청만 보므로, 그 다음 요청(홉)은 이 프록시가 막는다. HTTPS(CONNECT)는 호스트가 허용 목록에 있고 포트가 443 또는 원본의
  포트일 때만, 평문 HTTP는 route 처리기와 같은 규칙(`decide()`: 메서드, 호스트, 경로 범위·거부 접두사, `/admin`, 추적 파라미터)일 때만 보낸다.
  거부는 응답 없이(403을 보내면 허용 목록 밖 호스트의 응답으로 보여 G2가 걸린다) 소켓을 닫고 `guard-aborts.jsonl`에 `type: "proxy-hop"` 기록을 남긴다(멈춤 아님). 컨텍스트마다 프록시 계정이 따로라서
  측정 암(block-impact)의 허용 목록도 컨텍스트별로 적용된다. 프록시를 못 띄우면 라이브 컨텍스트를 만들지 않는다. 설정 `context_options.proxy`는
  거부되고, 레인이 넘긴 `proxy` 옵션은 가드 값으로 덮인다. 로컬 컨텍스트에는 프록시가 없다. 프록시를 거치면 QUIC/HTTP3는 쓰지 않는다(h2/h1).
- `RDEA_DNS_SINKHOLE=1`(오프라인 시험용)은 브라우저가 127.0.0.1/localhost 외의 호스트를 해석하지 못하게 한다. (P12) 프록시를 쓰면 이름은
  프록시가 해석하므로, 프록시도 같은 규칙으로 그 밖의 호스트를 해석 전에 거부한다(`dns-sinkhole`). 도달 범위를 줄이기만 한다.
- 가드를 끄는 옵션은 없다.

### 라이브 실행 기록 (M4.14): `verification/guard-stats.<레인>.json`

라이브(가드) 컨텍스트를 하나라도 연 프로세스는 대상 폴더의 `verification/guard-stats.<레인>[.<side>][.rep<N>].json` 에 다음을 쓴다.
`<레인>` 은 스크립트 파일 이름이다 (예: `self-verify`, `scroll-probe`, 캡처는 `extract-dom`). (M4.15) 레인에 `--side`·`--rep` 를 주면
이름에 붙는다 (예: `guard-stats.motion-curves.live.rep0.json`, `guard-stats.interaction-crawler.live.json`). 없으면 붙지 않는다.

| 필드 | 뜻 |
|---|---|
| `live_page_loads`, `page_loads_by_status` | 라이브 쪽 페이지 로드 = 메인 프레임 문서 응답 (클릭·리다이렉트로 생긴 탐색 포함) |
| `responses_by_host_method`, `responses_total` | 가드 컨텍스트가 받은 응답, 호스트·메서드별 (가드 캐시가 디스크에서 준 응답 포함) |
| `blocked_non_get_by_host` | 가드가 막은 GET/HEAD 아닌 요청, 호스트별 (가드 자가 시험 요청 포함) |
| `refused_non_allowlisted_hosts` | 허용 목록에 없어 막은 요청, 호스트별 |
| `other_blocked_get_by_host_reason` | 그 밖에 막은 GET (경로 범위, 추적 파라미터, 웹소켓 등) |
| `redirect_hops` | (P12) 가드 규칙을 통과한 리다이렉트 홉 수 |
| `proxy_refused_by_host_method_reason` | (P12) 가드 프록시가 거부한 요청·CONNECT, `호스트\|메서드\|사유`별 |
| `proxy_server` | (P12) 이 프로세스가 쓴 가드 프록시 주소 (실제 포트) |
| `breaker` | 429/5xx 차단기 상태 (`tripped`, 걸렸으면 기록 내용) |
| `lane`, `state`, `exit_code`, `started_at`, `ended_at`, `rdea_version`, `argv` | 실행 정보 |

- 첫 가드 컨텍스트를 열 때 `state: "running"` 으로 한 번, 프로세스가 끝날 때 `state: "exited"` 와 종료 코드로 다시 쓴다.
  HTTP 4xx/5xx 종료(6), 차단기 종료(75), 처리 안 된 오류(1) 에서도 쓴다. SIGKILL·SIGTERM 으로 죽으면 `running` 으로 남는다:
  그 파일은 끝나지 않은 실행의 기록이다.
- 같은 레인·side·rep 을 다시 돌리면 그 파일만 바꿔 쓴다 (예: `motion-curves --side live --rep 1` 은 rep 0 의 파일을 건드리지 않는다).
  side·rep 이 없는 레인(`self-verify`, `scroll-check`, `--ceiling` 등)은 다시 돌리면 마지막 실행만 남는다.
  라이브 컨텍스트를 열지 않는 실행(`--side local`, `--score`)은 파일을 건드리지 않는다.
- 사용자 Chrome 에 붙는 `--cdp`/`capture-authed` 경로(`attach.mjs`)는 가드 컨텍스트가 아니라서 이 파일을 쓰지 않는다.
- 숫자는 세기만 한다. 가드의 판정은 바뀌지 않는다.

### 가드의 멈춤 (P11)

- 가드 컨텍스트에서 GET/HEAD 아닌 요청이 응답을 받거나(G1), 허용 목록 밖 호스트가 응답하면(G2) 프로세스는 종료 코드 76으로 끝나고
  `verification/GUARD-LEAK.json`(첫 기록)과 `guard-leaks.jsonl`을 쓴다. 이 파일이 있는 동안 라이브 컨텍스트와 liveFetch는 76으로
  거부한다(G3). 사고 기록을 읽은 사람이 지운다 (차단기 플래그와 같은 규칙).
- 허용 호스트가 다른 호스트로 리다이렉트하면 그 다음 요청은 가드의 route 처리기를 거치지 않는다 (P11 로컬 시험에서 측정: 탐색과 이미지
  모두). (P12) 이제 그 홉은 가드 프록시가 나가기 전에 거부한다: 서버에 닿지 않고, 페이지에서는 네트워크 오류(`ERR_EMPTY_RESPONSE`)로
  보이며, 가드는 멈추지 않는다. 허용 호스트끼리의 리다이렉트는 그대로 통과한다. `rdea live-run`의 W1도 `type: "proxy-hop"` 기록
  (프록시가 거부함, 나간 것 없음)은 멈추지 않고 단계별로 센다(run.json `steps[].proxy_refused`). 레코드 종류로만 판정하므로
  route 처리기가 막은 non-GET은 전과 같이 78로 멈춘다 (사용자 승인 2026-12-13).
- (P12, G5) 프록시는 TLS를 풀지 않으므로 HTTPS 홉의 경로는 보지 못한다. 그래서 리다이렉트 홉(`redirectedFrom()`이 있는 요청)이 가드 규칙에
  맞지 않는데 프록시 규칙으로는 나갈 수 있는 경우(허용 호스트의 HTTPS 홉이 범위 밖·거부 경로로 가는 경우) 종료 코드 76으로 멈춘다
  (`G5 redirect hop outside scope`, GUARD-LEAK.json). 감지이지 차단이 아니다: 그 홉이 멈춤 전에 나갈 수 있다.
- (P12) 가드의 불변 자산 캐시(`immutableFulfil`)는 리다이렉트를 따라가지 않는다(`maxRedirects: 0`). 3xx는 저장하지 않고 브라우저에
  돌려주며, 브라우저는 프록시를 거쳐 따라간다.
- `RDEA_LIVE_LOAD_BUDGET=<n>`이 있으면(`rdea live-run`이 넣음) 그 프로세스의 n+1번째 페이지 로드에서 종료 코드 77 (G4). 없으면 제한 없음.

### 계획된 라이브 실행: `rdea live-run` (P11)

`rdea live-run --plan <파일> --rehearsal <로컬 클론 URL>`로 먼저 리허설하고, 24시간 안에 같은 plan으로 `--rehearsal` 없이 실행한다.
단계마다 차단된 non-GET을 분류해(가드 자가 시험 / 원본 호스트 / 설정 `live.analytics_vendors` / 그 밖) 멈추고(78; 가드 프록시의 `proxy-hop` 거부 기록은 세기만 함), 예산(77),
시작·끝 빌드 괄호를 확인한다: 빌드 식별(배포 id·buildId, generator, 청크·모듈 목록)이 다르면 무효 79, 서빙된 HTML 해시만 다르면 run.json 경고(무효 아님).
통과 = 멈춤 없음 + 빌드 같음 + 모든 단계 종료 코드 0 또는 1 (1 = 레인이 차이를 찾음). 2·4·6·75 등이 하나라도 있으면 그 리허설은 라이브를 열지 않는다. plan 형식과 종료 코드는 `rdea live-run --help`에, 감시 규칙 W1-W4는 아래에 있다.
분석 업체 항목은 대상 설정에만 둔다: `{ "domain" | "host", "methods"(기본 ["POST"]), "evidence", "approved" }`. 근거(차단 기록)와
승인(사용자)이 없으면 설정을 읽지 않는다. 도구 코드에는 업체 이름이 없다.

#### live-run 감시 규칙 (W1-W4)

- 단계는 plan 순서대로 각자 자식 프로세스 그룹(`rdea <args> --target <대상>`)으로 돈다. 멈출 때는 그 그룹만 SIGTERM, 3초 뒤 SIGKILL.
- **W1 차단된 non-GET** (`verification/guard-aborts.jsonl`, 실행 시작부터): GET/HEAD 아닌 차단 기록을 이 순서로 분류한다.
  1. 가드 자가 시험: (메서드, URL)이 그 대상의 자가 시험 목록(`network_guard.selftest_extra_urls` 포함) 또는 가드 keepalive 싱크와 정확히 같고,
     5초 안에 같은 라벨의 `guard-selftest-runs.jsonl` 기록이 있으면 면제. 기록이 없으면 멈춤.
  2. 원본 호스트: 업체 목록과 상관없이 항상 멈춤(78).
  3. 승인된 업체(`live.analytics_vendors`, 메서드가 그 항목의 `methods` 안): 기록만. `host`는 정확 일치, `domain`은 `h === d` 또는
     `h.endsWith('.' + d)`(점 경계 필요: `evil<d>`는 안 맞음).
  4. 그 밖: 멈춤(78).
  `type: "proxy-hop"` 기록은 분류하지 않고 단계별로 센다(위 P12).
- **W2 예산**: 자식마다 `RDEA_LIVE_LOAD_BUDGET = budget − 지금까지 로드`를 넣는다(로드 수는 자식의 exited `guard-stats`의 `live_page_loads`).
  라이브 단계가 exited 기록을 남기지 않으면 멈춤(78, `no-stats`). 자식 77은 실행 77.
- **W3 리허설**: 원본 대신 로컬 클론(그 호스트를 허용, `RDEA_DNS_SINKHOLE=1`, overlay는 실행 폴더의 `rehearsal-overlay.json`)으로 같은 plan을
  돌리고 단계별 로드를 센다. 예산도 W2와 같이 적용되므로 합계가 `budget`을 넘으면 넘은 단계에서 77로 끝난다(라이브 요청 없음).
  라이브는 같은 plan sha256의 통과한 리허설(24시간 안)이 있어야 한다.
- **W4 빌드 괄호**: 첫 단계 전과 마지막 단계 뒤 `capture --steps extract --only <routes> --bps <bps>`를 새 `bracket-start/`·`bracket-end/`에
  (설정·overlay 사본과 함께, 이어 받지 않고 지우고 다시) 찍고 `tokenDiff`로 비교한다. 빌드 식별 차이(또는 한쪽 토큰 없음)만 무효(79, `VOID.json`,
  run.json `void: true`, 레인 출력은 남김). 끝 괄호 전에 멈춘 실행은 무효가 아니라 미완료.
- 업체 항목 검증(틀리면 설정 로드 실패, 종료 코드 2): `host`/`domain` 중 정확히 하나, 비어 있지 않은 `evidence`·`approved`, `domain`에 점 포함,
  원본 호스트와 맞는 항목 금지, `methods`에 GET/HEAD 금지. `domain` 항목은 그 아래 호스트 두 개 이상의 근거나 명시한 이유가 필요하다.
  업체 추가: 78로 멈춘 run.json의 차단 기록을 `evidence`로 적고, 사용자가 승인한다(`approved` = 누가, 언제).
- plan `fresh`: 실행 전에 지울 대상 기준 경로(대상 밖, 설정 파일, `verification/live-run` 안은 거부). 단계 `"live": false`: 가드 컨텍스트를
  열지 않는 단계(`--side local`, 채점), guard-stats 파일이 필요 없다.
- 흐름: exit 6이 두 단계 연속이면 6으로 멈춤. 그 밖의 0 아닌 레인 종료는 기록하고 계속하며 최종 종료 코드는 그 첫 코드(통과 규칙은 위와 같음).
  괄호 캡처가 실패하면 그 코드로 끝(미완료). SIGINT/SIGTERM은 자식 그룹을 멈추고 130. 거부된 실행(plan, 설정, 리허설 없음)은 2, 실행 폴더를 만들지 않는다.
- 출력 `verification/live-run/<id>/`: `run.json`(plan sha, 모드, 단계별 name·rc·secs·loads·child_pid·proxy_refused, stop, build, void, warnings),
  `logs/<단계>.txt`, `stats/<단계>/guard-stats.*.json`, `aborts/<단계>.json`, `bracket-start/`, `bracket-end/`, 무효면 `VOID.json`. 레인 출력은 옮기거나 지우지 않는다.
- 시험 전용 스위치 `RDEA_GUARD_CANFAIL`(원본이 localhost 주소가 아니면 거부): `leak`(127.0.0.1로 POST 하나 통과 → G1), `foreign`(허용 안 된
  `localhost`로 GET 하나 통과 → G2), `proxy`(프록시 검사만 끔 → P12 시험이 실패할 수 있음을 증명). 어느 값이든 프록시 검사는 꺼진다.
  live-run은 자식에게 이 값을 넘기지 않는다.
- 적용 안 됨: `--cdp`/`capture-authed`(사용자 Chrome, 가드 컨텍스트 아님: G1-G5·프록시·guard-stats 없음), `liveFetch`(자체 GET 전용 경로,
  리다이렉트를 직접 따라가며 홉마다 검사; G4는 브라우저 문서 로드만 센다).

## 시험 (로컬, 네트워크 없음)

`node tool/test/<이름>.mjs`: guard-test(가드 규칙), bypass-test(M4.1 우회 15개), breaker-netfail-test(차단기·네트워크 실패 함정), p11-guard-test(G1-G4, 리다이렉트), p11-live-run-test(live-run W1-W4), p12-proxy-test(P12 가드 프록시·G5, 로컬 자체 서명 TLS 서버 포함), public-remote-test(R4 공개 저장소 거부), onboarding-test(init 위치·save 해석, 사전 확인 기본값 `/`, 시작 라우트 full 티어, full 티어 0개 WARNING, capture --out). 모두 통과면 종료 코드 0.

## report 크기

PNG를 data: URI로 그대로(무손실) 넣는다. 그래서 작업 페이지 하나는 그 작업 PNG 두 장 합계의 약 1.33배다 (시험 6개 작업: 1.8 MB ~ 41.5 MB). `index.html`에는 이미지가 없어서 작다 (5.3 KB). 큰 실행은 `--only`로 필요한 작업만 페이지를 만든다.

## audit 판정

- PASS: 산출물이 있다.
- NOT_RUN: 그 차원의 도구가 이 패키지(`tool/lib/lanes`, `tool/lib`)에 없고 산출물도 없다. M4부터 D5 D7 D8 D10 의 도구가 들어 있어 NOT_RUN은 나오지 않는다.
- FAIL: 그 밖에 산출물이 없다. 또는 (M4.3) 그 차원이 산출물을 읽는 폴더에 `HTTP-FAIL.<레인>.json` 표시가 있다 (예전 산출물이 남아 있어도 FAIL, 이유를 `HTTP-FAIL:` 줄로 보여 준다). 표시는 같은 레인을 다시 정상 실행하면 지워진다. (M4.4) D2는 `verification/local-capture/*/run.json` 중 `usable:false`(capture-local이 기대와 다른 HTTP 상태를 만난 실행, M4.10 부터 캡처 단언 실패도)가 하나라도 있으면 FAIL이다 (이유를 `UNUSABLE:` 줄과 `사유:` 줄로 보여 준다).
- 모든 줄이 PASS일 때만 종료 코드 0이다.

## ceiling 만들기

`rdea ceiling`은 디스크에 있는 원본 PNG 두 벌을 비교한다 (새 요청 없음). 두 번째 벌은 `rdea capture --out`으로 찍는다.

1. `rdea capture` — 원본 캡처 (`source/public-artifacts/hydrated-dom/`)
2. `rdea capture --out verification/ceiling-load-2 --tier full` — 같은 작업의 두 번째 원본 로드 (가드 경유, 라이브). extract 단계만, 원본 캡처와 route-scope 는 건드리지 않는다. 폴더에 이전 실행이 있으면 끝난 작업은 건너뛰므로 새로 찍을 때는 빈 폴더를 쓴다
3. `rdea ceiling --second verification/ceiling-load-2` — `verification/ceiling.json` (기대 = full 티어 작업 x bps, 빠지면 종료 코드 1)
4. `rdea score <로컬 실행 폴더>` — `scorecard.json`에 `normalized_score`

`--out`은 extract-dom의 `HD_DIR`(시험 실행 출력 스위치)이다. 그 폴더의 `capture-run.json`은 `trial: true`로 기록된다.
실행 출력 폴더 `verification/local-capture/`(capture-local 기본 `--out` 은 `verification/local-capture/run`, 문서의 예는 `loop-NNN`)와
`verification/ceiling-load-*/`(두 번째 로드)는 루트 `.gitignore`에 있어 `rdea save`가 건너뛴다 (save는 `git status`로 변경을 세므로 무시된 파일은 빠진다).
그 안의 md 보고서(`visual-diff-inspection.md`)는 다시 포함되어 올라가고, `verification/ceiling.json`도 올라간다. `score`가 쓰는 `scorecard.json`·
`content-coverage.json`·`visual-diff-inspection.json`과 `report/`는 실행 폴더 안이라 올라가지 않는다 (점수를 남기려면 md 보고서에 적는다).
그 밖의 경로로 `verification/` 하위 폴더에 넣은 캡처 산출물은 여전히 R2로 거부된다. 점수 기록은 `verification/SCORES.md`(score가 자동으로 한 줄씩 추가, save로 올라감)에 남는다.

## ceiling 병합 제안

승인된 제안 3·5·7·11을 병합했다: 완전성 계산, `--recheck`, 미완전 시 종료 코드 1, 행별 mae/rms/height_ratio/kind. 나머지 제안(라이브 2회 캡처 등)은 병합하지 않았다.

## score의 normalized_score

다음 경우에는 `normalized_score`를 계산하지 않는다. 값은 `null`이 되고, `normalized_score_reason`에 이유가 한국어로 들어간다. `rdea score`의 종료 코드는 3이고, `weighted_score`는 그대로 기록한다 (점수표와 `rdea report`는 그대로 쓸 수 있다). ceiling을 만드는 순서는 위 "ceiling 만들기".
- `ceiling.json`이 없을 때: `ceiling 없음`
- `ceiling_score`가 null일 때: `ceiling 없음`
- ceiling이 불완전할 때: `ceiling 불완전: N개 누락`
- 이전 형식이라 완전성 정보가 없을 때

## 범위 밖

fetch-site-level, scan-js-routes, finalize-manifest, block-impact, R11 프로브는 옮기지 않았다 (build-route-graph의 route-scope 출력은 scan-js-routes에 의존하지 않는다).
