'use strict';
/*
 * i18n.js —— 界面文案层（v1.2.0）
 *
 * 设计要点：
 * 1) 中文（zh）是原始文案，逐字保留 v1.1.x 的说法；其余语言一律用英文（en）。
 * 2) 语言跟随浏览器界面语言（chrome.i18n.getUILanguage），中文系统 → 中文，其他 → 英文，不做手动开关。
 * 3) 文案值可以是字符串（支持 {n} 占位）或函数（拿得到数字，好处理英文单复数）。
 * 4) HTML 里用 data-i18n / data-i18n-title / data-i18n-aria / data-i18n-placeholder 挂 key，
 *    可选的 data-n 会作为 {n} 传给文案函数（下拉框「2 个 / 12 个」用得上）。
 */
(function (global) {
  // 英文单复数小工具：只在 en 里用
  const one = (n, single, plural) => (n === 1 ? single : plural);

  const ZH = {
    /* ---------- 骨架 ---------- */
    'app.title': '咔嚓书签看板',
    'app.loading': '读取中…',
    'path.noFolders': '没有可用文件夹',
    'empty.noLinks': '没有找到含链接的文件夹',
    'empty.noLinksBookmarks': '没有找到含链接的收藏夹文件夹',
    'tree.aria': '收藏夹文件夹',
    'tree.loading': '正在读取收藏夹…',
    'tree.untitled': '(未命名)',
    'sidebar.collapse': '收起侧边栏',
    'sidebar.expand': '展开侧边栏',

    /* ---------- 左下统计面板 ---------- */
    'stats.totalLabel': '共计收藏链接',
    'stats.needLabel': '待更新快照',
    'stats.etaLabel': '预计耗时',
    'stats.progressLabel': '生成进度',
    'stats.remainingLabel': '剩余约',
    'stats.done': '已全部更新',
    'stats.counting': '统计中…',
    'stats.countingOf': (v) => `统计中 ${v.done}/${v.total}`,
    'stats.count': (v) => `${v.n} 个`,
    'stats.progress': (v) => `${v.done} / ${v.total}`,
    'stats.remaining': (v) => `${v.n} 分钟`,
    'stats.remainingLess': '不到 1 分钟',
    'stats.estimate': (v) => v.m >= 60
      ? `${Math.round((v.m / 60) * 10) / 10} 小时`
      : `${v.m} 分钟`,

    /* ---------- 按钮与悬停提示 ---------- */
    'btn.shot': '生成 / 更新快照',
    'btn.stop': '停止生成',
    'btn.clear': '清除既有快照缓存',
    'btn.shotTitle': '为选中文件夹及其所有子文件夹生成快照：已有的自动跳过。要单独重拍某一张，右键点那张卡片',
    'btn.shotTitleRunning': '正在生成快照：点一下可随时停止，已拍好的会保留',
    'btn.clearTitle': '清除选中文件夹及其所有子文件夹的既有快照缓存，不影响其他文件夹，不重新抓取',

    /* ---------- 工具栏与卡片 ---------- */
    'tb.perRow': '每行',
    'tb.perRowHint': '每行显示的卡片数',
    'tb.columns': (v) => `${v.n} 个`,
    'tb.thumb': '缩略图',
    'tb.thumbHint': '选择缩略图来源',
    'tb.modeTitle': '标题封面（推荐）',
    'tb.modeIcon': '仅图标',
    'tb.search': '筛选标题或网址…',
    'cover.mark': '标题封面',
    'card.untitled': '(无标题)',
    'card.noHost': '链接',

    /* ---------- 空状态 ---------- */
    'empty.onlySubfolders': '这个文件夹里没有直接的书签。子文件夹里的可点左侧栏查看，或直接点「生成 / 更新快照」批量生成全部子文件夹',
    'status.pickFolder': '请先选一个文件夹',
    'status.pickFolderWithLinks': '请先选一个含链接的文件夹',
    'status.noPagesInSubfolders': (v) => `这个文件夹下的 ${v.n} 个子文件夹里没有可生成快照的网页`,

    /* ---------- 状态栏：加载与统计 ---------- */
    'status.readingBookmarks': '读取书签…',
    'status.loadingThumbs': (v) => `加载缩略图 ${v.done}/${v.total}…`,
    'status.thumbs': (v) => `缩略图 ${v.done}/${v.total}`,
    'status.totalLinks': (v) => `共 ${v.n} 个链接`,
    'status.showingOf': (v) => `显示 ${v.v} / ${v.t} 个`,
    'status.countingLinks': '正在统计该文件夹下的所有链接…',
    'status.checkingShots': (v) => `正在检查已有快照 ${v.done}/${v.total}…`,
    'status.upToDate': (v) => `该文件夹${v.folders ? `连同 ${v.folders} 个子文件夹` : ''}的快照已是最新（共 ${v.total} 张）。想重拍某一张，右键点那张卡片`,
    'status.cancelled': (v) => `已取消（共需新拍 ${v.need} 张）`,

    /* ---------- 状态栏：生成流程 ---------- */
    'status.starting': (v) => `${v.stale ? `已清理 ${v.stale} 个遗留窗口，` : ''}开始生成快照（${v.folders ? `含 ${v.folders} 个子文件夹` : '本文件夹'}，共 ${v.total} 张，需新拍 ${v.need} 张）`,
    'status.progressShot': (v) => `快照 ${v.done}/${v.total} · ${v.host}（${v.folders ? `含 ${v.folders} 个子文件夹` : '本文件夹'}，需新拍 ${v.need} 张）`,
    'status.retryFailed': (v) => `自动补拍失败的 ${v.done}/${v.total} · ${v.host}`,
    'status.stopping': '正在停止…这一张拍完就停，已拍好的会保留',
    'status.stopped': (v) => `已停止：处理 ${v.done}/${v.total}，新拍 ${v.fresh} 张${v.failed ? `，失败 ${v.failed} 张` : ''}（再点按钮继续，已拍好的不会重拍）`,
    'status.finishedErrors': (v) => `完成 ${v.done}/${v.total}，失败 ${v.failed}：${v.msg}（已自动补拍过一轮；再点一次只补这些，也可右键单张重拍）`,
    'status.finishedSkipped': (v) => `快照完成：新拍 ${v.fresh} 张，跳过已有 ${v.skipped} 张（共 ${v.total} 张，${v.folders ? `含 ${v.folders} 个子文件夹` : '本文件夹'}）`,
    'status.finished': (v) => `快照完成，共 ${v.fresh} 张（${v.folders ? `含 ${v.folders} 个子文件夹` : '本文件夹'}）`,

    /* ---------- 状态栏：单张重拍与清除 ---------- */
    'status.reShootingOne': '正在重拍单张，请稍等',
    'status.busyReshoot': '正在生成快照，等这一批结束再单张重拍',
    'status.busyClear': '正在生成快照，等这一批结束再清除',
    'status.reShooting': '正在重拍这张快照…',
    'status.oneUpdated': '这张快照已更新',
    'status.oneFailed': (v) => `这张重拍失败：${v.msg}（原图保留）`,
    'status.oneCleared': '已清除这张的快照（右键可重拍）',
    'status.scanClear': '正在统计要清除的范围…',
    'status.nothingToClear': '这个文件夹下没有可清除的快照',
    'status.clearCancelled': '已取消清除',
    'status.cleared': (v) => `已清除${v.folders ? `当前文件夹连同 ${v.folders} 个子文件夹` : '当前文件夹'}的快照（共 ${v.n} 个链接），其他文件夹未受影响`,
    'status.loadFailed': (v) => `加载失败：${v.msg}`,

    /* ---------- 右键菜单 ---------- */
    'ctx.reshoot': '重拍这张快照',
    'ctx.clear': '清除这张的快照',
    'ctx.reshootAll': '重拍本文件夹全部',
    'ctx.reshootAllHint': (v) => `${v.n} 张`,
    'ctx.reshootDeep': '重拍本文件夹 + 子文件夹',
    'ctx.reshootDeepHint': '全部重拍',

    /* ---------- 系统确认框 ---------- */
    'confirm.batch': (v) => `当前文件夹${v.folders ? `连同 ${v.folders} 个子文件夹` : ''}共有 ${v.total} 个网页，其中 ${v.need} 张需要新拍。\n\n按每张约 6 秒估算，需要约 ${v.estMin} 分钟，期间会不断弹出截图窗口、抢占前台。\n\n开始后可随时点「停止生成」中断，已拍好的会保留。`,
    'confirm.clear': (v) => `将清除${v.folders ? `当前文件夹连同 ${v.folders} 个子文件夹` : '当前文件夹'}的快照缓存，共 ${v.n} 个链接。\n\n其他文件夹不受影响；清除后这些卡片会回到标题封面，需要重新「生成 / 更新快照」才会有真实页面。`,

    /* ---------- 错误 ---------- */
    'err.noImage': '未取得图像',
    'err.captureFailed': '快照失败（重试 3 次仍未取得图像）',
    'err.loadTimeout': '加载超时',
    'err.noWindow': '无法创建截图窗口',
    'err.idbTimeout': 'IndexedDB 打开超时',
    'err.idbFailed': 'IndexedDB 打开失败'
  };

  const EN = {
    /* ---------- shell ---------- */
    'app.title': 'Kacha Bookmark Board',
    'app.loading': 'Loading…',
    'path.noFolders': 'No folders available',
    'empty.noLinks': 'No folders with links found',
    'empty.noLinksBookmarks': 'No folders with links found',
    'tree.aria': 'Bookmark folders',
    'tree.loading': 'Reading bookmarks…',
    'tree.untitled': '(Untitled)',
    'sidebar.collapse': 'Collapse sidebar',
    'sidebar.expand': 'Expand sidebar',

    /* ---------- stats panel ---------- */
    'stats.totalLabel': 'Bookmarks',
    'stats.needLabel': 'Outdated',
    'stats.etaLabel': 'Est. time',
    'stats.progressLabel': 'Progress',
    'stats.remainingLabel': 'Remaining',
    'stats.done': 'Up to date',
    'stats.counting': 'Counting…',
    'stats.countingOf': (v) => `Counting ${v.done}/${v.total}`,
    'stats.count': (v) => `${v.n}`,
    'stats.progress': (v) => `${v.done} / ${v.total}`,
    'stats.remaining': (v) => `${v.n} min`,
    'stats.remainingLess': 'under 1 min',
    'stats.estimate': (v) => v.m >= 60
      ? `${Math.round((v.m / 60) * 10) / 10} h`
      : `${v.m} min`,

    /* ---------- buttons ---------- */
    'btn.shot': 'Update screenshots',
    'btn.stop': 'Stop',
    'btn.clear': 'Clear screenshot cache',
    'btn.shotTitle': 'Generate screenshots for the selected folder and all its subfolders. Existing ones are skipped. To capture a single card again, right-click it.',
    'btn.shotTitleRunning': 'Generating screenshots — click to stop anytime. Finished ones are kept.',
    'btn.clearTitle': 'Clear cached screenshots for the selected folder and all its subfolders. Other folders are untouched; nothing is re-captured.',

    /* ---------- toolbar & cards ---------- */
    'tb.perRow': 'Per row',
    'tb.perRowHint': 'Cards per row',
    'tb.columns': (v) => `${v.n}`,
    'tb.thumb': 'Thumbnails',
    'tb.thumbHint': 'Choose thumbnail source',
    'tb.modeTitle': 'Title cover (recommended)',
    'tb.modeIcon': 'Icon only',
    'tb.search': 'Filter by title or URL…',
    'cover.mark': 'Title cover',
    'card.untitled': '(Untitled)',
    'card.noHost': 'link',

    /* ---------- empty states ---------- */
    'empty.onlySubfolders': 'This folder has no bookmarks of its own. Browse its subfolders in the sidebar, or click “Update screenshots” to capture them all at once.',
    'status.pickFolder': 'Select a folder first',
    'status.pickFolderWithLinks': 'Select a folder that contains links first',
    'status.noPagesInSubfolders': (v) => v.n === 1
      ? 'The 1 subfolder here contains no web pages to capture'
      : `The ${v.n} subfolders here contain no web pages to capture`,

    /* ---------- status: loading & counting ---------- */
    'status.readingBookmarks': 'Reading bookmarks…',
    'status.loadingThumbs': (v) => `Loading thumbnails ${v.done}/${v.total}…`,
    'status.thumbs': (v) => `Thumbnails ${v.done}/${v.total}`,
    'status.totalLinks': (v) => `${v.n} ${one(v.n, 'link', 'links')}`,
    'status.showingOf': (v) => `Showing ${v.v} of ${v.t}`,
    'status.countingLinks': 'Counting all links in this folder…',
    'status.checkingShots': (v) => `Checking existing screenshots ${v.done}/${v.total}…`,
    'status.upToDate': (v) => `Screenshots for this folder${v.folders ? ` and its ${v.folders} subfolders` : ''} are up to date (${v.total} total). To capture one again, right-click its card.`,
    'status.cancelled': (v) => `Cancelled (${v.need} to capture)`,

    /* ---------- status: capture run ---------- */
    'status.starting': (v) => `${v.stale ? `Cleaned up ${v.stale} leftover ${one(v.stale, 'window', 'windows')}. ` : ''}Starting: ${v.folders ? `this folder and its ${v.folders} subfolders` : 'this folder'}, ${v.total} total, ${v.need} to capture`,
    'status.progressShot': (v) => `Screenshot ${v.done}/${v.total} · ${v.host} (${v.folders ? `including ${v.folders} subfolders` : 'this folder'}, ${v.need} to capture)`,
    'status.retryFailed': (v) => `Retrying failed ${v.done}/${v.total} · ${v.host}`,
    'status.stopping': 'Stopping… finishing this one; completed screenshots are kept',
    'status.stopped': (v) => `Stopped: ${v.done}/${v.total} processed, ${v.fresh} new${v.failed ? `, ${v.failed} failed` : ''} (click again to continue; existing ones are kept)`,
    'status.finishedErrors': (v) => `Done ${v.done}/${v.total}, ${v.failed} failed: ${v.msg} (one automatic retry already ran; click again to retry only these, or right-click a card)`,
    'status.finishedSkipped': (v) => `Done: ${v.fresh} new, ${v.skipped} skipped (${v.total} total, ${v.folders ? `including ${v.folders} subfolders` : 'this folder'})`,
    'status.finished': (v) => `Done: ${v.fresh} screenshots (${v.folders ? `including ${v.folders} subfolders` : 'this folder'})`,

    /* ---------- status: single card & clearing ---------- */
    'status.reShootingOne': 'Capturing one card again, please wait',
    'status.busyReshoot': 'Screenshots are being generated; wait for this batch to finish',
    'status.busyClear': 'Screenshots are being generated; wait for this batch to finish',
    'status.reShooting': 'Capturing this card again…',
    'status.oneUpdated': 'Screenshot updated',
    'status.oneFailed': (v) => `Capture failed: ${v.msg} (previous image kept)`,
    'status.oneCleared': 'Screenshot cleared (right-click to capture again)',
    'status.scanClear': 'Checking what to clear…',
    'status.nothingToClear': 'No screenshots to clear in this folder',
    'status.clearCancelled': 'Clear cancelled',
    'status.cleared': (v) => `Cleared screenshots for ${v.folders ? `this folder and ${v.folders} subfolders` : 'this folder'} (${v.n} ${one(v.n, 'link', 'links')}); other folders untouched`,
    'status.loadFailed': (v) => `Failed to load: ${v.msg}`,

    /* ---------- context menu ---------- */
    'ctx.reshoot': 'Capture again',
    'ctx.clear': 'Clear this screenshot',
    'ctx.reshootAll': 'Capture this folder again',
    'ctx.reshootAllHint': (v) => `all ${v.n}`,
    'ctx.reshootDeep': 'Capture folder + subfolders',
    'ctx.reshootDeepHint': 'all',

    /* ---------- confirm dialogs ---------- */
    'confirm.batch': (v) => `This folder${v.folders ? ` and its ${v.folders} subfolders` : ''} ${v.folders || v.total !== 1 ? 'have' : 'has'} ${v.total} ${one(v.total, 'web page', 'web pages')}; ${v.need} of them ${one(v.need, 'needs', 'need')} new screenshots.\n\nAt about 6 s each, this will take roughly ${v.estMin} min. A capture window will keep popping up and taking focus.\n\nYou can stop anytime with “Stop”; finished screenshots are kept.`,
    'confirm.clear': (v) => `This will clear cached screenshots for ${v.folders ? `this folder and its ${v.folders} subfolders` : 'this folder'} — ${v.n} links in total.\n\nOther folders are not affected. Those cards will fall back to title covers until you click “Update screenshots” again.`,

    /* ---------- errors ---------- */
    'err.noImage': 'No image captured',
    'err.captureFailed': 'Capture failed (no image after 3 attempts)',
    'err.loadTimeout': 'Load timed out',
    'err.noWindow': 'Could not create the capture window',
    'err.idbTimeout': 'IndexedDB timed out',
    'err.idbFailed': 'Failed to open IndexedDB'
  };

  function detectLang() {
    // 调试用覆盖：board.html?lang=en / ?lang=zh，免去改浏览器界面语言
    let override = '';
    try { override = new URLSearchParams(location.search).get('lang') || ''; } catch (_) { /* 忽略 */ }
    if (/^(zh|en)/i.test(override)) return /^zh/i.test(override) ? 'zh' : 'en';

    let tag = '';
    try { tag = chrome.i18n.getUILanguage() || ''; } catch (_) { /* 非扩展环境 */ }
    if (!tag) tag = navigator.language || '';
    return /^zh/i.test(tag) ? 'zh' : 'en';
  }

  const LANG = detectLang();
  const TABLE = LANG === 'zh' ? ZH : EN;

  // 取文案：先查当前语言，缺 key 时回落中文（保证任何时候都不出空白）
  function t(key, vars) {
    let v = TABLE[key];
    if (v === undefined) v = ZH[key];
    if (v === undefined) {
      console.warn('[i18n] missing key:', key);
      return key;
    }
    if (typeof v === 'function') return String(v(vars || {}));
    return vars
      ? String(v).replace(/\{(\w+)\}/g, (m, name) => (vars[name] != null ? vars[name] : m))
      : String(v);
  }

  function paramsOf(el) {
    if (el.dataset.n === undefined) return undefined;
    return { n: Number(el.dataset.n) };
  }

  function apply(root) {
    const scope = root || document;
    document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en';
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n, paramsOf(el));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle, paramsOf(el));
    });
    scope.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', t(el.dataset.i18nAria, paramsOf(el)));
    });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder, paramsOf(el));
    });
  }

  global.i18n = { t, apply, lang: LANG, isZh: LANG === 'zh' };
  global.t = t; // 让 board.js 里直接写 t('key') 少几个字符

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => apply(), { once: true });
  } else {
    apply();
  }
})(typeof window !== 'undefined' ? window : globalThis);
