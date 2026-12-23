// AI 비서실 대시보드 공개 설정 예시
// 이 파일을 복사해 config.js를 만들고 값을 채웁니다. (config.js도 공개 저장소에 올라갑니다.)
// 공개 값만 적습니다. 비밀값(RELAY_SHARED_KEY, GITHUB_TOKEN, SNAPSHOT_GIST_ID 등)은 절대 넣지 마세요.
window.AI_OFFICE_CONFIG = {
  // [값 1] Google Cloud OAuth 클라이언트 ID (웹 애플리케이션)
  // 승인된 JavaScript 원본에는 이 대시보드의 GitHub Pages 주소(예: https://username.github.io)를 추가합니다.
  // Render 환경변수 GOOGLE_CLIENT_ID와 같은 값이어야 합니다.
  GOOGLE_CLIENT_ID: "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com",

  // [값 4] Render에 배포한 ai-office-relay 주소 (예: https://ai-office-relay.onrender.com)
  // 뮤즈 프롬프트의 [내 Render 주소], 피클 check.sh의 RELAY_URL과 같은 주소입니다.
  RELAY_URL: "https://your-relay.onrender.com"
};
