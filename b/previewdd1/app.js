/* 당근 카페 1클릭 채우기 — 사이드 패널 / 팝업 UI
 * - 1호 블루(경남생활 혜택방) / 2호 그린(4070 건강한 인생 수다방) 보드 불러오기
 * - 시간대 탭 · 게시 완료 체크 · 남은 글만 보기 · 10분 간격 가드 타이머
 * - 카드의 [1클릭 채우기]: 현재 열린 당근 카페 글쓰기 탭에 게시판·제목·표지 사진·본문·공개 설정을 채워 넣기만 함
 *   (마지막 '글쓰기' 제출 버튼은 절대 자동으로 클릭하지 않는다)
 */
(function () {
  'use strict';

  var CAFES = {
    c1: {
      id: 'c1', label: '1호 블루', cafeName: '경남생활 혜택방', slug: 'gyeongnamsaengh',
      defaultUrl: 'https://min12056132-crypto.github.io/b/fe6e47f558b2/'
    },
    c2: {
      id: 'c2', label: '2호 그린', cafeName: '4070 건강한 인생 수다방', slug: '4070-geongangha',
      defaultUrl: 'https://min12056132-crypto.github.io/b/49b9c4ef1696/'
    }
  };

  var TAB_LABEL = { t1: '1차 오전', t2: '2차 점심', t3: '3차 오후', t4: '4차 저녁', t5: '5차', t6: '6차' };
  var KIND_LABEL = { info: '정보', hook: '후킹 썰', quote: '감동 글귀', romance: '로맨스', trip: '여행·맛집', share: '참여' };
  var STORE_KEY = 'dd_oneclick_v1';
  var GAP_MS = 10 * 60 * 1000;

  var state = {
    cafe: 'c1',
    urls: { c1: CAFES.c1.defaultUrl, c2: CAFES.c2.defaultUrl },
    done: {},
    lastAt: {},
    tab: {},
    hideDone: false,
    boards: {}
  };
  var board = null;
  var ui = {};
  var toastTimer = null;

  /* ───────────────────────── 기본 도우미 ───────────────────────── */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function $(id) { return document.getElementById(id); }

  function toast(msg, bad) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast' + (bad ? ' bad' : ''); }, 3400);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtClock(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtGap(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return s + '초';
    var m = Math.floor(s / 60);
    var sec = s % 60;
    if (m < 60) return m + '분' + (sec ? ' ' + sec + '초' : '');
    return Math.floor(m / 60) + '시간 ' + (m % 60) + '분';
  }

  /* ───────────────────────── 저장소 ───────────────────────── */
  function loadState() {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get(STORE_KEY, function (res) {
          var s = res && res[STORE_KEY];
          if (s) {
            if (s.cafe === 'c1' || s.cafe === 'c2') state.cafe = s.cafe;
            if (s.urls) {
              if (s.urls.c1) state.urls.c1 = s.urls.c1;
              if (s.urls.c2) state.urls.c2 = s.urls.c2;
            }
            if (s.done && typeof s.done === 'object') state.done = s.done;
            if (s.lastAt && typeof s.lastAt === 'object') state.lastAt = s.lastAt;
            if (s.tab && typeof s.tab === 'object') state.tab = s.tab;
            state.hideDone = !!s.hideDone;
            if (s.boards && typeof s.boards === 'object') state.boards = s.boards;
          }
          resolve();
        });
      } catch (e) { resolve(); }
    });
  }
  function saveState() {
    try {
      var o = {};
      o[STORE_KEY] = state;
      chrome.storage.local.set(o);
    } catch (e) {}
  }

  function doneKey(cafeId, key) { return cafeId + ':' + key; }
  function isDone(cafeId, key) { return !!state.done[doneKey(cafeId, key)]; }

  /* ───────────────────────── 보드 URL · 파싱 ───────────────────────── */
  function normalizeUrl(raw) {
    var u = String(raw == null ? '' : raw).trim();
    if (!u) return '';
    if (/^[0-9a-f]{12}$/i.test(u)) u = 'https://min12056132-crypto.github.io/b/' + u + '/';
    else if (/^b\/[0-9a-f]{12}\/?$/i.test(u)) u = 'https://min12056132-crypto.github.io/' + u;
    else if (!/^https?:\/\//i.test(u)) return '';
    try {
      var x = new URL(u);
      if (!/\.html?$/i.test(x.pathname) && !/\/$/.test(x.pathname)) x.pathname = x.pathname + '/';
      return x.origin + x.pathname;
    } catch (e) { return ''; }
  }

  function parseBoardHtml(html) {
    if (!html) return null;
    var m = html.match(/^const DATA = (\{.*\});\s*$/m);
    if (m) {
      try { return JSON.parse(m[1]); } catch (e) {}
    }
    var idx = html.indexOf('const DATA = ');
    if (idx < 0) return null;
    var start = html.indexOf('{', idx);
    if (start < 0) return null;
    var depth = 0, inStr = false, esc = false, end = -1;
    for (var i = start; i < html.length; i++) {
      var ch = html.charAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) return null;
    try { return JSON.parse(html.slice(start, end + 1)); } catch (e2) { return null; }
  }

  function resolveImg(base, src) {
    if (!src) return '';
    try { return new URL(src, base).href; } catch (e) { return ''; }
  }

  function buildBoard(cafeId, url, data) {
    var tabs = [];
    Object.keys(data).forEach(function (tid) {
      var arr = data[tid];
      if (!Array.isArray(arr) || !arr.length) return;
      tabs.push({
        id: tid,
        label: TAB_LABEL[tid] || tid,
        count: arr.length,
        from: arr[0].time || '',
        to: arr[arr.length - 1].time || ''
      });
    });
    tabs.sort(function (a, b) { return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0); });
    var items = [];
    tabs.forEach(function (t) {
      data[t.id].forEach(function (it) {
        var x = Object.assign({}, it, { tabId: t.id, tabLabel: t.label });
        x.imgUrl = resolveImg(url, it.images && it.images[0] && it.images[0].src);
        items.push(x);
      });
    });
    return { cafe: cafeId, url: url, fetchedAt: 0, tabs: tabs, items: items };
  }

  /* ───────────────────────── 크롬 API 도우미 ───────────────────────── */
  function queryActiveTab() {
    return new Promise(function (resolve) {
      try {
        chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
          if (chrome.runtime.lastError) { resolve([]); return; }
          resolve(tabs || []);
        });
      } catch (e) { resolve([]); }
    });
  }

  function sendTabMessage(tabId, msg) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.tabs.sendMessage(tabId, msg, function (resp) {
          if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
          else resolve(resp);
        });
      } catch (e) { reject(e); }
    });
  }

  async function sendFill(tabId, payload) {
    try {
      return await sendTabMessage(tabId, { type: 'DD_FILL', payload: payload });
    } catch (e) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['content.js'] });
        return await sendTabMessage(tabId, { type: 'DD_FILL', payload: payload });
      } catch (e2) {
        return {
          ok: false, error: 'no_content',
          message: '당근 카페 페이지와 연결하지 못했어요 — 글쓰기 화면을 새로고침(F5)한 뒤 다시 시도해 주세요'
        };
      }
    }
  }

  async function fetchImagePayload(url, name) {
    var res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var buf = await res.arrayBuffer();
    var bytes = new Uint8Array(buf);
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    var b64 = btoa(bin);
    var mime = res.headers.get('content-type') || 'image/jpeg';
    if (mime.indexOf('image/') !== 0) mime = 'image/jpeg';
    var safeName = /\.(jpe?g|png|webp|gif)$/i.test(name || '') ? name : 'cover.jpg';
    return { name: safeName, mime: mime, dataUrl: 'data:' + mime + ';base64,' + b64 };
  }

  /* ───────────────────────── 현재 탭 확인 ───────────────────────── */
  function checkTarget(tab, cafeId) {
    var c = CAFES[cafeId];
    var newUrl = 'https://cafe.daangn.com/' + c.slug + '/posts/new';
    var openAct = { type: 'open', url: newUrl };
    var openLabel = c.label + ' 글쓰기 화면 열기';
    if (!tab) return { ok: false, reason: '활성 탭을 찾지 못했어요 — ' + openLabel, action: openAct, actionLabel: openLabel };
    var url = tab.url || tab.pendingUrl || '';
    if (!url) return { ok: false, reason: '지금 탭은 당근 카페가 아니에요 — ' + openLabel, action: openAct, actionLabel: openLabel };
    var m = /^https?:\/\/cafe\.daangn\.com\/([^\/?#]+)(\/[^?#]*)?/i.exec(url);
    if (!m) return { ok: false, reason: '지금 탭은 당근 카페가 아니에요 — ' + openLabel, action: openAct, actionLabel: openLabel };
    var slug = '';
    try { slug = decodeURIComponent(m[1] || '').toLowerCase(); } catch (e) { slug = String(m[1] || '').toLowerCase(); }
    var path = m[2] || '';
    var isNew = /^\/posts\/new\/?$/.test(path);
    var mine = c.slug.toLowerCase();
    if (slug === mine && isNew) return { ok: true, tabId: tab.id };
    if (slug === mine) {
      return {
        ok: false,
        reason: '지금은 글쓰기 화면이 아니에요 — ' + c.label + ' 글쓰기 화면으로 이동해 주세요',
        action: { type: 'goto', tabId: tab.id, url: newUrl },
        actionLabel: '글쓰기 화면으로 이동'
      };
    }
    var other = (cafeId === 'c1') ? CAFES.c2 : CAFES.c1;
    if (slug === other.slug.toLowerCase()) {
      return { ok: false, reason: '지금 탭은 ' + other.label + ' 카페 화면이에요 — ' + openLabel, action: openAct, actionLabel: openLabel };
    }
    return { ok: false, reason: '지금 탭은 다른 카페 화면이에요 — ' + openLabel, action: openAct, actionLabel: openLabel };
  }

  function runGuardAction(target) {
    var a = target && target.action;
    if (!a) return;
    try {
      if (a.type === 'goto' && a.tabId != null) chrome.tabs.update(a.tabId, { url: a.url });
      else chrome.tabs.create({ url: a.url, active: true });
    } catch (e) {}
    toast('글쓰기 화면을 여는 중…');
    setTimeout(updateGuard, 1500);
    setTimeout(updateGuard, 3500);
  }

  function renderGate(target) {
    var c = CAFES[state.cafe];
    ui.guardActions.innerHTML = '';
    ui.guard.className = 'guard';
    if (target && target.ok) {
      ui.guard.classList.add('ok');
      ui.guardText.textContent = '✓ 지금 ' + c.label + ' 글쓰기 화면이 열려 있어요 — 카드의 [1클릭 채우기]를 누르세요';
    } else {
      ui.guard.classList.add('warn');
      ui.guardText.textContent = (target && target.reason) || '글쓰기 화면을 찾지 못했어요';
      if (target && target.action) {
        var b = el('button', 'btn key small', target.actionLabel || '글쓰기 화면 열기');
        b.type = 'button';
        b.addEventListener('click', function () { runGuardAction(target); });
        ui.guardActions.appendChild(b);
      }
    }
    renderGuardTimer();
  }

  async function updateGuard() {
    var tabs = await queryActiveTab();
    var tab = tabs[0] || null;
    var target = checkTarget(tab, state.cafe);
    renderGate(target);
    return target;
  }

  function renderGuardTimer() {
    var g = ui.gapText;
    if (!g) return;
    var last = state.lastAt[state.cafe] || 0;
    if (!last) {
      g.textContent = '⏱ 간격 타이머: 아직 기록이 없어요 — 첫 글은 바로 시작하시면 됩니다 (10분 이상 간격 권장)';
      g.style.color = '';
      g.style.fontWeight = '';
      return;
    }
    var elapsed = Date.now() - last;
    if (elapsed < GAP_MS) {
      g.textContent = '⏱ ' + fmtClock(last) + ' 에 기록 · ' + fmtGap(elapsed) + ' 지남 · ⚠ 10분 이상 간격 권장 (' + fmtGap(GAP_MS - elapsed) + ' 남음)';
      g.style.color = '#B45309';
      g.style.fontWeight = '700';
    } else {
      g.textContent = '⏱ ' + fmtClock(last) + ' 에 기록 · ' + fmtGap(elapsed) + ' 지남 · ✓ 간격 OK (10분 이상)';
      g.style.color = '';
      g.style.fontWeight = '';
    }
  }

  /* ───────────────────────── 화면 만들기 ───────────────────────── */
  function buildSkeletons() {
    var app = $('app');
    app.innerHTML = '';

    var top = el('div', 'top');
    var brand = el('div', 'brand');
    var logo = el('img');
    logo.src = 'icons/icon48.png';
    logo.alt = '';
    brand.appendChild(logo);
    var bwrap = el('div');
    bwrap.appendChild(el('div', 'bt', '당근 카페 1클릭 채우기'));
    bwrap.appendChild(el('div', 'bs', "채우기까지만 자동 · 마지막 '글쓰기' 버튼은 직접!"));
    brand.appendChild(bwrap);
    top.appendChild(brand);

    var csw = el('div', 'cafeSwitch');
    ['c1', 'c2'].forEach(function (id) {
      var c = CAFES[id];
      var b = el('button', 'cafeBtn ' + id);
      b.type = 'button';
      b.id = 'cafe-' + id;
      b.appendChild(el('b', null, c.label));
      b.appendChild(el('span', null, c.cafeName));
      b.addEventListener('click', function () {
        if (state.cafe === id) return;
        showCafe(id);
      });
      csw.appendChild(b);
      ui['cafeBtn_' + id] = b;
    });
    top.appendChild(csw);

    var urlRow = el('div', 'urlRow');
    var inp = el('input');
    inp.id = 'boardUrl';
    inp.type = 'text';
    inp.spellcheck = false;
    inp.autocomplete = 'off';
    inp.placeholder = '보드 주소 https://min12056132-crypto.github.io/b/…';
    ui.boardUrl = inp;
    urlRow.appendChild(inp);
    var lb = el('button', 'btn key', '불러오기');
    lb.type = 'button';
    lb.id = 'loadBtn';
    urlRow.appendChild(lb);
    var rb = el('button', 'btn', '↺');
    rb.type = 'button';
    rb.id = 'resetBtn';
    rb.title = '오늘 기본 보드로 되돌리기';
    urlRow.appendChild(rb);
    top.appendChild(urlRow);

    var li = el('div', 'loadInfo');
    li.id = 'loadInfo';
    ui.loadInfo = li;
    top.appendChild(li);
    app.appendChild(top);

    var guard = el('div', 'guard');
    guard.id = 'guard';
    var g1 = el('div', 'g1');
    var gt = el('span', null, '현재 탭 확인 중…');
    gt.id = 'guardText';
    g1.appendChild(gt);
    guard.appendChild(g1);
    var ga = el('div', 'g-actions');
    ga.id = 'guardActions';
    guard.appendChild(ga);
    var g2 = el('div', 'g2');
    g2.id = 'gapText';
    guard.appendChild(g2);
    app.appendChild(guard);
    ui.guard = guard;
    ui.guardText = gt;
    ui.guardActions = ga;
    ui.gapText = g2;

    var tabs = el('div', 'tabs');
    tabs.id = 'tabs';
    app.appendChild(tabs);
    ui.tabs = tabs;

    var tb = el('div', 'toolbar');
    var hd = el('label', 'toggle');
    var hdc = document.createElement('input');
    hdc.type = 'checkbox';
    hdc.id = 'hideDone';
    hd.appendChild(hdc);
    hd.appendChild(document.createTextNode(' 남은 글만 보기'));
    tb.appendChild(hd);
    ui.hideDone = hdc;
    tb.appendChild(el('span', 'sp'));
    var pr = el('span', 'progress');
    pr.id = 'progress';
    tb.appendChild(pr);
    ui.progress = pr;
    var rf = el('button', 'btn small', '새로고침');
    rf.type = 'button';
    rf.id = 'refreshBtn';
    tb.appendChild(rf);
    app.appendChild(tb);

    var list = el('div', 'list');
    list.id = 'list';
    app.appendChild(list);
    ui.list = list;

    var foot = el('div', 'foot');
    foot.innerHTML = '🔒 이 확장은 게시판·제목·사진·본문을 <b>채워 넣기만</b> 합니다. \'글쓰기\' 제출 버튼은 절대 자동으로 누르지 않아요.<br>채우기 후 화면을 확인하고 직접 눌러 주세요. · 보드 주소는 1호·2호 각각 기억되며, 새 날짜 보드가 나오면 위 칸에 붙여넣고 [불러오기]를 누르면 됩니다.';
    app.appendChild(foot);
  }

  function bindEvents() {
    $('loadBtn').addEventListener('click', function () {
      loadBoard(state.cafe, ui.boardUrl.value, {});
    });
    ui.boardUrl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') loadBoard(state.cafe, ui.boardUrl.value, {});
    });
    $('resetBtn').addEventListener('click', function () {
      var c = CAFES[state.cafe];
      ui.boardUrl.value = c.defaultUrl;
      loadBoard(state.cafe, c.defaultUrl, {});
    });
    $('refreshBtn').addEventListener('click', function () {
      loadBoard(state.cafe, state.urls[state.cafe], {});
      updateGuard();
    });
    ui.hideDone.addEventListener('change', function () {
      state.hideDone = ui.hideDone.checked;
      saveState();
      renderList();
    });
    try {
      chrome.tabs.onActivated.addListener(function () { updateGuard(); });
      chrome.tabs.onUpdated.addListener(function (tabId, info) {
        if (info && info.status === 'complete') updateGuard();
      });
    } catch (e) {}
    window.addEventListener('focus', function () { updateGuard(); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) updateGuard();
    });
  }

  function renderChrome() {
    document.body.setAttribute('data-cafe', state.cafe);
    ['c1', 'c2'].forEach(function (id) {
      var b = ui['cafeBtn_' + id];
      if (b) {
        if (state.cafe === id) b.classList.add('active');
        else b.classList.remove('active');
      }
    });
    ui.boardUrl.value = state.urls[state.cafe] || '';
    ui.hideDone.checked = !!state.hideDone;
  }

  function setLoadInfo(text, bad) {
    ui.loadInfo.textContent = text;
    ui.loadInfo.className = 'loadInfo' + (bad ? ' bad' : '');
  }

  function summaryInfo(cafeId, fromCache) {
    var c = CAFES[cafeId];
    if (!board) return c.label + ' ' + c.cafeName;
    var parts = board.tabs.map(function (t) { return t.label + ' ' + t.count; });
    var s = c.label + ' ' + c.cafeName + ' · ' + board.items.length + '편 (' + parts.join(' · ') + ') · ' + fmtClock(board.fetchedAt || Date.now()) + (fromCache ? ' 저장본' : ' 불러옴');
    return s;
  }

  function curTabId() {
    var t = state.tab[state.cafe] || 'all';
    if (t !== 'all' && board) {
      var has = false;
      for (var i = 0; i < board.tabs.length; i++) if (board.tabs[i].id === t) has = true;
      if (!has) t = 'all';
    }
    return t;
  }

  function renderTabs() {
    var box = ui.tabs;
    box.innerHTML = '';
    if (!board) return;
    var cur = curTabId();
    var allBtn = el('button', 'tab' + (cur === 'all' ? ' active' : ''), '전체');
    allBtn.type = 'button';
    allBtn.appendChild(el('em', null, String(board.items.length) + '편'));
    allBtn.addEventListener('click', function () {
      state.tab[state.cafe] = 'all';
      saveState();
      renderBoard();
    });
    box.appendChild(allBtn);
    board.tabs.forEach(function (t) {
      var b = el('button', 'tab' + (cur === t.id ? ' active' : ''), t.label);
      b.type = 'button';
      b.appendChild(el('em', null, String(t.count) + '편'));
      if (t.from && t.to) b.title = t.from + ' ~ ' + t.to;
      b.addEventListener('click', function () {
        state.tab[state.cafe] = t.id;
        saveState();
        renderBoard();
      });
      box.appendChild(b);
    });
  }

  function renderProgress() {
    if (!board) { ui.progress.textContent = ''; return; }
    var total = board.items.length, d = 0;
    board.items.forEach(function (it) { if (isDone(state.cafe, it.key)) d++; });
    ui.progress.textContent = '게시 ' + d + '/' + total + ' · 남은 ' + (total - d);
  }

  function buildCard(it) {
    var cafeId = state.cafe;
    var done = isDone(cafeId, it.key);
    var card = el('article', 'card' + (done ? ' done' : ''));

    var th = el('div', 'thumb');
    if (it.imgUrl) {
      var im = el('img');
      im.src = it.imgUrl;
      im.alt = '';
      im.loading = 'lazy';
      im.referrerPolicy = 'no-referrer';
      th.appendChild(im);
    }
    th.appendChild(el('span', 'time', it.time || it.tabLabel || ''));
    card.appendChild(th);

    var info = el('div', 'info');
    var meta = el('div', 'meta');
    meta.appendChild(el('span', 'num', '#' + (it.num || '')));
    if (it.kind && KIND_LABEL[it.kind]) meta.appendChild(el('span', 'kind', KIND_LABEL[it.kind]));
    if (it.board) meta.appendChild(el('span', 'brd', it.board));
    info.appendChild(meta);

    info.appendChild(el('h3', 'card-title', it.title || ''));

    var acts = el('div', 'acts');
    var fillBtn = el('button', 'fillBtn', '1클릭 채우기');
    fillBtn.type = 'button';
    var cmtBtn = el('button', 'commentBtn', '첫 댓글 복사');
    cmtBtn.type = 'button';
    var chkWrap = el('label', 'doneChk');
    var chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = done;
    chkWrap.appendChild(chk);
    chkWrap.appendChild(document.createTextNode(' 게시 완료'));
    acts.appendChild(fillBtn);
    acts.appendChild(cmtBtn);
    acts.appendChild(chkWrap);
    info.appendChild(acts);

    var more = el('div', 'more');
    var cpTitle = el('button', 'mini', '제목 복사');
    cpTitle.type = 'button';
    var cpBody = el('button', 'mini', '본문 복사');
    cpBody.type = 'button';
    more.appendChild(cpTitle);
    more.appendChild(cpBody);
    info.appendChild(more);

    var result = el('div', 'result');
    result.hidden = true;
    info.appendChild(result);
    card.appendChild(info);

    fillBtn.addEventListener('click', function () {
      handleFill(cafeId, it, card, result, fillBtn);
    });
    cmtBtn.addEventListener('click', function () {
      copyText(it.comment || '', '첫 댓글 복사됨 — 댓글칸에 Ctrl+V');
    });
    chk.addEventListener('change', function () {
      toggleDone(cafeId, it, chk.checked, card);
    });
    cpTitle.addEventListener('click', function () {
      copyText(it.title || '', '제목 복사됨');
    });
    cpBody.addEventListener('click', function () {
      copyText(it.body || '', '본문 복사됨');
    });
    return card;
  }

  function renderList() {
    var box = ui.list;
    box.innerHTML = '';
    if (!board) {
      box.appendChild(el('div', 'empty', '보드를 불러오면 글 목록이 여기에 나옵니다.'));
      return;
    }
    var cur = curTabId();
    var items = board.items.filter(function (it) {
      if (cur !== 'all' && it.tabId !== cur) return false;
      if (state.hideDone && isDone(state.cafe, it.key)) return false;
      return true;
    });
    if (!items.length) {
      box.appendChild(el('div', 'empty', state.hideDone ? '이 탭은 남은 글이 없어요 — 모두 올렸습니다!' : '표시할 글이 없어요'));
      return;
    }
    items.forEach(function (it) { box.appendChild(buildCard(it)); });
  }

  function renderBoard() {
    renderTabs();
    renderList();
    renderProgress();
  }

  /* ───────────────────────── 보드 불러오기 ───────────────────────── */
  async function loadBoard(cafeId, rawUrl, opts) {
    opts = opts || {};
    var norm = normalizeUrl(rawUrl);
    if (!norm) {
      setLoadInfo('보드 주소가 올바르지 않아요 — https://… 주소를 붙여넣어 주세요', true);
      return;
    }
    if (state.urls[cafeId] !== norm) {
      state.urls[cafeId] = norm;
      saveState();
    }
    if (cafeId === state.cafe && ui.boardUrl.value !== norm) ui.boardUrl.value = norm;

    var cached = state.boards[cafeId];
    if (cached && cached.url === norm && cached.data && cafeId === state.cafe && (!board || board.url !== norm)) {
      board = buildBoard(cafeId, norm, cached.data);
      board.fetchedAt = cached.fetchedAt || 0;
      renderBoard();
      setLoadInfo(summaryInfo(cafeId, true));
    }
    if (opts.cacheOnly) return;

    setLoadInfo('보드 불러오는 중… (' + norm + ')');
    try {
      var res = await fetch(norm, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var html = await res.text();
      var data = parseBoardHtml(html);
      if (!data) throw new Error('보드 형식이 아니에요');
      state.boards[cafeId] = { url: norm, fetchedAt: Date.now(), data: data };
      saveState();
      if (cafeId === state.cafe) {
        board = buildBoard(cafeId, norm, data);
        board.fetchedAt = state.boards[cafeId].fetchedAt;
        renderBoard();
        setLoadInfo(summaryInfo(cafeId, false));
      }
    } catch (e) {
      if (cached && cached.url === norm && cached.data) {
        if (cafeId === state.cafe && (!board || board.url !== norm)) {
          board = buildBoard(cafeId, norm, cached.data);
          board.fetchedAt = cached.fetchedAt || 0;
          renderBoard();
        }
        setLoadInfo('인터넷에서 새로 받지 못해 저장해 둔 보드를 보여 주는 중 (' + fmtClock(cached.fetchedAt) + ' 불러온 것)', true);
      } else {
        if (cafeId === state.cafe) {
          board = null;
          renderBoard();
        }
        setLoadInfo('보드 불러오기 실패: ' + String((e && e.message) || e) + ' — 인터넷 연결을 확인해 주세요', true);
      }
    }
  }

  async function showCafe(cafeId) {
    state.cafe = cafeId;
    saveState();
    renderChrome();
    var cached = state.boards[cafeId];
    if (cached && cached.url === state.urls[cafeId] && cached.data) {
      board = buildBoard(cafeId, cached.url, cached.data);
      board.fetchedAt = cached.fetchedAt || 0;
      renderBoard();
      setLoadInfo(summaryInfo(cafeId, true));
    } else {
      board = null;
      renderBoard();
    }
    updateGuard();
    loadBoard(cafeId, state.urls[cafeId], {});
  }

  /* ───────────────────────── 카드 동작 ───────────────────────── */
  async function copyText(text, okMsg) {
    var s = String(text == null ? '' : text);
    if (!s) { toast('복사할 내용이 없어요', true); return; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(s);
        toast(okMsg);
        return;
      }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = s;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      toast(ok ? okMsg : '복사 실패 — 직접 선택해 복사해 주세요', !ok);
    } catch (e2) {
      toast('복사 실패 — 직접 선택해 복사해 주세요', true);
    }
  }

  function toggleDone(cafeId, it, checked, cardEl) {
    var k = doneKey(cafeId, it.key);
    if (checked) {
      state.done[k] = true;
      state.lastAt[cafeId] = Date.now();
    } else {
      delete state.done[k];
    }
    saveState();
    if (cardEl) {
      if (checked) cardEl.classList.add('done');
      else cardEl.classList.remove('done');
    }
    renderProgress();
    renderGuardTimer();
    if (state.hideDone) renderList();
    toast(checked ? '게시 완료 체크 — 간격 타이머 기록' : '게시 완료 체크 해제');
  }

  function showResult(resultEl, res) {
    resultEl.hidden = false;
    if (!res) {
      resultEl.className = 'result bad';
      resultEl.textContent = '⚠ 응답이 없어요 — 당근 글쓰기 화면을 새로고침한 뒤 다시 시도해 주세요';
      toast('응답이 없어요', true);
      return;
    }
    if (res.error === 'not_new' || res.error === 'cafe_mismatch' || res.error === 'no_editor' || res.error === 'no_content') {
      resultEl.className = 'result bad';
      resultEl.textContent = '⚠ ' + (res.message || '채우지 못했어요');
      toast(res.message || '채우지 못했어요', true);
      updateGuard();
      return;
    }
    var steps = res.steps || [];
    var lines = [];
    for (var i = 0; i < steps.length; i++) {
      lines.push((steps[i].ok ? '✓ ' : '⚠ ') + steps[i].name + ': ' + steps[i].msg);
    }
    if (res.ok) {
      resultEl.className = 'result ok';
      resultEl.textContent = '✅ 채우기 완료!\n' + lines.join('\n') + '\n→ 화면을 확인한 뒤 【글쓰기】 버튼만 직접 눌러 주세요.';
      toast('채워 넣었어요! 화면 확인 후 "글쓰기" 버튼만 직접 눌러 주세요.');
    } else {
      resultEl.className = 'result bad';
      resultEl.textContent = '⚠ 일부만 채웠어요 (' + (res.failed || []).join(', ') + ' 확인 필요)\n' + lines.join('\n') + '\n→ 안내된 항목은 직접 채운 뒤 【글쓰기】를 눌러 주세요.';
      toast('일부 단계가 실패했어요 — 카드 안내를 확인해 주세요.', true);
    }
    renderGuardTimer();
  }

  async function handleFill(cafeId, item, cardEl, resultEl, btn) {
    btn.disabled = true;
    var oldLabel = btn.textContent;
    btn.textContent = '채우는 중…';
    resultEl.hidden = true;
    resultEl.textContent = '';
    resultEl.className = 'result';
    try {
      var tabs = await queryActiveTab();
      var tab = tabs[0] || null;
      var target = checkTarget(tab, cafeId);
      if (!target.ok) {
        renderGate(target);
        toast(target.reason, true);
        return;
      }
      var payload = {
        cafe: cafeId,
        slug: CAFES[cafeId].slug,
        board: item.board || '',
        title: item.title || '',
        body: item.body || '',
        comment: item.comment || '',
        image: null,
        imageError: '',
        imageUrl: item.imgUrl || ''
      };
      if (item.imgUrl) {
        try {
          var nm = (item.images && item.images[0] && item.images[0].name) || 'cover.jpg';
          payload.image = await fetchImagePayload(item.imgUrl, nm);
        } catch (e) {
          payload.imageError = '사진 내려받기 실패(' + String((e && e.message) || e) + ') — 사진은 직접 넣어 주세요';
        }
      }
      state.lastAt[cafeId] = Date.now();
      saveState();
      renderGuardTimer();
      var res = await sendFill(tab.id, payload);
      showResult(resultEl, res);
    } catch (e2) {
      resultEl.hidden = false;
      resultEl.className = 'result bad';
      resultEl.textContent = '⚠ 채우기 실패: ' + String((e2 && e2.message) || e2);
      toast('채우기 실패 — 안내를 확인해 주세요', true);
    } finally {
      btn.disabled = false;
      btn.textContent = oldLabel;
    }
  }

  /* ───────────────────────── 시작 ───────────────────────── */
  async function init() {
    await loadState();
    buildSkeletons();
    bindEvents();
    renderChrome();
    renderBoard();
    await showCafe(state.cafe);
    updateGuard();
    setInterval(function () { renderGuardTimer(); }, 10000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
