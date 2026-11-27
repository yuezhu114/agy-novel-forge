/* 小说锻炉侧栏工作台前端 —— 完整移植 dsh-novel-forge 核心视图 + 24 工具交互 + AI 会话桥接 */
(function () {
  'use strict';

  var view = document.getElementById('view');
  var subTitleEl = document.getElementById('subTitle');
  var refreshBtn = document.getElementById('refreshBtn');
  var gearBtn = document.getElementById('gearBtn');
  var backHomeBtn = document.getElementById('backHomeBtn');
  var brandBtn = document.getElementById('brandBtn');
  var themeBtn = document.getElementById('themeBtn');

  var PHASES = [
    { id: 'topic',     label: '立意', order: 0, tab: 'dashboard', entry: '一句话故事（logline）已定' },
    { id: 'setting',   label: '设定', order: 1, tab: 'worldbook', entry: '世界书有条目或已写故事承诺书' },
    { id: 'character', label: '人物', order: 2, tab: 'assets',    entry: '至少一张人物卡' },
    { id: 'outline',   label: '大纲', order: 3, tab: 'assets',    entry: '全书大纲已保存' },
    { id: 'volume',    label: '分卷', order: 4, tab: 'assets',    entry: '大纲含卷/幕/部结构' },
    { id: 'chapter',   label: '细纲', order: 5, tab: 'assets',    entry: '至少一章细纲已批准' },
    { id: 'writing',   label: '正文', order: 6, tab: 'chapters',  entry: '至少一章正文已保存' },
    { id: 'revision',  label: '修订', order: 7, tab: 'ledger',    entry: '至少一章正文，且全书一致性无硬伤' },
    { id: 'done',      label: '完稿', order: 8, tab: 'io',        entry: '所有已批细纲都有正文' }
  ];

  var STAGE_MAP = {
    topic: '立意', setting: '设定', character: '人物', outline: '大纲',
    volume: '分卷', chapter: '细纲', writing: '正文', revision: '修订', done: '完稿',
    planning: '立意', drafting: '正文', revising: '修订'
  };

  var LEGACY_STAGE = {
    planning: 'topic', outline: 'outline', drafting: 'writing', revising: 'revision', done: 'done'
  };

  var GENRE_MAP = {
    fantasy: '奇幻', xuanhuan: '玄幻', xianxia: '仙侠', xiuzhen: '修真', wuxia: '武侠',
    scifi: '科幻', romance: '言情', mystery: '悬疑', suspense: '悬疑', thriller: '惊悚',
    horror: '恐怖', urban: '都市', game: '游戏', history: '历史', military: '军事'
  };

  var PLATFORMS = [
    { id: '',       name: '插件默认 (2000–4000 字)' },
    { id: 'qidian', name: '起点中文网 (2000–4000 字)' },
    { id: 'fanqie', name: '番茄小说 (1500–3000 字)' },
    { id: 'jjwxc',  name: '晋江文学城 (3000–6000 字)' },
    { id: 'qimao',  name: '七猫免费小说 (2000–3500 字)' },
    { id: 'feilu',  name: '飞卢小说网 (1500–5050 字)' }
  ];

  /* ── 全局应用状态 ── */
  var state = {
    curView: 'list',      // 'list' | 'detail' | 'settings'
    prevView: 'list',
    curBook: null,
    curTab: 'dashboard',  // 'dashboard' | 'assets' | 'worldbook' | 'chapters' | 'ledger' | 'io'
    books: [],
    filter: '',
    // 当前书缓存数据
    detail: null,
    phase: null,
    dashboard: null,
    elements: null,
    chapters: [],
    proposals: [],
    extractionProposals: [],
    // 章节编辑器状态
    editorChapterNo: 1,
    editorTitle: '',
    editorText: '',
    editorSummary: '',
    editorBaseline: '',
    editorVersion: 0,
    editorModified: false,
    saveBlockedReason: '',
    reviewIssues: null,
    selectedIssueIds: {},
    impactReport: null,
    // 诊断工具结果缓存
    diagReport: null,
    diagReportTitle: '',
    // TTS 听书状态
    tts: {
      status: 'idle', // 'idle' | 'playing' | 'paused'
      currentNo: null,
      rate: 1.15,
      chunks: [],
      chunkIdx: 0
    }
  };

  /* ── 基础工具函数 ── */
  function toast(msg, kind) {
    var old = document.querySelectorAll('.toast');
    for (var i = 0; i < old.length; i++) old[i].remove();
    var t = document.createElement('div');
    t.className = 'toast' + (kind ? ' toast-' + kind : '');
    t.textContent = String(msg == null ? '' : msg);
    document.body.appendChild(t);
    var ms = kind === 'err' ? 6000 : 3800;
    setTimeout(function () { if (t.parentNode) t.remove(); }, ms);
  }

  function genreLabel(g) {
    var raw = String(g == null ? '' : g).trim();
    if (!raw) return '未分类';
    var k = raw.toLowerCase().replace(/[^a-z]/g, '');
    return GENRE_MAP[k] || raw;
  }

  function phaseIndex(stage) {
    var s = LEGACY_STAGE[stage] || stage;
    for (var i = 0; i < PHASES.length; i++) {
      if (PHASES[i].id === s) return i;
    }
    return 0;
  }

  function token() {
    return new URLSearchParams(location.search).get('token') ||
           (window.sidecar && window.sidecar.token) || '';
  }

  function api(path, data) {
    var h = { 'Content-Type': 'application/json' };
    var t = token();
    if (t) h['X-Sidecar-Token'] = t;
    var f = (window.sidecar && window.sidecar.fetch) || fetch;
    return f(path, { method: 'POST', headers: h, body: JSON.stringify(data || {}) })
      .then(function (r) {
        if (!r.ok && r.status === 401) throw new Error('Sidecar 鉴权失败 (401)');
        return r.json();
      });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function btn(label, cls, fn, title) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      fn(e, b);
    });
    return b;
  }

  function pill(text, tone) {
    return el('span', 'pill ' + (tone || 'm'), String(text == null ? '' : text));
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () {
        toast('已复制到剪贴板', 'ok');
        return true;
      }).catch(function () {
        return fallbackCopy(text);
      });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('已复制到剪贴板', 'ok');
      return true;
    } catch (e) {
      toast('复制失败，请手动选中复制', 'err');
      return false;
    }
  }

  function triggerDownload(fileName, content) {
    var blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'export.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ── AI 会话桥接（直发当前对话 / 开启新对话 / 复制保底） ── */
  function sendToAgent(prompt, taskTitle) {
    var hasAgent = window.sidecar && window.sidecar.agent && typeof window.sidecar.agent.sendMessage === 'function';
    var convId = (window.sidecar && window.sidecar.conversationId) || new URLSearchParams(location.search).get('conversationId') || '';
    if (hasAgent && convId) {
      toast('正在发送指令到当前 AI 会话…');
      window.sidecar.agent.sendMessage(prompt, convId).then(function () {
        toast('✓ 已发送「' + (taskTitle || '指令') + '」到当前会话！', 'ok');
      }).catch(function () {
        showPromptModal(prompt, taskTitle);
      });
    } else {
      showPromptModal(prompt, taskTitle);
    }
  }

  function showPromptModal(prompt, taskTitle) {
    copyText(prompt);
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, '🤖 AI 协同指令 · ' + (taskTitle || '已复制')));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);
    card.appendChild(el('p', 'modal-note', '指令已自动复制到剪贴板！你可以直接粘贴到聊天框，或点击下方按钮发入会话：'));
    var ta = el('textarea');
    ta.rows = 6;
    ta.value = prompt;
    card.appendChild(ta);
    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('📋 重新复制', '', function () { copyText(ta.value); }));
    if (window.sidecar && window.sidecar.agent && typeof window.sidecar.agent.sendMessage === 'function') {
      acts.appendChild(btn('📨 尝试发入当前会话', 'accent', function (_, b) {
        b.disabled = true; b.textContent = '发送中…';
        window.sidecar.agent.sendMessage(ta.value).then(function () {
          box.remove();
          toast('✓ 已发送指令到当前会话', 'ok');
        }).catch(function (e) {
          b.disabled = false; b.textContent = '📨 尝试发入当前会话';
          toast('当前窗口未绑定活动会话，请直接粘贴到右侧/左侧聊天输入框（' + e.message + '）', 'err');
        });
      }));
    }
    if (window.sidecar && window.sidecar.agent && typeof window.sidecar.agent.startConversation === 'function') {
      acts.appendChild(btn('🚀 开启新会话并执行', 'pri', function (_, b) {
        b.disabled = true; b.textContent = '启动中…';
        window.sidecar.agent.startConversation(ta.value).then(function () {
          box.remove();
          toast('✓ 已启动新会话执行该任务', 'ok');
        }).catch(function (e) {
          b.disabled = false; b.textContent = '🚀 开启新会话并执行';
          toast('启动新会话失败：' + e.message + '（请直接粘贴到聊天框）', 'err');
        });
      }));
    }
    card.appendChild(acts);
    box.appendChild(card);
    box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  /* ── TTS 语音听书控制器（Web Speech API） ── */
  function splitTtsChunks(text) {
    var paras = String(text || '').split(/\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
    var out = [];
    for (var i = 0; i < paras.length; i++) {
      var p = paras[i];
      if (p.length <= 160) {
        out.push(p);
      } else {
        var sents = p.split(/(?<=[。！？；!?;.])\s*/);
        var buf = '';
        for (var j = 0; j < sents.length; j++) {
          var s = sents[j];
          if ((buf + s).length > 160 && buf) {
            out.push(buf);
            buf = s;
          } else {
            buf += s;
          }
        }
        if (buf) out.push(buf);
      }
    }
    return out;
  }

  function ttsStop() {
    if (window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    state.tts.status = 'idle';
    state.tts.currentNo = null;
    state.tts.chunks = [];
    state.tts.chunkIdx = 0;
  }

  function ttsPlayFrom(chapterNo) {
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') {
      toast('当前环境不支持 Web Speech API 语音合成', 'err');
      return;
    }
    if (!state.curBook) return;
    ttsStop();
    toast('正在加载第 ' + chapterNo + ' 章语音…');
    api('/api/chapter', { book: state.curBook, n: chapterNo }).then(function (d) {
      if (d.error || !d.text || !d.text.trim()) {
        toast('第 ' + chapterNo + ' 章还没有可朗读的正文', 'err');
        return;
      }
      var fullText = '第 ' + chapterNo + ' 章，' + (d.title || '') + '。\n' + d.text;
      state.tts.chunks = splitTtsChunks(fullText);
      state.tts.chunkIdx = 0;
      state.tts.currentNo = chapterNo;
      state.tts.status = 'playing';
      if (state.curView === 'detail' && state.curTab === 'chapters') renderDetailView();
      ttsSpeakNext();
    }).catch(function (e) {
      toast('加载章节失败：' + e.message, 'err');
    });
  }

  function ttsSpeakNext() {
    if (state.tts.status !== 'playing') return;
    if (state.tts.chunkIdx >= state.tts.chunks.length) {
      // 自动连播下一章
      var curNo = state.tts.currentNo;
      var nextCh = null;
      for (var i = 0; i < state.chapters.length; i++) {
        if (state.chapters[i].n > curNo && state.chapters[i].exists) {
          nextCh = state.chapters[i].n;
          break;
        }
      }
      if (nextCh != null) {
        ttsPlayFrom(nextCh);
      } else {
        ttsStop();
        toast('全书已朗读完毕', 'ok');
        if (state.curView === 'detail' && state.curTab === 'chapters') renderDetailView();
      }
      return;
    }
    var u = new SpeechSynthesisUtterance(state.tts.chunks[state.tts.chunkIdx]);
    u.lang = 'zh-CN';
    u.rate = state.tts.rate || 1.15;
    u.onend = function () {
      if (state.tts.status === 'playing') {
        state.tts.chunkIdx++;
        ttsSpeakNext();
      }
    };
    u.onerror = function () {
      ttsStop();
      if (state.curView === 'detail' && state.curTab === 'chapters') renderDetailView();
    };
    window.speechSynthesis.speak(u);
  }

  function ttsPause() {
    if (window.speechSynthesis && state.tts.status === 'playing') {
      window.speechSynthesis.pause();
      state.tts.status = 'paused';
      if (state.curView === 'detail' && state.curTab === 'chapters') renderDetailView();
    }
  }

  function ttsResume() {
    if (window.speechSynthesis && state.tts.status === 'paused') {
      window.speechSynthesis.resume();
      state.tts.status = 'playing';
      if (state.curView === 'detail' && state.curTab === 'chapters') renderDetailView();
    }
  }

  /* ── 顶部栏状态同步 ── */
  function syncHeader() {
    if (state.curView === 'list') {
      backHomeBtn.style.display = 'none';
      gearBtn.classList.remove('active');
      subTitleEl.textContent = state.books.length ? ('共 ' + state.books.length + ' 本小说工程') : '尚无小说项目';
    } else if (state.curView === 'detail') {
      backHomeBtn.style.display = 'inline-flex';
      gearBtn.classList.remove('active');
      var title = (state.detail && state.detail.title) || state.curBook || '';
      var st = STAGE_MAP[(state.detail && state.detail.stage) || 'topic'] || '立意';
      var chCount = state.chapters ? state.chapters.length : 0;
      subTitleEl.textContent = '《' + title + '》 · ' + st + '阶段 · 已写 ' + chCount + ' 章';
    } else if (state.curView === 'settings') {
      backHomeBtn.style.display = 'inline-flex';
      gearBtn.classList.add('active');
      subTitleEl.textContent = '能力清单与系统架构';
    }
  }

  /* ── 九阶段进度轨组件 StageRail ── */
  function buildStageRail(stage, onClickStage) {
    var idx = phaseIndex(stage);
    var cur = PHASES[idx] || PHASES[0];
    var box = el('div', 'stage-rail');
    var track = el('div', 'stage-track');
    track.title = '当前阶段：' + cur.label + '（' + (idx + 1) + '/9 · ' + cur.entry + '）';
    PHASES.forEach(function (p, i) {
      var seg = el('span', 'stage-seg' + (i < idx ? ' passed' : i === idx ? ' current' : ''));
      seg.title = (i + 1) + '. ' + p.label + '：' + p.entry;
      if (onClickStage) {
        seg.style.cursor = 'pointer';
        seg.addEventListener('click', function (e) { e.stopPropagation(); onClickStage(p); });
      }
      track.appendChild(seg);
    });
    box.appendChild(track);
    var meta = el('div', 'row');
    meta.style.gap = '6px';
    meta.appendChild(pill(cur.label + ' · ' + (idx + 1) + '/9', 'a'));
    var entrySpan = el('span', 'hint', cur.entry);
    entrySpan.style.fontSize = '11px';
    meta.appendChild(entrySpan);
    box.appendChild(meta);
    return box;
  }

  /* ════════════════════════════════════════════════════════════════
   * 视图 1：书架列表页 (renderList)
   * ════════════════════════════════════════════════════════════════ */
  function renderList() {
    state.curView = 'list';
    syncHeader();
    view.textContent = '';

    var wrap = el('div', 'wrap');
    wrap.appendChild(buildCreateCard());

    // 筛选与导入工具栏
    if (state.books.length > 0) {
      var bar = el('div', 'row');
      var filterInput = el('input');
      filterInput.type = 'text';
      filterInput.placeholder = '🔍 筛选书名 / 题材 / 立意…';
      filterInput.value = state.filter;
      filterInput.style.flex = '1';
      var listContainer = el('div', 'col');
      listContainer.style.gap = '12px';

      var renderFilteredBooks = function () {
        listContainer.textContent = '';
        var q = state.filter.trim().toLowerCase();
        var shown = state.books.filter(function (b) {
          if (!q) return true;
          return [b.title, b.name, genreLabel(b.genre), b.logline, b.stageCn].some(function (s) {
            return String(s || '').toLowerCase().includes(q);
          });
        });
        if (!shown.length) {
          var emp = el('div', 'empty');
          emp.appendChild(el('div', 'ic', '🔍'));
          emp.appendChild(el('div', 't', '没有匹配的书目'));
          emp.appendChild(el('div', 'd', '请尝试其他关键词或清空搜索框。'));
          listContainer.appendChild(emp);
        } else {
          shown.forEach(function (b) { listContainer.appendChild(buildBookCard(b)); });
        }
      };

      filterInput.addEventListener('input', function () {
        state.filter = filterInput.value;
        renderFilteredBooks();
      });
      bar.appendChild(filterInput);
      bar.appendChild(btn('⇪ 导入本地小说', 'accent', function () { askImportNovel(''); }));
      wrap.appendChild(bar);
      renderFilteredBooks();
      wrap.appendChild(listContainer);
    } else {
      var empty = el('div', 'empty');
      empty.appendChild(el('div', 'ic', '🔨'));
      empty.appendChild(el('div', 't', '书架还是空的'));
      empty.appendChild(el('div', 'd', '在上方输入书名点击「＋ 创建新书」，或点击「⇪ 导入本地小说」把已有 TXT/MD 文稿分章导入。'));
      var empActs = el('div', 'btns');
      empActs.style.justifyContent = 'center';
      empActs.style.marginTop = '12px';
      empActs.appendChild(btn('⇪ 导入本地小说文稿', 'accent', function () { askImportNovel(''); }));
      empty.appendChild(empActs);
      wrap.appendChild(empty);
    }

    view.appendChild(wrap);
  }

  function buildCreateCard() {
    var card = el('div', 'card inset');
    var hd = el('div', 'card-head');
    hd.appendChild(el('div', 'card-title', '✨ 创建新书工程'));
    card.appendChild(hd);

    var row1 = el('div', 'row');
    var nameInput = el('input');
    nameInput.placeholder = '新书书名（如：苍穹之烬）…';
    nameInput.style.flex = '2';
    nameInput.style.minWidth = '150px';

    var genreInput = el('input');
    genreInput.placeholder = '题材（如：西方奇幻 / 仙侠 / 悬疑）';
    genreInput.style.flex = '1';
    genreInput.style.minWidth = '120px';

    var createBtn = btn('＋ 创建新书', 'pri', function () { doCreate(); });
    row1.appendChild(nameInput);
    row1.appendChild(genreInput);
    row1.appendChild(createBtn);
    card.appendChild(row1);

    var row2 = el('div', 'row');
    row2.style.marginTop = '8px';
    var platSelect = el('select');
    platSelect.style.flex = '1';
    platSelect.style.minWidth = '155px';
    PLATFORMS.forEach(function (p) {
      var opt = el('option', null, '投放平台：' + p.name);
      opt.value = p.id;
      platSelect.appendChild(opt);
    });

    var charsInput = el('input');
    charsInput.placeholder = '自定义每章字数（选填，如 2500-3500）';
    charsInput.style.flex = '1';
    charsInput.style.minWidth = '160px';

    row2.appendChild(platSelect);
    row2.appendChild(charsInput);
    card.appendChild(row2);

    var row3 = el('div', 'row');
    row3.style.marginTop = '8px';
    var loglineInput = el('input');
    loglineInput.placeholder = '一句话立意 logline（选填：主角是谁、核心冲突是什么、卖点在哪）…';
    loglineInput.style.flex = '1';
    row3.appendChild(loglineInput);
    card.appendChild(row3);

    function doCreate() {
      var name = nameInput.value.trim();
      if (!name) { nameInput.focus(); toast('请输入新书书名', 'err'); return; }
      createBtn.disabled = true;
      createBtn.textContent = '创建中…';
      var args = { action: 'init', book: name, title: name };
      if (genreInput.value.trim()) args.genre = genreInput.value.trim();
      if (platSelect.value) args.platform = platSelect.value;
      if (charsInput.value.trim()) args.chars = charsInput.value.trim();
      if (loglineInput.value.trim()) args.logline = loglineInput.value.trim();

      api('/api/call', { tool: 'novel_project', args: args }).then(function (d) {
        createBtn.disabled = false;
        createBtn.textContent = '＋ 创建新书';
        if (d && d.ok) {
          toast('✓ 已创建《' + name + '》', 'ok');
          openBook(name, 'dashboard');
        } else {
          toast('创建失败：' + ((d && d.error) || '未知错误'), 'err');
        }
      }).catch(function (e) {
        createBtn.disabled = false;
        createBtn.textContent = '＋ 创建新书';
        toast('创建失败：' + e.message, 'err');
      });
    }

    nameInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') doCreate(); });
    return card;
  }

  function buildBookCard(b) {
    var card = el('div', 'book-card');
    card.appendChild(el('div', 'book-spine'));
    var body = el('div', 'book-body');

    // 标题行
    var top = el('div', 'book-top');
    top.appendChild(el('span', 'book-title', b.title || b.name));
    top.appendChild(pill(b.stageCn || STAGE_MAP[b.stage] || b.stage, 'st'));
    if (b.genre) top.appendChild(pill(genreLabel(b.genre), 'n'));
    if (b.platform) top.appendChild(pill(b.platform.toUpperCase(), 'm'));
    if (b.pendingProposals > 0) top.appendChild(pill(b.pendingProposals + ' 待批提案', 'a'));
    if (b.foreshadows && b.foreshadows.overdue > 0) top.appendChild(pill(b.foreshadows.overdue + ' 伏笔超期', 'r'));
    top.addEventListener('click', function () { openBook(b.name, 'dashboard'); });
    body.appendChild(top);

    if (b.logline) {
      body.appendChild(el('div', 'book-logline', b.logline));
    }

    // 九阶段进度条
    body.appendChild(buildStageRail(b.stage, function (p) {
      openBook(b.name, p.tab || 'dashboard');
    }));

    // 6 维资产统计行
    var stats = el('div', 'book-stats');
    var addStat = function (icon, label, val) {
      var s = el('span', 'book-stat');
      s.innerHTML = icon + ' ' + label + ' <b>' + val + '</b>';
      stats.appendChild(s);
    };
    addStat('📄', '章节', b.written + '/' + b.chapters + (b.totalChars ? ' (' + (b.totalChars / 1000).toFixed(1) + 'k字)' : ''));
    addStat('🗺', '总纲', b.hasBookOutline ? '已建' : '未建');
    addStat('📑', '细纲', (b.approvedChapters || 0) + '批/' + (b.chapterOutlineCount || 0) + '章');
    addStat('👥', '角色', (b.cast || 0) + '人');
    addStat('📖', '世界书', (b.worldbookCount || 0) + '条');
    addStat('🧾', '台账', (b.factCount || 0) + '条');
    if (b.foreshadows && b.foreshadows.total > 0) {
      addStat('🪡', '伏笔', b.foreshadows.open + '未收/' + b.foreshadows.total);
    }
    body.appendChild(stats);

    // 底部快捷跳转与管理操作栏
    var foot = el('div', 'book-foot');
    foot.appendChild(btn('🎛 工作台', 'sm pri', function () { openBook(b.name, 'dashboard'); }));
    foot.appendChild(btn('📚 大纲·人物', 'sm', function () { openBook(b.name, 'assets'); }));
    foot.appendChild(btn('📖 世界书·设定', 'sm', function () { openBook(b.name, 'worldbook'); }));
    foot.appendChild(btn('✍️ 章节·听书', 'sm', function () { openBook(b.name, 'chapters'); }));
    foot.appendChild(btn('⏳ 账本·提案', 'sm', function () { openBook(b.name, 'ledger'); }));
    foot.appendChild(btn('🤖 AI·导书', 'sm', function () { openBook(b.name, 'io'); }));

    var spacer = el('span');
    spacer.style.flex = '1';
    foot.appendChild(spacer);

    foot.appendChild(btn('✏ 改名', 'sm ghost', function () { askRename(b.name, b.title || b.name); }));
    foot.appendChild(btn('⧉ 克隆', 'sm ghost', function () { askClone(b.name); }));
    foot.appendChild(btn('🗑', 'sm ghost', function () { askDelete(b.name); }, '删除本书'));
    body.appendChild(foot);

    card.appendChild(body);
    return card;
  }

  /* ════════════════════════════════════════════════════════════════
   * 视图 2：书目详情工作台 (openBook & renderDetailView)
   * ════════════════════════════════════════════════════════════════ */
  function openBook(name, targetTab) {
    if (state.curBook !== name) {
      ttsStop();
      state.diagReport = null;
      state.reviewIssues = null;
      state.impactReport = null;
      state.saveBlockedReason = '';
      state.editorModified = false;
    }
    state.curBook = name;
    state.curView = 'detail';
    if (targetTab) state.curTab = targetTab;
    syncHeader();

    view.textContent = '';
    var ld = el('div', 'loading');
    ld.appendChild(el('div', 'spin'));
    ld.appendChild(el('div', null, '正在读取《' + name + '》工程档案、驾驶舱与资产…'));
    view.appendChild(ld);

    Promise.all([
      api('/api/detail', { book: name }),
      api('/api/phase', { book: name }),
      api('/api/chapters', { book: name }),
      api('/api/elements', { book: name }),
      api('/api/dashboard', { book: name }),
      api('/api/proposals', { book: name })
    ]).then(function (res) {
      var det = res[0] || {};
      if (det.error) {
        view.textContent = '';
        var w = el('div', 'wrap');
        var errBox = el('div', 'empty');
        errBox.appendChild(el('div', 'ic', '⚠️'));
        errBox.appendChild(el('div', 't', '读取书目失败'));
        errBox.appendChild(el('div', 'd', det.error));
        errBox.appendChild(btn('‹ 返回书架', 'pri', function () { loadBooksList(); }));
        w.appendChild(errBox);
        view.appendChild(w);
        return;
      }
      state.detail = det;
      state.phase = res[1] || {};
      state.chapters = (res[2] && res[2].chapters) || [];
      state.elements = (res[3] && res[3].result) || null;
      state.dashboard = (res[4] && res[4].result) || null;
      var propRes = (res[5] && res[5].result) || {};
      state.proposals = propRes.proposals || [];
      state.extractionProposals = propRes.extractionProposals || [];

      if (!state.editorModified) {
        var maxNo = state.chapters.length ? state.chapters[state.chapters.length - 1].n : 1;
        state.editorChapterNo = maxNo;
      }
      syncHeader();
      renderDetailView();
    }).catch(function (e) {
      view.textContent = '';
      var w = el('div', 'wrap');
      var errBox = el('div', 'empty');
      errBox.appendChild(el('div', 't', '网络或服务错误：' + e.message));
      w.appendChild(errBox);
      view.appendChild(w);
    });
  }

  function switchTab(tabId) {
    state.curTab = tabId;
    renderDetailView();
  }

  function renderDetailView() {
    var name = state.curBook;
    var d = state.detail || {};
    var elData = state.elements || {};
    var meta = elData.meta || {};
    var chapters = state.chapters || [];

    var scrollY = view.scrollTop;
    view.textContent = '';
    var wrap = el('div', 'wrap');

    // 1. 顶部书目头 + 快捷动作栏
    var headerCard = el('div', 'card');
    var detHead = el('div', 'det-header');
    var titleRow = el('div', 'det-title-row');
    titleRow.appendChild(el('h2', null, meta.title || d.title || name));
    titleRow.appendChild(pill(STAGE_MAP[d.stage] || d.stage || '立意', 'st'));
    titleRow.appendChild(pill(genreLabel(meta.genre || d.genre), 'n'));
    if (meta.platform) titleRow.appendChild(pill('平台: ' + meta.platform.toUpperCase(), 'a'));
    titleRow.appendChild(pill((d.charMin || 2000) + '–' + (d.charMax || 4000) + ' 字/章', 'g'));

    var headSpacer = el('span');
    headSpacer.style.flex = '1';
    titleRow.appendChild(headSpacer);

    titleRow.appendChild(btn('⚙ 立意/字数', 'sm', function () { askEditMeta(); }, '修改书名、题材、立意、投放平台与每章字数'));
    titleRow.appendChild(btn('⬇ 导出 MD', 'sm', function (_, b) { doExport(name, 'md', b); }));
    titleRow.appendChild(btn('⬇ 导出 TXT', 'sm', function (_, b) { doExport(name, 'txt', b); }));
    titleRow.appendChild(btn('⧉ 克隆', 'sm', function () { askClone(name); }));
    titleRow.appendChild(btn('🗑', 'sm danger', function () { askDelete(name); }, '删除本书'));
    detHead.appendChild(titleRow);

    if (meta.logline || d.logline) {
      detHead.appendChild(el('div', 'book-logline', '「' + (meta.logline || d.logline) + '」'));
    } else {
      var noLog = el('div', 'hint', '💡 尚未填写一句话立意（logline）。');
      var editLogBtn = btn('＋ 立即填写立意', 'sm ghost', function () { askEditMeta(); });
      noLog.appendChild(editLogBtn);
      detHead.appendChild(noLog);
    }

    detHead.appendChild(buildStageRail(d.stage, function (p) {
      switchTab(p.tab || 'dashboard');
    }));
    headerCard.appendChild(detHead);
    wrap.appendChild(headerCard);

    // 2. 五维可点击统计瓦片（点击直达对应功能标签页！）
    var grid = el('div', 'stat-grid');
    var totalChars = chapters.reduce(function (s, c) { return s + (c.chars || 0); }, 0);
    var charCount = (elData.characters || []).length;
    var coCount = (elData.outline && elData.outline.chapterOutlines ? elData.outline.chapterOutlines.length : 0);
    var wbCount = elData.worldbookCount || 0;
    var factCount = (elData.facts || []).length;
    var fhCount = (elData.foreshadows || []).length;
    var pendingProps = state.proposals.filter(function (p) { return p.status === 'pending'; }).length;

    grid.appendChild(buildStatCard('📄 章节正文', chapters.length, '章', (totalChars ? (totalChars / 1000).toFixed(1) + 'k 字' : '点击进稿纸/听书'), function () {
      switchTab('chapters');
    }));
    grid.appendChild(buildStatCard('🗺 大纲与细纲', (d.approvedChapters || 0) + '/' + coCount, '已批', (elData.outline && elData.outline.full ? '总纲已建 · 点此查看' : '总纲未建 · 点此编辑'), function () {
      switchTab('assets');
    }));
    grid.appendChild(buildStatCard('👥 角色卡', charCount, '人', (meta.cast && meta.cast.length ? '名录 ' + meta.cast.length + ' 人 · 点此管理' : '点击查看/新建人物卡'), function () {
      switchTab('assets');
    }));
    grid.appendChild(buildStatCard('📖 世界书·设定', wbCount, '条', '术语 ' + (elData.glossaryCount || 0) + ' 条 · 点此管理', function () {
      switchTab('worldbook');
    }));
    grid.appendChild(buildStatCard('⏳ 账本·伏笔·提案', factCount + '/' + fhCount, '条', (pendingProps > 0 ? pendingProps + ' 个待批提案！' : '未收伏笔 ' + (d.openForeshadows || 0) + ' 条'), function () {
      switchTab('ledger');
    }));
    wrap.appendChild(grid);

    // 3. 分段标签页导航栏 (Segmented Tabs)
    var tabsBar = el('div', 'seg-tabs');
    var tabDefs = [
      { id: 'dashboard', label: '🎛 驾驶舱·阶段', badge: null },
      { id: 'assets',    label: '📚 大纲·人物',   badge: charCount + coCount + (elData.outline && elData.outline.full ? 1 : 0) },
      { id: 'worldbook', label: '📖 世界书·设定', badge: wbCount },
      { id: 'chapters',  label: '✍️ 章节·听书',   badge: chapters.length },
      { id: 'ledger',    label: '⏳ 账本·提案',   badge: pendingProps > 0 ? ('!' + pendingProps) : (factCount + fhCount) },
      { id: 'io',        label: '🤖 AI协同·导书', badge: null }
    ];
    tabDefs.forEach(function (t) {
      var b = el('button', 'seg-tab' + (state.curTab === t.id ? ' active' : ''));
      b.type = 'button';
      b.appendChild(document.createTextNode(t.label));
      if (t.badge != null && t.badge !== 0) {
        b.appendChild(el('span', 'tab-badge', String(t.badge)));
      }
      b.addEventListener('click', function () { switchTab(t.id); });
      tabsBar.appendChild(b);
    });
    wrap.appendChild(tabsBar);

    // 4. 渲染当前选中的 Tab 内容
    var tabBody = el('div', 'col');
    tabBody.style.gap = '14px';
    if (state.curTab === 'dashboard') renderTabDashboard(tabBody);
    else if (state.curTab === 'assets') renderTabAssets(tabBody);
    else if (state.curTab === 'worldbook') renderTabWorldbook(tabBody);
    else if (state.curTab === 'chapters') renderTabChapters(tabBody);
    else if (state.curTab === 'ledger') renderTabLedger(tabBody);
    else if (state.curTab === 'io') renderTabIo(tabBody);
    wrap.appendChild(tabBody);

    view.appendChild(wrap);
    view.scrollTop = scrollY;
  }

  function buildStatCard(label, value, unit, subText, onClick) {
    var box = el('button', 'stat-card');
    box.type = 'button';
    var k = el('div', 'k');
    k.appendChild(el('span', null, label));
    k.appendChild(el('span', null, '›'));
    box.appendChild(k);
    var v = el('div', 'v', String(value));
    if (unit) v.appendChild(el('small', null, unit));
    box.appendChild(v);
    if (subText) box.appendChild(el('div', 'sub', subText));
    box.addEventListener('click', onClick);
    return box;
  }

  /* ────────────────────────────────────────────────────────────────
   * Tab 1：🎛 创作驾驶舱 · 九阶段状态机 · 零 Token 诊断工具箱
   * ──────────────────────────────────────────────────────────────── */
  function renderTabDashboard(container) {
    var name = state.curBook;
    var dash = state.dashboard;

    // 1. 创作驾驶舱卡片 (移植原仓库 ProjectDetailView.dashboardBlock)
    var readinessMap = {
      blocked:   { label: '受阻',   tone: 'r', card: 'danger' },
      attention: { label: '需处理', tone: 'a', card: 'warn' },
      ready:     { label: '可推进', tone: 'g', card: 'ok' }
    };
    var rMeta = readinessMap[(dash && dash.readiness) || 'ready'] || readinessMap.ready;
    var dashCard = el('div', 'card ' + (dash ? rMeta.card : ''));
    var dashHead = el('div', 'card-head');
    var dashTitle = el('div', 'card-title', '🎛 创作驾驶舱');
    if (dash) dashTitle.appendChild(pill(rMeta.label, rMeta.tone));
    dashHead.appendChild(dashTitle);
    dashHead.appendChild(btn('↻ 重新汇总', 'sm', function (_, b) {
      b.disabled = true; b.textContent = '汇总中…';
      api('/api/dashboard', { book: name }).then(function (r) {
        if (r && r.ok) { state.dashboard = r.result; renderDetailView(); toast('驾驶舱已刷新', 'ok'); }
        else toast('汇总失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    dashCard.appendChild(dashHead);

    if (dash) {
      var dGrid = el('div', 'stat-grid');
      dGrid.style.marginBottom = '10px';
      var prog = dash.progress || {};
      var qual = dash.quality || {};
      var outl = dash.outline || {};
      var prop = dash.proposals || {};
      dGrid.appendChild(buildStatCard('已写章节', prog.chapterCount || 0, '章', '下一章: 第 ' + (prog.nextChapter || 1) + ' 章', function () { switchTab('chapters'); }));
      dGrid.appendChild(buildStatCard('一致性硬伤', qual.errors || 0, '处', '警告 ' + (qual.warnings || 0) + ' 处', function () { runDiagnostic('check'); }));
      dGrid.appendChild(buildStatCard('大纲欠账候选', outl.overdue || 0, '项', '点此查看大纲与细纲', function () { switchTab('assets'); }));
      dGrid.appendChild(buildStatCard('待批修订提案', prop.pending || 0, '个', '点此审批或三路合并', function () { switchTab('ledger'); }));
      dashCard.appendChild(dGrid);

      // 行动建议列表（每条建议配快捷跳转按钮！）
      if (dash.actions && dash.actions.length) {
        var actList = el('div', 'item-list');
        dash.actions.forEach(function (a) {
          var row = el('div', 'list-row');
          var ic = a.level === 'danger' ? '✗' : a.level === 'warn' ? '⚠' : a.level === 'ok' ? '✓' : '💡';
          var icSpan = el('span', a.level === 'danger' ? 'err-text' : a.level === 'warn' ? 'warn-text' : 'ok-text', ic);
          icSpan.style.fontWeight = '700';
          row.appendChild(icSpan);
          var txt = el('span', null, a.text);
          txt.style.flex = '1';
          txt.style.fontSize = '12px';
          row.appendChild(txt);

          if (a.action === 'outline' || /大纲|细纲/.test(a.text)) {
            row.appendChild(btn('去大纲 →', 'sm', function () { switchTab('assets'); }));
          } else if (a.action === 'diagnose' || /黄金三章|钩子/.test(a.text)) {
            row.appendChild(btn('跑三章诊断', 'sm', function () { runDiagnostic('diagnose'); }));
          } else if (/提案/.test(a.text)) {
            row.appendChild(btn('去审批 →', 'sm', function () { switchTab('ledger'); }));
          } else if (/体检|硬伤/.test(a.text)) {
            row.appendChild(btn('跑体检', 'sm', function () { runDiagnostic('check'); }));
          } else if (/写|下一章/.test(a.text)) {
            row.appendChild(btn('去写章 →', 'sm', function () { switchTab('chapters'); }));
          }
          actList.appendChild(row);
        });
        dashCard.appendChild(actList);
      }

      // 平台审稿抽样展示
      if (dash.platformReview && dash.platformReview.available) {
        var pr = dash.platformReview;
        var prBox = el('div', 'card inset');
        prBox.style.marginTop = '10px';
        prBox.appendChild(el('div', 'card-title', '📊 平台审稿抽样（' + pr.name + ' · 抽样 ' + pr.scanned + ' 章 · 均分 ' + pr.avgScore + '）'));
        if (pr.topIssues && pr.topIssues.length) {
          var prList = el('div', 'col');
          prList.style.marginTop = '8px';
          pr.topIssues.forEach(function (it) {
            var item = el('div', 'hint');
            item.innerHTML = '<b>第 ' + it.chapter + ' 章 · ' + it.label + '</b>：' + it.value + (it.advice ? '（建议：' + it.advice + '）' : '');
            prList.appendChild(item);
          });
          prBox.appendChild(prList);
        } else {
          prBox.appendChild(el('div', 'hint ok-text', '✓ 抽样章节未命中平台硬伤或警告'));
        }
        dashCard.appendChild(prBox);
      }
    } else {
      dashCard.appendChild(el('div', 'hint', '正在汇总全书创作指标…'));
    }
    container.appendChild(dashCard);

    // 2. 九阶段状态机交互看板（每一行均可点击查看资产、切换阶段、或让 AI 推进！）
    var phCard = el('div', 'card');
    var phHead = el('div', 'card-head');
    phHead.appendChild(el('div', 'card-title', '🧭 九阶段工程看板（点击阶段可跳转对应工作区或切换阶段）'));
    phCard.appendChild(phHead);

    var phList = el('div', 'phases-list');
    var serverPhases = (state.phase && state.phase.phases) || PHASES.map(function (p) {
      return { phase: p.id, label: p.label, current: (state.detail && state.detail.stage) === p.id, status: 'locked', missing: [] };
    });

    serverPhases.forEach(function (p) {
      var pDef = PHASES.find(function (x) { return x.id === p.phase; }) || PHASES[0];
      var isDone = p.status === 'done' || p.status === 'completed' || (p.entryOk && !p.current);
      var cls = p.current ? 'now' : isDone ? 'done' : 'locked';
      var item = el('div', 'phase-item ' + cls);
      item.appendChild(el('div', 'phase-dot'));

      var main = el('div', 'phase-main');
      var titleLine = el('div', 'phase-title');
      titleLine.appendChild(el('span', null, p.label));
      if (p.current) titleLine.appendChild(pill('当前阶段', 'a'));
      else if (p.entryOk) titleLine.appendChild(pill('已达标', 'g'));
      main.appendChild(titleLine);

      if (p.missing && p.missing.length) {
        main.appendChild(el('div', 'phase-miss warn-text', '⚠ 缺口：' + p.missing.join('；')));
      } else {
        main.appendChild(el('div', 'phase-miss', '准入标准：' + pDef.entry));
      }
      main.addEventListener('click', function () {
        if (p.phase === 'topic') askEditMeta();
        else switchTab(pDef.tab || 'assets');
      });
      item.appendChild(main);

      var acts = el('div', 'phase-acts');
      acts.appendChild(btn('查看', 'sm ghost', function () {
        if (p.phase === 'topic') askEditMeta();
        else switchTab(pDef.tab || 'assets');
      }));
      if (!p.current) {
        acts.appendChild(btn('设为当前', 'sm', function (_, b) {
          b.disabled = true;
          api('/api/call', { tool: 'novel_project', args: { action: 'set_stage', book: name, stage: p.phase } }).then(function (r) {
            if (r && r.ok) {
              toast('✓ 已切换到「' + p.label + '」阶段', 'ok');
              openBook(name, 'dashboard');
            } else {
              b.disabled = false;
              toast('切换阶段失败：' + ((r && r.error) || ''), 'err');
            }
          });
        }));
      }
      acts.appendChild(btn('🤖 AI 推进', 'sm accent', function () {
        var prompt = buildStagePrompt(name, p.phase, p.label);
        sendToAgent(prompt, '推进《' + name + '》' + p.label + '阶段');
      }));
      item.appendChild(acts);
      phList.appendChild(item);
    });
    phCard.appendChild(phList);
    container.appendChild(phCard);

    // 3. 零 Token 诊断与机审工具箱（可视化卡片渲染 + 滚动聚焦！）
    var toolCard = el('div', 'card');
    var toolHead = el('div', 'card-head');
    toolHead.appendChild(el('div', 'card-title', '🩺 零 Token 诊断与机审工具箱'));
    toolCard.appendChild(toolHead);

    var toolBtns = el('div', 'btns');
    toolBtns.appendChild(btn('🩺 全书体检 (一致性+深扫)', 'pri', function (_, b) { runDiagnostic('check', b); }));
    toolBtns.appendChild(btn('📐 黄金三章诊断', '', function (_, b) { runDiagnostic('diagnose', b); }));
    toolBtns.appendChild(btn('🧹 去 AI 味八维扫描', '', function (_, b) { runDiagnostic('noai', b); }));
    toolBtns.appendChild(btn('📋 平台审稿 & 机审', '', function (_, b) { runDiagnostic('audit', b); }));
    toolBtns.appendChild(btn('🔧 工程对账修复 (repair)', '', function (_, b) { runDiagnostic('repair', b); }));
    toolBtns.appendChild(btn('📊 工程状态报告', '', function (_, b) { runDiagnostic('status', b); }));
    toolCard.appendChild(toolBtns);

    var reportContainer = el('div');
    reportContainer.id = 'diagReportBox';
    reportContainer.style.marginTop = '12px';
    if (state.diagReport) {
      renderDiagnosticResult(reportContainer, state.diagReportTitle, state.diagReport);
    } else {
      var hint = el('div', 'hint', '👆 点击上方任意工具按钮，即可在此直接生成可视化诊断报告（纯本地计算，零 Token 消耗）。');
      reportContainer.appendChild(hint);
    }
    toolCard.appendChild(reportContainer);
    container.appendChild(toolCard);
  }

  function buildStagePrompt(book, phaseId, label) {
    var prompts = {
      topic: '请帮我完善《' + book + '》的立意阶段：确认题材定位、核心卖点与一句话故事（logline），并调用 novel_project 更新。',
      setting: '请为《' + book + '》推进「设定」阶段：检查并丰富故事承诺书（novel_project promise）与世界书核心设定（novel_worldbook）。',
      character: '请为《' + book + '》推进「人物」阶段：调用 novel_character list 检查现有角色卡，为缺失的核心角色建立人物卡与声纹特征。',
      outline: '请为《' + book + '》推进「大纲」阶段：读取并完善全书大纲（novel_outline save_book），确保主线冲突、阶段目标与卷结构清晰。',
      volume: '请为《' + book + '》推进「分卷」阶段：检查全书大纲的分卷规划与每卷高潮节点，必要时更新 novel_outline save_book。',
      chapter: '请为《' + book + '》推进「细纲」阶段：为下一章撰写章节细纲（novel_outline save_chapter），包含剧情节拍、出场人物与章末钩子。',
      writing: '请为《' + book + '》写下一章正文：严格遵循 novel 技能流程，先调用 novel_briefing 获取写前简报，撰写符合字数要求的正文后调用 novel_write_chapter 落盘并更新账本。',
      revision: '请对《' + book + '》进行「修订」阶段检查：调用 novel_project check (fullscan:true) 与 novel_audit 检查一致性、角色声纹与去 AI 味情况，如有问题提交修订提案（novel_propose）。',
      done: '请对《' + book + '》做完稿终检：调用 novel_project check (fullscan:true) 核对所有伏笔与细纲是否全部回收落盘。'
    };
    return prompts[phaseId] || ('请帮我推进《' + book + '》的「' + label + '」阶段，调用对应的 novel_* 工具。');
  }

  function runDiagnostic(kind, triggerBtn) {
    var name = state.curBook;
    var box = document.getElementById('diagReportBox');
    var oldLabel = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.textContent = '执行中…'; }
    if (box) {
      box.textContent = '';
      var ld = el('div', 'row');
      ld.appendChild(el('div', 'spin'));
      ld.appendChild(el('span', 'hint', '正在执行诊断分析…'));
      box.appendChild(ld);
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    var maxCh = state.chapters.length ? state.chapters[state.chapters.length - 1].n : 1;
    var reqPromise;
    var title = '';
    if (kind === 'check') {
      title = '🩺 全书体检（一致性 + 全书深扫）';
      reqPromise = api('/api/call', { tool: 'novel_project', args: { action: 'check', book: name, fullscan: true } });
    } else if (kind === 'diagnose') {
      title = '📐 黄金三章确定性诊断';
      reqPromise = api('/api/diagnose', { book: name });
    } else if (kind === 'noai') {
      title = '🧹 去 AI 味八维扫描（第 ' + maxCh + ' 章）';
      reqPromise = api('/api/call', { tool: 'novel_noai_scan', args: { book: name, chapter: maxCh } });
    } else if (kind === 'audit') {
      title = '📋 平台审稿 & 机审（第 ' + maxCh + ' 章）';
      reqPromise = api('/api/call', { tool: 'novel_audit', args: { book: name, chapter: maxCh, continuity: true, voice: true, platform: true, censor: true } });
    } else if (kind === 'repair') {
      title = '🔧 工程对账与健康修复';
      reqPromise = api('/api/call', { tool: 'novel_project', args: { action: 'repair', book: name } });
    } else {
      title = '📊 工程状态报告';
      reqPromise = api('/api/call', { tool: 'novel_project', args: { action: 'status', book: name } });
    }

    reqPromise.then(function (d) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = oldLabel; }
      var res = (d && d.ok) ? d.result : { error: (d && d.error) || '执行失败' };
      state.diagReport = res;
      state.diagReportTitle = title;
      var targetBox = document.getElementById('diagReportBox');
      if (targetBox) {
        renderDiagnosticResult(targetBox, title, res);
        targetBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      toast(res.error ? ('⚠ ' + res.error) : ('✓ ' + title + ' 完成'), res.error ? 'err' : 'ok');
    }).catch(function (e) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = oldLabel; }
      toast('执行失败：' + e.message, 'err');
    });
  }

  function renderDiagnosticResult(box, title, res) {
    box.textContent = '';
    var card = el('div', 'card inset');
    var hd = el('div', 'card-head');
    hd.appendChild(el('div', 'card-title', title));
    hd.appendChild(btn('✕ 收起', 'sm ghost', function () {
      state.diagReport = null;
      box.textContent = '';
    }));
    card.appendChild(hd);

    if (res.error) {
      card.appendChild(el('div', 'err-text', '⚠ ' + res.error));
      box.appendChild(card);
      return;
    }

    // 针对全书体检 check 的结构化渲染
    if (res.continuity || res.fullscan) {
      var cont = res.continuity || {};
      var fs = res.fullscan || {};
      var row = el('div', 'row');
      row.style.marginBottom = '8px';
      row.appendChild(pill('一致性: ' + (cont.ok ? '✓ 通过' : '✗ ' + cont.errors + ' 处硬伤'), cont.ok ? 'g' : 'r'));
      row.appendChild(pill('警告: ' + (cont.warnings || 0), (cont.warnings || 0) > 0 ? 'a' : 'm'));
      if (res.fullscan) {
        row.appendChild(pill('全书深扫: ' + (fs.ok ? '✓ 通过' : '⚠ ' + (fs.errors + fs.warnings) + ' 项'), fs.ok ? 'g' : 'a'));
      }
      if (res.drift) {
        row.appendChild(pill('派生索引: ' + (res.drift.ok ? '✓ 同步' : '需对账'), res.drift.ok ? 'g' : 'a'));
      }
      card.appendChild(row);
      if (res.next) card.appendChild(el('div', 'hint ok-text', res.next));

      var allIssues = [].concat(cont.issues || [], fs.issues || []);
      if (allIssues.length) {
        var list = el('div', 'item-list');
        list.style.marginTop = '8px';
        allIssues.forEach(function (it) {
          var r = el('div', 'list-row');
          r.appendChild(pill(it.severity === 'error' ? '硬伤' : '警告', it.severity === 'error' ? 'r' : 'a'));
          r.appendChild(pill(it.where || it.code || '', 'm'));
          var msg = el('span', null, it.message);
          msg.style.flex = '1';
          msg.style.fontSize = '12px';
          r.appendChild(msg);
          list.appendChild(r);
        });
        card.appendChild(list);
      }
    }
    // 针对黄金三章诊断 diagnose 的结构化渲染
    else if (res.overall !== undefined || res.perChapter) {
      card.appendChild(el('div', 'ok-text', '综合评定：' + (res.overall || '尚无章节可评定')));
      if (res.perChapter && res.perChapter.length) {
        var chCol = el('div', 'col');
        chCol.style.marginTop = '8px';
        res.perChapter.forEach(function (c) {
          var cBox = el('div', 'card');
          cBox.appendChild(el('div', 'card-title', '第 ' + c.chapter + ' 章《' + (c.title || '') + '》'));
          var metrics = [
            ['章末钩子', c.hook],
            ['开场抓人', c.opening],
            ['冲突密度', c.conflict],
            ['设定灌输(越低越好)', c.infodump]
          ];
          metrics.forEach(function (m) {
            var sb = el('div', 'score-bar');
            sb.style.marginTop = '4px';
            var lb = el('span', 'hint', m[0]);
            lb.style.width = '125px';
            var tr = el('div', 'score-track');
            var fl = el('div', 'score-fill');
            fl.style.width = Math.min(100, Math.max(0, Number(m[1]) || 0)) + '%';
            tr.appendChild(fl);
            var val = el('span', null, String(m[1] ?? 0));
            val.style.width = '30px';
            val.style.textAlign = 'right';
            sb.appendChild(lb);
            sb.appendChild(tr);
            sb.appendChild(val);
            cBox.appendChild(sb);
          });
          chCol.appendChild(cBox);
        });
        card.appendChild(chCol);
      }
      if (res.issues && res.issues.length) {
        var ul = el('div', 'col');
        ul.style.marginTop = '8px';
        res.issues.forEach(function (iss) {
          ul.appendChild(el('div', 'hint warn-text', '· ' + iss));
        });
        card.appendChild(ul);
      }
    }

    // 附带折叠的完整 JSON 详情供深度排查
    var rawFold = el('details', 'fold');
    rawFold.style.marginTop = '10px';
    rawFold.appendChild(el('summary', null, '查看完整原始数据 (JSON)'));
    rawFold.appendChild(el('pre', null, JSON.stringify(res, null, 2)));
    card.appendChild(rawFold);
    box.appendChild(card);
  }

  /* ────────────────────────────────────────────────────────────────
   * Tab 2：📚 大纲 · 细纲 · 角色卡工作台
   * ──────────────────────────────────────────────────────────────── */
  function renderTabAssets(container) {
    var name = state.curBook;
    var elData = state.elements || {};
    var outline = elData.outline || {};
    var chars = elData.characters || [];
    var castNames = (elData.meta && elData.meta.cast) || [];

    // 1. 全书大纲卡片
    var outCard = el('div', 'card');
    var outHead = el('div', 'card-head');
    var outTitle = el('div', 'card-title', '🗺 全书大纲');
    if (outline.full) outTitle.appendChild(pill(outline.full.length + ' 字', 'g'));
    else outTitle.appendChild(pill('未创建', 'a'));
    outHead.appendChild(outTitle);

    var outBtns = el('div', 'btns');
    outBtns.appendChild(btn(outline.full ? '✎ 编辑全书大纲' : '＋ 编写全书大纲', 'sm pri', function () {
      askEditBookOutline(outline.full || '');
    }));
    if (outline.full) {
      outBtns.appendChild(btn('🔍 大纲对齐检查', 'sm', function (_, b) {
        b.disabled = true;
        api('/api/call', { tool: 'novel_outline', args: { action: 'align', book: name } }).then(function (r) {
          b.disabled = false;
          if (r && r.ok) showJsonModal('🔍 大纲与细纲对齐检查', r.result);
          else toast('检查失败：' + ((r && r.error) || ''), 'err');
        });
      }));
    }
    outBtns.appendChild(btn('🤖 让 AI 生成/完善大纲', 'sm accent', function () {
      sendToAgent('请为《' + name + '》生成或完善全书大纲（包含核心主线、分卷架构与阶段冲突），并调用 novel_outline (action: "save_book") 保存落盘。', '生成《' + name + '》全书大纲');
    }));
    outHead.appendChild(outBtns);
    outCard.appendChild(outHead);

    if (outline.full) {
      var outFold = el('details', 'fold');
      outFold.open = true;
      outFold.appendChild(el('summary', null, '📖 展开 / 收起全书大纲正文（' + outline.full.length + ' 字）'));
      outFold.appendChild(el('div', 'md-box prose', outline.full));
      outCard.appendChild(outFold);
    } else {
      outCard.appendChild(el('div', 'empty', '还没有全书大纲。点击右上角「＋ 编写全书大纲」在线编写，或点「🤖 让 AI 生成」。'));
    }
    container.appendChild(outCard);

    // 2. 章节细纲管理（支持新建、编辑、一键批准 approve！）
    var coList = outline.chapterOutlines || [];
    var coCard = el('div', 'card');
    var coHead = el('div', 'card-head');
    var coTitle = el('div', 'card-title', '📑 章节细纲与审批门禁');
    coTitle.appendChild(pill('已批 ' + ((state.detail && state.detail.approvedChapters) || 0) + ' / 共 ' + coList.length + ' 章', 'n'));
    coHead.appendChild(coTitle);

    var nextChNo = coList.length ? (coList[coList.length - 1].chapter + 1) : 1;
    var coBtns = el('div', 'btns');
    coBtns.appendChild(btn('＋ 新建/编辑细纲', 'sm pri', function () {
      askEditChapterOutline(nextChNo, '');
    }));
    coBtns.appendChild(btn('🤖 让 AI 写第 ' + nextChNo + ' 章细纲', 'sm accent', function () {
      sendToAgent('请为《' + name + '》规划第 ' + nextChNo + ' 章的章节细纲，调用 novel_outline (action: "save_chapter", chapter: ' + nextChNo + ') 保存。', '规划第 ' + nextChNo + ' 章细纲');
    }));
    coHead.appendChild(coBtns);
    coCard.appendChild(coHead);

    if (!coList.length) {
      coCard.appendChild(el('div', 'empty', '还没有章节细纲。写正文前必须先有细纲并批准（硬门禁）。'));
    } else {
      var coItems = el('div', 'item-list');
      coList.forEach(function (co) {
        var fold = el('details', 'fold');
        var sum = el('summary');
        sum.innerHTML = '<b>第 ' + co.chapter + ' 章细纲</b> · ' + co.chars + ' 字 ';
        sum.appendChild(pill(co.approved ? '✓ 已批准' : '⏳ 待批准', co.approved ? 'g' : 'a'));
        fold.appendChild(sum);

        var actRow = el('div', 'btns');
        actRow.style.marginBottom = '8px';
        if (!co.approved) {
          actRow.appendChild(btn('✓ 批准本章细纲 (解锁写章)', 'sm ok', function (_, b) {
            b.disabled = true; b.textContent = '批准中…';
            api('/api/call', { tool: 'novel_outline', args: { action: 'approve', book: name, chapter: co.chapter } }).then(function (r) {
              if (r && r.ok) {
                toast('✓ 第 ' + co.chapter + ' 章细纲已批准！', 'ok');
                openBook(name, 'assets');
              } else {
                b.disabled = false; b.textContent = '✓ 批准本章细纲';
                toast('批准失败：' + ((r && r.error) || ''), 'err');
              }
            });
          }));
        }
        actRow.appendChild(btn('✎ 编辑细纲', 'sm', function () {
          askEditChapterOutline(co.chapter, co.text);
        }));
        actRow.appendChild(btn('🪶 让 AI 按此细纲写第 ' + co.chapter + ' 章', 'sm accent', function () {
          sendToAgent('请按照《' + name + '》已批准的第 ' + co.chapter + ' 章细纲撰写正文：先调 novel_briefing (chapter: ' + co.chapter + ')，写完正文后调 novel_write_chapter 落盘并更新账本。', '写第 ' + co.chapter + ' 章正文');
        }));
        fold.appendChild(actRow);
        fold.appendChild(el('div', 'md-box prose', co.text));
        coItems.appendChild(fold);
      });
      coCard.appendChild(coItems);
    }
    container.appendChild(coCard);

    // 3. 角色卡工作台（查看全文、在线新建/编辑、声纹修复）
    var charCard = el('div', 'card');
    var charHead = el('div', 'card-head');
    var charTitle = el('div', 'card-title', '👥 角色卡档案室');
    charTitle.appendChild(pill(chars.length + ' 张角色卡', 'g'));
    charHead.appendChild(charTitle);

    var charBtns = el('div', 'btns');
    charBtns.appendChild(btn('＋ 新建角色卡', 'sm pri', function () {
      askEditCharacter('', '');
    }));
    charBtns.appendChild(btn('🔧 声纹对账修复', 'sm', function (_, b) {
      b.disabled = true;
      api('/api/call', { tool: 'novel_character', args: { action: 'voice_repair', book: name, apply: true } }).then(function (r) {
        b.disabled = false;
        if (r && r.ok) {
          toast('✓ 角色声纹对账修复完成', 'ok');
          showJsonModal('🔧 角色声纹对账结果', r.result);
        } else toast('修复失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    charBtns.appendChild(btn('🤖 让 AI 生成角色卡', 'sm accent', function () {
      sendToAgent('请检查《' + name + '》的大纲与已登记角色名录，为缺失或待完善的角色调用 novel_character (action: "save") 创建完整人物卡与声纹。', '生成角色卡');
    }));
    charHead.appendChild(charBtns);
    charCard.appendChild(charHead);

    if (castNames.length) {
      var castRow = el('div', 'hint');
      castRow.style.marginBottom = '10px';
      castRow.textContent = '📋 登记在册角色（' + castNames.length + '）：' + castNames.join('、');
      charCard.appendChild(castRow);
    }

    if (!chars.length) {
      charCard.appendChild(el('div', 'empty', '还没有角色卡。点击「＋ 新建角色卡」创建，或让 AI 批量生成。'));
    } else {
      var charList = el('div', 'item-list');
      chars.forEach(function (c) {
        var fold = el('details', 'fold');
        var sum = el('summary');
        sum.innerHTML = '👤 <b>' + c.name + '</b> ';
        sum.appendChild(pill(c.chars + ' 字', 'm'));
        fold.appendChild(sum);

        var cActs = el('div', 'btns');
        cActs.style.marginBottom = '8px';
        cActs.appendChild(btn('✎ 编辑「' + c.name + '」角色卡', 'sm pri', function () {
          askEditCharacter(c.name, c.text);
        }));
        fold.appendChild(cActs);
        fold.appendChild(el('div', 'md-box prose', c.text));
        charList.appendChild(fold);
      });
      charCard.appendChild(charList);
    }
    container.appendChild(charCard);
  }

  /* ────────────────────────────────────────────────────────────────
   * Tab 3：📖 世界书 CRUD · 世界硬规则 · 故事承诺书 · 语言基因 · 术语表
   * ──────────────────────────────────────────────────────────────── */
  function renderTabWorldbook(container) {
    var name = state.curBook;
    var elData = state.elements || {};
    var settings = elData.settings || {};
    var wbList = settings.worldbook || [];
    var rules = settings.worldRules || [];
    var glossary = settings.glossary || [];
    var prefs = settings.preferences || [];

    // 1. 世界书完整 CRUD 卡片
    var wbCard = el('div', 'card');
    var wbHead = el('div', 'card-head');
    var enabledCount = wbList.filter(function (e) { return e.enabled !== false; }).length;
    var wbTitle = el('div', 'card-title', '📖 世界书（按关键词/常驻自动注入上下文）');
    wbTitle.appendChild(pill(enabledCount + '/' + wbList.length + ' 条启用', 'g'));
    wbHead.appendChild(wbTitle);
    wbHead.appendChild(btn('＋ 新建世界书条目', 'sm pri', function () {
      askEditWorldbookEntry(null);
    }));
    wbCard.appendChild(wbHead);

    if (!wbList.length) {
      wbCard.appendChild(el('div', 'empty', '还没有世界书条目。世界书会在写章简报时按关键词或常驻自动注入，防止设定吃书。'));
    } else {
      var wbItems = el('div', 'item-list');
      wbList.forEach(function (en) {
        var fold = el('details', 'fold');
        if (!en.enabled) fold.style.opacity = '0.6';
        var sum = el('summary');
        sum.innerHTML = '<b>' + (en.name || en.id) + '</b> <span class="hint">(' + en.id + ')</span> ';
        if (en.always) sum.appendChild(pill('常驻注入', 'a'));
        if (!en.enabled) sum.appendChild(pill('已停用', 'r'));
        sum.appendChild(pill('P' + en.priority, 'm'));
        fold.appendChild(sum);

        if (en.keywords && en.keywords.length) {
          var kwRow = el('div', 'row');
          kwRow.style.marginBottom = '8px';
          kwRow.appendChild(el('span', 'hint', '触发词：'));
          en.keywords.forEach(function (k) { kwRow.appendChild(pill(k, 'n')); });
          fold.appendChild(kwRow);
        }

        var wActs = el('div', 'btns');
        wActs.style.marginBottom = '8px';
        wActs.appendChild(btn('✎ 编辑条目', 'sm pri', function () {
          askEditWorldbookEntry(en);
        }));
        wActs.appendChild(btn(en.enabled ? '⏸ 停用' : '▶ 启用', 'sm', function (_, b) {
          b.disabled = true;
          api('/api/worldbook/toggle', { book: name, id: en.id, enabled: !en.enabled }).then(function (r) {
            if (r && r.ok) {
              toast('✓ 已' + (!en.enabled ? '启用' : '停用') + '条目 ' + en.id, 'ok');
              openBook(name, 'worldbook');
            } else {
              b.disabled = false;
              toast('操作失败：' + ((r && r.error) || ''), 'err');
            }
          });
        }));
        wActs.appendChild(btn('🗑 删除', 'sm danger', function () {
          askConfirm('删除世界书条目「' + (en.name || en.id) + '」？', '删除后该条目的关键词与设定内容将不可恢复。', function () {
            return api('/api/worldbook/delete', { book: name, id: en.id }).then(function (r) {
              if (r && r.ok) { toast('已删除条目 ' + en.id, 'ok'); openBook(name, 'worldbook'); }
              else toast('删除失败：' + ((r && r.error) || ''), 'err');
            });
          });
        }));
        fold.appendChild(wActs);

        // 完整显示全文，不再截断 240 字！
        fold.appendChild(el('div', 'md-box prose', en.content || '（无内容）'));
        wbItems.appendChild(fold);
      });
      wbCard.appendChild(wbItems);
    }
    container.appendChild(wbCard);

    // 2. 故事承诺书 (设定/故事承诺书.md)
    var promCard = el('div', 'card');
    var promHead = el('div', 'card-head');
    var promTitle = el('div', 'card-title', '📜 故事承诺书（向读者承诺的核心爽点与雷区底线）');
    promTitle.appendChild(pill(settings.promise ? (settings.promise.length + ' 字') : '未填写', settings.promise ? 'g' : 'a'));
    promHead.appendChild(promTitle);
    var promBtns = el('div', 'btns');
    promBtns.appendChild(btn('✎ 编辑承诺书', 'sm pri', function () {
      askEditPromise(settings.promise || '');
    }));
    promBtns.appendChild(btn('⚡ 生成题材承诺模板', 'sm', function (_, b) {
      b.disabled = true;
      api('/api/call', { tool: 'novel_project', args: { action: 'promise_template', book: name } }).then(function (r) {
        b.disabled = false;
        if (r && r.ok && r.result && r.result.promiseTemplate) {
          var tpl = r.result.promiseTemplate;
          var lines = ['# 《' + name + '》故事承诺书（' + tpl.label + '）\n'];
          (tpl.items || []).forEach(function (it) {
            lines.push('- **' + it.label + '**：' + it.promise);
          });
          askEditPromise((settings.promise ? settings.promise + '\n\n' : '') + lines.join('\n'));
        } else toast('生成模板失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    promHead.appendChild(promBtns);
    promCard.appendChild(promHead);
    if (settings.promise) {
      var pFold = el('details', 'fold');
      pFold.open = true;
      pFold.appendChild(el('summary', null, '展开 / 收起故事承诺书全文'));
      pFold.appendChild(el('div', 'md-box prose', settings.promise));
      promCard.appendChild(pFold);
    } else {
      promCard.appendChild(el('div', 'hint', '故事承诺书写清「本书向读者承诺什么、绝不踩什么雷」，每次写章简报都会带入。'));
    }
    container.appendChild(promCard);

    // 3. 世界硬规则 (设定/世界规则.json) & 语言基因 (设定/语言基因.json)
    var ruleCard = el('div', 'card');
    var ruleHead = el('div', 'card-head');
    ruleHead.appendChild(el('div', 'card-title', '⚖️ 世界硬规则（' + rules.length + ' 条）与语言基因'));
    ruleCard.appendChild(ruleHead);
    if (rules.length) {
      var rFold = el('details', 'fold');
      rFold.appendChild(el('summary', null, '查看 ' + rules.length + ' 条世界硬规则（设定铁律）'));
      rFold.appendChild(el('pre', null, JSON.stringify(rules, null, 2)));
      ruleCard.appendChild(rFold);
    }
    if (settings.voiceProfile) {
      var vFold = el('details', 'fold');
      vFold.style.marginTop = '8px';
      vFold.appendChild(el('summary', null, '🧬 查看语言基因（叙事腔调与角色声纹配置）'));
      vFold.appendChild(el('pre', null, JSON.stringify(settings.voiceProfile, null, 2)));
      ruleCard.appendChild(vFold);
    }
    if (!rules.length && !settings.voiceProfile) {
      ruleCard.appendChild(el('div', 'hint', '尚无世界硬规则或语言基因文件。'));
    }
    container.appendChild(ruleCard);

    // 4. 专有名词术语表 (novel_glossary) & 作者长期偏好 (novel_project preference)
    var glCard = el('div', 'card');
    var glHead = el('div', 'card-head');
    glHead.appendChild(el('div', 'card-title', '🔤 术语表（' + glossary.length + '）与作者长期偏好（' + prefs.length + '）'));
    var glBtns = el('div', 'btns');
    glBtns.appendChild(btn('＋ 添加术语', 'sm', function () { askAddGlossary(); }));
    glBtns.appendChild(btn('＋ 添加作者偏好', 'sm', function () { askAddPreference(); }));
    glHead.appendChild(glBtns);
    glCard.appendChild(glHead);

    if (glossary.length) {
      var gList = el('div', 'item-list');
      glossary.forEach(function (g) {
        var r = el('div', 'list-row');
        r.appendChild(pill(g.term || g.name || '术语', 'n'));
        var def = el('span', null, g.definition || g.desc || '');
        def.style.flex = '1';
        def.style.fontSize = '12px';
        r.appendChild(def);
        r.appendChild(btn('🗑', 'sm ghost', function () {
          api('/api/call', { tool: 'novel_glossary', args: { action: 'remove', book: name, term: g.term || g.name } }).then(function () {
            toast('已移除术语', 'ok'); openBook(name, 'worldbook');
          });
        }));
        gList.appendChild(r);
      });
      glCard.appendChild(gList);
    }
    if (prefs.length) {
      var pList = el('div', 'item-list');
      pList.style.marginTop = '8px';
      prefs.forEach(function (pf) {
        var r = el('div', 'list-row');
        r.appendChild(pill('作者偏好', 'a'));
        var txt = el('span', null, pf.text || JSON.stringify(pf));
        txt.style.flex = '1';
        txt.style.fontSize = '12px';
        r.appendChild(txt);
        if (pf.id) {
          r.appendChild(btn('🗑', 'sm ghost', function () {
            api('/api/call', { tool: 'novel_project', args: { action: 'preference', book: name, preferenceId: pf.id, confirmed: true } }).then(function () {
              toast('已删除该条偏好', 'ok'); openBook(name, 'worldbook');
            });
          }));
        }
        pList.appendChild(r);
      });
      glCard.appendChild(pList);
    }
    if (!glossary.length && !prefs.length) {
      glCard.appendChild(el('div', 'hint', '可添加专有名词标准写法（防错别字）以及经你确认的本书长期创作偏好。'));
    }
    container.appendChild(glCard);
  }

  /* ────────────────────────────────────────────────────────────────
   * Tab 4：✍️ 章节目录 · 🎧 语音听书连播 · 在线稿纸编辑器
   * ──────────────────────────────────────────────────────────────── */
  function renderTabChapters(container) {
    var name = state.curBook;
    var chapters = state.chapters || [];
    var d = state.detail || {};

    // 1. 🎧 语音听书控制卡 (Web Speech API)
    var tts = state.tts;
    var playing = tts.status === 'playing';
    var paused = tts.status === 'paused';
    var startNo = tts.currentNo || (chapters[0] && chapters[0].n) || 1;

    var ttsCard = el('div', 'card ' + (playing || paused ? 'accent' : 'inset'));
    var ttsRow = el('div', 'row');
    ttsRow.appendChild(el('span', 'card-title', '🎧 章节听书连播'));
    if (chapters.length > 0) {
      if (!playing && !paused) {
        ttsRow.appendChild(btn('▶ 从第 ' + startNo + ' 章开始听', 'sm pri', function () { ttsPlayFrom(startNo); }));
      } else if (playing) {
        ttsRow.appendChild(btn('⏸ 暂停', 'sm pri', function () { ttsPause(); }));
      } else {
        ttsRow.appendChild(btn('▶ 继续', 'sm pri', function () { ttsResume(); }));
      }
      ttsRow.appendChild(btn('⏹ 停止', 'sm', function () { ttsStop(); renderDetailView(); }));

      var rateSel = el('select');
      rateSel.style.padding = '3px 8px';
      rateSel.style.fontSize = '11.5px';
      [1.0, 1.15, 1.25, 1.5, 1.75, 2.0].forEach(function (r) {
        var o = el('option', null, r + 'x 语速');
        o.value = String(r);
        if (Math.abs(tts.rate - r) < 0.05) o.selected = true;
        rateSel.appendChild(o);
      });
      rateSel.addEventListener('change', function () {
        state.tts.rate = Number(rateSel.value) || 1.15;
      });
      ttsRow.appendChild(rateSel);
    }
    var ttsSpacer = el('span');
    ttsSpacer.style.flex = '1';
    ttsRow.appendChild(ttsSpacer);
    ttsRow.appendChild(el('span', 'hint', playing || paused ? ('♪ 正在朗读：第 ' + tts.currentNo + ' 章' + (paused ? '（已暂停）' : '')) : '读完一章自动接下一章'));
    ttsCard.appendChild(ttsRow);
    container.appendChild(ttsCard);

    // 2. 章节目录列表
    var dirCard = el('div', 'card');
    var dirHead = el('div', 'card-head');
    dirHead.appendChild(el('div', 'card-title', '📑 章节目录（共 ' + chapters.length + ' 章）'));
    var nextWriteNo = chapters.length ? (chapters[chapters.length - 1].n + 1) : 1;
    dirHead.appendChild(btn('🤖 让 AI 写第 ' + nextWriteNo + ' 章', 'sm accent', function () {
      sendToAgent('请为《' + name + '》撰写第 ' + nextWriteNo + ' 章：先检查并批准细纲，调用 novel_briefing (chapter: ' + nextWriteNo + ') 获取写前简报，写完正文后调 novel_write_chapter 落盘并更新账本。', '写第 ' + nextWriteNo + ' 章');
    }));
    dirCard.appendChild(dirHead);

    if (!chapters.length) {
      dirCard.appendChild(el('div', 'empty', '还没有已保存的正文章节。你可以在下方「在线稿纸编辑器」直接撰写保存，或点右上角让 AI 写第 1 章。'));
    } else {
      var chList = el('div', 'item-list');
      chapters.forEach(function (c) {
        var isCurTts = tts.currentNo === c.n && (playing || paused);
        var isCurEdit = state.editorChapterNo === c.n;
        var row = el('div', 'list-row' + (isCurEdit || isCurTts ? ' active' : ''));
        row.appendChild(pill('第 ' + c.n + ' 章', 'a'));
        var tSpan = el('span', null, c.title || ('第 ' + c.n + ' 章'));
        tSpan.style.flex = '1';
        tSpan.style.fontWeight = '600';
        tSpan.style.cursor = 'pointer';
        tSpan.addEventListener('click', function () { openChapterReaderModal(c.n); });
        row.appendChild(tSpan);

        if (isCurTts) row.appendChild(pill('♪ 朗读中', 'a'));
        if (c.chars) row.appendChild(pill(c.chars + ' 字', 'n'));
        if (c.version) row.appendChild(pill('v' + c.version, 'g'));

        row.appendChild(btn('📖 阅读', 'sm ghost', function () { openChapterReaderModal(c.n); }));
        row.appendChild(btn('✎ 编辑', 'sm', function () { loadChapterIntoEditor(c.n, true); }));
        row.appendChild(btn('▶ 听', 'sm ghost', function () { ttsPlayFrom(c.n); }));
        chList.appendChild(row);
      });
      dirCard.appendChild(chList);
    }
    container.appendChild(dirCard);

    // 3. ✍️ 在线稿纸编辑器（完整移植原仓库 editBlock + 审稿病灶项 + 前章影响清单）
    var edCard = el('div', 'card');
    edCard.id = 'editorCard';
    var edHead = el('div', 'card-head');
    var edTitleRow = el('div', 'row');
    edTitleRow.appendChild(el('span', 'card-title', '✍️ 在线稿纸编辑器'));

    var chSelect = el('select');
    var maxOption = Math.max(1, nextWriteNo);
    for (var no = 1; no <= maxOption; no++) {
      var ex = chapters.find(function (x) { return x.n === no; });
      var opt = el('option', null, '第 ' + no + ' 章' + (ex ? (' · ' + ex.title + ' (v' + ex.version + ')') : ' (新章)'));
      opt.value = String(no);
      if (no === state.editorChapterNo) opt.selected = true;
      chSelect.appendChild(opt);
    }
    chSelect.addEventListener('change', function () {
      var targetNo = Number(chSelect.value);
      if (state.editorModified && !confirm('当前章节有未保存的修改，确定丢弃并切换章节吗？')) {
        chSelect.value = String(state.editorChapterNo);
        return;
      }
      loadChapterIntoEditor(targetNo, false);
    });
    edTitleRow.appendChild(chSelect);
    edHead.appendChild(edTitleRow);

    var liveCountPill = pill('0 字', 'm');
    edHead.appendChild(liveCountPill);
    edCard.appendChild(edHead);

    var titleInputRow = el('div', 'row');
    titleInputRow.style.marginBottom = '8px';
    var chTitleInput = el('input');
    chTitleInput.placeholder = '章节标题（如：玫瑰与灰烬）…';
    chTitleInput.value = state.editorTitle;
    chTitleInput.style.flex = '1';
    chTitleInput.addEventListener('input', function () {
      state.editorTitle = chTitleInput.value;
      state.editorModified = true;
    });
    titleInputRow.appendChild(chTitleInput);
    titleInputRow.appendChild(btn('📋 查看写前简报 (briefing)', 'sm', function (_, b) {
      b.disabled = true; b.textContent = '生成简报…';
      api('/api/call', { tool: 'novel_briefing', args: { book: name, chapter: state.editorChapterNo } }).then(function (r) {
        b.disabled = false; b.textContent = '📋 查看写前简报 (briefing)';
        if (r && r.ok) showJsonModal('📋 第 ' + state.editorChapterNo + ' 章写前简报', r.result);
        else toast('获取简报失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    edCard.appendChild(titleInputRow);

    // 门禁拦截提示区
    if (state.saveBlockedReason) {
      var blkBox = el('div', 'card danger');
      blkBox.style.marginBottom = '10px';
      blkBox.appendChild(el('div', 'card-title err-text', '🛑 门禁拦截提示'));
      blkBox.appendChild(el('div', 'md-box prose', state.saveBlockedReason));
      var blkActs = el('div', 'btns');
      blkActs.style.marginTop = '8px';
      blkActs.appendChild(btn('⚠ 仍要保存（跳过内容门禁·记审计）', 'sm accent', function (_, b) {
        saveEditorChapter({ force: true }, b);
      }));
      blkActs.appendChild(btn('📝 存为草稿（跳过字数与门禁校验）', 'sm', function (_, b) {
        saveEditorChapter({ rawDraft: true }, b);
      }));
      blkBox.appendChild(blkActs);
      edCard.appendChild(blkBox);
    }

    var ta = el('textarea', 'manuscript');
    ta.placeholder = '在此输入或编辑第 ' + state.editorChapterNo + ' 章正文…（目标字数区间：' + (d.charMin || 2000) + '–' + (d.charMax || 4000) + ' 字）';
    ta.value = state.editorText;
    var updateCharBadge = function () {
      var len = ta.value.replace(/\s+/g, '').length;
      var minC = d.charMin || 2000;
      var maxC = d.charMax || 4000;
      liveCountPill.textContent = len + ' 字 (目标 ' + minC + '–' + maxC + ')' + (state.editorModified ? ' · 未保存' : '');
      liveCountPill.className = 'pill ' + (len >= minC && len <= maxC ? 'g' : len > 0 ? 'a' : 'm');
    };
    updateCharBadge();
    ta.addEventListener('input', function () {
      state.editorText = ta.value;
      state.editorModified = (ta.value !== state.editorBaseline);
      updateCharBadge();
    });
    edCard.appendChild(ta);

    // 编辑器底部动作栏
    var edActs = el('div', 'btns');
    edActs.style.marginTop = '10px';
    edActs.appendChild(btn('💾 门禁保存 (生成新版本)', 'pri', function (_, b) {
      saveEditorChapter({ force: false, rawDraft: false }, b);
    }));
    edActs.appendChild(btn('📝 直接存草稿', '', function (_, b) {
      saveEditorChapter({ rawDraft: true }, b);
    }, '不卡字数下限与内容门禁，直接保存当前草稿'));
    edActs.appendChild(btn('☑ 审稿病灶项', '', function (_, b) {
      loadEditorReviewIssues(b);
    }));
    edActs.appendChild(btn('↗ 前章影响清单', '', function (_, b) {
      loadEditorImpact(b);
    }));
    edActs.appendChild(btn('🧹 本章去 AI 味扫描', '', function (_, b) {
      if (!state.editorText.trim()) { toast('编辑器中没有正文可扫描', 'err'); return; }
      b.disabled = true;
      api('/api/call', { tool: 'novel_noai_scan', args: { book: name, chapter: state.editorChapterNo, text: state.editorText } }).then(function (r) {
        b.disabled = false;
        if (r && r.ok) showJsonModal('🧹 第 ' + state.editorChapterNo + ' 章去 AI 味扫描报告', r.result);
        else toast('扫描失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    edActs.appendChild(btn('✨ 让 AI 润色本章', 'accent', function () {
      sendToAgent('请对《' + name + '》第 ' + state.editorChapterNo + ' 章进行润色：先调用 novel_polish (action: "analyze", chapter: ' + state.editorChapterNo + ') 获取病灶，改写后调用 novel_polish (action: "submit") 或 novel_propose 提交修订提案。', '润色第 ' + state.editorChapterNo + ' 章');
    }));
    edCard.appendChild(edActs);

    // 审稿病灶项面板
    if (state.reviewIssues) {
      var revBox = el('div', 'card inset');
      revBox.style.marginTop = '10px';
      var revHead = el('div', 'card-head');
      revHead.appendChild(el('div', 'card-title', '☑ 本章自动审稿病灶项（共 ' + state.reviewIssues.length + ' 条）'));
      revHead.appendChild(btn('✕ 收起', 'sm ghost', function () { state.reviewIssues = null; renderDetailView(); }));
      revBox.appendChild(revHead);
      if (!state.reviewIssues.length) {
        revBox.appendChild(el('div', 'hint ok-text', '✓ 未发现明显句式/节奏病灶项'));
      } else {
        var rList = el('div', 'item-list');
        state.reviewIssues.forEach(function (iss) {
          var r = el('div', 'list-row');
          r.appendChild(pill(iss.status === 'resolved' ? '已解决' : '待处理', iss.status === 'resolved' ? 'g' : 'a'));
          var body = el('div');
          body.style.flex = '1';
          body.style.fontSize = '12px';
          body.textContent = '¶' + (iss.paragraph || '全章') + '：' + (iss.issues || []).join('；');
          if (iss.quote) {
            var q = el('div', 'hint', '引文：「' + String(iss.quote).slice(0, 100) + '」');
            body.appendChild(q);
          }
          r.appendChild(body);
          var nextStatus = iss.status === 'resolved' ? 'open' : 'resolved';
          r.appendChild(btn(iss.status === 'resolved' ? '重开' : '✓ 标为解决', 'sm', function (_, b) {
            b.disabled = true;
            api('/api/chapter/annotation-status', { book: name, n: state.editorChapterNo, id: iss.id, status: nextStatus }).then(function (res) {
              if (res && res.ok) { iss.status = nextStatus; renderDetailView(); }
              else { b.disabled = false; toast('更新失败', 'err'); }
            });
          }));
          rList.appendChild(r);
        });
        revBox.appendChild(rList);
      }
      edCard.appendChild(revBox);
    }

    // 前章影响清单面板
    if (state.impactReport) {
      var impBox = el('div', 'card inset');
      impBox.style.marginTop = '10px';
      var impHead = el('div', 'card-head');
      impHead.appendChild(el('div', 'card-title', '↗ 前章修改影响清单（' + (state.impactReport.affected ? state.impactReport.affected.length : 0) + ' 章需复核）'));
      impHead.appendChild(btn('✕ 收起', 'sm ghost', function () { state.impactReport = null; renderDetailView(); }));
      impBox.appendChild(impHead);
      if (state.impactReport.notice) impBox.appendChild(el('div', 'hint', state.impactReport.notice));
      (state.impactReport.affected || []).forEach(function (af) {
        impBox.appendChild(el('div', 'warn-text', '· 第 ' + af.chapter + ' 章《' + af.title + '》：' + (af.reasons || []).join('；')));
      });
      edCard.appendChild(impBox);
    }

    container.appendChild(edCard);

    // 首次进入该 Tab 时自动加载当前选定章节的正文
    if (!state.editorModified && state.editorBaseline === '' && chapters.some(function (x) { return x.n === state.editorChapterNo; })) {
      loadChapterIntoEditor(state.editorChapterNo, false);
    }
  }

  function loadChapterIntoEditor(no, scrollToEditor) {
    state.editorChapterNo = no;
    state.saveBlockedReason = '';
    state.reviewIssues = null;
    state.impactReport = null;
    api('/api/chapter', { book: state.curBook, n: no }).then(function (d) {
      state.editorTitle = (d && d.title) || ('第 ' + no + ' 章');
      state.editorText = (d && d.text) || '';
      state.editorBaseline = state.editorText;
      state.editorVersion = (d && d.version) || 0;
      state.editorModified = false;
      renderDetailView();
      if (scrollToEditor) {
        var ed = document.getElementById('editorCard');
        if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  function saveEditorChapter(opts, triggerBtn) {
    if (!state.editorText.trim()) { toast('正文内容不能为空', 'err'); return; }
    var oldTxt = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.textContent = '保存中…'; }
    api('/api/chapter/save', {
      book: state.curBook,
      n: state.editorChapterNo,
      title: state.editorTitle,
      text: state.editorText,
      force: opts && opts.force === true,
      rawDraft: opts && opts.rawDraft === true
    }).then(function (d) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = oldTxt; }
      if (d && d.ok) {
        var r = d.result || {};
        state.saveBlockedReason = '';
        state.editorBaseline = state.editorText;
        state.editorModified = false;
        if (r.impact) state.impactReport = r.impact;
        toast('✓ 已保存第 ' + state.editorChapterNo + ' 章 v' + r.version + '（' + r.chars + ' 字）', 'ok');
        openBook(state.curBook, 'chapters');
      } else if (d && d.gateRejected) {
        state.saveBlockedReason = d.error || '未通过内容门禁';
        renderDetailView();
        toast('⚠ 保存被门禁拦截，请查看拦截原因或选择强制保存', 'err');
      } else {
        toast('保存失败：' + ((d && d.error) || '未知错误'), 'err');
      }
    }).catch(function (e) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = oldTxt; }
      toast('保存失败：' + e.message, 'err');
    });
  }

  function loadEditorReviewIssues(triggerBtn) {
    if (triggerBtn) triggerBtn.disabled = true;
    api('/api/chapter/review-issues', { book: state.curBook, n: state.editorChapterNo, text: state.editorText }).then(function (d) {
      if (triggerBtn) triggerBtn.disabled = false;
      if (d && d.ok) {
        state.reviewIssues = (d.result && d.result.issues) || [];
        renderDetailView();
      } else {
        toast('获取审稿项失败：' + ((d && d.error) || ''), 'err');
      }
    });
  }

  function loadEditorImpact(triggerBtn) {
    if (triggerBtn) triggerBtn.disabled = true;
    api('/api/chapter/impact', { book: state.curBook, n: state.editorChapterNo }).then(function (d) {
      if (triggerBtn) triggerBtn.disabled = false;
      if (d && d.ok) {
        state.impactReport = d.result;
        renderDetailView();
      } else {
        toast('获取影响清单失败：' + ((d && d.error) || ''), 'err');
      }
    });
  }

  function openChapterReaderModal(n) {
    api('/api/chapter', { book: state.curBook, n: n }).then(function (d) {
      if (d.error) { toast(d.error, 'err'); return; }
      var box = el('div', 'modal');
      var card = el('div', 'modal-card wide');
      var hd = el('div', 'modal-head');
      hd.appendChild(el('h3', null, '📖 第 ' + d.n + ' 章 · ' + (d.title || '') + (d.version ? ' (v' + d.version + ' · ' + d.chars + '字)' : '')));
      var hBtns = el('div', 'btns');
      hBtns.appendChild(btn('▶ 朗读本章', 'sm accent', function () { box.remove(); ttsPlayFrom(d.n); }));
      hBtns.appendChild(btn('✎ 载入编辑器', 'sm pri', function () { box.remove(); loadChapterIntoEditor(d.n, true); }));
      hBtns.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
      hd.appendChild(hBtns);
      card.appendChild(hd);
      var pre = el('div', 'md-box prose');
      pre.style.maxHeight = '65vh';
      pre.textContent = d.text || '（本章暂无正文文件）';
      card.appendChild(pre);
      box.appendChild(card);
      box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
      document.body.appendChild(box);
    });
  }

  /* ────────────────────────────────────────────────────────────────
   * Tab 5：⏳ 账本时间线 · 伏笔追踪 · 修订提案三路合并 · 档案抽取审批
   * ──────────────────────────────────────────────────────────────── */
  function renderTabLedger(container) {
    var name = state.curBook;
    var elData = state.elements || {};
    var facts = elData.facts || [];
    var foreshadows = elData.foreshadows || [];
    var relations = elData.relations || [];
    var arcs = elData.arcs || [];
    var pledges = elData.pledges || [];
    var cognition = elData.cognition || [];
    var ladders = elData.ladders || [];
    var pendingProps = (state.proposals || []).filter(function (p) { return p.status === 'pending' || p.status === 'superseded'; });
    var extProps = (state.extractionProposals || []).filter(function (p) {
      return (p.items || []).some(function (it) { return it.status === 'pending'; });
    });

    // 1. 待批准修订提案 & 逐段三路合并 (移植原仓库 proposalsBlock + ProposalMergeView)
    var propCard = el('div', 'card ' + (pendingProps.length > 0 ? 'warn' : ''));
    var propHead = el('div', 'card-head');
    var propTitle = el('div', 'card-title', '📝 待批准修订提案（模型改稿须经你批准才生成新版本）');
    propTitle.appendChild(pill(pendingProps.length + ' 待批', pendingProps.length > 0 ? 'a' : 'm'));
    propHead.appendChild(propTitle);
    propHead.appendChild(btn('↻ 刷新提案', 'sm', function () { openBook(name, 'ledger'); }));
    propCard.appendChild(propHead);

    if (!pendingProps.length) {
      propCard.appendChild(el('div', 'hint', '当前没有待批准的章节修订提案。在会话中调用 novel_propose 或 novel_polish submit 提交的改稿会出现在这里。'));
    } else {
      var pList = el('div', 'item-list');
      pendingProps.forEach(function (p) {
        var pBox = el('div', 'card inset');
        var pTop = el('div', 'row');
        var pInfo = el('span', null, '第 ' + p.chapter + ' 章 · ' + (p.title || '') + ' (' + p.id + ')');
        pInfo.style.fontWeight = '650';
        pInfo.style.flex = '1';
        pTop.appendChild(pInfo);
        if (p.status === 'superseded') pTop.appendChild(pill('已陈旧', 'r'));
        pTop.appendChild(btn('👁 查看 & 三路合并', 'sm', function () { openProposalModal(p); }));
        if (p.status !== 'superseded') {
          pTop.appendChild(btn('✓ 直接应用', 'sm pri', function (_, b) {
            b.disabled = true; b.textContent = '应用中…';
            api('/api/proposal/apply', { book: name, id: p.id }).then(function (r) {
              if (r && r.ok) {
                toast('✓ 已应用提案 ' + p.id + '（生成第 ' + r.result.chapter + ' 章 v' + r.result.version + '）', 'ok');
                openBook(name, 'ledger');
              } else {
                b.disabled = false; b.textContent = '✓ 直接应用';
                toast('应用失败：' + ((r && r.error) || ''), 'err');
              }
            });
          }));
        }
        pTop.appendChild(btn('✕ 丢弃', 'sm danger', function (_, b) {
          b.disabled = true;
          api('/api/proposal/discard', { book: name, id: p.id }).then(function (r) {
            if (r && r.ok) { toast('已丢弃提案 ' + p.id, 'ok'); openBook(name, 'ledger'); }
            else { b.disabled = false; toast('丢弃失败：' + ((r && r.error) || ''), 'err'); }
          });
        }));
        pBox.appendChild(pTop);
        if (p.reason || p.preview) {
          pBox.appendChild(el('div', 'hint', p.reason || p.preview));
        }
        pList.appendChild(pBox);
      });
      propCard.appendChild(pList);
    }
    container.appendChild(propCard);

    // 2. 档案抽取提案审批 (移植原仓库 ExtractionProposalView)
    if (extProps.length > 0) {
      var extCard = el('div', 'card accent');
      extCard.appendChild(el('div', 'card-title', '🧩 档案抽取提案（人物 / 世界书候选审批）'));
      extProps.forEach(function (ep) {
        var epBox = el('div', 'card inset');
        epBox.style.marginTop = '8px';
        var pendingItems = (ep.items || []).filter(function (it) { return it.status === 'pending'; });
        epBox.appendChild(el('div', 'card-title', ep.id + ' · 第 ' + ep.from + '–' + ep.to + ' 章（' + pendingItems.length + ' 项待审）'));
        var checks = [];
        pendingItems.forEach(function (it) {
          var row = el('div', 'list-row');
          row.style.marginTop = '6px';
          var cb = el('input');
          cb.type = 'checkbox';
          cb.checked = true;
          checks.push({ cb: cb, item: it });
          row.appendChild(cb);
          row.appendChild(pill(it.kind === 'character' ? '人物' : '世界书', 'n'));
          var info = el('div');
          info.style.flex = '1';
          info.innerHTML = '<b>' + it.name + '</b>：' + it.content + '<div class="hint">原文证据：' + (it.quote || '') + '</div>';
          row.appendChild(info);
          epBox.appendChild(row);
        });
        var applyBtn = btn('✓ 应用勾选项入库', 'sm pri', function (_, b) {
          var chosen = checks.filter(function (x) { return x.cb.checked; }).map(function (x) {
            return {
              id: x.item.id,
              name: x.item.name,
              content: x.item.content,
              aliases: x.item.aliases || [],
              keywords: x.item.keywords || [],
              always: x.item.always === true,
              priority: x.item.priority || 50
            };
          });
          if (!chosen.length) { toast('请至少勾选一项', 'err'); return; }
          b.disabled = true;
          api('/api/extraction/apply', { book: name, id: ep.id, items: chosen }).then(function (r) {
            if (r && r.ok) { toast('✓ 已应用 ' + r.result.count + ' 条档案候选', 'ok'); openBook(name, 'ledger'); }
            else { b.disabled = false; toast('应用失败：' + ((r && r.error) || ''), 'err'); }
          });
        });
        applyBtn.style.marginTop = '8px';
        epBox.appendChild(applyBtn);
        extCard.appendChild(epBox);
      });
      container.appendChild(extCard);
    }

    // 3. 🪡 伏笔追踪台账（支持埋设伏笔 + 一键回收伏笔！）
    var fhCard = el('div', 'card');
    var fhHead = el('div', 'card-head');
    var fhTitle = el('div', 'card-title', '🪡 伏笔追踪台账');
    fhTitle.appendChild(pill('共 ' + foreshadows.length + ' 条', 'n'));
    fhHead.appendChild(fhTitle);
    fhHead.appendChild(btn('＋ 埋设新伏笔', 'sm pri', function () { askAddForeshadow(); }));
    fhCard.appendChild(fhHead);

    if (!foreshadows.length) {
      fhCard.appendChild(el('div', 'empty', '还没有登记伏笔。写章埋下的伏笔会在此追踪回收进度，超期未收会自动预警。'));
    } else {
      var maxWritten = state.chapters.length ? state.chapters[state.chapters.length - 1].n : 0;
      var fhList = el('div', 'item-list');
      foreshadows.forEach(function (f) {
        var paid = Number.isInteger(f.payoffChapter) || f.status === 'paid' || f.status === 'resolved';
        var overdue = !paid && Number.isInteger(f.plan) && maxWritten > f.plan;
        var r = el('div', 'list-row');
        r.appendChild(pill(f.id || '伏笔', 'm'));
        r.appendChild(pill(paid ? ('✓ 第' + (f.payoffChapter || '?') + '章已收') : overdue ? ('⚠ 超期 (计划第' + f.plan + '章)') : ('未收 (计划第' + (f.plan || '?') + '章)'), paid ? 'g' : overdue ? 'r' : 'a'));
        var desc = el('span', null, (f.setup || f.description || '') + '（第 ' + (f.chapter || '?') + ' 章埋）');
        desc.style.flex = '1';
        desc.style.fontSize = '12px';
        r.appendChild(desc);
        if (!paid && f.id) {
          r.appendChild(btn('✓ 标记回收', 'sm ok', function () { askPayoffForeshadow(f.id); }));
        }
        fhList.appendChild(r);
      });
      fhCard.appendChild(fhList);
    }
    container.appendChild(fhCard);

    // 4. 🕰 事实账本时间线 (移植原仓库 timelineBlock)
    var tlCard = el('div', 'card');
    var tlHead = el('div', 'card-head');
    var tlTitle = el('div', 'card-title', '🕰 事实账本时间线（谁在哪章变成了什么状态）');
    tlTitle.appendChild(pill(facts.length + ' 条事实', 'g'));
    tlHead.appendChild(tlTitle);
    tlHead.appendChild(btn('＋ 补录事实', 'sm pri', function () { askAddFact(); }));
    tlCard.appendChild(tlHead);

    if (!facts.length) {
      tlCard.appendChild(el('div', 'empty', '事实账本还是空的。写章时状态变化会自动记入时间线，防止死人复活或物品瞬移。'));
    } else {
      var byCh = {};
      facts.forEach(function (f) {
        var no = f.chapter || 0;
        if (!byCh[no]) byCh[no] = [];
        byCh[no].push(f);
      });
      var chKeys = Object.keys(byCh).map(Number).sort(function (a, b) { return a - b; });
      var tlWrap = el('div', 'col');
      chKeys.forEach(function (no, idx) {
        var grp = el('div', 'tl-group');
        var axis = el('div', 'tl-axis');
        axis.appendChild(el('div', 'tl-dot'));
        if (idx < chKeys.length - 1) axis.appendChild(el('div', 'tl-line'));
        grp.appendChild(axis);

        var body = el('div', 'tl-body');
        body.appendChild(el('div', 'hint', no > 0 ? ('第 ' + no + ' 章') : '初始设定'));
        byCh[no].forEach(function (f) {
          var line = el('div', 'row');
          line.style.fontSize = '12px';
          line.style.marginTop = '3px';
          line.appendChild(pill(f.entity || '实体', 'n'));
          line.appendChild(el('span', 'hint', (f.key || '状态') + ' →'));
          var val = el('span', null, String(f.value ?? ''));
          val.style.fontWeight = '600';
          line.appendChild(val);
          body.appendChild(line);
        });
        grp.appendChild(body);
        tlWrap.appendChild(grp);
      });
      tlCard.appendChild(tlWrap);
    }
    container.appendChild(tlCard);

    // 5. 关系 / 弧线 / 叙事契约 / 认知 / 进度阶梯 汇总折叠卡
    var subCard = el('div', 'card');
    subCard.appendChild(el('div', 'card-title', '🔗 关系 (' + relations.length + ') · 📈 弧线 (' + arcs.length + ') · 📝 契约 (' + pledges.length + ') · 🧠 认知 (' + cognition.length + ') · 🪜 阶梯 (' + ladders.length + ')'));
    var subCol = el('div', 'col');
    subCol.style.marginTop = '10px';

    var addSubFold = function (title, arr, renderItem) {
      var f = el('details', 'fold');
      f.appendChild(el('summary', null, title + '（' + arr.length + ' 条）'));
      if (!arr.length) f.appendChild(el('div', 'hint', '暂无记录'));
      else {
        var list = el('div', 'item-list');
        arr.forEach(function (it) { list.appendChild(renderItem(it)); });
        f.appendChild(list);
      }
      subCol.appendChild(f);
    };

    addSubFold('🔗 人物关系台账', relations, function (r) {
      return el('div', 'list-row', (r.a || '?') + ' ⇄ ' + (r.b || '?') + ' [' + (r.relation || r.dimension || '关系') + ']：' + (r.value || '') + '（第 ' + (r.chapter || '?') + ' 章）');
    });
    addSubFold('📈 角色弧线台账', arcs, function (a) {
      return el('div', 'list-row', (a.character || '?') + ' · ' + (a.dimension || '') + '：' + (a.value || '') + (a.trend ? ' (' + a.trend + ')' : '') + '（第 ' + (a.chapter || '?') + ' 章）');
    });
    addSubFold('📝 叙事契约台账', pledges, function (pg) {
      return el('div', 'list-row', '[' + (pg.status || 'open') + '] ' + (pg.statement || pg.subject || pg.id || '') + (pg.deadlineChapter ? '（到期第 ' + pg.deadlineChapter + ' 章）' : ''));
    });
    addSubFold('🧠 角色认知台账', cognition, function (c) {
      return el('div', 'list-row', (c.subject || '?') + (c.verb === 'doesNotKnow' ? ' 不知道 ' : ' 知道 ') + '「' + (c.info || '') + '」（第 ' + (c.chapter || '?') + ' 章）');
    });
    addSubFold('🪜 进度阶梯台账', ladders, function (l) {
      return el('div', 'list-row', (l.name || l.id || '阶梯') + '：共 ' + ((l.rungs && l.rungs.length) || 0) + ' 级台阶');
    });

    subCard.appendChild(subCol);
    container.appendChild(subCard);
  }

  /* 提案详情与逐段三路合并弹窗 (ProposalMergeView) */
  function openProposalModal(p) {
    var name = state.curBook;
    api('/api/proposal/detail', { book: name, id: p.id }).then(function (d) {
      if (!d || !d.ok) { toast('读取提案失败：' + ((d && d.error) || ''), 'err'); return; }
      var data = d.result;
      var box = el('div', 'modal');
      var card = el('div', 'modal-card wide');
      var hd = el('div', 'modal-head');
      hd.appendChild(el('h3', null, '📝 提案详情与逐段合并 · ' + p.id + '（第 ' + data.chapter + ' 章）'));
      hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
      card.appendChild(hd);

      if (data.reason) card.appendChild(el('div', 'modal-note', '修订说明：' + data.reason));

      var merge = data.mergePreview;
      var selections = {};
      if (merge && merge.rows) {
        var changed = merge.rows.filter(function (r) { return r.status !== 'unchanged'; });
        card.appendChild(el('div', 'card-title', '⇄ 逐段三路对比（共 ' + changed.length + ' 处差异，' + merge.conflicts + ' 处冲突）'));

        var diffList = el('div', 'col');
        diffList.style.maxHeight = '48vh';
        diffList.style.overflowY = 'auto';

        changed.forEach(function (row) {
          selections[row.id] = row.defaultChoice;
          var rCard = el('div', 'card inset');
          var rHead = el('div', 'row');
          rHead.style.marginBottom = '6px';
          rHead.appendChild(pill(row.id + (row.conflict ? ' · 冲突需人工选择' : ' · 差异块'), row.conflict ? 'r' : 'a'));

          var choiceBtns = [];
          [['base', '用原稿'], ['proposal', '用提案稿'], ['current', '用当前稿']].forEach(function (pair) {
            var ck = pair[0], lb = pair[1];
            var cb = btn((selections[row.id] === ck ? '✓ ' : '') + lb, 'sm' + (selections[row.id] === ck ? ' pri' : ''), function () {
              selections[row.id] = ck;
              choiceBtns.forEach(function (x) {
                x.b.className = 'btn sm' + (selections[row.id] === x.k ? ' pri' : '');
                x.b.textContent = (selections[row.id] === x.k ? '✓ ' : '') + x.l;
              });
            });
            choiceBtns.push({ k: ck, l: lb, b: cb });
            rHead.appendChild(cb);
          });
          rCard.appendChild(rHead);

          var grid = el('div', 'merge-grid');
          [['base', '原稿基线'], ['proposal', '提案修订稿'], ['current', '当前最新稿']].forEach(function (pair) {
            var col = el('div', 'merge-col');
            col.innerHTML = '<div class="hint" style="margin-bottom:4px"><b>' + pair[1] + '</b></div>';
            col.appendChild(document.createTextNode((row[pair[0]] || []).join('\n\n') || '（删除该段）'));
            grid.appendChild(col);
          });
          rCard.appendChild(grid);
          diffList.appendChild(rCard);
        });
        card.appendChild(diffList);
      } else {
        var pre = el('div', 'md-box prose');
        pre.style.maxHeight = '45vh';
        pre.textContent = data.content || '';
        card.appendChild(pre);
      }

      var acts = el('div', 'modal-actions');
      if (merge && merge.rows && Number.isInteger(data.latestVersion)) {
        acts.appendChild(btn('✓ 应用所选三路合并稿', 'pri', function (_, b) {
          b.disabled = true; b.textContent = '合并中…';
          api('/api/proposal/merge', {
            book: name,
            id: p.id,
            rows: merge.rows,
            selections: selections,
            currentVersion: data.latestVersion,
            currentHash: data.currentHash
          }).then(function (r) {
            if (r && r.ok) {
              box.remove();
              toast('✓ 已应用三路合并稿（第 ' + r.result.chapter + ' 章 v' + r.result.version + '）', 'ok');
              openBook(name, 'ledger');
            } else {
              b.disabled = false; b.textContent = '✓ 应用所选三路合并稿';
              toast('合并失败：' + ((r && r.error) || ''), 'err');
            }
          });
        }));
      }
      acts.appendChild(btn('✓ 直接应用完整提案稿', 'accent', function (_, b) {
        b.disabled = true;
        api('/api/proposal/apply', { book: name, id: p.id }).then(function (r) {
          if (r && r.ok) {
            box.remove();
            toast('✓ 已应用提案 ' + p.id, 'ok');
            openBook(name, 'ledger');
          } else {
            b.disabled = false;
            toast('应用失败：' + ((r && r.error) || ''), 'err');
          }
        });
      }));
      acts.appendChild(btn('✕ 丢弃提案', 'danger', function () {
        api('/api/proposal/discard', { book: name, id: p.id }).then(function () {
          box.remove();
          toast('已丢弃提案', 'ok');
          openBook(name, 'ledger');
        });
      }));
      card.appendChild(acts);
      box.appendChild(card);
      box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
      document.body.appendChild(box);
    });
  }

  /* ────────────────────────────────────────────────────────────────
   * Tab 6：🤖 AI 协同指令台 · 🔍 全书全文检索 · 📥 导入 · 📤 导出
   * ──────────────────────────────────────────────────────────────── */
  function renderTabIo(container) {
    var name = state.curBook;
    var chapters = state.chapters || [];
    var nextNo = chapters.length ? (chapters[chapters.length - 1].n + 1) : 1;
    var curNo = chapters.length ? chapters[chapters.length - 1].n : 1;

    // 1. 🤖 AI 写作与工程指令台
    var aiCard = el('div', 'card accent');
    aiCard.appendChild(el('div', 'card-title', '🤖 AI 写作与工程指令台（一键发送指令到当前 Antigravity 会话）'));
    aiCard.appendChild(el('div', 'hint', '点击下方任意任务按钮，面板会自动生成符合 dsh-novel-forge 门禁纪律的标准 Prompt 并直接发入你的对话（或复制到剪贴板）：'));

    var tasks = [
      {
        label: '🪶 写第 ' + nextNo + ' 章正文（标准门禁闭环）',
        cls: 'pri',
        prompt: '请为《' + name + '》撰写第 ' + nextNo + ' 章正文，严格执行小说锻炉流程：\n1. 检查第 ' + nextNo + ' 章细纲是否已建并批准（若未建请先调用 novel_outline save_chapter 与 approve）；\n2. 调用 novel_briefing (book: "' + name + '", chapter: ' + nextNo + ') 获取写前简报；\n3. 严格按简报字数口径、禁项与人物声纹创作正文；\n4. 调用 novel_write_chapter 提交落盘，并同步更新事实/关系/伏笔账本。'
      },
      {
        label: '📑 规划第 ' + nextNo + ' 章细纲',
        cls: '',
        prompt: '请为《' + name + '》规划第 ' + nextNo + ' 章的详细细纲（包含核心冲突、场景节拍、出场角色、禁止偏离项与章末钩子），并调用 novel_outline (action: "save_chapter", book: "' + name + '", chapter: ' + nextNo + ') 保存。'
      },
      {
        label: '🗺 生成/修订全书大纲',
        cls: '',
        prompt: '请检查《' + name + '》的设定与立意，生成或修订完整全书大纲（含主线架构与分卷规划），调用 novel_outline (action: "save_book", book: "' + name + '") 保存。'
      },
      {
        label: '👤 补全/深化角色卡与声纹',
        cls: '',
        prompt: '请检查《' + name + '》的角色名录与大纲，为缺失或单薄的角色调用 novel_character (action: "save", book: "' + name + '") 编写丰满的人物卡与声纹特征。'
      },
      {
        label: '📖 扩充世界书与硬规则',
        cls: '',
        prompt: '请根据《' + name + '》的世界观设定，调用 novel_worldbook (action: "add", book: "' + name + '") 补充关键地点、势力、力量体系条目，并用 rules_add 登记核心设定铁律。'
      },
      {
        label: '✨ 深度润色第 ' + curNo + ' 章（走提案制）',
        cls: '',
        prompt: '请对《' + name + '》第 ' + curNo + ' 章进行深度润色与去 AI 味改写：先调用 novel_polish (action: "analyze", book: "' + name + '", chapter: ' + curNo + ') 和 novel_noai_scan 分析病灶，改写后调用 novel_polish (action: "submit") 提交修订提案，由我在面板审批。'
      },
      {
        label: '🧩 抽取已写章节设定与人物提案',
        cls: '',
        prompt: '请调用 novel_extract (book: "' + name + '", from: 1, to: ' + curNo + ') 扫描已写章节，抽取新出现的人物与世界书设定候选提案供我在面板审批。'
      },
      {
        label: '📜 故事承诺书兑现复核',
        cls: '',
        prompt: '请调用 novel_project (action: "promise_review", book: "' + name + '") 复核最近章节对故事承诺书的兑现情况并给出改进建议。'
      }
    ];

    var taskGrid = el('div', 'btns');
    taskGrid.style.marginTop = '10px';
    tasks.forEach(function (t) {
      taskGrid.appendChild(btn(t.label, t.cls, function () {
        sendToAgent(t.prompt, t.label);
      }));
    });
    aiCard.appendChild(taskGrid);
    container.appendChild(aiCard);

    // 2. 🔍 全书全文检索 (novel_search)
    var searchCard = el('div', 'card');
    var searchHead = el('div', 'card-head');
    searchHead.appendChild(el('div', 'card-title', '🔍 全书全文检索（SQLite FTS5 + 中文二元切分）'));
    searchHead.appendChild(btn('🔄 重建检索索引', 'sm', function (_, b) {
      b.disabled = true; b.textContent = '索引中…';
      api('/api/call', { tool: 'novel_search', args: { action: 'build', book: name } }).then(function (r) {
        b.disabled = false; b.textContent = '🔄 重建检索索引';
        if (r && r.ok) toast('✓ 检索索引构建完成', 'ok');
        else toast('构建失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    searchCard.appendChild(searchHead);

    var sRow = el('div', 'row');
    var sInput = el('input');
    sInput.placeholder = '输入关键词检索章节正文、大纲、人物、世界书…';
    sInput.style.flex = '1';
    var sOut = el('div');
    sOut.style.marginTop = '10px';

    var doSearch = function () {
      var q = sInput.value.trim();
      if (!q) { sInput.focus(); return; }
      sOut.textContent = '检索中…';
      api('/api/call', { tool: 'novel_search', args: { action: 'query', book: name, q: q, limit: 12 } }).then(function (r) {
        sOut.textContent = '';
        if (!r || !r.ok) {
          sOut.appendChild(el('div', 'err-text', '检索失败：' + ((r && r.error) || '')));
          return;
        }
        var hits = (r.result && (r.result.hits || r.result.results)) || [];
        if (!hits.length) {
          sOut.appendChild(el('div', 'hint', '未找到包含「' + q + '」的段落（可先点击右上角「重建检索索引」）。'));
        } else {
          var list = el('div', 'item-list');
          hits.forEach(function (h) {
            var item = el('div', 'card inset');
            item.appendChild(el('div', 'card-title', (h.source || h.kind || '命中') + (h.chapter ? ' · 第 ' + h.chapter + ' 章' : '') + (h.title ? ' · ' + h.title : '')));
            item.appendChild(el('div', 'hint', h.snippet || h.text || h.content || JSON.stringify(h)));
            list.appendChild(item);
          });
          sOut.appendChild(list);
        }
      });
    };
    sInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
    sRow.appendChild(sInput);
    sRow.appendChild(btn('🔍 搜索', 'pri', doSearch));
    searchCard.appendChild(sRow);
    searchCard.appendChild(sOut);
    container.appendChild(searchCard);

    // 3. 📤 导出与 📥 导入卡片
    var ioCard = el('div', 'card');
    ioCard.appendChild(el('div', 'card-title', '📤 导出整书 / 📥 导入文稿'));
    ioCard.appendChild(el('div', 'hint', '导出不仅会保存到小说目录的「导出/」文件夹，还会直接触发浏览器下载文件（若当前尚无正文章节，将自动打包导出《设定与大纲汇编》）：'));
    var ioBtns = el('div', 'btns');
    ioBtns.style.marginTop = '10px';
    ioBtns.appendChild(btn('⬇ 导出并下载 Markdown (.md)', 'pri', function (_, b) { doExport(name, 'md', b); }));
    ioBtns.appendChild(btn('⬇ 导出并下载纯文本 (.txt)', '', function (_, b) { doExport(name, 'txt', b); }));
    ioBtns.appendChild(btn('⇪ 导入本地文稿到本书', 'accent', function () { askImportNovel(name); }));
    ioCard.appendChild(ioBtns);
    container.appendChild(ioCard);
  }

  /* ════════════════════════════════════════════════════════════════
   * 弹窗与表单交互集 (改名 / 克隆 / 删除 / 立意 / 大纲 / 细纲 / 角色 / 世界书 / 账本 / 导入 / 导出)
   * ════════════════════════════════════════════════════════════════ */
  function doExport(name, format, triggerBtn) {
    var oldTxt = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.textContent = '导出中…'; }
    api('/api/export', { book: name, format: format }).then(function (d) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = oldTxt; }
      if (d && d.ok) {
        var r = d.result || {};
        if (r.content) {
          triggerDownload(r.fileName || (name + '.' + format), r.content);
        }
        var msg = r.isSettingPack
          ? ('✓ 当前为 0 章正文，已为您打包并下载《' + name + '》设定与大纲汇编（' + r.content.length + ' 字）')
          : ('✓ 导出完成并已开始下载：' + (r.chapters || 0) + ' 章 / ' + (r.chars || 0) + ' 字\n落盘路径：' + (r.path || ''));
        toast(msg, 'ok');
      } else {
        toast('导出失败：' + ((d && d.error) || '未知错误'), 'err');
      }
    }).catch(function (e) {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = oldTxt; }
      toast('导出失败：' + e.message, 'err');
    });
  }

  function askEditMeta() {
    var name = state.curBook;
    var elData = state.elements || {};
    var meta = elData.meta || state.detail || {};
    var charView = meta.charView || {};

    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, '⚙ 立意、阶段与字数口径设置 · 《' + name + '》'));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);

    var fTitle = el('input'); fTitle.value = meta.title || name;
    var fGenre = el('input'); fGenre.value = meta.genre || '';
    var fLogline = el('textarea'); fLogline.rows = 3; fLogline.value = meta.logline || '';
    fLogline.placeholder = '一句话故事立意（logline）：每次写章简报都会置于顶部提醒模型…';

    var fStage = el('select');
    PHASES.forEach(function (p) {
      var o = el('option', null, p.label + ' (' + p.id + ')');
      o.value = p.id;
      if ((meta.stage || 'topic') === p.id) o.selected = true;
      fStage.appendChild(o);
    });

    var fPlat = el('select');
    PLATFORMS.forEach(function (p) {
      var o = el('option', null, p.name);
      o.value = p.id;
      if ((meta.platform || '') === p.id) o.selected = true;
      fPlat.appendChild(o);
    });

    var fChars = el('input');
    fChars.value = charView.charLimits || '';
    fChars.placeholder = '如 2500-3500（留空则跟随所选平台或插件默认口径）';

    var addField = function (lbl, ctrl) {
      var l = el('label', 'field-label', lbl);
      l.appendChild(ctrl);
      card.appendChild(l);
    };
    addField('展示书名（目录名 ' + name + ' 保持不变）', fTitle);
    addField('作品题材', fGenre);
    addField('当前工程阶段', fStage);
    addField('投放平台口径', fPlat);
    addField('自定义每章字数区间（优先级高于平台口径）', fChars);
    addField('一句话故事立意 (Logline)', fLogline);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    if (fChars.value) {
      acts.appendChild(btn('清除自定义字数', 'ghost', function () { fChars.value = ''; }));
    }
    acts.appendChild(btn('💾 保存设置', 'pri', function (_, b) {
      b.disabled = true; b.textContent = '保存中…';
      api('/api/meta/save', {
        book: name,
        title: fTitle.value.trim(),
        genre: fGenre.value.trim(),
        stage: fStage.value,
        platform: fPlat.value,
        chars: fChars.value.trim(),
        logline: fLogline.value.trim()
      }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 工程设置已保存', 'ok');
          openBook(name, state.curTab);
        } else {
          b.disabled = false; b.textContent = '💾 保存设置';
          toast('保存失败：' + ((r && r.error) || ''), 'err');
        }
      }).catch(function (e) {
        b.disabled = false; b.textContent = '💾 保存设置';
        toast('保存失败：' + e.message, 'err');
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  function askEditBookOutline(currentText) {
    var name = state.curBook;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, '🗺 编辑全书大纲 · 《' + name + '》'));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);

    var ta = el('textarea', 'manuscript');
    ta.rows = 15;
    ta.placeholder = '输入全书大纲 Markdown（建议包含主线核心冲突、分卷架构如「## 第一卷 …」等）…';
    ta.value = currentText || '';
    card.appendChild(ta);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('💾 保存全书大纲', 'pri', function (_, b) {
      if (!ta.value.trim()) { toast('大纲内容不能为空', 'err'); return; }
      b.disabled = true; b.textContent = '保存中…';
      api('/api/call', { tool: 'novel_outline', args: { action: 'save_book', book: name, outline: ta.value } }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 全书大纲已保存', 'ok');
          openBook(name, 'assets');
        } else {
          b.disabled = false; b.textContent = '💾 保存全书大纲';
          toast('保存失败：' + ((r && r.error) || ''), 'err');
        }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askEditChapterOutline(chNo, currentText) {
    var name = state.curBook;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, '📑 编写/编辑章节细纲 · 《' + name + '》'));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);

    var noInput = el('input');
    noInput.type = 'number';
    noInput.min = '1';
    noInput.value = String(chNo || 1);
    var lNo = el('label', 'field-label', '章节号');
    lNo.appendChild(noInput);
    card.appendChild(lNo);

    var ta = el('textarea', 'manuscript');
    ta.rows = 12;
    ta.placeholder = '建议包含：\n## 本章目标\n## 剧情节拍\n## 出场人物\n## 本章禁止偏离项\n## 章末钩子';
    ta.value = currentText || '';
    card.appendChild(ta);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('💾 保存细纲', '', function (_, b) {
      var n = Number(noInput.value);
      if (!n || !ta.value.trim()) { toast('请填写章节号与细纲内容', 'err'); return; }
      b.disabled = true;
      api('/api/call', { tool: 'novel_outline', args: { action: 'save_chapter', book: name, chapter: n, outline: ta.value } }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 第 ' + n + ' 章细纲已保存', 'ok');
          openBook(name, 'assets');
        } else {
          b.disabled = false;
          toast('保存失败：' + ((r && r.error) || ''), 'err');
        }
      });
    }));
    acts.appendChild(btn('💾 保存并立即批准 (解锁写章)', 'pri', function (_, b) {
      var n = Number(noInput.value);
      if (!n || !ta.value.trim()) { toast('请填写章节号与细纲内容', 'err'); return; }
      b.disabled = true; b.textContent = '保存并批准中…';
      api('/api/call', { tool: 'novel_outline', args: { action: 'save_chapter', book: name, chapter: n, outline: ta.value } }).then(function (r1) {
        if (!r1 || !r1.ok) throw new Error((r1 && r1.error) || '保存失败');
        return api('/api/call', { tool: 'novel_outline', args: { action: 'approve', book: name, chapter: n } });
      }).then(function (r2) {
        if (r2 && r2.ok) {
          box.remove();
          toast('✓ 第 ' + n + ' 章细纲已保存并批准！', 'ok');
          openBook(name, 'assets');
        } else {
          b.disabled = false; b.textContent = '💾 保存并立即批准';
          toast('批准失败：' + ((r2 && r2.error) || ''), 'err');
        }
      }).catch(function (e) {
        b.disabled = false; b.textContent = '💾 保存并立即批准';
        toast(e.message, 'err');
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askEditCharacter(charName, currentCard) {
    var name = state.curBook;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, (charName ? '✎ 编辑角色卡 · ' + charName : '＋ 新建角色卡')));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);

    var nameInput = el('input');
    nameInput.value = charName || '';
    nameInput.placeholder = '角色姓名（如：莱恩·格雷夫斯）';
    var lName = el('label', 'field-label', '角色姓名');
    lName.appendChild(nameInput);
    card.appendChild(lName);

    var ta = el('textarea', 'manuscript');
    ta.rows = 13;
    ta.placeholder = '角色档案 Markdown（身份定位、外貌特征、核心动机、性格反差、说话口癖/声纹、人物关系等）…';
    ta.value = currentCard || '';
    card.appendChild(ta);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('💾 保存角色卡', 'pri', function (_, b) {
      var cn = nameInput.value.trim();
      if (!cn || !ta.value.trim()) { toast('角色姓名与档案内容不能为空', 'err'); return; }
      b.disabled = true; b.textContent = '保存中…';
      api('/api/call', { tool: 'novel_character', args: { action: 'save', book: name, name: cn, card: ta.value } }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 角色卡「' + cn + '」已保存', 'ok');
          openBook(name, 'assets');
        } else {
          b.disabled = false; b.textContent = '💾 保存角色卡';
          toast('保存失败：' + ((r && r.error) || ''), 'err');
        }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askEditWorldbookEntry(entry) {
    var name = state.curBook;
    var isEdit = Boolean(entry);
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, isEdit ? ('✎ 编辑世界书条目 · ' + entry.id) : '＋ 新建世界书条目'));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);

    var fName = el('input');
    fName.value = (entry && (entry.name || entry.id)) || '';
    fName.placeholder = '条目名称或标识（如：皇家魔法学院 / wb-magic-system）';

    var fKw = el('input');
    fKw.value = (entry && entry.keywords ? entry.keywords.join(', ') : '');
    fKw.placeholder = '触发关键词，逗号分隔（如：魔法学院, 秘钥之塔）';

    var fPri = el('input');
    fPri.type = 'number';
    fPri.value = String((entry && entry.priority != null) ? entry.priority : 50);

    var fAlways = el('input');
    fAlways.type = 'checkbox';
    fAlways.checked = Boolean(entry && enAlways(entry));

    var fContent = el('textarea', 'manuscript');
    fContent.rows = 11;
    fContent.value = (entry && entry.content) || '';
    fContent.placeholder = '设定正文：写清客观事实、规则与细节，写章触发时将原样注入写前简报…';

    var addField = function (lbl, ctrl) {
      var l = el('label', 'field-label', lbl);
      l.appendChild(ctrl);
      card.appendChild(l);
    };
    addField('条目名称', fName);
    addField('触发关键词（逗号分隔；若勾选常驻则可留空）', fKw);

    var optRow = el('div', 'row');
    var priLbl = el('label', 'field-label', '优先级 (0-999)');
    priLbl.appendChild(fPri);
    optRow.appendChild(priLbl);
    var alwLbl = el('label', 'row');
    alwLbl.style.cursor = 'pointer';
    alwLbl.style.marginTop = '16px';
    alwLbl.appendChild(fAlways);
    alwLbl.appendChild(el('span', null, '常驻注入（每章必进上下文）'));
    optRow.appendChild(alwLbl);
    card.appendChild(optRow);

    addField('设定内容', fContent);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('💾 保存条目', 'pri', function (_, b) {
      if (!fName.value.trim() || !fContent.value.trim()) {
        toast('条目名称与设定内容不能为空', 'err');
        return;
      }
      b.disabled = true; b.textContent = '保存中…';
      api('/api/worldbook/save', {
        book: name,
        mode: isEdit ? 'edit' : 'new',
        id: isEdit ? entry.id : fName.value.trim(),
        name: fName.value.trim(),
        keywords: fKw.value,
        priority: Number(fPri.value) || 50,
        always: fAlways.checked,
        enabled: isEdit ? entry.enabled !== false : true,
        content: fContent.value
      }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 世界书条目已保存', 'ok');
          openBook(name, 'worldbook');
        } else {
          b.disabled = false; b.textContent = '💾 保存条目';
          toast('保存失败：' + ((r && r.error) || ''), 'err');
        }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function enAlways(en) {
    return Boolean(en && (en.always || en.always_active));
  }

  function askEditPromise(currentText) {
    var name = state.curBook;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, '📜 编辑故事承诺书 · 《' + name + '》'));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);

    var ta = el('textarea', 'manuscript');
    ta.rows = 12;
    ta.value = currentText || '';
    ta.placeholder = '写清本书向读者承诺的核心看点、感情线准则、绝不触碰的雷区…';
    card.appendChild(ta);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('💾 保存承诺书', 'pri', function (_, b) {
      if (!ta.value.trim()) { toast('内容不能为空', 'err'); return; }
      b.disabled = true;
      api('/api/call', { tool: 'novel_project', args: { action: 'promise', book: name, promise: ta.value } }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 故事承诺书已保存', 'ok');
          openBook(name, 'worldbook');
        } else {
          b.disabled = false;
          toast('保存失败：' + ((r && r.error) || ''), 'err');
        }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askAddGlossary() {
    var name = state.curBook;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '🔤 添加专有名词术语'));
    var fTerm = el('input'); fTerm.placeholder = '标准术语名（如：秘钥之塔）';
    var fDef = el('textarea'); fDef.rows = 3; fDef.placeholder = '术语释义与禁用错别字写法说明…';
    card.appendChild(fTerm);
    card.appendChild(fDef);
    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('保存', 'pri', function (_, b) {
      if (!fTerm.value.trim() || !fDef.value.trim()) { toast('请填写术语名与释义', 'err'); return; }
      b.disabled = true;
      api('/api/call', { tool: 'novel_glossary', args: { action: 'add', book: name, term: fTerm.value.trim(), definition: fDef.value.trim() } }).then(function (r) {
        if (r && r.ok) { box.remove(); toast('✓ 已添加术语', 'ok'); openBook(name, 'worldbook'); }
        else { b.disabled = false; toast('添加失败：' + ((r && r.error) || ''), 'err'); }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askAddPreference() {
    var name = state.curBook;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '📌 添加作者长期创作偏好'));
    card.appendChild(el('p', 'modal-note', '记录经你明确确认的本书长期偏好（如文风禁忌、叙事节奏要求），写章简报会常驻携带。'));
    var fPref = el('textarea'); fPref.rows = 3; fPref.placeholder = '例如：拒绝用数字量化情绪；重要战斗必须写清环境与代价…';
    card.appendChild(fPref);
    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('确认记录', 'pri', function (_, b) {
      if (!fPref.value.trim()) return;
      b.disabled = true;
      api('/api/call', { tool: 'novel_project', args: { action: 'preference', book: name, preference: fPref.value.trim(), confirmed: true } }).then(function (r) {
        if (r && r.ok) { box.remove(); toast('✓ 已记录长期偏好', 'ok'); openBook(name, 'worldbook'); }
        else { b.disabled = false; toast('记录失败：' + ((r && r.error) || ''), 'err'); }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askAddForeshadow() {
    var name = state.curBook;
    var maxCh = state.chapters.length ? state.chapters[state.chapters.length - 1].n : 1;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '🪡 埋设新伏笔'));
    var fId = el('input'); fId.placeholder = '伏笔标识 ID（如：fh-blood-ring）';
    var fCh = el('input'); fCh.type = 'number'; fCh.value = String(maxCh); fCh.placeholder = '埋设章号';
    var fPlan = el('input'); fPlan.type = 'number'; fPlan.value = String(maxCh + 10); fPlan.placeholder = '计划回收章号';
    var fSetup = el('textarea'); fSetup.rows = 3; fSetup.placeholder = '伏笔具体内容描述…';
    card.appendChild(fId);
    var r = el('div', 'row');
    var l1 = el('label', 'field-label', '埋设章号'); l1.appendChild(fCh);
    var l2 = el('label', 'field-label', '计划回收章'); l2.appendChild(fPlan);
    r.appendChild(l1); r.appendChild(l2);
    card.appendChild(r);
    card.appendChild(fSetup);
    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('登记伏笔', 'pri', function (_, b) {
      if (!fId.value.trim() || !fSetup.value.trim()) { toast('请填写伏笔 ID 与内容', 'err'); return; }
      b.disabled = true;
      api('/api/call', {
        tool: 'novel_ledger',
        args: {
          action: 'foreshadow_setup',
          book: name,
          id: fId.value.trim(),
          chapter: Number(fCh.value) || 1,
          plan: Number(fPlan.value) || 10,
          setup: fSetup.value.trim()
        }
      }).then(function (res) {
        if (res && res.ok) { box.remove(); toast('✓ 已登记伏笔', 'ok'); openBook(name, 'ledger'); }
        else { b.disabled = false; toast('失败：' + ((res && res.error) || ''), 'err'); }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askPayoffForeshadow(fhId) {
    var name = state.curBook;
    var maxCh = state.chapters.length ? state.chapters[state.chapters.length - 1].n : 1;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '✓ 回收伏笔 · ' + fhId));
    var fCh = el('input'); fCh.type = 'number'; fCh.value = String(maxCh);
    var fNote = el('textarea'); fNote.rows = 3; fNote.placeholder = '回收说明（选填：在何处如何揭晓）…';
    var l = el('label', 'field-label', '回收所在章号'); l.appendChild(fCh);
    card.appendChild(l);
    card.appendChild(fNote);
    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('确认回收', 'pri', function (_, b) {
      b.disabled = true;
      api('/api/call', {
        tool: 'novel_ledger',
        args: {
          action: 'foreshadow_payoff',
          book: name,
          id: fhId,
          chapter: Number(fCh.value) || 1,
          note: fNote.value.trim()
        }
      }).then(function (res) {
        if (res && res.ok) { box.remove(); toast('✓ 伏笔 ' + fhId + ' 已标记回收', 'ok'); openBook(name, 'ledger'); }
        else { b.disabled = false; toast('失败：' + ((res && res.error) || ''), 'err'); }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askAddFact() {
    var name = state.curBook;
    var maxCh = state.chapters.length ? state.chapters[state.chapters.length - 1].n : 1;
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '🧾 补录事实账本记录'));
    var fEntity = el('input'); fEntity.placeholder = '实体/角色名（如：莱恩·格雷夫斯）';
    var fKey = el('input'); fKey.placeholder = '属性键（如：location / status / item / injury）';
    var fVal = el('input'); fVal.placeholder = '状态值（如：皇家魔法学院 / 重伤）';
    var fCh = el('input'); fCh.type = 'number'; fCh.value = String(maxCh);
    card.appendChild(fEntity);
    card.appendChild(fKey);
    card.appendChild(fVal);
    var l = el('label', 'field-label', '生效章号'); l.appendChild(fCh);
    card.appendChild(l);
    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('保存事实', 'pri', function (_, b) {
      if (!fEntity.value.trim() || !fKey.value.trim() || !fVal.value.trim()) {
        toast('请填写实体、属性键与状态值', 'err'); return;
      }
      b.disabled = true;
      api('/api/call', {
        tool: 'novel_ledger',
        args: {
          action: 'update',
          book: name,
          chapter: Number(fCh.value) || 1,
          updates: [{ entity: fEntity.value.trim(), key: fKey.value.trim(), value: fVal.value.trim() }],
          force: true
        }
      }).then(function (res) {
        if (res && res.ok) { box.remove(); toast('✓ 事实已记入账本', 'ok'); openBook(name, 'ledger'); }
        else { b.disabled = false; toast('失败：' + ((res && res.error) || ''), 'err'); }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askImportNovel(defaultBook) {
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, '⇪ 导入本地小说文稿 (TXT / Markdown)'));
    hd.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    card.appendChild(hd);
    card.appendChild(el('p', 'modal-note', '支持选择本地 .txt / .md 文件或直接粘贴整本/多章长文，系统会自动按「第X章」标题切分章节并落盘。'));

    var fBook = el('input');
    fBook.value = defaultBook || '';
    fBook.placeholder = '目标书目名（如：我的旧书）';
    var lBook = el('label', 'field-label', '目标书目名');
    lBook.appendChild(fBook);
    card.appendChild(lBook);

    var fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = '.txt,.md,.markdown';
    card.appendChild(fileInput);

    var ta = el('textarea', 'manuscript');
    ta.rows = 10;
    ta.placeholder = '或者在此直接粘贴小说全文（包含「第1章 …」「第一章 …」等章节标题）…';
    card.appendChild(ta);

    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (!fBook.value.trim()) {
        fBook.value = file.name.replace(/\.(txt|md|markdown)$/i, '');
      }
      var reader = new FileReader();
      reader.onload = function (ev) {
        ta.value = String(ev.target.result || '');
        toast('已载入文件：' + file.name + '（' + ta.value.length + ' 字）', 'ok');
      };
      reader.readAsText(file, 'utf-8');
    });

    var previewOut = el('div');
    card.appendChild(previewOut);

    var acts = el('div', 'modal-actions');
    acts.appendChild(btn('取消', '', function () { box.remove(); }));
    acts.appendChild(btn('🔍 预览分章', '', function (_, b) {
      if (!fBook.value.trim() || !ta.value.trim()) { toast('请填写书名并载入文本', 'err'); return; }
      b.disabled = true;
      api('/api/call', {
        tool: 'novel_import',
        args: { action: 'preview', book: fBook.value.trim(), content: ta.value }
      }).then(function (r) {
        b.disabled = false;
        previewOut.textContent = '';
        if (r && r.ok) {
          var p = el('pre', null, JSON.stringify(r.result, null, 2));
          p.style.maxHeight = '160px';
          previewOut.appendChild(p);
        } else toast('预览失败：' + ((r && r.error) || ''), 'err');
      });
    }));
    acts.appendChild(btn('⇪ 确认导入落盘', 'pri', function (_, b) {
      var target = fBook.value.trim();
      if (!target || !ta.value.trim()) { toast('请填写书名并载入文本', 'err'); return; }
      b.disabled = true; b.textContent = '导入中…';
      api('/api/call', {
        tool: 'novel_import',
        args: { action: 'import', book: target, title: target, content: ta.value, approve: true }
      }).then(function (r) {
        if (r && r.ok) {
          box.remove();
          toast('✓ 导入成功！', 'ok');
          openBook(target, 'chapters');
        } else {
          b.disabled = false; b.textContent = '⇪ 确认导入落盘';
          toast('导入失败：' + ((r && r.error) || ''), 'err');
        }
      });
    }));
    card.appendChild(acts);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function askRename(name, oldTitle) {
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '✏ 修改书名'));
    card.appendChild(el('p', 'modal-note', '只修改展示书名，工程目录名（' + name + '）保持不变，避免任何章节与账本引用断裂。'));
    var input = el('input');
    input.value = oldTitle;
    card.appendChild(input);
    var row = el('div', 'modal-actions');
    row.appendChild(btn('取消', '', function () { box.remove(); }));
    var ok = btn('保存', 'pri', function () {
      var t = input.value.trim();
      if (!t) return;
      ok.disabled = true; ok.textContent = '保存中…';
      api('/api/rename', { book: name, title: t }).then(function (d) {
        box.remove();
        if (d && d.ok) {
          toast('✓ 已改名为《' + t + '》', 'ok');
          refreshCurrent();
        } else toast('改名失败：' + ((d && d.error) || ''), 'err');
      }).catch(function (e) {
        box.remove();
        toast('改名失败：' + e.message, 'err');
      });
    });
    row.appendChild(ok);
    card.appendChild(row);
    box.appendChild(card);
    document.body.appendChild(box);
    input.focus();
    input.select();
  }

  function askClone(from) {
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, '⧉ 克隆为模板'));
    card.appendChild(el('p', 'modal-note', '把《' + from + '》的章节、大纲、人物卡、世界书、账本、伏笔完整复制到新书。'));
    var input = el('input');
    input.placeholder = '新书目录名（如 ' + from + '-副本）';
    input.value = from + '-副本';
    card.appendChild(input);
    var row = el('div', 'modal-actions');
    row.appendChild(btn('取消', '', function () { box.remove(); }));
    var ok = btn('确认克隆', 'pri', function () {
      var nb = input.value.trim();
      if (!nb) return;
      ok.disabled = true; ok.textContent = '克隆中…';
      api('/api/clone', { from_book: from, new_book: nb, title: nb }).then(function (d) {
        box.remove();
        if (d && d.ok) {
          toast('✓ 已克隆《' + nb + '》', 'ok');
          loadBooksList();
        } else toast('克隆失败：' + ((d && d.error) || ''), 'err');
      }).catch(function (e) {
        box.remove();
        toast('克隆失败：' + e.message, 'err');
      });
    });
    row.appendChild(ok);
    card.appendChild(row);
    box.appendChild(card);
    document.body.appendChild(box);
    input.focus();
    input.select();
  }

  function askDelete(name) {
    askConfirm(
      '删除《' + name + '》？',
      '整本书目录将被永久删除：正文、大纲、人物卡、世界书、账本、伏笔全部清空，无法撤销。',
      function () {
        return api('/api/delete', { book: name }).then(function (d) {
          if (d && d.ok) {
            toast('已删除《' + name + '》', 'ok');
            if (state.curBook === name) state.curBook = null;
            loadBooksList();
          } else toast('删除失败：' + ((d && d.error) || '未知错误'), 'err');
        });
      }
    );
  }

  function askConfirm(title, note, onConfirm) {
    var box = el('div', 'modal');
    var card = el('div', 'modal-card');
    card.appendChild(el('h3', null, title));
    card.appendChild(el('p', 'modal-note', note));
    var row = el('div', 'modal-actions');
    row.appendChild(btn('取消', '', function () { box.remove(); }));
    row.appendChild(btn('确认执行', 'danger', function (_, b) {
      b.disabled = true; b.textContent = '处理中…';
      Promise.resolve(onConfirm()).finally(function () { box.remove(); });
    }));
    card.appendChild(row);
    box.appendChild(card);
    box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  function showJsonModal(title, data) {
    var box = el('div', 'modal');
    var card = el('div', 'modal-card wide');
    var hd = el('div', 'modal-head');
    hd.appendChild(el('h3', null, title));
    var acts = el('div', 'btns');
    acts.appendChild(btn('📋 复制结果', 'sm', function () { copyText(JSON.stringify(data, null, 2)); }));
    acts.appendChild(btn('关闭', 'sm', function () { box.remove(); }));
    hd.appendChild(acts);
    card.appendChild(hd);
    var pre = el('pre');
    pre.style.maxHeight = '65vh';
    pre.textContent = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    card.appendChild(pre);
    box.appendChild(card);
    box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
  }

  /* ════════════════════════════════════════════════════════════════
   * 视图 3：设置与能力清单页 (showSettings)
   * ════════════════════════════════════════════════════════════════ */
  function showSettings() {
    if (state.curView === 'settings') {
      if (state.curBook && state.prevView === 'detail') openBook(state.curBook, state.curTab);
      else loadBooksList();
      return;
    }
    state.prevView = state.curView;
    state.curView = 'settings';
    syncHeader();
    view.textContent = '';

    api('/api/capabilities').then(function (cap) {
      var wrap = el('div', 'wrap');

      var c1 = el('div', 'card');
      c1.appendChild(el('div', 'card-title', '🧩 已装配引擎与架构 (v' + (cap.version || '1.11.1') + ')'));
      var kvList = el('div', 'kv-list');
      kvList.style.marginTop = '8px';
      (cap.installed || []).forEach(function (kv) {
        var r = el('div', 'kv-row');
        r.appendChild(el('span', 'kv-k', kv[0]));
        r.appendChild(el('span', 'kv-v', kv[1]));
        kvList.appendChild(r);
      });
      c1.appendChild(kvList);
      wrap.appendChild(c1);

      var c2 = el('div', 'card');
      c2.appendChild(el('div', 'card-title', '🖱 本面板可直接完成的操作'));
      var pl = el('div', 'col');
      pl.style.marginTop = '8px';
      (cap.panel || []).forEach(function (t) {
        pl.appendChild(el('div', 'ok-text', '✓  ' + t));
      });
      c2.appendChild(pl);
      wrap.appendChild(c2);

      var c3 = el('div', 'card');
      c3.appendChild(el('div', 'card-title', '💬 AI 会话协同能力'));
      var so = el('div', 'col');
      so.style.marginTop = '8px';
      (cap.sessionOnly || []).forEach(function (t) {
        so.appendChild(el('div', 'hint', '🤖  ' + t));
      });
      c3.appendChild(so);
      wrap.appendChild(c3);

      view.appendChild(wrap);
    }).catch(function (e) {
      view.textContent = '读取能力清单失败：' + e.message;
    });
  }

  /* ── 书目列表加载与智能原地刷新 ── */
  function loadBooksList() {
    ttsStop();
    state.curBook = null;
    state.curView = 'list';
    api('/api/books').then(function (d) {
      state.books = (d && d.books) || [];
      renderList();
    }).catch(function (e) {
      view.textContent = '';
      var w = el('div', 'wrap');
      w.appendChild(el('div', 'empty err-text', '读取书架失败：' + e.message));
      view.appendChild(w);
    });
  }

  function refreshCurrent() {
    if (state.curView === 'detail' && state.curBook) {
      openBook(state.curBook, state.curTab);
      toast('已刷新《' + state.curBook + '》', 'ok');
    } else if (state.curView === 'settings') {
      state.curView = 'list';
      showSettings();
    } else {
      loadBooksList();
    }
  }

  /* ── 官方深浅色主题实时跟随与手动切换 ── */
  var themeMode = 'auto'; // 'auto' | 'light' | 'dark'
  var lastHostHint = '';  // 'light' | 'dark' | ''

  function parseColorRgb(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (s.charAt(0) === '#') {
      var h = s.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (/^[0-9a-f]{6}$/i.test(h)) {
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      }
    }
    var m = s.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    return null;
  }

  function luminanceOf(rgb) {
    if (!rgb) return null;
    return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  }

  function detectHostTheme() {
    if (lastHostHint === 'light' || lastHostHint === 'dark') return lastHostHint;
    var root = document.documentElement;
    var bgRaw = root.style.getPropertyValue('--background') || getComputedStyle(root).getPropertyValue('--background');
    var bgLum = luminanceOf(parseColorRgb(bgRaw));
    if (bgLum !== null) return bgLum > 0.5 ? 'light' : 'dark';

    var fgRaw = root.style.getPropertyValue('--foreground') || getComputedStyle(root).getPropertyValue('--foreground');
    var fgLum = luminanceOf(parseColorRgb(fgRaw));
    if (fgLum !== null) return fgLum < 0.45 ? 'light' : 'dark';

    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
    } catch (e) {}
    return 'dark';
  }

  function applyTheme() {
    var root = document.documentElement;
    var effective = themeMode === 'auto' ? detectHostTheme() : themeMode;
    if (root.getAttribute('data-nf-theme') !== effective) {
      root.setAttribute('data-nf-theme', effective);
    }
    if (themeMode === 'auto') {
      root.removeAttribute('data-nf-force');
    } else {
      root.setAttribute('data-nf-force', themeMode);
    }
    if (themeBtn) {
      var icon = themeMode === 'auto' ? '🌗' : themeMode === 'light' ? '☀️' : '🌙';
      var label = themeMode === 'auto' ? ('自动跟随官方 (' + (effective === 'light' ? '浅色' : '深色') + ')') : (themeMode === 'light' ? '强制浅色（白昼）' : '强制深色（暗夜）');
      themeBtn.textContent = icon;
      themeBtn.title = '主题模式：' + label + '（点击切换）';
    }
  }

  function cycleThemeMode() {
    themeMode = themeMode === 'auto' ? 'light' : themeMode === 'light' ? 'dark' : 'auto';
    applyTheme();
    var msg = themeMode === 'auto' ? '主题已设为：自动跟随官方界面' : themeMode === 'light' ? '主题已切换为：浅色白昼模式' : '主题已切换为：深色暗夜模式';
    toast(msg, 'ok');
  }

  window.addEventListener('message', function (ev) {
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'theme-change') {
      var p = ev.data.payload || {};
      if (p.themeType === 'light' || p.themeType === 'dark') {
        lastHostHint = p.themeType;
      } else if (typeof p.theme === 'string') {
        if (/light/i.test(p.theme)) lastHostHint = 'light';
        else if (/dark/i.test(p.theme)) lastHostHint = 'dark';
      } else {
        lastHostHint = '';
      }
      applyTheme();
    }
  });

  if (window.MutationObserver) {
    var styleObs = new MutationObserver(function () { applyTheme(); });
    styleObs.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
  }
  if (window.matchMedia) {
    try {
      window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () {
        lastHostHint = '';
        applyTheme();
      });
    } catch (e) {}
  }

  if (themeBtn) themeBtn.addEventListener('click', cycleThemeMode);
  applyTheme();

  refreshBtn.addEventListener('click', refreshCurrent);
  gearBtn.addEventListener('click', showSettings);
  backHomeBtn.addEventListener('click', loadBooksList);
  brandBtn.addEventListener('click', loadBooksList);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadBooksList);
  } else {
    loadBooksList();
  }
})();
