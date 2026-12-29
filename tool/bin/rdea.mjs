#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig, ConfigError } from '../lib/config.mjs';
import { findCheckout, nextTargetNumber } from '../lib/repo.mjs';

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib');

const HELP = {
  main: `rdea — 클론 검증 하니스 + rdea 저장소 도구 (M4)

사용법: rdea <명령> [옵션]

명령:
  init <url> [--dir <폴더>]     새 대상 폴더를 오프라인으로 만든다 (네트워크 요청 없음)
  capture [--only ...]          원본 캡처: discover-routes -> build-route-graph -> extract-dom -> download-assets
                                (--out <폴더>: 같은 작업의 두 번째 원본 로드만 따로 찍는다 = ceiling 입력)
  capture-local [--only ...]    로컬 클론 캡처 (localhost 전용 컨텍스트)
  score <로컬 실행 폴더>         원본 vs 로컬 채점 (레인 A 픽셀 + 레인 B 기하/텍스트)
  check-config                  설정 파일만 검증한다
  route-graph                   discover 결과로 route-scope를 다시 만든다 (오프라인, build-route-graph만)
  ceiling --second <폴더,...>   원본 라이브 재현성 상한 (capture --out 으로 찍은 두 번째 로드와 비교, 오프라인)
  report <실행 폴더> [--serve]   채점 결과 HTML 파일을 <실행 폴더>/report/ 에 쓴다 (목록 index.html + 작업별 페이지). --serve 는 선택
  audit                         게이트 무결성 감사 D1-D14 (PASS / FAIL / NOT_RUN, 오프라인, 설정 불필요)
  live-run --plan <파일>         계획된 라이브 실행: 단계별 감시(차단된 non-GET, 예산, 빌드 괄호). 같은 plan의 리허설이 먼저 필요

검증 레인 (예전 clone-site 스킬 스크립트를 가드 경유로 이식, tool/lib/lanes/. 원본 = 설정 reference_url, 클론 = 설정 local_url):
  (공통) 측정하는 페이지(원본·클론 어느 쪽이든)의 문서 응답이 HTTP 4xx/5xx면 실패: 종료 코드 6, 출력 폴더에 HTTP-FAIL.<레인>.json.
        오류 페이지를 일부러 잴 때만 --allow-status 404 (정확한 코드, 쉼표 구분).
  self-verify                   요소마다 같은 트리거를 양쪽에: 효과/끝 상태/움직임/hover 차이 (D5 D6 D8 D10 D13)
  interaction-crawler           한쪽(--side live|local) 라우트+페이지 내 상태 BFS, 상호작용 원장
  interaction-parity            두 원장 비교 (위치 매칭), 오프라인
  xcurve-probe                  버튼 클릭 뒤 요소 x(t) 곡선 (rAF) (D7)
  motion-curves                 트리거 뒤 하위 트리 전체의 위치·크기·불투명도·색 곡선, floor/self/자가 시험 채점 (D7)
  state-harvest                 버튼류 상태 그래프(클릭·hover 표)와 상태별 스크린샷, 원본/클론 표 비교 (설정 state_roots)
  transition-probe              트리거 뒤 고정 시각 프레임 (D7)
  trajectory-probe              트리거 뒤 연속 프레임 (D7)
  scroll-probe                  스크롤 체크포인트 쌍: 채점 + ceiling (뷰포트, 스크롤 가능 범위 비율)
  scroll-check                  휠 스크롤 동역학: 한 칸 곡선(휠 이벤트 시계, 프레임마다 scrollY) + 세 칸 누적 끝 위치, 원본 2회
  canvas-check                  <canvas> 마다 쉼·hover 8x8 평균색 + hover 반응, 허용치는 원본 2회 거리에서
  extract-animations            CSS @keyframes/transition + getAnimations() 로드·스크롤·hover + 계속 움직이는 요소 (D9)
  visual-compare                라우트 x 스크롤 x 로드 순서 쌍 스크린샷 (비전 판정용)
  extract-state-space           안전한 클릭 하나씩: 상태 변형 목록
  extract-state-graph           상태 그래프 DFS (깊이 제한)
  dynamic-fidelity              포인터 기울기(tilt) 곡선 비교
  extract-webgl-shader          GLSL 소스 + uniform 이름 (D9)
  extract-webgl-uniforms        uniform 마지막 값
  capture-authed                로그인한 디버그 Chrome에 붙어 캡처 (--consent 필수, 사용자 세션)

저장소 명령 (대상 설정 불필요):
  setup [--dir <폴더>]          rdea 저장소 설치/업데이트/점검 (부분 클론 또는 pull --ff-only, LFS, npm ci, chromium)
  get <번호> [--full]           대상 하나를 받는다 (site + 사이트가 읽는 자산, --full 은 대상 전체)
  gallery [--refresh] [--serve] 사이트 썸네일 그리드 (누르면 원본 사이트). --refresh 는 썸네일을 라이브로 새로 찍음
  save <번호> [--yes]           대상 변경을 검사 후 1 GB 배치로 커밋+푸시 (--yes 없으면 목록만)

공통 옵션:
  --target <폴더>    대상 폴더 (기본: 현재 폴더)
  --overlay <파일>   설정 위에 덮어쓸 JSON (기본: <대상>/verification/rdea-overlay.json 이 있으면 그것)
  -h, --help         도움말 (명령 뒤에 붙이면 명령별 도움말)

첫 클론 순서 (대상 폴더 안에서; 에이전트는 별칭 대신 node ~/rdea/tool/bin/rdea.mjs 로 부른다):
  rdea init <url>                         rdea 저장소 안이면 <저장소>/targets/<다음번호>-<이름>, 밖이면 ./<이름>
  rdea capture                            원본 캡처 (가드 경유)
  (site/ 에 클론을 만들고 local_url 포트로 띄운다)
  rdea capture-local --out verification/local-capture/loop-001
  rdea capture --out verification/ceiling-load-2 --tier full   (선택) 두 번째 원본 로드
  rdea ceiling --second verification/ceiling-load-2            (선택) 상한 -> verification/ceiling.json
  rdea score verification/local-capture/loop-001               ceiling 이 없으면 weighted_score 를 쓰고 종료 코드 3
  rdea report verification/local-capture/loop-001              HTML 파일 생성 (--serve 는 선택)

설정 파일: <대상>/rdea.config.json, 없으면 <대상>/verification/capture-config.json (이전 형식).
허용 호스트: 설정의 network_guard.allow_hosts, 없으면 <대상>/verification/allow-hosts.json.
모든 라이브 브라우저 컨텍스트는 네트워크 가드(GET/HEAD만, 정확한 호스트 일치, 경로 범위,
요청 속도 차단기, 서비스워커/웹소켓/비콘 차단)를 거친다. 가드를 끄는 옵션은 없다.`,
  init: `rdea init <url> [--dir <폴더>] [--port <로컬포트>]

새 대상 폴더를 만든다. 네트워크 요청을 하지 않는다 (fs 쓰기만).
  <url>           원본 사이트 URL (예: https://example.com/)
  --dir <폴더>     만들 폴더 (기본값보다 우선). 기본:
                   rdea 저장소 안에서 실행하면(예: cd ~/rdea, sparse 설치 포함) <저장소>/targets/<다음번호>-<이름>.
                     다음번호 = 커밋된 targets/ 목록(git ls-tree, sparse 라도 전체)과 작업 폴더의 targets/ 중 가장 큰 번호 + 1.
                     이 폴더는 rdea save <번호> 로 올릴 수 있다 (save 가 sparse-checkout 에 넣는다)
                   저장소 밖: ./targets 가 있으면 targets/<다음번호>-<이름>, 없으면 ./<이름> (번호 없음: rdea save 대상 아님)
  --port <번호>    로컬 클론 포트. 기본: 4000+번호 (예: 070 -> 4070)

만드는 것: rdea.config.json (허용 호스트 = 그 원본 호스트 하나, 브레이크포인트 390/1440, 사전 확인 경로 /,
settle_contract 기본값), README.md, 빈 source/ site/ verification/ 폴더.
이미 내용이 있는 폴더에는 쓰지 않는다.`,
  capture: `rdea capture [--only <slug,...>] [--bps <이름,...>] [--tier full|cheap] [--steps discover,graph,extract,download] [--out <폴더>]

원본 사이트를 가드된 브라우저로 캡처한다:
  1. discover-routes    -> source/site-level/served-html, source/public-artifacts/discovery/served-crawl.json
  2. build-route-graph  -> source/public-artifacts/route-graph.json, external-links.json, source/route-scope.json
                           (오프라인. "routes"가 직접 쓴 배열이면 건너뛴다)
  3. extract-dom        -> source/public-artifacts/hydrated-dom/<bp>/<slug>/
  4. download-assets    -> source/assets/, source/public-artifacts/resource-manifest.json
  --only    extract-dom을 이 slug들로 제한 (환경변수 ONLY=)
  --bps     extract-dom 브레이크포인트 제한 (환경변수 BPS=)
  --tier    extract-dom 티어 제한 (환경변수 TIER=)
  --steps   실행할 단계만 고른다 (기본: 네 단계 전부, "routes"가 배열이면 graph 제외)
  --out     extract-dom 출력을 source/public-artifacts/hydrated-dom 대신 이 폴더(대상 폴더 안)에 쓴다 = 같은 작업의 두 번째
            원본 로드 (rdea ceiling --second 의 입력). extract 단계만 돈다 (--steps 기본값이 extract, 다른 단계는 거부).
            원본 캡처(hydrated-dom)와 route-scope 는 건드리지 않는다. 폴더에 이전 실행이 있으면 끝난 작업은 건너뛴다(이어 받기):
            새로 찍으려면 빈 폴더를 쓴다. 예: rdea capture --out verification/ceiling-load-2 --tier full
full 티어 작업이 0개인 실행은 WARNING 을 출력한다 (원본 스크린샷이 없어 채점·ceiling 불가). 종료 코드는 그대로.
라우트 목록: "routes"가 없거나 "auto" 또는 파일 경로면 build-route-graph가 만든 route-scope를 쓰고,
배열이면 그 배열을 그대로 쓴다. 분류 규칙은 설정 route_graph (키와 기본값: tool/README.md "설정").
문서 상태가 라우트의 기대값(200, kind "404-document" 는 404, 또는 expect_status)과 다른 작업이 있으면 그 작업은 무효,
실행은 종료 코드 6 (M4.2). 사전 확인(network_guard.preflight_path, 기본 / = 원본 첫 페이지)이 200이 아니면 6 (M4.3).
그 밖에 실패한 작업이 있으면: 네트워크 실패 4, 다른 실패 2 (M4.3; 이유는 각 작업의 job-meta.json).`,
  'capture-local': `rdea capture-local [--only <slug,...>] [--out <폴더>] [--port <번호>] [--bps ...] [--tier ...] [--shot full|all|none] [--jobs-file <파일>]

로컬 클론(http://localhost:<port>)을 원본과 같은 settle/촬영 코드로 캡처한다.
localhost 밖으로 가는 요청은 전부 차단·기록된다 (newLocalContext).
  --out    출력 폴더 (기본: verification/local-capture/run). verification/local-capture/ 아래는 gitignore (rdea save 가 건너뜀, md 보고서는 올라감)
  --port   기본: 설정의 local_port / local_url
R29: <site>/BUILD_STAMP, <site>/generated/manifest.json 과 문서의 빌드 meta 가 일치해야 한다 (설정 local_build_check).
클론 문서 상태가 기대값과 다르면 run.json 에 http_status_fails, usable:false 를 쓰고 종료 코드 6 (M4.2).
(M4.10) 캡처 단언 두 가지 (lib/capture-asserts.mjs), 실패하면 run.json usable:false + reasons, 종료 코드 6:
  자기 완결   작업마다 external_requests_aborted 가 비어 있어야 한다. 의도된 임베드는 설정
              local_capture.external_exceptions 에 호스트 문자열로 적는다 (예: ["maps.example.com"]; 요청은 그래도 차단됨).
  콘텐츠      같은 작업의 원본 캡처(hydrated-dom/<bp>/<slug>/text-content.json) 대비 텍스트 길이(innerText.trim)와
              문서 높이가 각각 0.95 이상. 원본 캡처가 없는 작업은 not_measured 로 기록만 한다. 허용치는 설정으로 못 바꾼다.`,
  score: `rdea score <로컬 실행 폴더> [--only <bp/slug,...>] [--no-diff]

원본 캡처(hydrated-dom)와 로컬 캡처를 채점한다:
  레인 A: 픽셀 쌍 (pairscore 공식 + 높이 상한) + diff.png + §1' 영역 분류
  레인 B: 문서 높이 / 섹션 / 텍스트 행 / DOM 순서 텍스트
출력: <폴더>/scorecard.json, content-coverage.json, capture-settled-state.json, visual-diff-inspection.{json,md}
점수 기록: 점수표를 쓴 실행마다 <대상>/verification/SCORES.md 에 한 줄 추가 (시각, 실행 폴더, 범위(전체 또는 --only 값), weighted, ceiling, normalized, 통과 쌍/전체,
종료 코드). 이 파일은 gitignore 가 아니어서 rdea save 로 올라간다. 점수표를 쓰기 전에 실패하면 추가하지 않는다.
(M4.10) 채점 전에 capture-local 과 같은 캡처 단언(자기 완결 + 콘텐츠 축소 없음)을 다시 확인한다. 실패하면 점수표는 쓰되
run.json 에 usable:false + reasons 를 쓰고 종료 코드 6 (audit D2 FAIL). 통과하면 아무 파일도 바꾸지 않는다.

ceiling 이 없으면 (verification/ceiling.json 없음, ceiling_score null, 또는 불완전): weighted_score 를 scorecard.json 에 기록한 뒤
normalized_score 는 null + normalized_score_reason, 종료 코드 3. 점수표와 report 는 그대로 쓸 수 있다.
normalized_score (= min(100, 100 x weighted / ceiling)) 를 얻는 순서:
  1. rdea capture --out verification/ceiling-load-2 --tier full     같은 작업의 두 번째 원본 로드 (가드 경유, 라이브)
  2. rdea ceiling --second verification/ceiling-load-2              -> verification/ceiling.json (오프라인)
  3. rdea score <로컬 실행 폴더>                                     -> scorecard.json normalized_score`,
  'route-graph': `rdea route-graph [--target <폴더>]

source/public-artifacts/discovery/served-crawl.json(과 있으면 js-routes/js-seeds, blog-templates, hydrated-dom links)에서
route-graph.json, external-links.json, source/route-scope.json 을 다시 만든다. 네트워크를 쓰지 않는다.`,
  ceiling: `rdea ceiling [--second <폴더,...>] [--target <폴더>]
       rdea ceiling --recheck [ceiling.json 경로] [--target <폴더>]

§6 상한(ceiling): 원본 캡처(source/public-artifacts/hydrated-dom)의 full-page PNG를, 디스크에 이미 있는 같은 작업의
두 번째 가드 라이브 로드 PNG와 같은 공식(pairscore)으로 비교한다. 새 라이브 요청은 없다.
  --second   두 번째 로드 폴더 목록 (대상 폴더 기준 상대 경로, 쉼표 구분; 각 폴더 아래 <bp>/<slug>/fullpage.png).
             없으면 설정 ceiling.second_loads. 두 번째 로드는 rdea capture --out <폴더> 로 만든다.
순서 (대상 폴더 안에서):
  1. rdea capture                                                    원본 캡처 (이미 했으면 생략)
  2. rdea capture --out verification/ceiling-load-2 --tier full      두 번째 원본 로드 (가드 경유, 라이브. full 티어만 쓰인다)
  3. rdea ceiling --second verification/ceiling-load-2               -> verification/ceiling.json (이 명령은 오프라인)
  4. rdea score <로컬 실행 폴더>                                      -> scorecard.json 에 normalized_score
settle 버전과 브라우저가 같은 쌍만 평균에 넣는다. 결과: verification/ceiling.json (score가 normalized_score에 씀).
완전성: 기대 집합 = route-scope의 full 티어 작업 x 그 bps. 빠진 작업(missing_jobs)이나 비교 불가 작업
(incomparable_jobs: settle/브라우저 불일치 또는 점수 null)이 있거나 비교 가능한 쌍이 0개면 complete=false, 종료 코드 1.
  --recheck  디스크의 ceiling.json(기본: verification/ceiling.json)을 다시 계산만 한다. 캡처·쓰기 없음.
             완전하면 0, 아니면 1 (빠진/비교 불가 작업 이름을 출력).`,
  report: `rdea report <실행 폴더> [--only <bp/slug,...>] [--serve] [--target <폴더>]

rdea score가 만든 <실행 폴더>/scorecard.json으로 <실행 폴더>/report/ 에 HTML 파일을 쓴다 (서버 없이 파일로 열 수 있다. --serve 는 선택).
  index.html            모든 작업의 점수·레인 B 요약·차이 영역 수 표 + 작업 페이지 링크
  <bp>__<slug>.html     작업마다: 기준(원본) vs 로컬 full-page PNG 비교 슬라이더, pair score, 레인 B(문서 높이·섹션·텍스트 행),
                        visual-diff-inspection 차이 영역(이미지 위 상자 + 표)
  --only    이 작업들만 페이지를 만든다 (목록에는 모든 작업이 나오고 나머지는 링크 없음). 큰 실행을 나눠 볼 때.
  다시 만들 때 report/ 의 이전 .html 은 지운다.
  외부 요청 없음: PNG는 data: URI로 넣고, CSP(default-src 'none'; img-src data:)로 다른 요청을 막는다.
  --serve   실행 폴더를 127.0.0.1 임시 포트의 정적 서버(lib/static-server.mjs)로 백그라운드에서 띄우고,
            그 pid가 포트에서 듣는 것을 lsof로 확인한 뒤 실제 URL을 출력한다. 브라우저는 열지 않는다.
            중지: 출력된 kill <pid> (pid는 <실행 폴더>/.report-server.pid 에도 기록).`,
  audit: `rdea audit [--target <폴더>]

R19-2 게이트 무결성 감사 (gate-audit.py 이식). 차원 D1-D14마다
도구(tool/lib/lanes, 없으면 tool/lib)와 실행 산출물(대상 폴더)을 찾아 PASS / FAIL / NOT_RUN 과 찾은 파일을 출력한다.
  PASS     산출물이 있다
  NOT_RUN  그 차원의 도구가 이 패키지에 없고 산출물도 없다 (rdea로는 만들 수 없음)
  FAIL     그 밖에 산출물이 없다
모든 줄이 PASS일 때만 종료 코드 0. 설정 파일이 필요 없고 네트워크를 쓰지 않으며 아무것도 쓰지 않는다.`,
  setup: `rdea setup [--dir <폴더>] [--repo <url>] [--branch <이름>] [--installs run|offline|dry-run]

rdea 저장소를 설치, 업데이트, 점검한다. 두 번 실행해도 바뀌는 것이 없다 (바뀐 것을 끝에 출력).
  이미 있으면: 현재 브랜치를 git pull --ff-only. 커밋 안 한 변경, detached HEAD, fast-forward 불가면 거부 (reset/stash 안 함)
  1 git, git-lfs, node(package-lock.json engines), gh 인증(로컬 토큰 확인) 확인
  2 부분 클론 (blob:none, depth 1, LFS 받지 않음) -> --dir (기본 ~/rdea). rdea가 아닌 폴더가 있으면 <폴더>.bak-<시각>으로 옮김
  3 sparse-checkout: tool skills docs gallery (+ 루트 파일). get으로 추가한 폴더는 유지
  4 git lfs install --local, gallery 미디어 받기 (포인터 0개 확인)
  5 루트 npm ci (node_modules가 이미 package.json을 만족하면 건너뜀)
  6 Playwright chromium (있으면 건너뜀)
  --installs offline   npm ci --offline;  dry-run  5-6단계 명령을 출력만 한다
  --repo               기본 https://github.com/tristanjung1006/rdea.git (환경변수 RDEA_REPO)`,
  get: `rdea get <번호|폴더명> [--full] [--home <저장소>]

대상을 sparse-checkout에 추가하고 LFS 미디어를 받는다 (포인터 삭제 후 git checkout, 측정된 방법).
  기본    targets/<id>/site + site 안의 추적된 심볼릭 링크가 가리키는 폴더 (예: public/_a -> source/assets)
          = next build / next start 에 필요한 것. npm run generate 에는 --full 이 필요하다
  --full  targets/<id> 전체 (source/public-artifacts 등 원본 캡처 포함)
크기, 시간, 남은 포인터 수를 출력한다. 포인터가 남으면 종료 코드 1.`,
  gallery: `rdea gallery [--refresh [--only <번호,...>] [--settle-animations] [--include-gone]] [--serve] [--out <파일>]

카드 그리드 한 페이지: 카드마다 첫 화면 썸네일 + 사이트 이름(도메인). 카드를 누르면 원본 사이트가 새 탭에서 열린다.
원본 URL이 없는 대상은 "URL 없음"으로 표시되고 눌리지 않는다. 기본 출력: ~/.cache/rdea/gallery/index.html (+ img/)
  --refresh  원본 URL이 있는 대상마다 라이브 페이지 1번 로드(1440x900), 첫 화면을 ~/.cache/rdea/gallery/thumbs/<id>.png 로 저장
             (+ <id>.json). 한 사이트씩, 2초 이상 간격. gallery 가드 모드: 모든 호스트, GET/HEAD만, 비콘/웹소켓/서비스워커 차단,
             호스트당 요청 상한, 429 차단기. 실패(2xx 아님, 시간 초과, 빈 화면, 다른 사이트로 이동)면 이전 썸네일을 유지하고 요약을 출력
  --settle-animations  첫 화면을 찍기 전에 애니메이션이 끝나고 화면이 멈출 때까지 최대 6초 더 기다린다 (인트로가 있는 사이트)
  --include-gone       gallery/url-overrides.json 에서 "원본 사이트 없음"으로 표시한 대상도 이전 URL로 다시 확인한다
  gallery/url-overrides.json: 원본 URL이 옮겨간 대상(url) 또는 사라진 대상(status "gone": 마지막 정상 썸네일, 클릭 불가)
  --serve    report와 같은 방식 (포트 0, 자기 pid가 듣는지 lsof로 확인, URL 출력)`,
  save: `rdea save <번호> [--yes] [--remote origin] [--batch-mb 1024] [--message <메시지>]

targets/<id> 의 변경만 검사하고 커밋+푸시한다. --yes 가 없으면 배치 목록만 출력 (dry-run).
거부 (종료 코드 4): R4 공개 저장소이거나 비공개인지 확인되지 않는 remote (끄는 옵션 없음), R1 LFS 추적이 아닌 바이너리, R2 verification/에 새로 넣는 캡처 산출물
(미디어, 하위 폴더의 html/css/json/txt/log, .immutable-cache), R3 2 GB 초과 파일.
이미 스테이징된 변경, detached HEAD, 없는 remote 도 거부. 배치마다 커밋 1개, 푸시 후 다음 배치.
gitignore 된 파일은 변경으로 세지 않는다: 실행 출력 verification/local-capture/, verification/ceiling-load-*/ 는 건너뛴다
(그 안의 md 보고서와 verification/ceiling.json 은 올라간다). 아직 커밋되지 않은 새 대상도 받으며, sparse 설치면 --yes 때 sparse-checkout 에 넣는다.`,
  'self-verify': `rdea self-verify [--routes "/,/pricing"] [--bp <브레이크포인트>] [--maxEls 25] [--out <폴더>]

R18 상호작용 충실도 (self-verify.mjs 이식). 원본(가드 컨텍스트)과 클론(localhost 컨텍스트)에서
같은 인벤토리를 만들고 요소마다 같은 트리거를 적용해 비교한다: 효과 종류(route/state/noop), 끝 상태 스크린샷,
움직임 에너지 곡선(700 ms), 실제 마우스 hover. 파괴적 라벨(delete/submit/pay...)은 누르지 않는다.
  hover    픽셀: 요소 영역이 바뀌었나(불리언, 양쪽 비교). (M4.7) 속성: 요소+자손(앞 300개)의 계산된 스타일 14개
           (배경색·색·불투명도·transform·box-shadow·filter·크기 등)를 쉼·hover 에서 읽어, 쉼에서 같던 속성이 hover 에서
           다르면 HOVER-PROPS 갭 (숫자 1 px, 1 이하 값은 0.02 허용). summary.hover_prop_mismatch.
  효과     (M4.8) state = 클릭 창(700 ms) 동안 DOM 변화(속성·클래스·자식·텍스트, MutationObserver)가 있었거나 에너지 > 8.
           로드 후 기존 1600 ms 대기 동안 입력 없이 바뀐 (노드, 속성)/(노드, 텍스트)/(노드, 자식) 은 제외(타이머·자동재생·
           애니메이션 루프가 쓰는 style). 같은 키를 클릭이 바꿔도 제외된다(사각지대). 이전 규칙(innerHTML 길이 30자 초과)은
           checked[].*.effect_old_rule 에 A/B 용으로 남는다.
  움직임   (M4.10) 양쪽 state 일 때: 지속 시간(에너지 > 8 인 마지막 프레임) 차이 > 120 ms (M4.12: 양쪽 구간 > 0 일 때만;
           한 번에 바뀌는 컨트롤은 지속 시간으로 판정 안 함, checked[].motion.dur_rule), 또는 에너지 구간 차이 >
           max(40 ms, 큰 쪽 구간의 25%) 이면 MOTION 갭. 에너지 구간 = 반올림 안 한 프레임 에너지 누적의 5%~95% 시간
           (합 < 10 이면 0). 허용치는 잠정값. 이동 거리만 다르고 시간이 같으면 못 잡는다(사각지대). 이전 규칙(에너지 > 8
           프레임 3개 이상 여부)은 checked[].motion.old_rule_gap 에 비교용으로 남는다.
  정지     (M4.11) 양쪽 state 이고 한쪽이라도 클릭 창의 프레임 간격 최대(max_frame_gap_ms)가 100 ms 를 넘으면 그 컨트롤을
           새 페이지에서 한 번 더 누르고 재시도 측정을 쓴다 (summary.stall_retries). 재시도에서도 같은 쪽이 100 ms 를 넘으면
           STALL 발견으로 보고하고 움직임은 판정하지 않는다 (summary.stall_findings). 100 ms 는 잠정값 (M4.12; 정지 없는 프레임은 25.8 ms 이하, 끊김 58 ms 까지, 정지 157 ms 이상).
  --bp     설정 breakpoints 이름 (기본 desktop, 없으면 가장 넓은 것). 모바일 전용 컨트롤은 --bp mobile 로 따로 돌린다
  출력     <대상>/source/public-artifacts/self-verify-<bp>/gap-report.json (+ es_*/endstate_* PNG)
  라이브 네트워크 실패가 있으면 gap-report.json 을 무효 처리하고 종료 코드 4.`,
  'interaction-crawler': `rdea interaction-crawler [--side live|local] [--route /] [--bp <이름>] [--maxNodes 120] [--maxEls 50] [--stateDepth 2]
                          [--sampleClass] [--pixelDiff] [--keyboard] [--storageState <파일>] [--cdp 9222 --consent] [--out <폴더>]

R12 통합 크롤러 (interaction-crawler.mjs 이식): 라우트 + 페이지 내 상태를 한 BFS로. 요소마다 hover/포인터 격자/focus/click,
효과를 분류해 원장에 기록. 파괴적 라벨과 외부 링크는 기록만 한다.
  --side   live = 원본(가드), local = 클론(localhost 전용). 비교는 양쪽을 돌린 뒤 rdea interaction-parity
  --cdp    로그인한 디버그 Chrome에 붙는다 (127.0.0.1 루프백 포트만, --side live 만, --consent 필수, 비-GET 차단, 허용 목록 밖 호스트 차단)
  출력     <대상>/source/public-artifacts/interaction-crawl/<side>-<bp>/interaction-ledger.json, route-graph.json, 상태 PNG`,
  'interaction-parity': `rdea interaction-parity [--bp desktop] [--live <원장>] [--local <원장>] [--posTol 40] [--out <폴더>]

R13 상호작용 일치도 (interaction-parity.py 를 Node로 이식, 오프라인). 원본 원장과 클론 원장의 요소를 (라우트, 태그, 위치)로
맞추고 없으면 정규화 텍스트로 맞춘 뒤 효과 집합을 비교한다. parity = 재현된 원본 효과 / 원본 효과.
  기본 입력  source/public-artifacts/interaction-crawl/{live,local}-<bp>/interaction-ledger.json
  출력       source/public-artifacts/interaction-parity-<bp>/parity-report.json`,
  'motion-curves': `rdea motion-curves --side live|local [--rep 0] [--bp <이름>] [--families <json>] [--out <폴더>] [--session-max-min 60] [--rest-state]
       rdea motion-curves --score [--bp <이름>] [--tol-pos 2] [--tol-size 2] [--tol-opacity 0.05] [--tol-colour 0.05] [--tol-presence 50]

패밀리마다 경로를 새로 열고 트리거를 실제 입력으로 준 뒤, roots 아래 모든 요소의 위치·크기·불투명도·배경색·글자색을
페이지 자신의 프레임 시계(rAF 뒤 작업)로 매 프레임 기록한다. t=0 은 트리거 입력 이벤트의 timeStamp (load 는 탐색 시작).
  패밀리  설정 motion_curves.families 또는 --families <json>:
          [{ "name": "yearly", "route": "/pricing", "action": "click", "trigger": ".toggle button:nth-of-type(2)",
             "roots": [".toggle"], "wait_ms": 1900 }]
          action: load | click | enter(hover 들어감) | leave(hover 나감) | escape(trigger 를 먼저 클릭) | wheel
  기록    --side live|local --rep N  -> verification/trajectory/motion-curves/<side>-<bp>/repN.json
          floor = live rep0 vs live rep1, self = local rep0 vs local rep1 (rep1 이 있으면)
          (M4.9) floor 가 없으면(같은 세션 live rep1 없음) 모든 패밀리가 NOT_MEASURED (이유 표시, 종료 코드 0);
          self 가 없으면 그렇다고 적고 floor 만으로 허용치를 정한다. 설계대로: live rep0, rep1 + local rep0, rep1, 그다음 --score.
          세션: rep 0 기록은 그 쪽의 다른 rep·표시 파일·score-<bp>.json 을 먼저 지우고 새 세션을 연다.
          rep 1 이상은 같은 쪽 rep0 이 있고, --session-max-min(기본 60)분 안에 기록됐고, 표시 파일이 없고,
          패밀리 이름이 같을 때만 기록한다 (아니면 종료 코드 2, 아무것도 안 지움). 채점은 rep0 과 세션이 같은 rep1 만 쓴다.
  채점    --score (오프라인): 공통 시간 격자에서 위치/크기/불투명도/색/존재 차이의 최댓값.
          패밀리는 PAIR 가 max(FLOOR, SELF) + 허용치를 넘으면 GAP. 허용치는 잠정값 (provisional: 로컬 시험 사이트
          1곳에서만 확인함). 자가 시험: 클론 기록을 50 ms 밀면 달라야 한다
          (못 구별하면 종료 코드 1). 결과 verification/trajectory/motion-curves/score-<bp>.json
  쉼 상태  --rest-state (기록할 때, 또는 패밀리에 "rest_state": true): 패밀리의 대기(wait_ms) 뒤 roots 아래 모든 요소의
          인라인 style.cssText 와 계산된 will-change 를 기록. 채점은 live rep0 대 local rep0 을 바이트로 비교 (허용치 없음),
          다르면 그 패밀리 GAP (REST-DIFF 줄). 같은 세션 live rep1 과 원본끼리도 다른 요소는 unstable 로 빼고 알린다.
          WAAPI·CSS 애니메이션의 fill:forwards 끝 값은 인라인 스타일이 아니라서 이 검사로는 안 보인다.
  측정 페이지가 HTTP 4xx/5xx 면 종료 코드 6 (공통 규칙).`,
  'state-harvest': `rdea state-harvest --side live|local [--route /] [--bp <이름>] [--max-states 40] [--max-loads 3] [--region-max-s 180] [--stability-ms 1500]
       rdea state-harvest --parity [--route /] [--bp <이름>]

한 경로의 상태 공간을 표로 만든다 (이전 대상 하나의 state-discover/harvest/linkhover/parity 를 한 레인으로 이식).
  설정    "state_roots": { "live": "<CSS>", "local": "<CSS>" }  상태를 찾을 페이지 루트 (표시된 첫 요소). 선택:
          overlay_live / overlay_local (포털 영역), ignore_attr_prefixes (상태 서명에서 뺄 속성 접두어)
  --side  발견(버튼류마다 실제 마우스 hover·클릭, 바뀐 DOM 의 공통 조상 = 영역) -> 영역마다 상태 그래프를 너비 우선으로
          닫음(클릭·hover 표, 상태마다 스크린샷) -> 링크 hover(누르지 않음, DOM 이 바뀌는 hover 만). 클론은 원본의
          발견 기록으로 영역을 정하므로 --side live 를 먼저. 링크와 폼 제출 버튼은 누르지 않는다.
          출력 source/state-space/<side>/<bp>/{discover,harvest,linkhover}/ (실행마다 그 쪽 폴더를 지우고 씀)
  상한    영역마다 --max-states(기본 40) 상태, --max-loads(기본 3) 다시 불러오기, --region-max-s(기본 180) 초.
          타이머·자동 재생이 있으면 상태가 계속 생길 수 있다: 상한에 걸린 영역은 capped 로 기록되고 비교에서 GAP.
  안정성  영역을 걷기 전에 입력 없이 --stability-ms(기본 1500) 간격으로 두 번 읽는다. 바뀌면 UNSTABLE 줄을 찍고
          걷지 않는다. 양쪽 다 UNSTABLE 이면 비교에서 NOT_MEASURED (PASS 아님), 한쪽만이면 GAP.
          (주기가 이 간격을 나누어떨어지게 하는 타이머는 두 번 다 같게 읽혀 놓칠 수 있다)
  영역    클릭한 컨트롤과 바뀐 노드의 가장 가까운 공통 조상 (state_root 안). state_root 전체가 되면 걷지 않고 whole-root 줄로 알린다.
  GET 아닌 요청  페이지가 GET/HEAD 아닌 요청을 시도하면(원본: 가드가 막음, 클론: 로컬 서버가 응답) 그 페이지 로드에서
          그 뒤에 기록한 상태·클릭 간선·hover 는 AFTER-NON-GET 줄(메서드, 경로, 쪽)로 알리고 비교에서 빼서
          NOT_MEASURED 로 센다. 다시 불러오면 깨끗한 로드로 본다 (서버에 남은 효과는 추적 못 함).
  --parity (오프라인) 영역·상태·클릭 간선·hover 표 비교 + 상태 스크린샷 pairscore(크기 같고 >= 99).
          원본 간선 중 클론에 없는 것을 모두 적는다. 결과 verification/state-space/state-parity-<경로>-<bp>.json, VERDICT PASS|GAP|NOT_MEASURED
          (순서: GAP > NOT_MEASURED > PASS. 클론 기록이 지금의 원본 발견 기록으로 걸은 것이 아니면 종료 코드 2)
  측정 페이지가 HTTP 4xx/5xx 면 종료 코드 6 (공통 규칙).`,
  'xcurve-probe': `rdea xcurve-probe --route <경로> --trigger <정규식> [--track <css>] [--ms 450] [--bp <이름>] [--name <이름>]

R14 움직임 곡선 (xcurve-probe.mjs 이식). 텍스트가 --trigger 에 맞는 <button> 을 누르고 rAF 마다 추적 요소의 x(버튼 부모 기준)를
기록한다. 추적 요소 기본값 = 원본 규칙(부모 안 span[aria-hidden=true], 없으면 첫 absolute span).
  출력  콘솔 두 줄(원본 형식, 샘플 하나 걸러) + <대상>/verification/trajectory/xcurve-<이름>.json (전체 샘플)`,
  'transition-probe': `rdea transition-probe --route <경로> (--trigger <정규식> | --selector <css>) [--scroll start|center|none] [--clip-h 760] [--bp <이름>] [--name <이름>]

트리거 뒤 0/80/160/240/320/480/700 ms 에 화면 위쪽(폭 = 뷰포트, 높이 --clip-h)을 찍는다 (transition-probe.mjs 이식).
  --scroll start  트리거를 화면 위로 스크롤 후 100px 내림, center 가운데로 (원본의 두 설정)
  출력  <대상>/verification/trajectory/transition-<이름>/{live,local}_<ms>.png`,
  'trajectory-probe': `rdea trajectory-probe --route <경로> --trigger <정규식> [--shots 14] [--bp <이름>] [--name <이름>]

트리거 버튼의 부모 영역(+4px)을 클릭 직후 연속으로 찍는다 (trajectory-probe.mjs 이식). 미끄러짐과 순간이동+페이드를 구분.
  출력  <대상>/verification/trajectory/<이름>/{live,local}_<i>.png + {live,local}_stamps.json`,
  'scroll-check': `rdea scroll-check [--route / | --routes /a,/b | --from-crawl] [--bp desktop | --bp all]

휠 스크롤 동역학 (이전 대상 하나의 scroll-check 이식). 쪽마다 불러 2.5 s 기다리고 포인터를 가운데 둔 뒤 100 px 휠로 시작 위치
(min(1200, 스크롤 범위 - 800))까지 가서 1.5 s 둔다. 그다음
  A  휠 한 칸(deltaY 100): 페이지 안에서 매 프레임 scrollY 를 휠 이벤트의 timeStamp 기준으로 기록, 40..800 ms 에서 보간해 읽음
  B  60 ms 간격 세 칸: 끝 위치 (누적·끝 고정)
원본은 2번, 클론은 1번 (한 프로세스 안). 부드러움(smooth) = A 에서 0 과 끝 사이 값의 프레임이 3개 이상.
  판정  smooth 가 다름 / (원본이 smooth 면) 곡선 최대 차이 > 8 px / A 끝 > 2 px / B 끝 > 2 px 이면 FAIL.
        원본 두 번끼리도 어긋나면 REF_UNSTABLE(클론도 어긋남) 또는 PASS_ONE_OF_UNSTABLE_REF.
        VERDICT GAP(FAIL 있음) | NOT_MEASURED(REF_UNSTABLE) | INCOMPLETE(실행 오류) | PASS
  경로  --route/--routes, 아니면 설정 scroll_check.routes, 아니면 --from-crawl (interaction-crawler 원본 원장의 routes)
  출력  verification/scroll-check/scroll-check-<bp>.json. 4xx/5xx 면 종료 코드 6, 실행 오류는 2.`,
  'canvas-check': `rdea canvas-check [--route / | --routes /a,/b | --from-crawl] [--bp desktop | --bp all] [--selector canvas]

보이는 <canvas>(20 px 이상) 마다 (이전 대상 하나의 canvas-check 이식): 포인터를 오른쪽 아래에 두고 캔버스를 화면 가운데로,
1.5 s 뒤 쉼 상태 캡처, 포인터를 캔버스 가운데로 옮겨 1.2 s 뒤 hover 캡처. 각 캡처를 8x8 평균 RGB 격자로 줄여 거리(0..255)를 잰다.
원본을 두 번 찍어 허용치 = max(10, 1.5 x 원본끼리 거리 + 5). hover 반응(쉼 -> hover 화소 평균 변화)은 원본 두 값
+/- max(0.4, 1.5 x 그 폭 + 큰 값의 30 %) 안이어야 한다. 캔버스 이름 = canvas#<id> 또는 canvas, + :<순서>.
  VERDICT GAP(FAIL 있음) | NOT_MEASURED(원본에 캔버스 없음) | INCOMPLETE | PASS
  경로  --route/--routes, 설정 canvas_check.routes, 또는 --from-crawl
  출력  verification/canvas-check/canvas-check-<bp>.json, 캡처 shots/. 4xx/5xx 면 종료 코드 6.`,
  'extract-animations': `rdea extract-animations [--side live|local] [--route / | --routes /a,/b | --from-crawl] [--bp <이름>] [--mover-ms 2500] [--max-hover 40] [--no-hover] [--out <폴더>]

(M4.9, P7) 플랫폼에 매이지 않는 애니메이션 추출 (이전 대상 17개 사본의 공통 부분; 빌더별 Tier 1b 파서는 없음):
  css      읽을 수 있는 스타일시트의 @keyframes(단계별) + transition/animation 을 선언한 규칙(롱핸드, @media)
  waapi    document.getAnimations(): 로드 150/400/800/1500/2500 ms, 스크롤 25/50/75/100 %에서 새로 시작된 것,
           실제 포인터 hover 로 시작된 것 (CSSAnimation/CSSTransition/Animation 구분, entrance/loop 분류)
  movers   R30: 보이는 요소의 프레임별 transform (화면 높이마다, --mover-ms), 축마다 속도(px/s, deg/s)·방향·
           되감기 주기(linear-wrap)·왕복 주기와 진폭(oscillate), getAnimations 에 안 잡히는 JS 루프 표시
  경로  --route/--routes, 설정 extract_animations.routes, --from-crawl, 없으면 /
  출력  source/public-artifacts/specs/entrance-anims.json (audit D9 가 찾는 파일; "<side>:<bp>" 별로 합침).
        4xx/5xx 면 종료 코드 6 + specs/HTTP-FAIL.extract-animations.json (D9 FAIL).`,
  'scroll-probe': `rdea scroll-probe --side live|local [--route / | --routes /,/a] [--bp desktop | --bp all] [--block <정규식>]
       rdea scroll-probe --ceiling [...]   (원본을 두 번 기록: 같은 체크포인트의 원본 대 원본)
       rdea scroll-probe --score [...]     (오프라인 채점)
       rdea scroll-probe [...]             (= --side live, --side local, --score)

스크롤 체크포인트 쌍 (이전 대상 하나의 scrollpair 계약으로 채점·ceiling 붙임). 체크포인트 = 스크롤 가능 범위
(scrollHeight - innerHeight)의 0/15/30/45/60/75/90/100%. 400 px 계단으로 내려가 1500 ms 기다린 뒤 scrollY 를 다시 읽고
뷰포트(fullPage 아님)를 찍는다. settle 의 시계 고정은 양쪽 모두 해제(고정하면 스크롤 연동 움직임이 양쪽에서 멈춰 실패할 수 없음).
  기하  (M4.6) 체크포인트마다 스크린샷 뒤 짝지은 요소의 뷰포트 사각형(자기 글자 / 미디어 src / 칠해진 상자 태그+클래스, 등장 순서)을
        비교: max(|dx|,|dy|,|dw|,|dh|) 가 허용치를 넘거나 한쪽에만 보이면 그 체크포인트는 기하 GAP. 허용치 = max(1 px,
        그 체크포인트의 원본 대 원본 ceiling 최대 차이를 0.5 px 단위로 올림), 잠정값 (로컬 시험 사이트 1곳). ceiling 없으면 1 px.
  채점  체크포인트마다 pairscore (>= 99, 크기 같아야 함). 두 쪽 scrollHeight/innerHeight 나 멈춘 scrollY 가 다르면
        측정 실패(range mismatch)로 채점하지 않는다. ceiling 이 모든 쌍에 있으면 normalized = pair / ceiling.
        VERDICT PASS | GAP(99 미만 쌍 또는 기하 GAP) | INCOMPLETE(측정 실패·누락); PIXEL 과 GEOMETRY 판정도 따로 찍는다
  출력  <대상>/verification/scroll-pairs/{live,local,ceiling}/ , ceiling-scroll.json, scorecard-scroll.json
  --block  이 정규식에 맞는 요청은 양쪽 모두 중단. 실패한 작업이 있으면 종료 코드 2, 4xx/5xx 는 6.
  --n 은 없어졌다 (체크포인트는 계약으로 고정).`,
  'visual-compare': `rdea visual-compare [--routes "/,/about"] [--scroll 4] [--block <정규식>] [--out <폴더>]

R23 비전 판정용 쌍 스크린샷 (visual-compare.mjs 이식): desktop(설정) 로드 순서 0.4/1/2.2 s + 스크롤 단계,
가장 좁은 브레이크포인트 스크롤 단계. deviceScaleFactor 2.
  출력  <대상>/source/public-artifacts/visual-compare/<라우트>_<d|m>_{load<ms>|s<i>}_{live,local}.png`,
  'extract-state-space': `rdea extract-state-space [--side live|local] [--route /] [--bp <이름>] [--max 40] [--max-hover 60] [--no-hover] [--no-scroll] [--cdp 9222 --consent] [--out <폴더>]

§3d 상태 공간 (extract-state-space.mjs 이식): 버튼/탭/토글을 하나씩(매번 새로 로드) 눌러 URL 변화(내비게이션),
DOM 변화(상태 변형: PNG+HTML 저장), 변화 없음을 나눈다. 동작 라벨(create/delete/save/submit...)은 누르지 않는다.
(M4.8) 실제 포인터 hover 단계: 요소 중앙으로 마우스를 옮겨(합성 이벤트는 :hover·pointerenter 를 못 띄운다) 영역 픽셀
또는 DOM 이 바뀌면 HOVER-VARIANT, 매번 포인터·스크롤을 기준으로 되돌림. 가장 높은 내부 스크롤러를 25/50/75/100 %로 움직여
SCROLL-STATE, 매 지점 뒤 기준 위치로 되돌리고 확인. 회계: 단계마다 captured + failures + not_triggered == 발견 수
(후보별 기록으로 셈); 어긋나면 종료 코드 1 + 한국어 이유. --max 초과분은 skip:cap(--max) 로 기록(예전엔 조용히 버림).
  출력  <대상>/source/public-artifacts/state-space/<side>-<bp>-<라우트>/catalogue.json (+ hover-*/scroll-* PNG)`,
  'extract-state-graph': `rdea extract-state-graph [--side live|local] [--route /] [--bp <이름>] [--depth 3] [--max 60] [--cdp 9222 --consent] [--out <폴더>]

§3d + R10-7 상태 그래프 DFS (extract-state-graph.mjs 이식): 새로 나타난 클릭 대상을 눌러 새 상태면 재귀(클릭 경로 재생),
Escape 로 닫히는지 기록, 라우트 이동/외부 이동은 간선으로만 기록.
  출력  <대상>/source/public-artifacts/state-graph/<side>-<bp>-<라우트>/state-graph.json + 상태 PNG`,
  'dynamic-fidelity': `rdea dynamic-fidelity --find <텍스트> [--route /] [--probe tilt] [--bp <이름>] [--storageState <파일>] [--out <폴더>]

R14 동적 충실도 (dynamic-fidelity.mjs 이식). 원본 스크립트에 구현된 것은 tilt 뿐: 텍스트를 포함한 카드 위 9개 포인터 위치에서
rotateX/rotateY 를 읽어 원본과 클론의 평균 오차와 점수를 낸다.
  출력  <대상>/source/public-artifacts/dyn-fidelity-<bp>/tilt-fidelity.json`,
  'extract-webgl-shader': `rdea extract-webgl-shader [--side live|local] [--route /] [--bp <이름>] [--storageState <파일>] [--out <폴더>]

shaderSource/getUniformLocation 를 가로채 GLSL 소스와 uniform 이름을 저장 (extract-webgl-shader.mjs 이식).
  출력  live: <대상>/source/public-artifacts/shader/ (shader_<i>_<FRAG|VERT>.glsl, uniforms.json), local: shader-local/`,
  'extract-webgl-uniforms': `rdea extract-webgl-uniforms [--side live|local] [--route /] [--bp <이름>] [--storageState <파일>] [--out <폴더>]

uniform*f / *fv 호출을 가로채 uniform 마다 마지막 값을 저장 (extract-webgl-uniforms.mjs 이식).
  출력  live: <대상>/source/public-artifacts/shader/uniform-values.json, local: shader-local/`,
  'capture-authed': `rdea capture-authed --consent [--route /] [--cdp 9222] [--out <폴더>]

로그인이 필요한 원본 페이지를 사용자가 로그인해 둔 디버그 Chrome에 붙어서 캡처한다 (capture-authed.mjs 이식).
사용자 세션으로 실행되므로 실행할 때마다 사용자 동의가 필요하다: --consent 가 없으면 실행하지 않는다.
  --cdp   127.0.0.1/localhost/[::1] 의 디버그 포트만 (예: 9222). 다른 주소는 연결 전에 거부
  이 실행이 연 탭만 무장: GET/HEAD 외 요청 차단, 웹소켓 닫음, 비콘 차단, 서비스워커 우회, 팝업 닫음. 원본 호스트 밖 이동 거부
  하위 요청도 대상 허용 목록(network_guard.allow_hosts, 없으면 verification/allow-hosts.json)의 호스트만: 호스트 이름
  정확 일치(포트는 비교하지 않음, 127.0.0.1 과 localhost 는 다른 호스트), 그 호스트의 경로 범위 적용. 막힌 요청 수는
  실행 끝 로그의 aborted_host
  브레이크포인트: 설정의 모든 breakpoints
  출력  <대상>/.auth/capture-authed/ (storageState.json + <bp>/ DOM·텍스트·스타일·자산·스크린샷).
        계정 정보가 들어 있으므로 커밋하지 말 것 (rdea save 는 .auth/ 를 따로 거부하지 않는다)`,
  'live-run': `rdea live-run --plan <파일> [--rehearsal <로컬 클론 URL>] [--target <폴더>] [--overlay <파일>]

계획(plan JSON)의 레인 명령을 한 단계씩 자식 프로세스로 실행하고 감시한다 (규칙: tool/README.md "계획된 라이브 실행").
  plan: { "budget": <페이지 로드 수>, "bracket": { "routes": ["/"], "bps": ["desktop"] },
          "steps": [ { "name": "SV-1", "args": ["self-verify", "--routes", "/", "--bp", "desktop"], "live": true } ],
          "fresh": ["<대상 기준 경로>"] }   (fresh: 실행 전에 지울 이전 출력, 선택)
  --rehearsal <url>  로컬 클론(localhost)을 원본 대신 써서 같은 plan을 리허설 (DNS 싱크홀, 라이브 요청 0)
라이브 실행은 같은 plan(sha256)으로 24시간 안에 통과한 리허설이 있어야 한다 (건너뛰는 옵션 없음).
멈춤: 차단된 non-GET 중 가드 자가 시험(정확한 메서드+URL, 5초 안에 같은 라벨의 자가 시험 기록), 설정
live.analytics_vendors(evidence·approved 필수)에 없는 것 -> 78. 원본 호스트로 가는 non-GET은 항상 78.
가드: non-GET 응답·허용 목록 밖 호스트 응답 -> 76 (GUARD-LEAK.json, 사람이 지울 때까지 라이브 거부),
  리다이렉트 홉: 허용 목록 밖 호스트·포트는 가드 프록시가 거부 (guard-aborts.jsonl type "proxy-hop": 멈춤 아님,
  단계별 run.json steps[].proxy_refused 로 셈; 레코드 종류로만 판정하며 route가 막은 non-GET은 그대로 78),
  허용 호스트의 HTTPS 홉이 범위 밖 경로로 가면 -> 76 (G5, 감지),
예산 초과 -> 77. 시작/끝 캡처의 빌드 식별(배포 id·buildId, generator, 청크·모듈 목록)이 다르면 무효 -> 79 (VOID.json);
서빙된 HTML 해시만 다르면 run.json 경고. 통과 = 멈춤 없음 + 빌드 같음 + 모든 단계 종료 코드 0 또는 1.
종료 코드: 0 완료, 1-5 첫 레인 실패 코드, 6 exit 6 두 번 연속, 75 차단기, 76 누출, 77 예산, 78 감시 멈춤, 79 무효, 2 거부.
출력: <대상>/verification/live-run/<id>/ (run.json, logs/, stats/, aborts/, bracket-start/, bracket-end/).`,
  'check-config': `rdea check-config [--target <폴더>] [--overlay <파일>]

설정 파일과 허용 호스트 목록을 검증하고 결과를 출력한다. 네트워크를 쓰지 않는다.`,
};

function parse(argv) {
  const out = { _: [], flags: {} };
  const bool = new Set(['help', 'no-diff', 'serve', 'recheck']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { out.flags.help = true; continue; }
    if (a.startsWith('--')) { const k = a.slice(2); if (bool.has(k)) out.flags[k] = true; else { if (i + 1 >= argv.length) die(`옵션 --${k}에 값이 없습니다.`); out.flags[k] = argv[++i]; } continue; }
    out._.push(a);
  }
  return out;
}
function die(msg, code = 2) { console.error('rdea: ' + msg); process.exit(code); }

function loadOrDie(flags) {
  const target = path.resolve(flags.target || process.cwd());
  try { return loadConfig(target, { overlay: flags.overlay ? path.resolve(flags.overlay) : null }); }
  catch (e) { if (e instanceof ConfigError) { console.error(e.message); process.exit(2); } throw e; }
}

function runStep(T, script, { env = {}, args = [] } = {}) {
  const e = { ...process.env, RDEA_TARGET: T.ROOT, ...env };
  if (T.overlayFile) e.RDEA_OVERLAY = T.overlayFile; else delete e.RDEA_OVERLAY;
  console.log(`\n== rdea: ${script} ${args.join(' ')}`);
  const r = spawnSync(process.execPath, [path.join(LIB, script), ...args], { stdio: 'inherit', env: e, cwd: T.ROOT });
  if (r.error) die(`${script} 실행 실패: ${r.error.message}`, 1);
  return r.status == null ? 1 : r.status;
}

// ---- init (offline: fs only) ----------------------------------------------------------------------------------------
function cmdInit(args, flags) {
  const raw = args[0];
  if (!raw) die('URL이 필요합니다. 예: rdea init https://example.com --dir targets/070-example');
  let U; try { U = new URL(raw); } catch { die(`올바른 URL이 아닙니다: ${raw}`); }
  if (!/^https?:$/.test(U.protocol)) die(`http(s) URL만 됩니다: ${raw}`);
  const name = U.hostname.replace(/^www\./, '').split('.').slice(0, -1).join('-').replace(/[^a-z0-9-]+/gi, '-').toLowerCase() || U.hostname.replace(/[^a-z0-9]+/gi, '-');
  let dir = flags.dir, num = null;
  // rdea 2026-12-14 (approved): inside an rdea checkout (also a sparse ~/rdea, which has no targets/ folder on disk) the target
  // goes to <repo>/targets/<next>-<name>, the next number taken from the committed tree, so `rdea save <번호>` can find it.
  // --dir overrides; outside a checkout the old rule applies.
  const home = dir ? null : findCheckout(process.cwd());
  if (!dir && home) { num = nextTargetNumber(home); dir = path.join(home, 'targets', `${String(num).padStart(3, '0')}-${name}`); }
  if (!dir) {
    const td = path.join(process.cwd(), 'targets');
    if (fs.existsSync(td)) { const nums = fs.readdirSync(td).map((d) => +(d.match(/^(\d{3})-/) || [])[1]).filter(Number.isFinite); num = (nums.length ? Math.max(...nums) : 0) + 1; dir = path.join('targets', `${String(num).padStart(3, '0')}-${name}`); }
    else dir = name;
  }
  dir = path.resolve(dir);
  if (num == null) { const m = path.basename(dir).match(/^(\d{1,3})-/); if (m) num = +m[1]; }
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) die(`폴더가 이미 있고 비어 있지 않습니다: ${dir}`);
  const port = flags.port ? +flags.port : 4000 + (num || 0);
  if (!(Number.isInteger(port) && port > 0 && port < 65536)) die(`포트가 올바르지 않습니다: ${flags.port}`);
  const id = path.basename(dir);
  const cfg = {
    target: id,
    reference_url: U.href,
    ...(U.pathname !== '/' || U.search ? { entry_url: U.href } : {}),
    local_url: `http://localhost:${port}/`,
    local_port: port,
    breakpoints: [
      { name: 'mobile', width: 390, height: 844, context_options: { isMobile: true, hasTouch: true } },
      { name: 'desktop', width: 1440, height: 900 },
    ],
    breakpoints_note: 'rdea init 기본값 390/1440. 원본 CSS의 실제 경계(breakpoint census)를 잰 뒤 band 안쪽 폭을 추가할 것.',
    viewports: [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }],
    context_options: { deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'no-preference', serviceWorkers: 'block' },
    network_guard: {
      allow_hosts: [{ host: U.hostname, why: 'reference origin (rdea init). 다른 호스트는 block-impact 측정과 승인 기록 후에만 추가한다.' }],
      methods: 'GET/HEAD only; exact host match; per-host path_prefixes/path_exact/deny_path_prefixes; keepalive/sendBeacon shim; websockets closed; service workers blocked; tracking params refused; /admin refused',
      preflight_path: '/',
    },
    routes: 'auto',
    routes_note: '"auto" = rdea capture가 discover-routes -> build-route-graph로 source/route-scope.json을 만든다. 직접 지정하려면 배열(경로 문자열 또는 {path, slug, tier, kind, bps, app}). 분류 규칙은 route_graph (기본: 앱 하나, 발견 가능한 페이지는 full 티어).',
    settle_contract: {
      module: 'tool/lib/settle.mjs (port of 069-v3, mechanism unchanged)',
      full: 'scored/heavy captures (mover detection on)',
      light: 'cheap tier',
      date_pin: { instant: '2026-11-16T03:00:00Z', why: 'settle.mjs 고정값 (M1에서는 변경 불가). 페이지가 날짜로 D-N을 계산하면 이 시각 기준으로 렌더된다.', what_it_hides: 'the real calendar date', symmetric: 'local must install the same pin' },
      route_pins: {},
    },
    local_build_check: { site_dir: 'site', stamp_file: 'BUILD_STAMP', generated_manifest: 'generated/manifest.json', build_meta: 'rdea-clone-build', generated_meta: 'rdea-generated-at' },
  };
  fs.mkdirSync(dir, { recursive: true });
  for (const d of ['source', 'site', 'verification']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'rdea.config.json'), JSON.stringify(cfg, null, 1) + '\n');
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${id}

- 원본: ${U.href}
- 로컬: http://localhost:${port}/
- 생성: \`rdea init\` (${new Date().toISOString().slice(0, 10)})

## 폴더
- \`rdea.config.json\` — 설정 (허용 호스트, 브레이크포인트, 라우트, settle 계약)
- \`source/\` — 원본 캡처 산출물 (\`rdea capture\`)
- \`site/\` — 클론 빌드 (BUILD_STAMP, generated/manifest.json 필요)
- \`verification/\` — 가드 로그, 로컬 캡처, 채점 결과

## 순서
1. 허용 호스트와 라우트를 확정한다 (\`rdea check-config\`)
2. \`rdea capture\`
3. 클론을 빌드하고 \`site/\`에서 띄운다
4. \`rdea capture-local --out verification/local-capture/loop-001\`
5. (선택) \`rdea capture --out verification/ceiling-load-2 --tier full\` 다음 \`rdea ceiling --second verification/ceiling-load-2\`
6. \`rdea score verification/local-capture/loop-001\` (ceiling 이 없으면 weighted_score 를 기록하고 종료 코드 3)
7. \`rdea report verification/local-capture/loop-001\` (report/ 에 HTML 파일, --serve 는 선택)
`);
  // validate what we just wrote (the scaffold must load)
  try { loadConfig(dir); } catch (e) { console.error(e.message); process.exit(1); }
  console.log(`만들었습니다: ${dir}\n  rdea.config.json (허용 호스트: ${U.hostname}, 로컬 포트 ${port})\n  README.md, source/, site/, verification/ (빈 폴더는 git에 기록되지 않음)`);
  if (home) console.log(`  rdea 저장소(${home}) 안의 대상입니다. 저장: rdea save ${String(num).padStart(3, '0')} (목록만, 올리려면 --yes)`);
  else if (num == null) console.log(`  rdea 저장소 밖이라 번호가 없습니다 (rdea save 대상 아님). 저장소에 넣으려면 cd ~/rdea 에서 rdea init 을 실행하세요.`);
  console.log(`  다음: cd ${dir} && rdea capture`);
}

// ---- main ------------------------------------------------------------------------------------------------------------
// repository commands take their argv raw (their own flags; no target config)
const REPO_CMDS = { setup: 'setup.mjs', get: 'get.mjs', gallery: 'gallery.mjs', save: 'save.mjs' };
{ const raw = process.argv.slice(2); const c = raw[0];
  if (REPO_CMDS[c] && !raw.includes('--help') && !raw.includes('-h')) {
    const r = spawnSync(process.execPath, [path.join(LIB, REPO_CMDS[c]), ...raw.slice(1)], { stdio: 'inherit' });
    process.exit(r.status == null ? 1 : r.status);
  } }
// verification lanes (tool/lib/lanes): own argv parsing (boolean flags such as --consent); only --target/--overlay are
// taken here. They run like the pipeline steps: own node process, RDEA_TARGET set, cwd = the target folder.
const LANE_CMDS = Object.fromEntries(['self-verify', 'interaction-crawler', 'interaction-parity', 'xcurve-probe', 'transition-probe', 'trajectory-probe', 'scroll-probe', 'visual-compare', 'extract-state-space', 'extract-state-graph', 'dynamic-fidelity', 'extract-webgl-shader', 'extract-webgl-uniforms', 'capture-authed', 'motion-curves', 'state-harvest', 'scroll-check', 'canvas-check', 'extract-animations'].map((c) => [c, `lanes/${c}.mjs`]));
{ const raw = process.argv.slice(2); const c = raw[0];
  if (LANE_CMDS[c] && !raw.includes('--help') && !raw.includes('-h')) {
    const f = {}, rest = [];
    for (let i = 1; i < raw.length; i++) { if (raw[i] === '--target' || raw[i] === '--overlay') { if (i + 1 >= raw.length) die(`옵션 ${raw[i]}에 값이 없습니다.`); f[raw[i].slice(2)] = raw[++i]; } else rest.push(raw[i]); }
    process.exit(runStep(loadOrDie(f), LANE_CMDS[c], { args: rest }));
  } }
const { _: pos, flags } = parse(process.argv.slice(2));
const cmd = pos.shift();
if (!cmd || cmd === 'help') { console.log(HELP.main); process.exit(0); }
if (!HELP[cmd]) die(`알 수 없는 명령: ${cmd}\n\n${HELP.main}`);
if (flags.help) { console.log(HELP[cmd]); process.exit(0); }

if (cmd === 'init') cmdInit(pos, flags);
else if (cmd === 'live-run') {
  const raw = process.argv.slice(3);
  const r = spawnSync(process.execPath, [path.join(LIB, 'live-run.mjs'), ...raw], { stdio: 'inherit' });
  process.exit(r.status == null ? 1 : r.status);
}
else if (cmd === 'check-config') {
  const T = loadOrDie(flags);
  const rel = path.relative(process.cwd(), T.file);
  console.log(`설정 OK: ${rel && !rel.startsWith('..') ? rel : T.file}${T.overlayFile ? ' + overlay ' + T.overlayFile : ''}\n  target=${T.cfg.target} origin=${T.ORIGIN} local_port=${T.LOCAL_PORT}\n  breakpoints=${T.cfg.breakpoints.map((b) => b.name + ':' + b.width).join(',')}\n  allow_hosts(${T.allowSource})=${T.allowDef.length}: ${T.allowDef.map((h) => h.host).join(', ')}`);
}
else if (cmd === 'capture') {
  const T = loadOrDie(flags);
  // build-route-graph runs unless the route list is hand-written (an array in the config)
  const handWritten = Array.isArray(T.cfg.routes);
  const steps = (flags.steps || (flags.out ? 'extract' : handWritten ? 'discover,extract,download' : 'discover,graph,extract,download')).split(',');
  for (const s of steps) if (!['discover', 'graph', 'extract', 'download'].includes(s)) die(`--steps 값이 올바르지 않습니다: ${s}`);
  if (handWritten && steps.includes('graph')) die('"routes"가 직접 쓴 배열입니다: build-route-graph(graph) 단계는 쓰지 않습니다. 자동 생성을 쓰려면 "routes"를 지우거나 "auto"로 바꾸세요.');
  const env = {}; if (flags.only) env.ONLY = flags.only; if (flags.bps) env.BPS = flags.bps; if (flags.tier) env.TIER = flags.tier;
  let outRel = null;
  if (flags.out) {
    const out = path.resolve(flags.out); outRel = path.relative(T.ROOT, out);
    if (steps.some((s) => s !== 'extract')) die('--out 은 extract 단계만 씁니다 (두 번째 원본 로드). --steps 를 빼거나 --steps extract 로 실행하세요.');
    if (!outRel || outRel.startsWith('..') || path.isAbsolute(outRel)) die(`--out 은 대상 폴더(${T.ROOT}) 안의 하위 폴더여야 합니다 (rdea ceiling --second 가 대상 기준 상대 경로를 읽는다): ${out}`);
    if (path.resolve(T.ROOT, 'source/public-artifacts/hydrated-dom') === out || outRel.startsWith(path.join('source', 'public-artifacts', 'hydrated-dom') + path.sep)) die(`--out 이 원본 캡처 폴더(source/public-artifacts/hydrated-dom)입니다. 두 번째 로드는 다른 폴더에 씁니다 (예: verification/ceiling-load-2).`);
    env.HD_DIR = out;
  }
  const plan = [['discover', 'discover-routes.mjs', {}], ['graph', 'build-route-graph.mjs', {}], ['extract', 'extract-dom.mjs', env], ['download', 'download-assets.mjs', {}]];
  for (const [k, script, e] of plan) { if (!steps.includes(k)) continue; const code = runStep(T, script, { env: e }); if (code !== 0) { console.error(`rdea: ${script} 종료 코드 ${code} — 이후 단계를 실행하지 않습니다.`); process.exit(code); } }
  if (outRel) console.log(`\n두 번째 원본 로드: ${outRel}\n  다음: rdea ceiling --second ${outRel}   (그다음 rdea score <로컬 실행 폴더> 가 normalized_score 를 쓴다)`);
}
else if (cmd === 'route-graph') {
  const T = loadOrDie(flags);
  process.exit(runStep(T, 'build-route-graph.mjs'));
}
else if (cmd === 'audit') {
  const target = path.resolve(flags.target || process.cwd());
  const r = spawnSync(process.execPath, [path.join(LIB, 'gate-audit.mjs'), target], { stdio: 'inherit' });
  process.exit(r.status == null ? 1 : r.status);
}
else if (cmd === 'report') {
  const T = loadOrDie(flags);
  if (!pos[0]) die('실행 폴더가 필요합니다. 예: rdea report verification/local-capture/loop-001');
  const run = path.resolve(pos[0]);
  if (!fs.existsSync(run)) die(`실행 폴더가 없습니다: ${run}`);
  process.exit(runStep(T, 'report.mjs', { args: [run, ...(flags.only ? ['--only', flags.only] : []), ...(flags.serve ? ['--serve'] : [])] }));
}
else if (cmd === 'ceiling') {
  const T = loadOrDie(flags);
  const env = {}; if (flags.second) env.RDEA_CEILING_SECOND = flags.second;
  const args = flags.recheck ? ['--recheck', ...(pos[0] ? [path.resolve(pos[0])] : [])] : [];
  process.exit(runStep(T, 'ceiling.mjs', { env, args }));
}
else if (cmd === 'capture-local') {
  const T = loadOrDie(flags);
  const env = {};
  if (flags.only) env.ONLY = flags.only; if (flags.bps) env.BPS = flags.bps; if (flags.tier) env.TIER = flags.tier; if (flags.shot) env.SHOT = flags.shot;
  if (flags.port) env.PORT = flags.port; if (flags.out) env.OUT = path.resolve(flags.out); if (flags['jobs-file']) env.JOBS_FILE = path.resolve(flags['jobs-file']);
  process.exit(runStep(T, 'local-capture.mjs', { env }));
}
else if (cmd === 'score') {
  const T = loadOrDie(flags);
  if (!pos[0]) die('로컬 실행 폴더가 필요합니다. 예: rdea score verification/local-capture/loop-001');
  const run = path.resolve(pos[0]);
  if (!fs.existsSync(run)) die(`로컬 실행 폴더가 없습니다: ${run}`);
  const args = [run]; if (flags['no-diff']) args.push('--no-diff'); if (flags.only) args.push('--only', flags.only);
  process.exit(runStep(T, 'score-local.mjs', { args }));
}
