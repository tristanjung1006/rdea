---
name: rdea
description: rdea 저장소(사이트 클론 + 클론 검증 도구)를 다룬다. "이 URL 클론해줘", "갤러리 보여줘", "X 디자인으로 만들어줘", "rdea 설치", "클론 작업 올려줘" 같은 요청에 쓴다.
---

# rdea

rdea 는 사이트를 클론하고 원본과 얼마나 같은지 재는 도구다(`tool/`, 명령 `rdea`). 클론한 사이트는 `targets/<번호>-<이름>/` 에 생긴다.
공개 저장소에는 클론한 사이트가 들어 있지 않다. 갤러리와 `rdea get` 은 자기 저장소에 대상을 커밋한 뒤에 쓴다.

## 0. 설치 확인 (모든 요청 전에)

1. `~/rdea/tool/bin/rdea.mjs` 가 있는지 확인한다. 아래에서 `rdea` 는 `node ~/rdea/tool/bin/rdea.mjs` 를 뜻한다.
   alias `rdea` 는 에이전트의 비대화형 셸에 없으므로 항상 `node ~/rdea/tool/bin/rdea.mjs` 로 부른다.
   Codex: 설치와 `rdea setup` 은 샌드박스 안에서 실패한다(`.gitconfig`·`.git` 쓰기 차단). 사용자에게 터미널에서 실행해 달라고 한다.
   캡처·채점은 `codex --sandbox danger-full-access` 세션이 필요하다 (workspace-write 에서는 네트워크 차단, Chromium `bootstrap_check_in ... Permission denied`).
   샌드박스를 풀어도 원본에는 rdea 가드가 GET/HEAD 만 보낸다.
2. 없으면 설치한다. 사용자에게 설치한다고 한 줄 알리고 실행한다.
   - `curl -fsSL https://raw.githubusercontent.com/tristanjung1006/rdea/main/tool/install.sh | bash`
3. 있으면 `rdea setup` 을 실행해 점검한다. 두 번 실행해도 바뀌는 것이 없고, 바뀐 것만 끝에 출력한다.

## 1. "갤러리 보여줘"

- `rdea gallery --serve` 를 실행한다. 출력된 URL(127.0.0.1, 임의 포트)을 사용자가 볼 수 있는 브라우저 탭으로 연다.
- 카드에 "빈 화면", "로딩 화면", "다른 페이지", "썸네일 없음" 표시가 있으면 그대로 전달한다. 숨기거나 좋은 썸네일인 척하지 않는다.
- 다 보면 출력된 `kill <pid>` 로 서버를 끈다.

## 2. "X 디자인으로 만들어줘" (기존 클론을 참고 자료로)

1. 갤러리나 `ls ~/rdea/targets`(sparse 라서 안 보일 수 있다. `git -C ~/rdea ls-tree -d --name-only HEAD targets/` 로 전체 목록)에서 X 에 해당하는 대상을 찾는다. 여러 개가 맞으면 사용자에게 묻는다.
2. `rdea get <번호>` 로 받는다. 받은 크기, 시간, "남은 LFS 포인터 0개" 를 확인한다. 0이 아니면 진행하지 않고 보고한다.
3. `~/rdea/targets/<id>/site/` 를 읽는다. 구조(app/, components/, generated/), 색과 글꼴, 섹션 구성은 거기서 가져온다.
   `site/public/_a` 는 원본에서 받은 자산(`source/assets`)이다.
4. 그 대상에 맞는 사이트 스타일 스킬이 있으면 그것을 먼저 쓴다.
5. 원본 문구와 자산은 원본 사이트의 것이다. 새 결과물에 그대로 복사하지 말고, 사용자가 요구한 범위만 참고한다.
6. 원본 캡처까지 필요하면(예: `npm run generate` 를 다시 돌릴 때) `rdea get <번호> --full`.

## 3. "이 URL 클론해줘"

방법론은 여기 적지 않는다. 반드시 `~/rdea/tool/plugin/rdea/skills/clone-site/SKILL.md` (같은 플러그인의 `clone-site` 스킬) 를 읽고 그대로 따른다. 거기에 게이트, 레인, 졸업 기준이 있다.
rdea 명령은 그 방법론의 도구다.

순서 (각 명령의 옵션은 `rdea <명령> --help`):

1. `cd ~/rdea && rdea init <url>` — `~/rdea/targets/<다음 번호>-<이름>/` 이 생긴다 (저장소 밖에서 실행하면 번호 없는 `./<이름>` 이 되어 `rdea save` 로 못 올린다). 이후 명령은 그 폴더 안에서 실행한다.
2. `rdea capture` — 원본 캡처. "WARNING: ... full 티어가 0개" 가 나오면 원본 스크린샷이 없다는 뜻이므로 채점 전에 `source/route-scope.json` 의 tier 를 확인한다.
3. clone-site 방법론으로 `site/` 를 만들고 `rdea.config.json` 의 `local_url` 포트로 띄운다. 원본 값은 `source/` 의 캡처 산출물에서만 읽는다 (원본을 브라우저·DevTools·curl 로 열지 않는다).
4. `rdea capture-local --out verification/local-capture/loop-001`
5. (선택) `rdea capture --out verification/ceiling-load-2 --tier full` 다음 `rdea ceiling --second verification/ceiling-load-2` — 원본끼리 상한
6. `rdea score verification/local-capture/loop-001` — ceiling 이 없으면 `weighted_score` 를 기록하고 종료 코드 3 (`normalized_score` null). 실패로 보고하지 말고 그대로 전달한다. 점수는 실행마다 `verification/SCORES.md` 에 한 줄씩 자동으로 쌓이고 `rdea save` 로 올라간다.
7. `rdea report verification/local-capture/loop-001` — `report/index.html` 파일을 쓴다. 사용자에게 보여 줄 때만 `--serve` (출력된 `kill <pid>` 로 끈다).
8. `rdea audit` — 빠진 검사

- 라이브 캡처는 네트워크 가드를 거친다. 가드를 끄는 방법은 없다.

## 4. 작업 올리기

클론에는 원본 사이트의 문구와 자산이 들어간다. `rdea save` 는 `origin` 으로 푸시하므로, 먼저 `git remote -v` 로 자기 비공개 저장소인지 확인하고 공개 저장소면 멈춘다.

1. 먼저 `rdea save <번호>` 를 실행한다. 이것은 dry-run 이라 배치 목록만 출력한다. 결과를 사용자에게 보여준다.
2. 거부(종료 코드 4)가 나오면 사유를 그대로 전달한다. 원인은 둘 중 하나다.
   - LFS 추적이 아닌 바이너리가 있다.
   - verification/ 에 캡처 산출물을 다시 넣으려 한다. 저장소 규칙상 verification 에는 스크립트와 md 보고서만 둔다. 문서의 실행 출력 경로(`verification/local-capture/`, `verification/ceiling-load-*/`)는 gitignore 되어 있어 save 가 건너뛴다 (그 안의 md 보고서와 `verification/ceiling.json` 은 올라간다). 다른 경로에 캡처를 썼으면 그 경로로 옮긴다.
   우회하지 않는다.
3. 사용자가 푸시를 명시적으로 승인한 뒤에만 `rdea save <번호> --yes` 를 실행한다. 1 GB 배치마다 커밋 하나를 만들고 푸시한다.

## 하지 않는 것

- `~/rdea` 를 지우거나 다시 클론하지 않는다. 고장 나면 `rdea setup` 으로 고친다.
- `git lfs pull` 을 쓰지 않는다. 부분 클론에서는 멈춘다. 미디어는 `rdea get` 으로 받는다.
- 사용자 승인 없이 `rdea save --yes` 나 `git push` 를 실행하지 않는다.
