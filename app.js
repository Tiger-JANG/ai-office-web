/* AI 비서실 대시보드 (GitHub Pages) — 비밀값 없음.
 * 공개 설정은 config.js(window.AI_OFFICE_CONFIG)에서 읽는다.
 * 세션 토큰은 sessionStorage에만 보관한다(localStorage 사용 안 함).
 */
(function () {
  'use strict';

  var CFG = window.AI_OFFICE_CONFIG || {};
  var RELAY = String(CFG.RELAY_URL || '').trim().replace(/\/+$/, '');
  var CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || '').trim();

  var K = {
    token: 'aioffice_session_token',
    email: 'aioffice_email',
    mode: 'aioffice_mode',
    turns: 'aioffice_turns',
    target: 'aioffice_target',
    participants: 'aioffice_participants',
    sent: 'aioffice_sent',
    hidden: 'aioffice_hidden_ids'
  };
  var ALLOWED_TURNS = [4, 6, 8];

  // 1회 질문 대상(4명) — source 값으로 그대로 나간다.
  var TARGETS = {
    muse: { source: 'web', label: '메타 뮤즈' },
    pickle: { source: 'pickle', label: '피클 AI' },
    claude: { source: 'claude', label: 'Claude Code' },
    codex: { source: 'codex', label: 'Codex' }
  };
  // 자동 회의 참여자 — 이 순서대로 턴이 순환한다(기본: 메타 뮤즈 → 피클 AI).
  var PARTICIPANT_ORDER = ['muse', 'pickle', 'claude', 'codex'];
  var PARTICIPANT_LABEL = { muse: '메타 뮤즈', pickle: '피클 AI', claude: 'Claude Code', codex: 'Codex' };
  var DEFAULT_PARTICIPANTS = ['muse', 'pickle'];

  // ---------- DOM ----------
  var loginScreen = document.getElementById('login-screen');
  var appScreen = document.getElementById('app-screen');
  var loginNoteEl = document.getElementById('login-note');
  var googleBtnEl = document.getElementById('google-btn');
  var userEmailEl = document.getElementById('user-email');
  var logoutBtn = document.getElementById('logout-btn');

  var composerForm = document.getElementById('composer');
  var modeToggle = document.getElementById('mode-toggle');
  var turnsPills = document.getElementById('turns-pills');
  var targetRow = document.getElementById('target-row');
  var targetToggle = document.getElementById('target-toggle');
  var participantsRow = document.getElementById('participants-row');
  var participantsChips = document.getElementById('participants-chips');
  var hintEl = document.getElementById('composer-hint');
  var messageEl = document.getElementById('message');
  var sendBtn = document.getElementById('send-btn');
  var sendErrorEl = document.getElementById('send-error');

  var instructListEl = document.getElementById('instruct-list');
  var instructEmptyEl = document.getElementById('instruct-empty');

  var roomFeedEl = document.getElementById('room-feed');
  var roomEmptyEl = document.getElementById('room-empty');
  var roomTidyBar = document.getElementById('room-tidy-bar');
  var tidyBtn = document.getElementById('tidy-btn');
  var undoBtn = document.getElementById('undo-btn');

  // ---------- 상태 ----------
  var composer = { mode: 'single', turns: 4, target: 'muse', participants: DEFAULT_PARTICIPANTS.slice() };
  var activeTab = 'instruct';
  var sentRecords = [];
  var lastReplies = [];
  var visibleReplyItems = [];
  var ackRequested = new Set();
  var feedItems = [];
  var feedRenderedOnce = false;
  var instructTimer = null;
  var feedTimer = null;

  var SPEAKERS = {
    me: { name: '나 (호야)', side: 'right', cls: 'me', avatar: null },
    pickle: { name: '피클 AI', side: 'left', cls: 'pickle', avatar: '🥒' },
    muse: { name: '메타 뮤즈', side: 'left', cls: 'muse', avatar: '🎭' },
    claude: { name: 'Claude Code', side: 'left', cls: 'claude', avatar: '🟠' },
    codex: { name: 'Codex (GPT)', side: 'left', cls: 'codex', avatar: '🔵' }
  };

  class UnauthorizedError extends Error {}

  // ---------- 저장소(세션 저장소만) ----------
  function ssGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function ssSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (e) { /* 무시 */ }
  }
  function ssRemove(key) {
    try { window.sessionStorage.removeItem(key); } catch (e) { /* 무시 */ }
  }
  function getToken() { return ssGet(K.token) || ''; }
  function clearAuth() {
    ssRemove(K.token);
    ssRemove(K.email);
    ssRemove(K.sent);
    ssRemove(K.hidden);
    sentRecords = [];
    lastReplies = [];
    visibleReplyItems = [];
    ackRequested = new Set();
    feedItems = [];
    feedRenderedOnce = false;
  }

  // ---------- 유틸 ----------
  function h(tag, attrs) {
    var node = document.createElement(tag);
    var a = attrs || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var children = arguments[i];
      if (children === null || children === undefined || children === false) continue;
      var list = Array.isArray(children) ? children : [children];
      list.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.append(c instanceof Node ? c : document.createTextNode(String(c)));
      });
    }
    return node;
  }

  function formatTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch (e) {
      return '';
    }
  }

  // "[자동 회의 n/N] 주제:" / "[자동 회의 n/N] 주제" 머리말을 떼고 주제 원문만 남긴다.
  function stripMeetingHeader(raw) {
    return String(raw || '')
      .replace(/^\s*\[자동\s*회의\s*\d+\s*\/\s*\d+\]\s*(?:주제\s*[:：]\s*)?/, '')
      .trim();
  }
  function meetingTopicOnly(raw) {
    return stripMeetingHeader(raw).split('\n')[0].trim();
  }

  function replySpeaker(item) {
    var s = item && item.source;
    if (s === 'pickle' || s === 'claude' || s === 'codex') return s;
    return 'muse';
  }
  function relayTargetName(source) {
    if (source === 'pickle') return '피클AI';
    if (source === 'claude') return 'Claude Code';
    if (source === 'codex') return 'Codex';
    return '메타 뮤즈';
  }
  function targetLabel(target) {
    return (TARGETS[target] && TARGETS[target].label) || TARGETS.muse.label;
  }
  // 저장된 참여자 목록을 유효한 순서(PARTICIPANT_ORDER)로 정리한다. 2명 미만이면 기본값.
  function normalizeParticipants(list) {
    var picked = Array.isArray(list) ? list : [];
    var ordered = PARTICIPANT_ORDER.filter(function (p) { return picked.indexOf(p) >= 0; });
    return ordered.length >= 2 ? ordered : DEFAULT_PARTICIPANTS.slice();
  }
  function participantsText(list) {
    return normalizeParticipants(list).map(function (p) { return PARTICIPANT_LABEL[p]; }).join(' → ');
  }

  function apiUrl(path) {
    return RELAY + path;
  }

  // ---------- API ----------
  async function api(path, opts) {
    opts = opts || {};
    var method = opts.method || 'GET';
    var body = opts.body;
    if (!RELAY || /your-relay|YOUR_/i.test(RELAY)) {
      throw new Error('config.js의 RELAY_URL이 아직 설정되지 않았어요.');
    }
    var headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    var token = getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;

    var res;
    try {
      res = await fetch(apiUrl(path), {
        method: method,
        headers: headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      throw new Error('서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    }
    if (res.status === 401) {
      // 401 → 즉시 로그아웃 화면으로 복귀
      handleUnauthorized('세션이 만료됐거나 로그인이 풀렸어요. 다시 로그인해 주세요.');
      throw new UnauthorizedError('unauthorized');
    }
    if (!res.ok) {
      var detail = 'HTTP ' + res.status;
      try {
        var data = await res.json();
        if (data && data.detail) {
          detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
        }
      } catch (e) { /* 무시 */ }
      throw new Error(detail);
    }
    return res.json();
  }

  // ---------- 로그인/로그아웃 ----------
  function setLoginNote(text) {
    loginNoteEl.textContent = text || '';
  }

  function showLogin() {
    appScreen.classList.add('hidden');
    loginScreen.classList.remove('hidden');
  }

  function stopTimers() {
    if (instructTimer) { clearInterval(instructTimer); instructTimer = null; }
    if (feedTimer) { clearInterval(feedTimer); feedTimer = null; }
  }

  function handleUnauthorized(message) {
    clearAuth();
    stopTimers();
    showLogin();
    setLoginNote(message || '');
    try {
      if (window.google && google.accounts && google.accounts.id && google.accounts.id.disableAutoSelect) {
        google.accounts.id.disableAutoSelect();
      }
    } catch (e) { /* 무시 */ }
  }

  function startTimers() {
    stopTimers();
    instructTimer = setInterval(function () {
      if (activeTab === 'instruct' && getToken()) pollInstruct();
    }, 25000); // 비서실 지시: 25초 폴링
    feedTimer = setInterval(function () {
      if (activeTab === 'room' && getToken()) pollFeed();
    }, 28000); // 에이전트 채팅방: 28초 동기화
  }

  async function onGoogleCredential(response) {
    setLoginNote('');
    try {
      if (!RELAY || /your-relay|YOUR_/i.test(RELAY)) {
        throw new Error('config.js의 RELAY_URL을 먼저 설정해 주세요.');
      }
      var res = await fetch(apiUrl('/api/auth/google'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: response.credential })
      });
      if (!res.ok) {
        var msg = 'HTTP ' + res.status;
        try {
          var errData = await res.json();
          if (errData && errData.detail) msg = typeof errData.detail === 'string' ? errData.detail : JSON.stringify(errData.detail);
        } catch (e) { /* 무시 */ }
        throw new Error(msg);
      }
      var data = await res.json();
      ssSet(K.token, data.token);
      ssSet(K.email, data.email || '');
      await enterApp();
    } catch (err) {
      setLoginNote('로그인하지 못했어요: ' + (err && err.message ? err.message : '알 수 없는 오류'));
    }
  }

  async function enterApp() {
    loginScreen.classList.add('hidden');
    appScreen.classList.remove('hidden');
    userEmailEl.textContent = ssGet(K.email) || '';
    loadPreferences();
    loadSent();
    renderComposer();
    startTimers();
    switchTab(activeTab);
  }

  function logout(reason) {
    clearAuth();
    stopTimers();
    showLogin();
    setLoginNote(reason || '');
    try {
      if (window.google && google.accounts && google.accounts.id && google.accounts.id.disableAutoSelect) {
        google.accounts.id.disableAutoSelect();
      }
    } catch (e) { /* 무시 */ }
  }

  var gsiTries = 0;
  function initGoogle() {
    if (!CLIENT_ID || /YOUR_|your-client-id/i.test(CLIENT_ID)) {
      setLoginNote('config.js의 GOOGLE_CLIENT_ID를 채워 주세요.');
      return;
    }
    if (!(window.google && window.google.accounts && window.google.accounts.id)) {
      gsiTries += 1;
      if (gsiTries <= 80) {
        setTimeout(initGoogle, 250);
      } else {
        setLoginNote('Google 로그인 스크립트를 불러오지 못했어요. 네트워크를 확인해 주세요.');
      }
      return;
    }
    google.accounts.id.initialize({
      client_id: CLIENT_ID,
      callback: onGoogleCredential,
      auto_select: false,
      ux_mode: 'popup'
    });
    google.accounts.id.renderButton(googleBtnEl, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      shape: 'pill',
      text: 'signin_with',
      locale: 'ko'
    });
  }

  // ---------- 탭 ----------
  function switchTab(name, skipPoll) {
    activeTab = name === 'room' ? 'room' : 'instruct';
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (btn) {
      var on = btn.dataset.tab === activeTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab-panel'), function (panel) {
      panel.classList.toggle('active', panel.id === 'tab-' + activeTab);
    });
    if (skipPoll) return;
    if (activeTab === 'instruct') pollInstruct(); else pollFeed();
  }

  // ---------- 입력창(토글/턴/대상) ----------
  function loadPreferences() {
    var mode = ssGet(K.mode);
    composer.mode = mode === 'meeting' ? 'meeting' : 'single';
    var turns = parseInt(ssGet(K.turns) || '4', 10);
    composer.turns = ALLOWED_TURNS.indexOf(turns) >= 0 ? turns : 4;
    var target = ssGet(K.target);
    composer.target = TARGETS[target] ? target : 'muse';
    var parts = null;
    try { parts = JSON.parse(ssGet(K.participants) || 'null'); } catch (e) { parts = null; }
    composer.participants = normalizeParticipants(parts);
  }

  function savePreferences() {
    ssSet(K.mode, composer.mode);
    ssSet(K.turns, String(composer.turns));
    ssSet(K.target, composer.target);
    ssSet(K.participants, JSON.stringify(composer.participants));
  }

  function renderComposer() {
    Array.prototype.forEach.call(modeToggle.querySelectorAll('.seg-btn'), function (btn) {
      var on = btn.dataset.mode === composer.mode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(targetToggle.querySelectorAll('.seg-btn'), function (btn) {
      var on = btn.dataset.target === composer.target;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(participantsChips.querySelectorAll('.chip'), function (btn) {
      var on = composer.participants.indexOf(btn.dataset.participant) >= 0;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(turnsPills.querySelectorAll('.pill'), function (btn) {
      btn.classList.toggle('active', Number(btn.dataset.turns) === composer.turns);
    });

    var isMeeting = composer.mode === 'meeting';
    turnsPills.classList.toggle('hidden', !isMeeting);
    targetRow.classList.toggle('hidden', isMeeting);
    participantsRow.classList.toggle('hidden', !isMeeting);

    var hint, placeholder, label;
    if (isMeeting) {
      hint = '자동 회의는 ' + participantsText(composer.participants) + ' 순서로 ' + composer.turns + '턴 동안 답해요. 마지막 턴이 끝나면 회의가 끝나요.';
      placeholder = '자동 회의 주제를 적어 주세요 — ' + participantsText(composer.participants) + '이 ' + composer.turns + '턴 회의해요';
      label = '회의 시작 (' + composer.turns + '턴)';
    } else if (composer.target === 'claude') {
      hint = 'Claude Code(PC)에게 한 번에 물어봐요. PC가 켜져 있으면 바로, 꺼져 있으면 대기하다 켤 때 이어서 답해요.';
      placeholder = 'Claude Code(PC)에게 맡길 일을 적어 주세요';
      label = '보내기';
    } else if (composer.target === 'codex') {
      hint = 'Codex(GPT, PC)에게 한 번에 물어봐요. PC가 켜져 있으면 바로, 꺼져 있으면 대기하다 켤 때 이어서 답해요.';
      placeholder = 'Codex(GPT, PC)에게 맡길 일을 적어 주세요';
      label = '보내기';
    } else if (composer.target === 'pickle') {
      hint = '피클 AI(실행·정리)에게 한 번에 물어봐요. 피클은 5분 주기로 확인해 답해요.';
      placeholder = '피클 AI에게 맡길 일을 적어 주세요';
      label = '보내기';
    } else {
      hint = '메타 뮤즈(기획·아이디어)에게 한 번에 물어봐요. 뮤즈가 60초 안에 확인해 답해요.';
      placeholder = '메타 뮤즈에게 물어볼 내용을 적어 주세요';
      label = '보내기';
    }
    hintEl.textContent = hint;
    messageEl.placeholder = placeholder;
    sendBtn.textContent = label;
  }

  modeToggle.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.seg-btn');
    if (!btn) return;
    composer.mode = btn.dataset.mode === 'meeting' ? 'meeting' : 'single';
    savePreferences();
    renderComposer();
  });

  turnsPills.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.pill');
    if (!btn) return;
    var turns = Number(btn.dataset.turns);
    if (ALLOWED_TURNS.indexOf(turns) < 0) return;
    composer.turns = turns;
    savePreferences();
    renderComposer();
  });

  targetToggle.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.seg-btn');
    if (!btn) return;
    composer.target = TARGETS[btn.dataset.target] ? btn.dataset.target : 'muse';
    savePreferences();
    renderComposer();
  });

  participantsChips.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.chip');
    if (!btn) return;
    var role = btn.dataset.participant;
    if (PARTICIPANT_ORDER.indexOf(role) < 0) return;
    var on = composer.participants.indexOf(role) >= 0;
    if (on) {
      // 최소 2명은 유지한다(회의는 2인 이상).
      if (composer.participants.length <= 2) return;
      composer.participants = composer.participants.filter(function (p) { return p !== role; });
    } else {
      composer.participants = normalizeParticipants(composer.participants.concat([role]));
    }
    savePreferences();
    renderComposer();
  });

  // ---------- 말풍선 ----------
  function renderBubble(opts) {
    var sp = SPEAKERS[opts.speaker] || SPEAKERS.me;
    var row = h('div', { class: 'msg-row ' + sp.side + ' ' + sp.cls });
    if (sp.avatar) {
      row.append(h('div', { class: 'avatar ' + sp.cls, 'aria-hidden': 'true', text: sp.avatar }));
    }
    var meta = h('div', { class: 'msg-meta' }, h('span', { class: 'msg-name', text: sp.name }));
    if (opts.badge) meta.append(h('span', { class: 'turn-badge', text: opts.badge }));
    var timeText = formatTime(opts.time);
    if (timeText) meta.append(h('span', { class: 'msg-time', text: timeText }));
    var bubble = h('div', { class: 'bubble', text: opts.text || '' });
    row.append(h('div', { class: 'bubble-wrap' }, meta, bubble));
    return row;
  }

  function renderRelayBadge(item) {
    var wrap = h('div', { class: 'relay-wrap' });
    wrap.append(h('div', {
      class: 'relay-badge',
      text: '🤝 회의 ' + item.turn_index + '/' + item.max_turns + ' · ' + relayTargetName(item.source) + '에게 전달 중'
    }));
    if (item.status !== 'done') {
      wrap.append(h('div', { class: 'status-line', text: '다음 답변을 기다려요' }));
    }
    return wrap;
  }

  // ---------- 탭 1: 비서실 지시 ----------
  function loadSent() {
    try {
      var arr = JSON.parse(ssGet(K.sent) || '[]');
      sentRecords = Array.isArray(arr) ? arr : [];
    } catch (e) {
      sentRecords = [];
    }
  }
  function saveSent() {
    ssSet(K.sent, JSON.stringify(sentRecords.slice(0, 50)));
  }

  function renderInstructList() {
    instructListEl.replaceChildren();
    visibleReplyItems = [];
    if (!sentRecords.length) {
      instructEmptyEl.classList.remove('hidden');
      return;
    }
    instructEmptyEl.classList.add('hidden');

    sentRecords.forEach(function (rec) {
      var isMeeting = Number(rec.max_turns) > 1;
      var card = h('article', { class: 'instruct-card' });

      var badgeText = isMeeting
        ? '🤝 자동 회의 ' + rec.max_turns + '턴'
        : '💬 1회 질문 · ' + targetLabel(rec.target);
      var head = h('div', { class: 'card-head' },
        h('span', { class: 'card-badge' + (isMeeting ? ' meeting' : ''), text: badgeText }),
        h('span', { class: 'card-time', text: formatTime(rec.created_at) })
      );
      card.append(head);

      var body = h('div', { class: 'card-bubbles' });
      var questionText = isMeeting
        ? (rec.topic || meetingTopicOnly(rec.message))
        : rec.message;
      body.append(renderBubble({
        speaker: 'me',
        text: questionText,
        badge: isMeeting ? '1/' + rec.max_turns : null,
        time: rec.created_at
      }));

      var doneReplies = [];
      if (isMeeting) {
        doneReplies = lastReplies
          .filter(function (r) { return r.meeting_id && r.meeting_id === rec.meeting_id; })
          .slice()
          .sort(function (a, b) { return Number(a.turn_index) - Number(b.turn_index); });
      } else {
        var found = lastReplies.find(function (r) { return r.id === rec.id; });
        if (found) doneReplies = [found];
      }

      doneReplies.forEach(function (r) {
        visibleReplyItems.push(r);
        body.append(renderBubble({
          speaker: replySpeaker(r),
          text: r.reply,
          badge: isMeeting ? r.turn_index + '/' + r.max_turns : null,
          time: r.replied_at
        }));
      });

      var expected = isMeeting ? Number(rec.max_turns) : 1;
      if (doneReplies.length < expected) {
        var nextWho;
        if (isMeeting) {
          var recParticipants = normalizeParticipants(rec.participants);
          var nextIndex = doneReplies.length === 0 ? 1 : Number(doneReplies[doneReplies.length - 1].turn_index) + 1;
          var nextRole = recParticipants[(nextIndex - 1) % recParticipants.length];
          nextWho = PARTICIPANT_LABEL[nextRole] || '메타 뮤즈';
        } else {
          nextWho = targetLabel(rec.target);
        }
        body.append(h('div', { class: 'status-line', text: '다음 답변을 기다려요 · ' + nextWho }));
      }

      card.append(body);
      instructListEl.append(card);
    });

    requestAcks();
  }

  // 화면에 띄운 답변은 즉시 /api/muse-chat/ack 로 확인 처리한다.
  async function requestAcks() {
    if (!visibleReplyItems.length) return;
    var ids = visibleReplyItems
      .filter(function (r) { return r.acked !== true && !ackRequested.has(r.id); })
      .map(function (r) { return r.id; });
    if (!ids.length) return;
    ids.forEach(function (id) { ackRequested.add(id); });
    try {
      await api('/api/muse-chat/ack', { method: 'POST', body: { ids: ids } });
      visibleReplyItems.forEach(function (r) { r.acked = true; });
    } catch (e) {
      ids.forEach(function (id) { ackRequested.delete(id); });
    }
  }

  async function pollInstruct() {
    if (!getToken()) return;
    try {
      var data = await api('/api/muse-chat/replies?limit=200');
      lastReplies = Array.isArray(data.items) ? data.items : [];
      renderInstructList();
    } catch (e) {
      // 401 은 api() 안에서 로그아웃 화면으로 복귀 처리됨
    }
  }

  composerForm.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var text = messageEl.value.trim();
    if (!text) {
      sendErrorEl.textContent = '보낼 내용을 적어 주세요.';
      sendErrorEl.classList.remove('hidden');
      messageEl.focus();
      return;
    }
    sendErrorEl.classList.add('hidden');
    sendErrorEl.textContent = '';

    var isMeeting = composer.mode === 'meeting';
    var payload = isMeeting
      ? { message: text, source: 'web', meeting_turns: composer.turns, participants: normalizeParticipants(composer.participants) }
      : { message: text, source: TARGETS[composer.target].source, meeting_turns: 1 };

    sendBtn.disabled = true;
    try {
      var data = await api('/api/muse-chat/send', { method: 'POST', body: payload });
      var item = data.item;
      sentRecords.unshift({
        id: item.id,
        message: text,
        source: item.source,
        meeting_id: item.meeting_id,
        topic: item.topic,
        turn_index: item.turn_index,
        max_turns: item.max_turns,
        participants: isMeeting ? normalizeParticipants(composer.participants) : null,
        created_at: item.created_at,
        target: isMeeting ? 'meeting' : composer.target
      });
      if (sentRecords.length > 50) sentRecords.length = 50;
      saveSent();
      messageEl.value = '';
      renderInstructList();
      pollInstruct();
    } catch (err) {
      if (!(err instanceof UnauthorizedError)) {
        sendErrorEl.textContent = '보내지 못했어요: ' + (err && err.message ? err.message : '알 수 없는 오류');
        sendErrorEl.classList.remove('hidden');
      }
    } finally {
      sendBtn.disabled = false;
    }
  });

  // ---------- 탭 2: 에이전트 채팅방 ----------
  function hiddenIdSet() {
    try {
      var arr = JSON.parse(ssGet(K.hidden) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
      return new Set();
    }
  }

  function renderFeed() {
    var docHeight = document.documentElement.scrollHeight;
    var nearBottom = window.innerHeight + window.scrollY >= docHeight - 180;
    roomFeedEl.replaceChildren();

    var hidden = hiddenIdSet();
    var visible = feedItems.filter(function (i) { return !hidden.has(i.id); });
    var hiddenShown = feedItems.length - visible.length;

    roomEmptyEl.classList.toggle('hidden', visible.length > 0);
    undoBtn.classList.toggle('hidden', hiddenShown === 0);
    roomTidyBar.classList.toggle('hidden', hiddenShown === 0);
    roomTidyBar.textContent = hiddenShown
      ? '🧹 ' + hiddenShown + '개 메시지를 정리했어요 (화면에서만 숨김) · ↩ 눌러 되돌리기'
      : '';
    tidyBtn.disabled = visible.length === 0;

    visible.forEach(function (item) {
      var isMeeting = !!item.meeting_id && Number(item.max_turns) > 1;
      var isRelay = isMeeting && Number(item.turn_index) >= 2;

      if (isRelay) {
        // 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지로 접는다.
        roomFeedEl.append(renderRelayBadge(item));
      } else {
        var text = isMeeting ? meetingTopicOnly(item.message) : item.message;
        roomFeedEl.append(renderBubble({
          speaker: 'me',
          text: text,
          badge: isMeeting ? item.turn_index + '/' + item.max_turns : null,
          time: item.created_at
        }));
        if (item.status !== 'done') {
          roomFeedEl.append(h('div', { class: 'status-line', text: '다음 답변을 기다려요' }));
        }
      }

      if (item.status === 'done' && item.reply) {
        roomFeedEl.append(renderBubble({
          speaker: replySpeaker(item),
          text: item.reply,
          badge: isMeeting ? item.turn_index + '/' + item.max_turns : null,
          time: item.replied_at
        }));
      }
    });

    if (nearBottom || !feedRenderedOnce) {
      window.scrollTo(0, document.documentElement.scrollHeight);
    }
    feedRenderedOnce = true;
  }

  async function pollFeed() {
    if (!getToken()) return;
    try {
      var data = await api('/api/agent-chat/feed?limit=200');
      feedItems = Array.isArray(data.items) ? data.items : [];
      renderFeed();
    } catch (e) {
      // 401 은 api() 안에서 처리
    }
  }

  // 정리·되돌리기: 화면 로컬 상태(sessionStorage)에서만 다룬다. 서버 호출 없음.
  tidyBtn.addEventListener('click', function () {
    if (!feedItems.length) return;
    var ids = hiddenIdSet();
    feedItems.forEach(function (i) { ids.add(i.id); });
    ssSet(K.hidden, JSON.stringify(Array.from(ids)));
    renderFeed();
  });

  function undoHidden() {
    ssRemove(K.hidden);
    renderFeed();
  }
  undoBtn.addEventListener('click', undoHidden);
  roomTidyBar.addEventListener('click', undoHidden);

  // ---------- 이벤트 바인딩 ----------
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
  });
  logoutBtn.addEventListener('click', function () { logout('로그아웃했어요.'); });

  // ---------- 부팅 ----------
  async function boot() {
    loadSent();
    initGoogle();
    if (getToken()) {
      try {
        await api('/api/muse-chat/replies?limit=1');
        await enterApp();
        return;
      } catch (e) {
        if (e instanceof UnauthorizedError) return; // 이미 로그인 화면으로 복귀됨
        setLoginNote(e && e.message ? e.message : '');
      }
    }
    showLogin();
  }

  boot();
})();
