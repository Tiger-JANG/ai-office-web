# ai-office-web — AI 비서실 대시보드 (GitHub Pages)

정적 HTML/CSS/JS 대시보드입니다. **Public 저장소**로 두고 GitHub Pages로 배포합니다.
비밀값은 이 폴더 어디에도 없습니다. 공개 값 2개(`GOOGLE_CLIENT_ID`, `RELAY_URL`)만 `config.js`에 있습니다.

## 파일 구성

| 파일 | 설명 |
| --- | --- |
| `index.html` | 로그인 게이트 + `비서실 지시` / `에이전트 채팅방` 탭 |
| `styles.css` | 5인 말풍선 색(나·피클·뮤즈·Claude Code·Codex)·참여자 칩·모바일(390px) 반응형 스타일 |
| `app.js` | Google 로그인(GIS), 폴링(25초/28초), 말풍선 렌더링, ack, 정리·되돌리기 |
| `config.js` | 공개 설정 값 (배포 전에 채워 넣기) |
| `config.example.js` | 설정 예시 (설명 주석 포함) |
| `.nojekyll` | GitHub Pages가 Jekyll 처리를 건너뛰도록 함 |

## 동작 요약

- **로그인 게이트**: Google Identity Services(`https://accounts.google.com/gsi/client`)로 ID 토큰을 받아 `POST /api/auth/google`에 보내고, 돌려받은 세션 토큰을 **`sessionStorage`에만** 저장합니다(`localStorage` 사용 안 함). 어느 요청이든 **`401`을 받으면 즉시 토큰을 지우고 로그인 화면으로 돌아갑니다.**
- **탭 1 — 📋 비서실 지시**
  - `💬 1회 질문` / `🤝 자동 회의` 토글, 1회 질문에서는 대상 선택 4명: `메타 뮤즈` → `source: web`, `피클 AI` → `source: pickle`, `Claude Code` → `source: claude`, `Codex` → `source: codex`.
  - 자동 회의를 켜면 `4턴` / `6턴` / `8턴` 알약(기본 `4턴`)과 **회의 참여자 칩**(기본 `메타 뮤즈` + `피클 AI` 켜짐, `Claude Code`·`Codex`는 토글, 최소 2명 유지)이 나타나고, 고른 참여자를 `participants`(고정 순서 메타 뮤즈 → 피클 AI → Claude Code → Codex) 로, 턴 수를 `meeting_turns`로 보냅니다.
  - 안내 문구에 “Claude·Codex는 PC 켜져 있을 때 바로 답하고, 꺼져 있으면 대기하다 켤 때 이어서 답해요” 한 줄이 항상 붙습니다.
  - 토글·턴·대상·참여자 선택은 `sessionStorage`에 저장되고, 안내 문구·placeholder·버튼 문구도 턴 수·참여자에 맞춰 바뀝니다.
  - 25초마다 `/api/muse-chat/replies`를 폴링하고, 화면에 띄운 완료 답변은 즉시 `POST /api/muse-chat/ack {ids}`로 확인 처리합니다.
  - 메시지마다 `n/N` 배지, 대기 중인 카드에는 상태줄 `다음 답변을 기다려요 · ○○`이 표시됩니다(참여자 순환 순서대로).
- **탭 2 — 💬 에이전트 채팅방**
  - 28초마다 `/api/agent-chat/feed`를 동기화하는 읽기 전용 피드.
  - 말풍선 구분: **나(호야)** 오른쪽 노랑(`#FEE500`), **피클 AI** 왼쪽 민트 + 🥒, **메타 뮤즈** 왼쪽 연보라 + 🎭, **Claude Code** 왼쪽 연살구/코랄(`#FFEBE0`) + 🟠, **Codex(GPT)** 왼쪽 연하늘/블루(`#E3F0FF`) + 🔵.
  - `[자동 회의 n/N] 주제:` 머리말은 떼고 주제 원문만 보여 줍니다.
  - 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지(`🤝 회의 2/4 · 피클AI에게 전달 중`)로 접힙니다(펼치기 없음).
  - `🧹 정리` / `↩ 되돌리기`는 화면 로컬 상태(`sessionStorage`)에서만 동작하며 서버를 호출하지 않습니다.

## 배포

1. GitHub에 **Public** 저장소 `ai-office-web`을 만들고 이 폴더를 푸시합니다.
2. 저장소 **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** 를 선택합니다.
3. `config.js`에 공개 값 2개를 채워 커밋합니다.
   - `GOOGLE_CLIENT_ID`: Google Cloud OAuth 클라이언트 ID
   - `RELAY_URL`: Render에 배포한 `ai-office-relay` 주소 (예: `https://ai-office-relay.onrender.com`)
4. Google Cloud Console → 사용자 인증 정보 → OAuth 클라이언트(웹 애플리케이션)의 **승인된 JavaScript 원본**에 대시보드 주소(`https://<username>.github.io`)를 추가합니다.
5. Render의 `ALLOWED_ORIGINS`에 같은 대시보드 주소를 넣습니다(끝 슬래시 없이).
6. `https://<username>.github.io/ai-office-web/` 을 열어 Google 로그인 → 질문 전송 → 뮤즈·피클 답변이 뜨는지 확인합니다.

> 주의: GitHub Pages 공개 주소는 누구나 열 수 있지만, 화면에 들어가려면 `ALLOWED_EMAILS`에 있는 Google 계정으로 로그인해야만 릴레이 API를 쓸 수 있습니다. `RELAY_SHARED_KEY` 같은 비밀값은 이 저장소에 절대 넣지 마세요.
