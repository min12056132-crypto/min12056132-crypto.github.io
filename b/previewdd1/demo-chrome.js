(function () {
  var STEPS = function (msg) {
    var p = (msg && msg.payload) || {};
    return { ok: true, steps: [
      { name: '게시판', ok: true, msg: '"' + (p.board || '생활 썰·고민') + '" 선택됨' },
      { name: '제목', ok: true, msg: '제목 입력됨 (' + String((p.title || '').length) + '자)' },
      { name: '표지 사진', ok: true, msg: '사진 첨부됨 — 업로드 완료 여부는 화면에서 한 번 봐 주세요' },
      { name: '본문', ok: true, msg: '본문 입력됨 (17줄, 빈 줄 ㅤ 유지)' },
      { name: '공개 설정', ok: true, msg: '누구나 ✓ · 검색 허용 ✓' }
    ] };
  };
  window.chrome = {
    runtime: { lastError: undefined },
    storage: { local: {
      get: function (key, cb) { setTimeout(function () { cb({}); }, 0); },
      set: function (obj, cb) { if (cb) cb(); }
    } },
    tabs: {
      query: function (q, cb) { setTimeout(function () { cb([{ id: 11, url: 'https://cafe.daangn.com/gyeongnamsaengh/posts/new' }]); }, 0); },
      sendMessage: function (tabId, msg, cb) { setTimeout(function () { cb(STEPS(msg)); }, 500); },
      create: function () {}, update: function () {},
      onActivated: { addListener: function () {} },
      onUpdated: { addListener: function () {} }
    },
    scripting: { executeScript: function () { return Promise.resolve([]); } }
  };
})();
