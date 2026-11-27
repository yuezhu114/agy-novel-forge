// novel-forge 侧栏工作台后端（完整对接 dsh-novel-forge 核心引擎 + 24 个工具 + 原仓库 REST 能力）
import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync, lstatSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(process.env.NOVEL_FORGE_ROOT || join(process.env.USERPROFILE || process.env.HOME || '', 'Documents', 'Novel'));
const NF_BASE = pathToFileURL(resolve(process.env.NOVEL_FORGE_LIB || join(__dir, '..', '..', 'lib'))).href + '/';

const DEFAULT_CONFIG = {
  minChapterChars: 2000,
  maxChapterChars: 4000,
  contextBudgetChars: 6000,
  scanTopK: 8,
  repetitionWindow: 10,
  noaiCrossWindow: 20,
  quoteStyle: 'block',
  pacing: {
    enabled: true,
    brake: 'blocking',
    brakeGroups: 2,
    maxConsecutiveFast: 1,
    maxFastPerVolume: 3,
    volumeChapters: 20,
    slowWindow: 4,
    maxSlowPerWindow: 2,
  },
};

let runtime = null;
async function getRuntime() {
  if (runtime) return runtime;
  if (!existsSync(ROOT)) mkdirSync(ROOT, { recursive: true });
  const [
    mcpStandalone,
    store,
    fsioMod,
    dashboardMod,
    continuityMod,
    continuityIoMod,
    diagnoseMod,
    proposalsMod,
    extractionIoMod,
    annotationIoMod,
    impactIoMod,
    chapterCommitMod,
    paragraphMergeMod,
    healthMod,
    versioningMod,
    exportMod,
    engineTasksMod,
    platformReviewMod,
    chapterIoMod,
    punctuationMod,
    qualityDebtMod,
    indexStoreMod,
    ledgerFlavorMod,
  ] = await Promise.all([
    import(NF_BASE + 'mcp-standalone.js'),
    import(NF_BASE + 'store.js'),
    import(NF_BASE + 'fsio.js'),
    import(NF_BASE + 'dashboard.js'),
    import(NF_BASE + 'continuity.js'),
    import(NF_BASE + 'continuity-io.js'),
    import(NF_BASE + 'diagnose.js'),
    import(NF_BASE + 'proposals.js'),
    import(NF_BASE + 'extraction-io.js'),
    import(NF_BASE + 'annotation-io.js'),
    import(NF_BASE + 'impact-io.js'),
    import(NF_BASE + 'chapter-commit.js'),
    import(NF_BASE + 'paragraph-merge.js'),
    import(NF_BASE + 'health.js'),
    import(NF_BASE + 'versioning.js'),
    import(NF_BASE + 'export.js'),
    import(NF_BASE + 'engine-tasks.js'),
    import(NF_BASE + 'platform-review.js'),
    import(NF_BASE + 'chapter-io.js'),
    import(NF_BASE + 'punctuation.js'),
    import(NF_BASE + 'quality-debt.js'),
    import(NF_BASE + 'index-store.js'),
    import(NF_BASE + 'ledger-flavor.js'),
  ]);

  const toolsApi = await mcpStandalone.buildStandaloneTools(ROOT);
  const fsBackend = mcpStandalone.createNodeFsBackend(ROOT);
  const fsio = fsioMod.createServerFsio({ fs: fsBackend }, ROOT);

  runtime = {
    toolsApi,
    fsio,
    store,
    fsioMod,
    dashboardMod,
    continuityMod,
    continuityIoMod,
    diagnoseMod,
    proposalsMod,
    extractionIoMod,
    annotationIoMod,
    impactIoMod,
    chapterCommitMod,
    paragraphMergeMod,
    healthMod,
    versioningMod,
    exportMod,
    engineTasksMod,
    platformReviewMod,
    chapterIoMod,
    punctuationMod,
    qualityDebtMod,
    indexStoreMod,
    ledgerFlavorMod,
  };
  return runtime;
}

async function callTool(name, args) {
  const { toolsApi } = await getRuntime();
  return await toolsApi.call(name, args);
}

const STAGE_CN = {
  topic: '立意', setting: '设定', character: '人物', outline: '大纲',
  volume: '分卷', chapter: '细纲', writing: '正文', revision: '修订', done: '完稿',
  planning: '立意', drafting: '正文', revising: '修订',
};

const PLATFORM_NAMES = {
  qidian: '起点 (2000–4000)',
  fanqie: '番茄 (1500–3000)',
  jjwxc: '晋江 (3000–6000)',
  qimao: '七猫 (2000–3500)',
  feilu: '飞卢 (1500–5050)',
};

/* ── 安全边界 ── */
function assertBook(name) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('书名不能为空');
  const t = name.trim();
  if (t === '.' || t === '..' || t.startsWith('.') || /[\\/\0]/.test(t)) throw new Error('书名含非法字符');
  return t;
}
function bookDir(name) {
  const b = assertBook(name);
  const dir = join(ROOT, b);
  const rel = resolve(dir);
  if (!rel.startsWith(ROOT + sep) && rel !== ROOT) throw new Error('路径越界');
  return rel;
}
function containsLink(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink()) return true;
    if (e.isDirectory() && containsLink(join(dir, e.name))) return true;
  }
  return false;
}
function safeReadJson(fp, fallback = null) {
  try {
    if (!existsSync(fp)) return fallback;
    const raw = readFileSync(fp, 'utf8').trim();
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function safeReadText(fp, fallback = null) {
  try {
    if (!existsSync(fp)) return fallback;
    return readFileSync(fp, 'utf8');
  } catch {
    return fallback;
  }
}
function readMeta(name) {
  const nj = join(bookDir(name), 'novel.json');
  if (!existsSync(nj)) throw new Error('书目不存在');
  const raw = readFileSync(nj, 'utf8').trim();
  if (!raw) throw new Error('书目已被软删除或 novel.json 为空');
  return JSON.parse(raw);
}

/* ── 书目列表（含多维统计摘要） ── */
function listBooks() {
  if (!existsSync(ROOT)) return [];
  const out = [];
  for (const name of readdirSync(ROOT)) {
    const d = join(ROOT, name);
    let st;
    try { st = lstatSync(d); } catch { continue; }
    if (!st.isDirectory() || st.isSymbolicLink()) continue;
    const nj = join(d, 'novel.json');
    if (!existsSync(nj)) continue;
    try {
      const raw = readFileSync(nj, 'utf8').trim();
      if (!raw) continue;
      const j = JSON.parse(raw);
      const chapters = j.chapters || {};
      const chKeys = Object.keys(chapters).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
      const written = Object.values(chapters).filter(c => c && (c.latest > 0 || (c.versions && c.versions.length) || c.path || (c.files && c.files.length))).length;
      const totalChars = Object.values(chapters).reduce((sum, c) => sum + (Number(c?.chars) || 0), 0);
      const maxChapter = chKeys.length ? chKeys[chKeys.length - 1] : 0;

      // 统计人物卡文件数
      let castFiles = 0;
      const charDir = join(d, '人物');
      if (existsSync(charDir)) {
        try { castFiles = readdirSync(charDir).filter(f => f.endsWith('.md')).length; } catch {}
      }
      const castCount = Math.max((j.cast || []).length, castFiles);

      // 统计大纲与细纲
      const hasBookOutline = existsSync(join(d, '大纲', '全书大纲.md'));
      let chapterOutlineCount = 0;
      const coDir = join(d, '大纲', '细纲');
      if (existsSync(coDir)) {
        try { chapterOutlineCount = readdirSync(coDir).filter(f => f.endsWith('.md')).length; } catch {}
      }
      const approvedChapters = Object.values(j.approvals?.outline || {}).filter(Boolean).length;

      // 统计世界书
      const wb = safeReadJson(join(d, '设定', '世界书.json'), []);
      const worldbookCount = Array.isArray(wb) ? wb.length : 0;

      // 统计账本与伏笔
      const facts = safeReadJson(join(d, '账本', 'facts.json'), []);
      const factCount = Array.isArray(facts) ? facts.length : (Array.isArray(facts?.facts) ? facts.facts.length : 0);
      const fhRaw = safeReadJson(join(d, '账本', '伏笔.json'), []);
      const fhList = Array.isArray(fhRaw) ? fhRaw : (Array.isArray(fhRaw?.foreshadows) ? fhRaw.foreshadows : []);
      const fhOpen = fhList.filter(f => !Number.isInteger(f?.payoffChapter) && f?.status !== 'paid' && f?.status !== 'resolved').length;
      const fhOverdue = fhList.filter(f => !Number.isInteger(f?.payoffChapter) && Number.isInteger(f?.plan) && maxChapter > f.plan).length;

      // 待批提案
      const pendingProposals = Array.isArray(j.proposals) ? j.proposals.filter(p => p?.status === 'pending').length : 0;

      out.push({
        name,
        title: j.title || name,
        genre: j.genre || '未分类',
        logline: j.logline || '',
        stage: j.stage || 'topic',
        stageCn: STAGE_CN[j.stage] || j.stage || '立意',
        platform: j.platform || '',
        charLimits: j.charLimits ? `${j.charLimits.min}-${j.charLimits.max}` : '',
        chapters: Object.keys(chapters).length,
        written,
        maxChapter,
        totalChars,
        cast: castCount,
        hasBookOutline,
        chapterOutlineCount,
        approvedChapters,
        worldbookCount,
        factCount,
        foreshadows: { total: fhList.length, open: fhOpen, overdue: fhOverdue },
        pendingProposals,
        updatedAt: j.updatedAt || j.createdAt || '',
        createdAt: j.createdAt || '',
      });
    } catch (e) {
      out.push({ name, title: name, error: e.message });
    }
  }
  return out.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

/* ── 章节读取 ── */
function resolveChapterRel(bookName, rec) {
  if (!rec) return null;
  let rel = rec.path || (rec.files && rec.files.length ? rec.files[rec.files.length - 1].file : null);
  if (!rel) return null;
  const prefix = bookName + '/';
  const prefixWin = bookName + '\\';
  if (rel.startsWith(prefix)) rel = rel.slice(prefix.length);
  else if (rel.startsWith(prefixWin)) rel = rel.slice(prefixWin.length);
  return rel;
}

function listChapters(name) {
  const meta = readMeta(name);
  const chapters = meta.chapters || {};
  const approvals = meta.approvals?.outline || {};
  const dir = bookDir(name);
  return Object.keys(chapters)
    .map(k => {
      const rec = chapters[k] || {};
      const rel = resolveChapterRel(name, rec);
      const n = Number(k);
      return {
        n,
        no: n,
        title: rec.title || ('第 ' + k + ' 章'),
        version: rec.latest || rec.version || (rec.files && rec.files.length) || (rec.versions && rec.versions.length) || 0,
        chars: rec.chars || 0,
        summary: rec.summary || '',
        approved: Boolean(approvals[String(k)]),
        file: rel,
        exists: rel ? existsSync(join(dir, rel)) : false,
      };
    })
    .sort((a, b) => a.n - b.n);
}

function readChapter(name, n) {
  const dir = bookDir(name);
  const meta = readMeta(name);
  const rec = (meta.chapters || {})[String(n)];
  const outlinePath = join(dir, '大纲', '细纲', `第${String(n).padStart(3, '0')}章.md`);
  const outlineAltPath = join(dir, '大纲', '细纲', `第${n}章.md`);
  const outlineText = safeReadText(outlinePath) ?? safeReadText(outlineAltPath) ?? '';
  const approved = Boolean(meta.approvals?.outline?.[String(n)]);

  if (!rec) {
    return {
      n,
      title: `第 ${n} 章`,
      version: 0,
      chars: 0,
      text: '',
      outline: outlineText,
      approved,
      exists: false,
    };
  }
  const rel = resolveChapterRel(name, rec);
  if (!rel) {
    return {
      n,
      title: rec.title || `第 ${n} 章`,
      version: rec.latest || 0,
      chars: rec.chars || 0,
      text: '',
      outline: outlineText,
      approved,
      exists: false,
    };
  }
  const fp = resolve(join(dir, rel));
  if (!fp.startsWith(dir + sep)) throw new Error('路径越界');
  const exists = existsSync(fp);
  return {
    n,
    title: rec.title || `第 ${n} 章`,
    version: rec.latest || rec.version || 1,
    chars: rec.chars || 0,
    summary: rec.summary || '',
    text: exists ? readFileSync(fp, 'utf8') : '',
    outline: outlineText,
    approved,
    exists,
  };
}

/* ── 全书基本要素与资产聚合（/api/elements） ── */
async function loadBookElements(bookName) {
  const { fsio, store } = await getRuntime();
  const bookId = assertBook(bookName);
  const dir = bookDir(bookId);
  const novel = readMeta(bookId);
  const p = store.pathsFor(bookId);

  const pick = async (relPath) => {
    try { return (await fsio.readText(relPath)) ?? null; } catch { return null; }
  };
  const parseJson = async (relPath, fallback) => {
    const raw = await pick(relPath);
    if (raw == null || raw.trim() === '') return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  };

  // 1. 角色卡
  const characters = [];
  const charDir = join(dir, '人物');
  if (existsSync(charDir)) {
    for (const f of readdirSync(charDir).filter(x => x.endsWith('.md')).sort()) {
      const text = safeReadText(join(charDir, f), '');
      characters.push({
        name: f.replace(/\.md$/, ''),
        file: f,
        text,
        chars: text.length,
      });
    }
  }

  // 2. 章节细纲（含全文 + 批准状态）
  const chapterOutlines = [];
  const coDir = join(dir, '大纲', '细纲');
  const approvals = novel.approvals?.outline || {};
  if (existsSync(coDir)) {
    for (const f of readdirSync(coDir).filter(x => x.endsWith('.md')).sort()) {
      const m = f.match(/(\d+)/);
      const chNo = m ? Number(m[1]) : 0;
      const text = safeReadText(join(coDir, f), '');
      const appRec = approvals[String(chNo)];
      chapterOutlines.push({
        chapter: chNo,
        file: f,
        text,
        chars: text.length,
        approved: Boolean(appRec),
        approvedVia: typeof appRec === 'object' ? (appRec.via || 'tool') : (appRec ? 'tool' : ''),
        approvedAt: typeof appRec === 'object' ? (appRec.at || '') : '',
      });
    }
    chapterOutlines.sort((a, b) => a.chapter - b.chapter);
  }

  // 3. 设定与规则
  const bookOutline = await pick(`${bookId}/大纲/全书大纲.md`);
  const promiseText = await pick(`${bookId}/设定/故事承诺书.md`);
  const worldbookRaw = await parseJson(`${bookId}/设定/世界书.json`, []);
  const worldbook = (Array.isArray(worldbookRaw) ? worldbookRaw : []).map((en, idx) => ({
    id: String(en.id ?? `W${idx + 1}`),
    name: en.name || en.id || `条目 ${idx + 1}`,
    content: en.content || '',
    keywords: Array.isArray(en.keywords) ? en.keywords : [],
    secondaryKeywords: Array.isArray(en.secondaryKeywords) ? en.secondaryKeywords : [],
    always: Boolean(en.always || en.always_active),
    always_active: Boolean(en.always || en.always_active),
    enabled: en.enabled !== false,
    priority: Number.isFinite(Number(en.priority)) ? Number(en.priority) : 50,
    selective: Boolean(en.selective),
  }));
  const worldRulesRaw = await parseJson(`${bookId}/设定/世界规则.json`, []);
  const worldRules = Array.isArray(worldRulesRaw) ? worldRulesRaw : (Array.isArray(worldRulesRaw?.rules) ? worldRulesRaw.rules : []);
  const voiceProfile = await parseJson(`${bookId}/设定/语言基因.json`, null);
  const glossaryRaw = await parseJson(`${bookId}/设定/术语表.json`, []);
  const glossary = Array.isArray(glossaryRaw)
    ? glossaryRaw
    : (glossaryRaw && typeof glossaryRaw === 'object'
        ? Object.entries(glossaryRaw.terms || glossaryRaw).map(([term, definition]) => (typeof definition === 'object' ? { term, ...definition } : { term, definition: String(definition) }))
        : []);
  const prefsRaw = await parseJson(`${bookId}/.novel/preferences.json`, []);
  const preferences = Array.isArray(prefsRaw) ? prefsRaw : (Array.isArray(prefsRaw?.preferences) ? prefsRaw.preferences : []);

  // 4. 账本体系
  const factsRaw = await parseJson(`${bookId}/账本/facts.json`, []);
  const facts = Array.isArray(factsRaw) ? factsRaw : (Array.isArray(factsRaw?.facts) ? factsRaw.facts : []);
  const fhRaw = await parseJson(`${bookId}/账本/伏笔.json`, []);
  const foreshadows = Array.isArray(fhRaw) ? fhRaw : (Array.isArray(fhRaw?.foreshadows) ? fhRaw.foreshadows : []);
  const relRaw = await parseJson(`${bookId}/账本/relations.json`, []);
  const relations = Array.isArray(relRaw) ? relRaw : (Array.isArray(relRaw?.relations) ? relRaw.relations : []);
  const arcsRaw = await parseJson(`${bookId}/账本/arcs.json`, []);
  const arcs = Array.isArray(arcsRaw) ? arcsRaw : (Array.isArray(arcsRaw?.arcs) ? arcsRaw.arcs : []);
  const pledgesRaw = await parseJson(`${bookId}/账本/pledges.json`, []);
  const pledges = Array.isArray(pledgesRaw) ? pledgesRaw : (Array.isArray(pledgesRaw?.pledges) ? pledgesRaw.pledges : []);
  const cogRaw = await parseJson(`${bookId}/账本/cognition.json`, []);
  const cognition = Array.isArray(cogRaw) ? cogRaw : (Array.isArray(cogRaw?.cognition) ? cogRaw.cognition : []);
  const laddersRaw = await parseJson(`${bookId}/账本/阶梯.json`, []);
  const ladders = Array.isArray(laddersRaw) ? laddersRaw : (Array.isArray(laddersRaw?.ladders) ? laddersRaw.ladders : []);

  // 5. 场景契约
  const scenes = [];
  const sceneDir = join(dir, '大纲', '场景');
  if (existsSync(sceneDir)) {
    for (const f of readdirSync(sceneDir).filter(x => x.endsWith('.json')).sort()) {
      const sj = safeReadJson(join(sceneDir, f));
      if (sj) scenes.push(sj);
    }
  }

  const charView = store.charLimitsView(DEFAULT_CONFIG, novel);

  return {
    meta: {
      book: bookId,
      id: novel.id || bookId,
      title: novel.title || bookId,
      genre: novel.genre || '未分类',
      logline: novel.logline || '',
      stage: novel.stage || 'topic',
      stageCn: STAGE_CN[novel.stage] || novel.stage || '立意',
      platform: novel.platform || '',
      platformName: PLATFORM_NAMES[novel.platform] || '默认口径',
      charView,
      outlineContract: novel.outlineContract || 'strict',
      createdAt: novel.createdAt || null,
      updatedAt: novel.updatedAt || null,
      cast: Array.isArray(novel.cast) ? novel.cast : [],
    },
    outline: {
      full: bookOutline,
      chapterOutlines,
      scenes,
    },
    characters,
    settings: {
      promise: promiseText,
      worldbook,
      worldRules,
      voiceProfile,
      glossary,
      preferences,
    },
    worldbookCount: worldbook.length,
    glossaryCount: glossary.length,
    facts,
    foreshadows,
    relations,
    arcs,
    pledges,
    cognition,
    ladders,
    qualityDebts: novel.quality?.debts || {},
  };
}

/* ── 创作驾驶舱（/api/dashboard） ── */
async function loadBookDashboard(bookName) {
  const {
    fsio, store, dashboardMod, continuityMod, continuityIoMod,
    healthMod, diagnoseMod, proposalsMod, platformReviewMod,
    chapterIoMod, indexStoreMod,
  } = await getRuntime();
  const bookId = assertBook(bookName);
  const novel = readMeta(bookId);
  const p = store.pathsFor(bookId);
  const bookOutline = (await fsio.readText(p.bookOutline)) ?? '';
  const chapterTexts = await chapterIoMod.readChapterTexts(fsio, bookId, novel);
  const bookPlatform = store.platformOf(novel);
  const { config: eff, source } = store.effectiveCharConfig(DEFAULT_CONFIG, novel);

  const nos = [...new Set([
    ...chapterTexts.slice(0, 3).map(x => x.n),
    ...chapterTexts.slice(-12).map(x => x.n),
  ])].sort((a, b) => a - b);

  const platformReviews = [];
  if (bookPlatform !== '') {
    for (const no of nos) {
      const row = chapterTexts.find(x => x.n === no);
      if (!row) continue;
      try {
        platformReviews.push(platformReviewMod.reviewForPlatform({
          content: row.text,
          chapter: no,
          platform: bookPlatform,
          charConfig: { minChapterChars: eff.minChapterChars, maxChapterChars: eff.maxChapterChars },
          charSource: source,
        }));
      } catch {}
    }
  }

  const inputs = await continuityIoMod.loadContinuityInputs(fsio, p, novel);
  const continuityResult = continuityMod.validateContinuity(inputs);
  const styleBaseline = await fsio.readJson(p.styleBaseline).catch(() => null);
  const proposalFilesOnDisk = (await fsio.listNames(p.proposalsDir).catch(() => []))
    .filter(name => name.endsWith('.json'))
    .map(name => name.slice(0, -5));
  const { chapters: indexedChapters } = await indexStoreMod.readIndexedChapters(fsio, p).catch(() => ({ chapters: [] }));
  const storageIssues = healthMod.healthIssues({
    novel,
    styleBaseline,
    proposalIds: (novel.proposals ?? []).map(x => x?.id),
    proposalFilesOnDisk,
    indexedChapters,
  });
  const continuityIssues = continuityMod.sortIssues([...continuityResult.issues, ...storageIssues]);
  const errors = continuityIssues.filter(i => i.severity === 'error').length;
  const warnings = continuityIssues.filter(i => i.severity === 'warning').length;
  const continuityForDash = {
    ok: errors === 0,
    stats: { ...continuityResult.stats, errors, warnings },
    issues: continuityIssues,
  };

  const proposalList = await proposalsMod.listProposals(fsio, bookId).catch(() => ({ proposals: [] }));
  const ladders = await fsio.readJson(p.ladders).catch(() => []);
  const diagnosisInput = [];
  for (const no of Object.keys(novel.chapters ?? {}).map(Number).filter(n => n >= 1).sort((a, b) => a - b).slice(0, 3)) {
    const rel = store.chapterRelPath(novel.chapters[String(no)], bookId);
    if (!rel) continue;
    const content = await fsio.readText(rel);
    if (content !== null) diagnosisInput.push({ chapter: no, title: novel.chapters[String(no)]?.title, content });
  }
  const diagnosis = diagnoseMod.diagnoseIntro({
    chapters: diagnosisInput,
    outline: bookOutline,
    logline: novel.logline ?? '',
  });

  const dashboard = dashboardMod.buildDashboard({
    novel,
    bookOutline,
    chapterTexts,
    continuity: continuityForDash,
    healthIssues: storageIssues,
    diagnosis,
    proposals: Array.isArray(proposalList?.proposals) ? proposalList.proposals : [],
    platformReviews,
    ladders,
    charConfig: {
      platform: bookPlatform,
      charMin: eff.minChapterChars,
      charMax: eff.maxChapterChars,
      charSource: source,
    },
  });

  return {
    ...dashboard,
    charSourceLabel: store.charConfigSourceLabel(source, novel),
  };
}

/* ── 能力清单（设置页） ── */
const PLUGIN_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(__dir, '..', '..', 'plugin.json'), 'utf8')).version || '1.11.1';
  } catch {
    return '1.11.1';
  }
})();
const CAP = {
  version: PLUGIN_VERSION,
  installed: [
    ['工具矩阵', '24 个 novel_* 工具已注册（MCP stdio + 侧栏直通双引擎）'],
    ['硬约束链', '阶段门禁 / 细纲审批 / 机审 / 内容门禁 / 提案制——判定权在代码'],
    ['全书检索', 'node:sqlite + FTS5 + 中文二元切分（纯本地零 token）'],
    ['会话联动', '支持从面板一键发送写作 / 大纲 / 审稿指令到当前 AI 会话'],
  ],
  panel: [
    '创作驾驶舱：自动聚合进度、硬伤警告、大纲欠账、待批提案与平台审稿抽样',
    '九阶段交互看板：点击阶段查看准入条件、跳转对应资产、一键切换/推进阶段',
    '立意与口径配置：直接修改书名、题材、一句话立意（logline）、投放平台与每章字数区间',
    '大纲与细纲管理：在线查看/编辑全书大纲、新建/编辑章节细纲、一键批准细纲',
    '角色卡工作台：查看全部人物卡全文、在线新建/编辑角色卡、声纹修复',
    '世界书完整 CRUD：新建、编辑、启用/停用、常驻开关、优先级、删除与世界硬规则管理',
    '设定与承诺书：在线编辑故事承诺书、一键生成题材承诺模板、管理术语表与作者偏好',
    '在线稿纸与听书：章节在线编辑保存（含门禁校验）、病灶审稿项勾选、前章影响分析、TTS 语音连播',
    '账本与伏笔中心：事实时间线、伏笔埋设与回收、人物关系、角色弧线、叙事契约、认知账本',
    '提案三路合并：查看修订提案全文、原稿/提案/当前稿逐段三路合并、应用或丢弃提案、档案抽取审批',
    '零 Token 诊断箱：全书体检（一致性+深扫）、黄金三章诊断、去 AI 味八维扫描、平台审稿、对账修复',
    '导入与导出：本地小说文本分章预览与导入、整书导出 Markdown / TXT 并触发浏览器直接下载',
  ],
  sessionOnly: [
    'AI 正文创作（novel_briefing → novel_write_chapter 多道门禁闭环，可由面板「AI 协同」一键触发）',
    'AI 自动生成大纲 / 人物卡 / 细纲 / 设定（可由面板「AI 协同」一键发送指令到当前对话）',
    'AI 深度润色与去 AI 味改写（模型提交修订提案后，回到面板「提案」标签页一键审批应用）',
  ],
};

const read = f => readFileSync(join(__dir, f), 'utf8');

export async function startPanel(loadSdk = () => import('sidecar_sdk'), env = process.env) {
  if (!env.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()) {
    console.error('[novel-forge] sidebar disabled: no UI token');
    return;
  }
  const { SidecarApp, Response } = await loadSdk();
  const app = new SidecarApp();

  app.page('/', () => read('ui/index.html'));
  app.page('/app.js', () => new Response(read('ui/app.js'), { contentType: 'application/javascript; charset=utf-8' }));
  app.page('/styles.css', () => new Response(read('ui/styles.css'), { contentType: 'text/css; charset=utf-8' }));

  app.api('/api/books', () => ({ books: listBooks(), root: ROOT }), 'POST');
  app.api('/api/capabilities', () => CAP, 'POST');

  app.api('/api/detail', async (d) => {
    try { return await callTool('novel_project', { action: 'status', book: assertBook(d?.book) }); }
    catch (e) { return { error: e.message }; }
  }, 'POST');

  app.api('/api/phase', async (d) => {
    try { return await callTool('novel_project', { action: 'phase', book: assertBook(d?.book) }); }
    catch (e) { return { error: e.message }; }
  }, 'POST');

  app.api('/api/dashboard', async (d) => {
    try { return { ok: true, result: await loadBookDashboard(d?.book) }; }
    catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/elements', async (d) => {
    try { return { ok: true, result: await loadBookElements(d?.book) }; }
    catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/diagnose', async (d) => {
    try {
      const book = assertBook(d?.book);
      const res = await callTool('novel_diagnose', { book });
      return { ok: true, result: res };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/chapters', (d) => {
    try { return { chapters: listChapters(d?.book) }; }
    catch (e) { return { error: e.message }; }
  }, 'POST');

  app.api('/api/chapter', (d) => {
    try { return readChapter(d?.book, Number(d?.n)); }
    catch (e) { return { error: e.message }; }
  }, 'POST');

  // 在线保存章节（支持门禁校验 + force 放行内容门禁 + rawDraft 直接存草稿）
  app.api('/api/chapter/save', async (d) => {
    try {
      const {
        fsio, store, fsioMod, chapterCommitMod, impactIoMod,
        versioningMod, punctuationMod, qualityDebtMod, annotationIoMod,
      } = await getRuntime();
      const bookId = assertBook(d?.book);
      const chapterNo = Number(d?.n ?? d?.chapter);
      if (!Number.isInteger(chapterNo) || chapterNo < 1) throw new Error('章节号必须为正整数');
      const rawContent = String(d?.text ?? '');
      if (!rawContent.trim()) throw new Error('正文不能为空');

      const content = punctuationMod.normalizeQuotes(rawContent).text;
      const novel = readMeta(bookId);
      store.migrateNovel(novel);
      const prev = novel.chapters?.[String(chapterNo)];
      const givenTitle = typeof d?.title === 'string' ? d.title.trim() : '';
      const placeholder = givenTitle === '' || givenTitle === `第 ${chapterNo} 章`;
      const title = placeholder ? (prev?.title ?? `第 ${chapterNo} 章`) : givenTitle;
      const force = d?.force === true;
      const rawDraft = d?.rawDraft === true;

      let judged = null;
      let sourceRefs = [];
      if (!rawDraft) {
        try {
          judged = await chapterCommitMod.runChapterGates({
            config: store.effectiveCharConfig(DEFAULT_CONFIG, novel).config,
            io: fsio,
            p: store.pathsFor(bookId),
            book: bookId,
            novel,
            n: chapterNo,
            content,
            castNames: Array.isArray(novel.cast) ? novel.cast : [],
            updates: [],
            force,
            committedBy: 'user',
            stageGate: false,
            skipBreaker: true,
          });
          sourceRefs = await impactIoMod.chapterSourceRefs(fsio, store.pathsFor(bookId), bookId, novel, chapterNo, content, {
            basis: judged.basis,
            facts: judged.facts,
            foreshadows: judged.foreshadows,
          });
        } catch (err) {
          if (chapterCommitMod.isGateRejection(err)) {
            return { ok: false, gateRejected: true, error: err.message };
          }
          throw err;
        }
      }

      let rec = null;
      let savedNovel = null;
      await fsioMod.updateJson(fsio, `${bookId}/novel.json`, async (latest) => {
        if (latest === undefined) throw new Error(`书目不存在：${bookId}`);
        store.migrateNovel(latest);
        const prevLatest = latest.chapters?.[String(chapterNo)];
        const names = (prevLatest?.files ?? []).map(f => (f.file || '').split('/').pop() ?? '');
        const version = versioningMod.nextVersion(names, chapterNo);
        const rel = `${bookId}/正文/${versioningMod.chapterFileName(chapterNo, title, version)}`;
        try {
          await fsio.writeText(rel, `${content.trimEnd()}\n`, 'create');
        } catch (error) {
          if (!fsioMod.isVersionConflict(error) || (await fsio.readText(rel)) !== `${content.trimEnd()}\n`) throw error;
        }
        const charCount = judged?.auditResult?.chars ?? content.replace(/\s+/g, '').length;
        rec = store.chapterRecord(prevLatest, {
          title,
          version,
          file: rel,
          chars: charCount,
          sourceRefs,
        });
        if (typeof d?.summary === 'string' && d.summary.trim()) rec.summary = d.summary.trim();
        if (!latest.chapters) latest.chapters = {};
        latest.chapters[String(chapterNo)] = rec;
        if (judged?.pacing?.record) {
          if (!latest.pacing || typeof latest.pacing !== 'object') latest.pacing = {};
          if (!latest.pacing.chapters || typeof latest.pacing.chapters !== 'object') latest.pacing.chapters = {};
          latest.pacing.chapters[String(chapterNo)] = judged.pacing.record;
        }
        if (judged) {
          latest.quality = {
            ...(latest.quality ?? {}),
            debts: qualityDebtMod.accumulateDebt(latest.quality?.debts, chapterNo, judged.debts ?? []),
          };
        }
        latest.updatedAt = new Date().toISOString();
        savedNovel = latest;
        return { value: latest };
      });

      let impact = null;
      await annotationIoMod.tryReanchorChapterAnnotations(fsio, store.pathsFor(bookId), {
        chapter: chapterNo,
        version: rec.latest,
        content,
      }).catch(() => {});
      try {
        impact = await impactIoMod.chapterImpactReport(fsio, store.pathsFor(bookId), bookId, savedNovel ?? novel, chapterNo);
      } catch {}

      await fsio.appendLine(
        `${bookId}/.novel/audit.jsonl`,
        fsioMod.auditLine('rest/chapter_save', {
          chapter: chapterNo,
          version: rec.latest,
          title,
          chars: rec.chars,
          forced: force,
          rawDraft,
        }, 'user')
      ).catch(() => {});

      const warnings = judged ? [
        ...(judged.verdict?.warnings ?? []),
        ...(judged.cgate?.warnings ?? []).map(w => w.message),
        ...(judged.softWarnings ?? []),
        ...(judged.cgate?.ok ? [] : (judged.cgate?.blocking ?? []).map(b => `已跳过内容门禁：${b.message}`)),
      ] : ['已作为草稿直接保存（跳过了门禁与字数下限校验）'];

      return {
        ok: true,
        result: {
          chapter: rec,
          n: chapterNo,
          title,
          text: content,
          chars: rec.chars,
          version: rec.latest,
          forced: force,
          rawDraft,
          impact,
          warnings,
        },
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }, 'POST');

  // 章节审稿病灶项（零 token，含 v1.11.1 记账体检测与人感处方）
  app.api('/api/chapter/review-issues', async (d) => {
    try {
      const { fsio, store, annotationIoMod, engineTasksMod, ledgerFlavorMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const chapterNo = Number(d?.n ?? d?.chapter);
      if (!Number.isInteger(chapterNo) || chapterNo <= 0) throw new Error('BAD_CHAPTER: 章节号必须为正整数');
      const novel = readMeta(bookId);
      const rec = novel.chapters?.[String(chapterNo)];
      const rel = store.chapterRelPath(rec, bookId);
      const content = rel ? await fsio.readText(rel) : (d?.text || '');
      if (!content || !content.trim()) throw new Error(`第 ${chapterNo} 章没有可审稿正文`);
      const version = rec?.latest || 1;
      const issues = await annotationIoMod.reviewAnnotations(fsio, store.pathsFor(bookId), {
        chapter: chapterNo,
        version,
        content,
        freshIssues: engineTasksMod.polishIssues(content, { top: DEFAULT_CONFIG.scanTopK }),
      });
      const ledgerFlavor = ledgerFlavorMod.measureLedgerFlavor(content);
      return { ok: true, result: { chapter: chapterNo, version, issues, ledgerFlavor } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 章节批注状态更新
  app.api('/api/chapter/annotation-status', async (d) => {
    try {
      const { fsio, store, annotationIoMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const chapterNo = Number(d?.n ?? d?.chapter);
      const annotationId = String(d?.id || '').trim();
      const status = String(d?.status || 'resolved').trim();
      const annotation = await annotationIoMod.setAnnotationStatus(fsio, store.pathsFor(bookId), {
        chapter: chapterNo,
        id: annotationId,
        status,
      });
      return { ok: true, result: { annotation } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 前章修改影响清单
  app.api('/api/chapter/impact', async (d) => {
    try {
      const { fsio, store, impactIoMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const chapterNo = Number(d?.n ?? d?.chapter);
      const novel = readMeta(bookId);
      if (!novel.chapters?.[String(chapterNo)]) throw new Error(`第 ${chapterNo} 章尚未保存`);
      const report = await impactIoMod.chapterImpactReport(fsio, store.pathsFor(bookId), bookId, novel, chapterNo);
      return { ok: true, result: report };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 提案队列与档案抽取提案
  app.api('/api/proposals', async (d) => {
    try {
      const { fsio, store, proposalsMod, extractionIoMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const val = await proposalsMod.listProposals(fsio, bookId);
      const extractionProposals = await extractionIoMod.listExtractionProposals(fsio, store.pathsFor(bookId));
      return { ok: true, result: { ...val, extractionProposals } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/proposal/detail', async (d) => {
    try {
      const { fsio, proposalsMod, paragraphMergeMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const pid = String(d?.id || '').trim();
      const detail = await proposalsMod.readProposal(fsio, bookId, pid);
      let mergePreview = null;
      if (typeof detail.baseContent === 'string' && typeof detail.currentContent === 'string' && typeof detail.content === 'string') {
        mergePreview = paragraphMergeMod.buildThreeWayMerge(detail.baseContent, detail.content, detail.currentContent);
      }
      return { ok: true, result: { ...detail, mergePreview } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/proposal/apply', async (d) => {
    try {
      const { fsio, proposalsMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const pid = String(d?.id || '').trim();
      const res = await proposalsMod.applyProposal(fsio, bookId, pid, DEFAULT_CONFIG, 'user');
      return { ok: true, result: res };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/proposal/discard', async (d) => {
    try {
      const { fsio, proposalsMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const pid = String(d?.id || '').trim();
      const res = await proposalsMod.discardProposal(fsio, bookId, pid, 'user');
      return { ok: true, result: res };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/proposal/merge', async (d) => {
    try {
      const { fsio, proposalsMod, paragraphMergeMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const pid = String(d?.id || '').trim();
      let content = d?.content;
      if (!content && Array.isArray(d?.rows)) {
        content = paragraphMergeMod.mergedText(d.rows, d.selections || {});
      }
      if (typeof content !== 'string' || !content.trim()) throw new Error('合并稿内容为空');
      const res = await proposalsMod.applyProposal(fsio, bookId, pid, DEFAULT_CONFIG, 'user', {
        mergedContent: content,
        expectedVersion: Number(d?.currentVersion),
        expectedHash: String(d?.currentHash || ''),
      });
      return { ok: true, result: res };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/extraction/apply', async (d) => {
    try {
      const { fsio, extractionIoMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const pid = String(d?.id || '').trim();
      const items = Array.isArray(d?.items) ? d.items : [];
      if (!items.length) throw new Error('请至少勾选一条档案候选');
      const res = await extractionIoMod.applyExtractionProposal(fsio, bookId, pid, items);
      return { ok: true, result: res };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 一站式保存书目元数据（书名 / 题材 / 一句话立意 / 阶段 / 投放平台 / 每章字数）
  app.api('/api/meta/save', async (d) => {
    try {
      const { fsio, store, fsioMod } = await getRuntime();
      const bookId = assertBook(d?.book);

      // 先校验平台与字数区间
      let parsedPlatform = undefined;
      if (d?.platform !== undefined) {
        const pRaw = String(d.platform).trim();
        parsedPlatform = pRaw === '' ? '' : store.parsePlatform(pRaw);
        if (parsedPlatform === null) throw new Error(`不支持的平台：${pRaw}`);
      }
      let parsedChars = undefined;
      if (d?.chars !== undefined) {
        const spec = store.parseCharsSpec(String(d.chars).trim());
        if (!spec.ok) throw new Error(`每章字数区间不合法：${spec.error}`);
        parsedChars = spec.limits; // null 表示清除自定义
      }

      let updated = null;
      await fsioMod.updateJson(fsio, `${bookId}/novel.json`, (novel) => {
        if (!novel) throw new Error('书目不存在');
        store.migrateNovel(novel);
        if (typeof d?.title === 'string' && d.title.trim()) novel.title = d.title.trim();
        if (typeof d?.genre === 'string') novel.genre = d.genre.trim() || '未分类';
        if (typeof d?.logline === 'string') novel.logline = d.logline.trim();
        if (typeof d?.stage === 'string' && d.stage.trim()) novel.stage = d.stage.trim();
        if (parsedPlatform !== undefined) {
          if (parsedPlatform === '') delete novel.platform;
          else novel.platform = parsedPlatform;
        }
        if (parsedChars !== undefined) {
          if (parsedChars === null) delete novel.charLimits;
          else novel.charLimits = { min: parsedChars.min, max: parsedChars.max };
        }
        novel.updatedAt = new Date().toISOString();
        updated = novel;
        return { value: novel };
      });
      await fsio.appendLine(
        `${bookId}/.novel/audit.jsonl`,
        fsioMod.auditLine('rest/meta_save', { book: bookId }, 'user')
      ).catch(() => {});
      return { ok: true, result: { book: bookId, meta: updated, charView: store.charLimitsView(DEFAULT_CONFIG, updated) } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 世界书完整 CRUD（兼容 always 与 always_active）
  app.api('/api/worldbook', async (d) => {
    try {
      const bookId = assertBook(d?.book);
      const el = await loadBookElements(bookId);
      return { ok: true, result: { count: el.settings.worldbook.length, entries: el.settings.worldbook, rules: el.settings.worldRules } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/worldbook/save', async (d) => {
    try {
      const { fsio, store, fsioMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const mode = d?.mode === 'edit' ? 'edit' : 'new';
      const entryId = String(d?.id || '').trim();
      const name = String(d?.name || entryId || '').trim();
      if (!name) throw new Error('条目名称/ID 不能为空');
      const content = String(d?.content || '');
      const keywords = typeof d?.keywords === 'string'
        ? d.keywords.split(/[,，、]/).map(s => s.trim()).filter(Boolean)
        : (Array.isArray(d?.keywords) ? d.keywords : []);
      const always = Boolean(d?.always || d?.always_active);
      const enabled = d?.enabled !== false;
      const priority = Number.isFinite(Number(d?.priority)) ? Number(d.priority) : 50;

      const { result } = await fsioMod.updateJson(fsio, `${bookId}/设定/世界书.json`, (current) => {
        const entries = Array.isArray(current) ? current : [];
        if (mode === 'edit' && entryId) {
          const idx = entries.findIndex(e => String(e.id) === entryId);
          if (idx === -1) throw new Error(`找不到世界书条目：${entryId}`);
          entries[idx] = {
            ...entries[idx],
            name,
            content,
            keywords,
            always,
            always_active: always,
            selective: !always && keywords.length > 0,
            enabled,
            priority,
          };
          return { value: entries, result: entries[idx] };
        } else {
          const newId = entryId && !entries.some(e => String(e.id) === entryId)
            ? entryId
            : store.nextWorldEntryId(entries);
          const created = {
            id: newId,
            name,
            content,
            keywords,
            always,
            always_active: always,
            selective: !always && keywords.length > 0,
            enabled,
            priority,
          };
          entries.push(created);
          return { value: entries, result: created };
        }
      });
      return { ok: true, result };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/worldbook/toggle', async (d) => {
    try {
      const { fsio, fsioMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const entryId = String(d?.id || '').trim();
      const { written, result } = await fsioMod.updateJson(fsio, `${bookId}/设定/世界书.json`, (current) => {
        const entries = Array.isArray(current) ? current : [];
        const idx = entries.findIndex(e => String(e.id) === entryId);
        if (idx === -1) return undefined;
        const prev = entries[idx];
        const nextEnabled = d?.enabled !== undefined ? Boolean(d.enabled) : (prev.enabled === false);
        entries[idx] = { ...prev, enabled: nextEnabled };
        return { value: entries, result: entries[idx] };
      });
      if (!written) throw new Error('条目不存在');
      return { ok: true, result };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/worldbook/delete', async (d) => {
    try {
      const { fsio, fsioMod } = await getRuntime();
      const bookId = assertBook(d?.book);
      const entryId = String(d?.id || '').trim();
      const { written } = await fsioMod.updateJson(fsio, `${bookId}/设定/世界书.json`, (current) => {
        const entries = Array.isArray(current) ? current : [];
        const kept = entries.filter(e => String(e.id) !== entryId);
        if (kept.length === entries.length) return undefined;
        return { value: kept };
      });
      if (!written) throw new Error('条目不存在');
      return { ok: true, deleted: entryId };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 通用 novel_* 工具调用入口
  app.api('/api/call', async (d) => {
    if (!d?.tool) return { ok: false, error: '缺少 tool' };
    try { return { ok: true, result: await callTool(d.tool, d.args || {}) }; }
    catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 改名：只改 novel.json 的 title，不动目录名
  app.api('/api/rename', (d) => {
    try {
      const name = assertBook(d?.book);
      const title = String(d?.title || '').trim();
      if (!title) throw new Error('新书名不能为空');
      const nj = join(bookDir(name), 'novel.json');
      const j = JSON.parse(readFileSync(nj, 'utf8'));
      const old = j.title;
      j.title = title;
      j.updatedAt = new Date().toISOString();
      writeFileSync(nj, JSON.stringify(j, null, 2) + '\n', 'utf8');
      return { ok: true, book: name, old, title };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 删除：整本书目录
  app.api('/api/delete', (d) => {
    try {
      const name = assertBook(d?.book);
      const dir = bookDir(name);
      if (!existsSync(dir)) throw new Error('书目不存在');
      if (!existsSync(join(dir, 'novel.json'))) throw new Error('不是小说工程目录，已拒绝');
      if (containsLink(dir)) throw new Error('目录内含符号链接 / junction，已拒绝删除');
      rmSync(dir, { recursive: true, force: true });
      return { ok: true, book: name, deleted: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  // 导出：既调用 novel_export 落盘，又返回全文内容供浏览器直接触发文件下载；
  // 若当前为 0 章正文，则自动组装《大纲与设定集》返回，避免下载 0 字节空文件！
  app.api('/api/export', async (d) => {
    try {
      const book = assertBook(d?.book);
      const format = d?.format === 'txt' ? 'txt' : 'md';
      const r = await callTool('novel_export', { book, format });
      const dir = bookDir(book);
      let content = '';
      if (r?.path) {
        const rel = r.path.startsWith(book + '/') ? r.path.slice(book.length + 1) : r.path;
        const fp = resolve(join(dir, rel));
        if (fp.startsWith(dir + sep) && existsSync(fp)) {
          content = readFileSync(fp, 'utf8');
        }
      }
      let isSettingPack = false;
      if (!content.trim()) {
        // 0 章正文时自动打包已有的大纲、故事承诺书、人物卡、世界书
        const el = await loadBookElements(book);
        const parts = [`# 《${el.meta.title}》设定与大纲汇编\n`];
        if (el.meta.logline) parts.push(`> 立意：${el.meta.logline}\n`);
        if (el.settings.promise) parts.push(`## 故事承诺书\n\n${el.settings.promise}\n`);
        if (el.outline.full) parts.push(`## 全书大纲\n\n${el.outline.full}\n`);
        if (el.characters.length) {
          parts.push(`## 角色档案（${el.characters.length} 人）\n`);
          for (const c of el.characters) parts.push(`### ${c.name}\n\n${c.text}\n`);
        }
        if (el.settings.worldbook.length) {
          parts.push(`## 世界书（${el.settings.worldbook.length} 条）\n`);
          for (const w of el.settings.worldbook) parts.push(`### ${w.name} (${w.id})\n\n${w.content}\n`);
        }
        if (el.outline.chapterOutlines.length) {
          parts.push(`## 章节细纲（${el.outline.chapterOutlines.length} 章）\n`);
          for (const co of el.outline.chapterOutlines) parts.push(`### 第 ${co.chapter} 章\n\n${co.text}\n`);
        }
        content = parts.join('\n');
        isSettingPack = true;
      }
      const ext = format === 'txt' ? 'txt' : 'md';
      const fileName = isSettingPack ? `《${book}》设定与大纲汇编.${ext}` : `《${book}》.${ext}`;
      return { ok: true, result: { ...r, content, fileName, isSettingPack } };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  app.api('/api/clone', async (d) => {
    try {
      const from_book = assertBook(d?.from_book);
      const new_book = assertBook(d?.new_book);
      const args = { from_book, new_book };
      if (d?.title) args.title = String(d.title);
      return { ok: true, result: await callTool('novel_clone_project', args) };
    } catch (e) { return { ok: false, error: e.message }; }
  }, 'POST');

  await app.run();
  console.log('[novel-forge] panel ready, root=' + ROOT);
  return app;
}

if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) await startPanel();
