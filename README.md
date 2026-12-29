# rdea

**마음에 드는 사이트를 에이전트에게 보여주면, 그대로 다시 만들고 얼마나 똑같은지 숫자로 증명합니다.**

> 이 저장소에는 도구, 스킬, 방법론 문서만 있습니다. 클론한 사이트의 코드, 캡처, 썸네일은 들어 있지 않습니다.
> 클론한 사이트의 디자인, 문구, 이미지는 원래 사이트의 것입니다. 학습과 검증 용도로만 쓰고, 허락 없이 공개하거나 배포하지 마세요.

## 설치

### 1. 저장소 받기 (Claude Code, Codex 공통, 처음 한 번)

```bash
curl -fsSL https://raw.githubusercontent.com/tristanjung1006/rdea/main/tool/install.sh | bash
echo "alias rdea='node ~/rdea/tool/bin/rdea.mjs'" >> ~/.zshrc && source ~/.zshrc
```

- `~/rdea` 에 설치됩니다. 필요한 것: git, git-lfs(`brew install git-lfs`), node 20.11 이상.
- 설치하면 도구, 스킬, 문서만 받습니다.
- 업데이트와 점검은 `rdea setup` 입니다. 두 번 실행해도 바뀌는 것이 없습니다.
- 설치(`install.sh`)와 업데이트(`rdea setup`)는 **터미널에서** 실행합니다. Codex 샌드박스 안에서는 `~/.gitconfig` 와 `.git` 쓰기가 막혀서 실패합니다 (측정됨).
- `alias` 는 대화형 셸에만 생깁니다. 에이전트(Claude Code, Codex)의 셸에는 없으므로 에이전트는 `node ~/rdea/tool/bin/rdea.mjs <명령>` 으로 부릅니다. 이 문서의 `rdea` 는 둘 다를 뜻합니다.

### 2. 에이전트에 연결하기

rdea 스킬(설치 확인, 갤러리, 클론, 저장 안내)과 clone-site 스킬(클론 방법론)을 쓰는 에이전트에 연결합니다.

**Claude Code**

```bash
claude --plugin-dir ~/rdea/tool/plugin/rdea
```

`rdea:rdea` 와 `rdea:clone-site` 두 스킬이 함께 들어옵니다. 플러그인은 스킬만 담고, 도구 본체는 1번에서 받은 `~/rdea` 를 씁니다.

**Codex**

```bash
mkdir -p ~/.agents/skills
ln -s ~/rdea/tool/plugin/rdea/skills/rdea ~/.agents/skills/rdea
ln -s ~/rdea/tool/plugin/rdea/skills/clone-site ~/.agents/skills/clone-site
```

Codex 에서 rdea 작업(캡처, 채점)을 하려면 `codex --sandbox danger-full-access` 로 시작합니다. 기본 샌드박스(workspace-write)에서는
네트워크가 막히고, Chromium 이 `bootstrap_check_in ... Permission denied` 로 뜨지 못합니다 (측정됨). 샌드박스를 풀어도 원본 사이트에는
rdea 가드가 GET 과 HEAD 만, 허용 목록의 호스트로만 보냅니다 (아래 "안전 기본값").

- (Codex) 같은 이름이 이미 있으면 `ln` 이 실패하고 기존 것은 그대로 둡니다. 기존 것을 지울지는 직접 정합니다.
- Codex 링크는 `rdea setup` 으로 업데이트하면 스킬도 같이 최신이 됩니다.
- 예전 `~/rdea/skills/clone-site` 경로는 새 위치로 이어지는 링크로 남아 있어, 옛 링크도 그대로 동작합니다.
- 새 세션부터 보입니다. 확인: 에이전트에게 "rdea 스킬 있어?" 라고 묻습니다.

## 사용

### 클론하기

| 말로 | CLI |
|-|-|
| "이 URL 클론해줘: https://..." | `rdea init <url>` 로 대상 폴더를 만들고 `rdea capture` 로 원본을 캡처 |
| (에이전트가 `site/` 에 사이트를 만든다) | `tool/plugin/rdea/skills/clone-site/SKILL.md` 방법론을 따른다 |
| "얼마나 똑같아?" | `rdea capture-local` 다음 `rdea score <실행 폴더>` |
| "원본끼리는 얼마나 같아?" | `rdea ceiling --second <폴더>` (원본 재현성 상한) |
| "빠진 검사 있어?" | `rdea audit` |
| "결과 보여줘" | `rdea report <실행 폴더>` (`<실행 폴더>/report/index.html` 파일을 씀. `--serve` 는 선택: 127.0.0.1 임시 포트로 띄움) |

### 첫 클론 순서

```bash
cd ~/rdea && rdea init https://example.com/      # -> ~/rdea/targets/<다음 번호>-example/ (번호가 있어야 rdea save 가 된다)
cd ~/rdea/targets/<번호>-example
rdea capture                                     # 원본 캡처 (가드 경유): source/
#   site/ 에 클론을 만들고 rdea.config.json 의 local_url 포트로 띄운다 (방법론: tool/plugin/rdea/skills/clone-site/SKILL.md)
rdea capture-local --out verification/local-capture/loop-001
rdea capture --out verification/ceiling-load-2 --tier full   # (선택) 원본 두 번째 로드
rdea ceiling --second verification/ceiling-load-2            # (선택) 원본끼리 상한 -> verification/ceiling.json
rdea score verification/local-capture/loop-001
rdea report verification/local-capture/loop-001              # 보고서 파일 생성 (--serve 는 선택)
```

- `rdea init` 은 rdea 저장소(`~/rdea`) 안에서 실행하면 `targets/<다음 번호>-<이름>` 에 만듭니다. 저장소 밖에서 실행하면 그 자리에 `./<이름>` 으로 만들고 번호가 없어서 `rdea save` 로 올릴 수 없습니다. `--dir <폴더>` 로 위치를 직접 정할 수도 있습니다.
- 원본의 `/` 가 허용 목록 밖 호스트로 리다이렉트하면 capture 는 사전 확인에서 멈춥니다 (종료 코드 6). 그 호스트가 같은 사이트인지 확인한 뒤에만 `rdea.config.json` 의 `network_guard.allow_hosts` 에 추가합니다.
- 실행 출력 `verification/local-capture/`(capture-local, 기본 `verification/local-capture/run`) 와 `verification/ceiling-load-*/`(두 번째 원본 로드) 는 gitignore 되어 `rdea save` 가 건너뜁니다. 그 안의 md 보고서(`visual-diff-inspection.md`)와 `verification/ceiling.json` 은 올라갑니다. 점수표 `scorecard.json` 은 실행 폴더 안에 있어 올라가지 않습니다.
- 점수는 `rdea score` 를 실행할 때마다 `verification/SCORES.md` 에 한 줄씩 자동으로 쌓이고, 이 파일은 `rdea save` 로 올라갑니다.
- ceiling 이 없으면 `rdea score` 는 `weighted_score` 를 기록한 뒤 종료 코드 3 으로 끝납니다 (`normalized_score` 는 null). 실패가 아닙니다. 점수와 보고서는 그대로 씁니다. ceiling 두 줄을 실행하면 `normalized_score` 가 나옵니다.

### 저장하고 다시 꺼내 보기

| 말로 | CLI |
|-|-|
| "작업 올려줘" | `rdea save <번호>` (올릴 목록만 보여준다) |
| "올려" (확인 후) | `rdea save <번호> --yes` (커밋하고 `origin` 으로 푸시) |
| "갤러리 보여줘" | `rdea gallery --serve` (커밋한 대상만 보인다) |
| "001 가져와줘" | `rdea get 001` |

**주의:** `rdea save` 는 공개 저장소로는 올리지 않습니다. 비공개인지 확인되지 않아도 커밋 전에 멈춥니다. 먼저 `git remote set-url origin <내 비공개 저장소>` 로 바꾸고 쓰세요. `git push` 를 직접 실행하는 것은 막지 못하니, 공개 저장소에 클론 결과를 올리지 마세요.

## 작동 방식

1. **캡처**: 원본의 라우트를 찾고 DOM, 스타일, 자산, 스크린샷을 받습니다. 원본에는 GET만 보냅니다.
2. **재구성**: 에이전트가 캡처를 바탕으로 `site/` 에 사이트를 다시 만듭니다. 자산은 로컬에 두어 원본 없이도 돌아갑니다.
3. **측정**: 같은 조건으로 클론을 캡처해 픽셀(레인 A)과 위치, 크기, 글자(레인 B)를 비교합니다. 원본끼리 비교한 상한(ceiling)으로 나눠 측정 잡음을 뺍니다.
4. **증명**: `rdea audit` 가 빠진 검사를 찾고, `rdea report` 가 원본과 클론을 나란히 보여줍니다. 점수와 보고서가 대상 폴더에 남습니다.

## 안전 기본값

- 원본 사이트에는 GET과 HEAD만 갑니다. POST 같은 쓰기 요청(폼 제출, 구독 신청)은 브라우저 안에서 막힙니다.
- GET만으로도 상태가 바뀌는 경로(장바구니, 조회수)가 있습니다. 그런 경로는 대상 설정의 차단 목록에 넣습니다.
- 허용 목록에 있는 호스트와 경로만 열립니다. 요청이 너무 빠르면 자동으로 멈춥니다.
- 클론 캡처는 localhost 밖으로 나가지 못합니다.
- 이 가드를 끄는 옵션은 없습니다.

## 한계

- **WebGL과 계속 도는 애니메이션**: rAF로 매 프레임 바뀌는 화면은 멈출 수 없어서 원본끼리도 100이 안 나옵니다. 이런 곳은 상한(ceiling)이 낮게 측정되고, 그 숫자를 함께 적습니다.
- **로그인이 필요한 페이지**: 일반 캡처로는 못 받습니다. `rdea capture-authed --consent` 로 사람이 로그인한 브라우저에서 받습니다 (실행마다 사용자 동의 필요).
- **폼과 결제**: POST가 막혀 있어서 제출 후 화면은 검증하지 않습니다.
- **원본이 바뀜**: 캡처 뒤에 원본 사이트가 수정되면 클론과의 차이로 보입니다. 결함으로 판단하기 전에 원본이 바뀌었는지 먼저 확인합니다.

## 문서

- [`tool/README.md`](tool/README.md): rdea 명령 전체와 옵션
- [`tool/plugin/rdea/skills/clone-site/SKILL.md`](tool/plugin/rdea/skills/clone-site/SKILL.md): 클론 방법론 (에이전트가 따르는 절차)
- [`docs/clone-methodology.md`](docs/clone-methodology.md): 캡처와 검증 방법
- [`docs/clone-ralph-gate.md`](docs/clone-ralph-gate.md): 졸업 기준(게이트)
