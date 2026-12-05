'use strict';

const $ = (id) => document.getElementById(id);
const treeEl = $('tree');
const currentPathEl = $('current-path');
const columnsSelect = $('columns-select');
const thumbModeSelect = $('thumb-mode-select');
const shotBtn = $('shot-btn');
const clearBtn = $('clear-btn');
const searchInput = $('search-input');
const statusEl = $('status');
const grid = $('grid');
const empty = $('empty');
const emptyText = $('empty-text');
const appEl = document.querySelector('.app');
const collapseBtn = $('collapse-btn');
const expandBtn = $('expand-btn');
const versionEl = $('version');

const CACHE_KEY = 'thumbCache';
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const SHOT_MAX_AGE = 60 * 24 * 60 * 60 * 1000; // 截图缓存最长保留 60 天
const SHOT_TIMEOUT = 25000; // 单个截图硬超时（借鉴 Visual bookmarks）
const CAPTURE_TIMEOUT = 8000; // captureVisibleTab 单独超时
const VALID_MODES = ['title', 'icon'];
const VALID_COLS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

let bookmarkTree = [];
let allFolders = [];
let selectedFolder = null;
let currentLinks = [];
let cache = {};
let renderToken = 0;
let expanded = new Set();

function isValidUrl(url) { return /^https?:\/\//i.test(url || ''); }
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } }
function initialOf(title) { return (title || '?').trim().charAt(0).toUpperCase(); }
function setStatus(msg) { statusEl.textContent = msg || ''; }

function withTimeout(promise, ms, fallback, label) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms))
  ]);
}

/* ---------- 设置 ---------- */
function loadSettings() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (data) => {
      if (settled) return;
      settled = true;
      const d = data || {};
      let mode = VALID_MODES.includes(d.thumbMode) ? d.thumbMode : 'title';
      let cols = VALID_COLS.includes(d.columns) ? d.columns : 6;
      if (d.settingsVersion !== 5) {
        mode = 'title';
        cols = 6;
        try { chrome.storage.sync.set({ settingsVersion: 5, thumbMode: mode, columns: cols }); } catch {}
      }
      resolve({ folderPath: d.folderPath || '', columns: cols, thumbMode: mode, sidebarCollapsed: !!d.sidebarCollapsed });
    };
    try {
      chrome.storage.sync.get(['folderPath', 'columns', 'thumbMode', 'settingsVersion', 'sidebarCollapsed'], done);
    } catch { done({}); }
    setTimeout(() => done({}), 3000);
  });
}
function saveSetting(key, value) { try { chrome.storage.sync.set({ [key]: value }); } catch {} }

function loadCache() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (d) => {
      if (settled) return;
      settled = true;
      resolve((d && d[CACHE_KEY]) || {});
    };
    try { chrome.storage.local.get(CACHE_KEY, done); } catch { done({}); }
    setTimeout(() => done({}), 2000);
  });
}
function saveCache() { try { chrome.storage.local.set({ [CACHE_KEY]: cache }); } catch {} }

/* ---------- 截图缓存 IndexedDB ---------- */
let shotDb = null;
function openShotDb() {
  if (shotDb) return Promise.resolve(shotDb);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('bookmarkBoardShots', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('shots')) {
        const store = db.createObjectStore('shots');
        store.createIndex('ts', 'ts', { unique: false });
      }
    };
    req.onsuccess = () => { shotDb = req.result; resolve(shotDb); };
    req.onerror = () => reject(req.error);
  });
}
function txDone(tx) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(); } };
    tx.oncomplete = finish;
    tx.onerror = finish;
    tx.onabort = finish;
  });
}
async function getCachedShot(url) {
  try {
    const db = await openShotDb();
    return await new Promise((resolve) => {
      const r = db.transaction('shots', 'readonly').objectStore('shots').get(url);
      r.onsuccess = () => {
        const v = r.result;
        resolve(v && typeof v === 'object' && v.data ? v.data : (typeof v === 'string' ? v : null));
      };
      r.onerror = () => resolve(null);
      setTimeout(() => resolve(null), 3000);
    });
  } catch { return null; }
}
async function putCachedShot(url, dataUrl) {
  try {
    const db = await openShotDb();
    const tx = db.transaction('shots', 'readwrite');
    tx.objectStore('shots').put({ data: dataUrl, ts: Date.now() }, url);
    await withTimeout(txDone(tx), 4000, null);
  } catch {}
}
async function clearCachedShots() {
  try {
    const db = await openShotDb();
    const tx = db.transaction('shots', 'readwrite');
    tx.objectStore('shots').clear();
    await withTimeout(txDone(tx), 4000, null);
  } catch {}
}
// 只删除指定网址的截图缓存（文件夹级刷新用，不影响其他文件夹）
async function deleteCachedShots(urls) {
  try {
    const db = await openShotDb();
    const tx = db.transaction('shots', 'readwrite');
    const store = tx.objectStore('shots');
    (urls || []).forEach((u) => store.delete(u));
    await withTimeout(txDone(tx), 4000, null);
  } catch {}
}
// 自动清理：删除超过 60 天的旧截图，以及已不在任何书签里的截图
async function pruneShotCache() {
  try {
    const db = await openShotDb();
    const validUrls = new Set();
    const collect = (nodes) => nodes.forEach((n) => {
      if (n.url && isValidUrl(n.url)) validUrls.add(n.url);
      if (n.children) collect(n.children);
    });
    const tree = await withTimeout(
      new Promise((resolve) => chrome.bookmarks.getTree(resolve)), 5000, []);
    collect(tree);
    if (!validUrls.size) return; // 读取失败时不误删

    const keys = await new Promise((resolve) => {
      const r = db.transaction('shots', 'readonly').objectStore('shots').getAllKeys();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => resolve([]);
      setTimeout(() => resolve([]), 4000);
    });
    const now = Date.now();
    const stale = [];
    for (const k of keys) {
      const rec = await new Promise((resolve) => {
        const r = db.transaction('shots', 'readonly').objectStore('shots').get(k);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => resolve(null);
      });
      const tooOld = rec && rec.ts && (now - rec.ts > SHOT_MAX_AGE);
      if (!validUrls.has(k) || tooOld) stale.push(k);
    }
    if (stale.length) {
      const tx = db.transaction('shots', 'readwrite');
      const store = tx.objectStore('shots');
      stale.forEach((k) => store.delete(k));
      await withTimeout(txDone(tx), 5000, null);
    }
  } catch {}
}

/* ---------- 书签树 ---------- */
function buildTree(nodes, path = []) {
  const result = [];
  for (const node of nodes || []) {
    if (node.url) continue;
    const here = node.title ? [...path, node.title] : path;
    const children = node.children || [];
    const count = children.filter((c) => isValidUrl(c.url)).length;
    const hasLinks = count > 0;
    const kids = buildTree(children, here);
    if (hasLinks || kids.length) {
      result.push({ id: node.id, name: node.title || '(未命名)', path: here.join(' / '), hasLinks, count, children: kids });
    }
  }
  return result;
}
function unwrapRoots(tree) {
  if (Array.isArray(tree) && tree.length === 1 && !tree[0].title && Array.isArray(tree[0].children)) {
    return tree[0].children;
  }
  return tree || [];
}
function findByPath(nodes, path) {
  if (!path) return null;
  for (const n of nodes) {
    if (n.path === path) return n;
    const found = findByPath(n.children, path);
    if (found) return found;
  }
  return null;
}
function findById(nodes, id) {
  for (const n of nodes) {
    if (n.id === id) return n;
    const found = findById(n.children, id);
    if (found) return found;
  }
  return null;
}

/* ---------- 左侧树渲染 ---------- */
// 唯一的箭头图形：折叠朝右，展开由 CSS 旋转 90° 朝下。用 SVG 保证任何字号下形状一致
function makeChevron() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M4.5 2.5 L8 6 L4.5 9.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

function renderTree() {
  treeEl.innerHTML = '';
  if (!bookmarkTree.length) {
    const div = document.createElement('div');
    div.className = 'tree-empty';
    div.textContent = '正在读取收藏夹…';
    treeEl.appendChild(div);
    return;
  }
  const render = (nodes, depth) => {
    for (const node of nodes) {
      const line = document.createElement('div');
      line.className = 'tree-row';
      if (selectedFolder && node.id === selectedFolder.id) line.classList.add('active');
      // 每级缩进 = 箭头宽度(18) + 间距(4)，子行箭头正好对齐父行文字
      line.style.paddingLeft = `${6 + depth * 22}px`;
      line.dataset.id = node.id;

      // 全树只用同一个 SVG 箭头：折叠朝右、展开旋转 90° 朝下；叶子留空白占位，不再出现第二种符号
      const toggle = document.createElement('span');
      toggle.className = 'tree-toggle';
      if (node.children.length) {
        toggle.classList.add('branch');
        if (expanded.has(node.id)) toggle.classList.add('open');
        toggle.appendChild(makeChevron());
      } else {
        toggle.classList.add('leaf');
      }

      const label = document.createElement('span');
      label.className = 'tree-label';
      label.textContent = node.name;
      label.title = node.path;

      line.appendChild(toggle);
      line.appendChild(label);
      if (node.count) {
        const c = document.createElement('span');
        c.className = 'tree-count';
        c.textContent = String(node.count);
        line.appendChild(c);
      }
      treeEl.appendChild(line);
      if (expanded.has(node.id)) render(node.children, depth + 1);
    }
  };
  render(bookmarkTree, 0);
}

treeEl.addEventListener('click', (e) => {
  const line = e.target.closest('.tree-row');
  if (!line) return;
  const node = findById(bookmarkTree, line.dataset.id);
  if (!node) return;
  if (e.target.closest('.tree-toggle') && node.children.length) {
    if (expanded.has(node.id)) expanded.delete(node.id); else expanded.add(node.id);
    renderTree();
    return;
  }
  if (node.hasLinks) selectFolder(node);
  else if (node.children.length) {
    if (expanded.has(node.id)) expanded.delete(node.id); else expanded.add(node.id);
    renderTree();
  }
});

function selectFolder(folder) {
  selectedFolder = folder;
  currentPathEl.textContent = folder.path || folder.name;
  saveSetting('folderPath', folder.path);
  renderTree();
  renderBoard();
}

/* ---------- 图标兜底 ---------- */
function faviconCandidates(url) {
  const host = hostOf(url);
  if (!host) return [];
  return [`https://${host}/favicon.ico`, `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`];
}
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
// 纯灰阶封面：深色主题沉入底色，浅色主题用浅灰纸面；dataset.hue 保留以便日后恢复彩色
function applyCoverColors(cover) {
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (dark) {
    cover.style.background = 'linear-gradient(135deg, hsl(0, 0%, 27%), hsl(0, 0%, 19%))';
    cover.style.setProperty('--cover-fg', '#e3e6ea');
    cover.style.setProperty('--cover-fg-sub', 'rgba(227,230,234,0.60)');
    cover.style.setProperty('--cover-fg-line', 'rgba(227,230,234,0.30)');
  } else {
    cover.style.background = 'linear-gradient(135deg, hsl(0, 0%, 92%), hsl(0, 0%, 82%))';
    cover.style.setProperty('--cover-fg', '#2b3038');
    cover.style.setProperty('--cover-fg-sub', 'rgba(43,48,56,0.66)');
    cover.style.setProperty('--cover-fg-line', 'rgba(43,48,56,0.22)');
  }
  cover.style.setProperty('--cover-shadow', 'none');
}
function makeTitleCover(link) {
  const cover = document.createElement('div');
  cover.className = 'title-cover';
  cover.dataset.hue = String((hashString(link.url) >>> 16) % 360);
  applyCoverColors(cover);
  const mark = document.createElement('span');
  mark.className = 'title-cover-mark'; mark.textContent = '标题封面';
  const text = document.createElement('div');
  text.className = 'title-cover-text'; text.textContent = link.title || hostOf(link.url) || '(无标题)';
  const host = document.createElement('div');
  host.className = 'title-cover-host'; host.textContent = hostOf(link.url);
  cover.appendChild(mark); cover.appendChild(text); cover.appendChild(host);
  return cover;
}
async function getThumbUrl(url, mode) {
  const hit = cache[url];
  if (hit && (!hit.ts || Date.now() - hit.ts < CACHE_TTL)) return { src: hit.src || '', kind: hit.kind || '' };
  cache[url] = { src: '', kind: '', ts: Date.now() };
  saveCache();
  return { src: '', kind: '' };
}
function applyFallback(img, title, url, mode) {
  const thumb = img.parentElement;
  if (mode !== 'icon') {
    const existing = thumb.querySelector('.title-cover');
    if (existing) existing.remove();
    img.style.display = 'none';
    img.removeAttribute('src');
    thumb.appendChild(makeTitleCover({ title, url }));
    return;
  }
  const fallback = thumb.querySelector('.fallback');
  const candidates = faviconCandidates(url);
  let index = 0;
  const tryNext = () => {
    if (index < candidates.length) { img.style.display = 'block'; img.src = candidates[index++]; }
    else { img.style.display = 'none'; img.removeAttribute('src'); if (fallback) fallback.style.display = 'flex'; }
  };
  img.onerror = tryNext;
  img.onload = () => { if (fallback) fallback.style.display = 'none'; };
  tryNext();
}

/* ---------- 本地网页截图（借鉴 Visual bookmarks 的健壮机制） ---------- */
let shotWinId = null;
let shotTabId = null;
const STALE_WIN_KEY = 'staleShotWindows'; // 已创建但可能未关闭的窗口 ID，持久化以便兜底清理

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// 创建窗口后立即登记；只有确认关掉才注销。这样任何异常（标签页被关、扩展重载）留下的窗口，下次都能找到并清理
async function rememberShotWindow(winId) {
  try {
    const d = await chrome.storage.local.get(STALE_WIN_KEY);
    const ids = Array.isArray(d[STALE_WIN_KEY]) ? d[STALE_WIN_KEY] : [];
    if (!ids.includes(winId)) ids.push(winId);
    await chrome.storage.local.set({ [STALE_WIN_KEY]: ids });
  } catch {}
}
async function forgetShotWindow(winId) {
  try {
    const d = await chrome.storage.local.get(STALE_WIN_KEY);
    const ids = (d[STALE_WIN_KEY] || []).filter((x) => x !== winId);
    await chrome.storage.local.set({ [STALE_WIN_KEY]: ids });
  } catch {}
}
// 强制关窗：先用编程方式删掉标签页（不触发网页的 beforeunload 确认框），再删窗；每步都有超时
async function forceCloseWindow(winId) {
  if (winId === null || winId === undefined) return;
  try {
    const tabs = await withTimeout(new Promise((res) => {
      try { chrome.windows.get(winId, { populate: true }, (w) => res(w && w.tabs ? w.tabs : [])); }
      catch { res([]); }
    }), 1500, []);
    for (const t of tabs) {
      if (t.id !== undefined) {
        await withTimeout(new Promise((res) => {
          try { chrome.tabs.remove(t.id, res); } catch { res(); }
        }), 1500, null);
      }
    }
  } catch {}
  await withTimeout(new Promise((res) => {
    try { chrome.windows.remove(winId, res); } catch { res(); }
  }), 2500, null);
  await forgetShotWindow(winId);
}
// 启动时/截图前调用：把上次遗留的截图窗口全部清掉
async function cleanupStaleWindows() {
  let ids = [];
  try {
    const d = await chrome.storage.local.get(STALE_WIN_KEY);
    ids = Array.isArray(d[STALE_WIN_KEY]) ? d[STALE_WIN_KEY] : [];
  } catch {}
  if (!ids.length) return 0;
  for (const id of ids) await forceCloseWindow(id);
  return ids.length;
}

// 轮询标签状态直到 complete——不用 onUpdated 事件，避免事件漏掉导致永久卡住
async function waitComplete(tabId, timeout) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    let info = null;
    try { info = await withTimeout(new Promise((res) => chrome.tabs.get(tabId, res)), 2000, null); } catch {}
    if (info && info.status === 'complete') return true;
    await sleep(300);
  }
  return false;
}

// 取屏幕工作区；失败时返回 null，绝不退回到"屏幕外"的硬编码坐标
async function getWorkArea() {
  try {
    const screens = await withTimeout(
      new Promise((res) => {
        if (chrome.system && chrome.system.display && chrome.system.display.getInfo) {
          chrome.system.display.getInfo(res);
        } else res(null);
      }), 2500, null);
    if (Array.isArray(screens) && screens.length) {
      const s = screens.find((x) => x && x.workArea && x.workArea.width > 200) || screens[0];
      if (s && s.workArea) return s.workArea;
    }
  } catch {}
  return null;
}
// 把矩形夹在屏幕工作区内，避免 "Bounds must be at least 50% within visible screen space"
function clampRect(left, top, width, height, area) {
  if (!area) return { left: undefined, top: undefined };
  const maxLeft = area.left + area.width - width;
  const maxTop = area.top + area.height - height;
  return {
    left: Math.round(Math.min(Math.max(left, area.left), Math.max(area.left, maxLeft))),
    top: Math.round(Math.min(Math.max(top, area.top), Math.max(area.top, maxTop)))
  };
}

async function openShotWindow() {
  const area = await getWorkArea();
  // 1×1 小窗放在屏幕右下角内侧；拿不到屏幕信息就完全不传坐标，交给 Edge 自行放置
  const start = area
    ? clampRect(area.left + area.width - 2, area.top + area.height - 2, 1, 1, area)
    : { left: undefined, top: undefined };
  const createInfo = { url: 'about:blank', type: 'popup', width: 1, height: 1, focused: false };
  if (typeof start.left === 'number') { createInfo.left = start.left; createInfo.top = start.top; }
  const win = await withTimeout(
    new Promise((resolve, reject) => chrome.windows.create(createInfo, (w) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(w);
    })), 8000, null);
  if (!win || !win.tabs || !win.tabs.length) throw new Error('无法创建截图窗口');
  shotWinId = win.id;
  shotTabId = win.tabs[0].id;
  await rememberShotWindow(win.id); // 登记，防止异常路径下变成无人管理的孤儿窗口
  return { winId: win.id, tabId: shotTabId, area };
}

// 等待页面"真正渲染完"：complete 只代表文档加载完，SPA 之后还有大段 JS 渲染。
// 判据：DOM 节点数连续几轮不变（说明渲染停下），且图片基本加载完。
async function waitStable(tabId, minWait, maxWait) {
  const start = Date.now();
  await sleep(minWait);
  let lastNodes = -1;
  let stable = 0;
  let injectFail = 0;
  while (Date.now() - start < maxWait) {
    let st = null;
    try {
      const [r] = await withTimeout(chrome.scripting.executeScript({
        target: { tabId },
        func: () => ({
          ready: document.readyState,
          nodes: document.getElementsByTagName('*').length,
          pending: Array.from(document.images).filter((i) => !i.complete).length
        })
      }), 3000, null);
      st = r && r.result;
      injectFail = 0;
    } catch {
      st = null;
      injectFail += 1;
      if (injectFail >= 3) return false; // 页面不可注入（如内置页），交给固定等待兜底
    }
    if (st) {
      if (st.ready === 'complete' && st.nodes === lastNodes) {
        stable += 1;
        // 节点稳定 2 轮且图片都到位 → 立即收工
        if (stable >= 2 && st.pending === 0) return true;
        // 节点稳定 4 轮（约 1.6 秒没变化）→ 图片还没完也认为够了
        if (stable >= 4) return true;
      } else {
        stable = 0;
      }
      lastNodes = st.nodes;
    }
    await sleep(400);
  }
  return false;
}

async function captureShot(url) {
  const { winId, tabId, area } = await openShotWindow();
  try {
    await withTimeout(new Promise((res) => chrome.tabs.update(tabId, { url, muted: true }, res)), 5000, null);
    const ok = await waitComplete(tabId, SHOT_TIMEOUT - 3000);
    if (!ok) throw new Error('加载超时');
    // 放大到缩略图尺寸，坐标夹在屏幕内；focused 必须为 true，否则 Edge 不渲染、捕获会失败
    const rect = area
      ? clampRect(area.left + area.width - 970, area.top + area.height - 550, 960, 540, area)
      : { left: undefined, top: undefined };
    const updateInfo = { width: 960, height: 540, focused: true };
    if (typeof rect.left === 'number') { updateInfo.left = rect.left; updateInfo.top = rect.top; }
    await withTimeout(new Promise((res) => chrome.windows.update(winId, updateInfo, res)), 5000, null);

    // 放大后页面要重新排版 + 重新触发懒加载，这里等它真正稳定下来再截
    await waitStable(tabId, 1000, 6000);

    // 捕获可能遇到 "image readback failed"：窗口聚焦后还没真正绘出像素。
    // 策略：等待 + 最多 3 次捕获，每次失败后重新聚焦并延长等待（小红书这类重页面尤其需要）。
    let dataUrl = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      await sleep(700 + attempt * 700); // 依次等 0.7s / 1.4s / 2.1s
      try {
        // 重聚焦，确保窗口处于前台并被渲染
        await withTimeout(new Promise((res) => chrome.windows.update(winId, { focused: true }, res)), 3000, null);
        await sleep(200);
        dataUrl = await withTimeout(
          new Promise((resolve, reject) => chrome.tabs.captureVisibleTab(winId, { format: 'jpeg', quality: 70 }, (d) => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve(d);
          })),
          CAPTURE_TIMEOUT, null
        );
      } catch { dataUrl = null; }
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) break;
      dataUrl = null;
    }
    if (!dataUrl) throw new Error('截图失败（重试 3 次仍未取得图像）');
    await putCachedShot(url, dataUrl);
    return dataUrl;
  } finally {
    shotWinId = null; shotTabId = null;
    await forceCloseWindow(winId); // 带超时 + 绕开 beforeunload，绝不让关窗卡住整个批次
  }
}

async function closeShotWindow() {
  if (shotWinId === null) return;
  const id = shotWinId;
  shotWinId = null; shotTabId = null;
  await forceCloseWindow(id);
}

// 生成网页截图：默认只补拍缺失的（已有的跳过，断点续传）；force=true 时全部重拍
async function generateScreenshots(force) {
  if (!selectedFolder || !currentLinks.length) { setStatus('请先选一个含链接的文件夹'); return; }
  if (shotBtn.disabled) { setStatus('正在截图，请稍等这一批结束…'); return; }
  const stale = await cleanupStaleWindows(); // 先清掉上次可能卡住的窗口
  if (stale) setStatus(`已清理 ${stale} 个遗留截图窗口，开始截图…`);
  const token = renderToken;
  // 作用于当前文件夹的全部链接，不受搜索筛选影响（grid 只含当前文件夹的卡片）
  const cards = Array.from(grid.children);
  if (!cards.length) return;
  shotBtn.disabled = true;
  let done = 0, skipped = 0, fresh = 0;
  const errors = [];

  for (const card of cards) {
    if (token !== renderToken) break;
    const url = card.href;
    const title = card.querySelector('.card-title').textContent;
    let shot = force ? null : await getCachedShot(url);
    if (shot) {
      skipped += 1;
    } else {
      try { shot = await captureShot(url); fresh += 1; }
      catch (e) { errors.push(hostOf(url) + ': ' + (e && e.message ? e.message : String(e))); shot = null; }
    }
    if (token !== renderToken) break;
    if (shot) {
      const thumb = card.querySelector('.thumb');
      const cover = thumb.querySelector('.title-cover');
      if (cover) cover.remove();
      const img = thumb.querySelector('img');
      img.onerror = () => applyFallback(img, title, url, 'title');
      img.style.display = 'block';
      img.src = shot;
    }
    done += 1;
    setStatus(`网页截图 ${done}/${cards.length}${skipped ? `（跳过已有 ${skipped} 张）` : ''}`);
  }

  shotBtn.disabled = false;
  const total = cards.length;
  if (token !== renderToken) return;
  if (errors.length) {
    setStatus(`完成 ${done}/${total}，失败 ${errors.length}：${errors[0]}（再点一次只补拍失败的；也可右键单张重拍）`);
  } else if (!fresh) {
    setStatus(`当前文件夹的截图已是最新（共 ${total} 张）。想重拍某一张，右键点那张卡片`);
  } else if (skipped) {
    setStatus(`截图完成：新拍 ${fresh} 张，跳过已有 ${skipped} 张`);
  } else {
    setStatus(`截图完成，共 ${fresh} 张`);
  }
}

/* ---------- 卡片与渲染 ---------- */
function makeCard(link) {
  const card = document.createElement('a');
  card.className = 'card';
  card.href = link.url;
  card.target = '_blank';
  card.rel = 'noopener noreferrer';
  card.title = link.url;
  card.dataset.title = (link.title || '').toLowerCase();
  card.dataset.url = link.url.toLowerCase();
  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  const fallback = document.createElement('div');
  fallback.className = 'fallback';
  fallback.textContent = initialOf(link.title);
  fallback.style.display = 'none';
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  img.style.display = 'none';
  thumb.appendChild(fallback);
  thumb.appendChild(img);
  const body = document.createElement('div');
  body.className = 'card-body';
  const titleEl = document.createElement('div');
  titleEl.className = 'card-title';
  titleEl.textContent = link.title || hostOf(link.url) || '(无标题)';
  const hostEl = document.createElement('div');
  hostEl.className = 'card-host';
  hostEl.textContent = hostOf(link.url);
  body.appendChild(titleEl);
  body.appendChild(hostEl);
  card.appendChild(thumb);
  card.appendChild(body);
  return { card, img };
}

async function renderBoard() {
  const token = ++renderToken;
  const mode = VALID_MODES.includes(thumbModeSelect.value) ? thumbModeSelect.value : 'title';
  grid.innerHTML = '';
  currentLinks = [];
  applyFilter();
  if (!selectedFolder) {
    empty.hidden = false;
    emptyText.textContent = '没有找到含链接的收藏夹文件夹';
    setStatus('');
    return;
  }
  setStatus('读取书签…');
  const children = await withTimeout(
    new Promise((resolve) => chrome.bookmarks.getChildren(selectedFolder.id, resolve)), 4000, []);
  if (token !== renderToken) return;
  currentLinks = children.filter((c) => isValidUrl(c.url));
  if (!currentLinks.length) {
    empty.hidden = false;
    emptyText.textContent = '这个文件夹里没有网页链接';
    setStatus('');
    return;
  }
  empty.hidden = true;
  const cards = currentLinks.map((link) => makeCard(link));
  cards.forEach(({ card }) => grid.appendChild(card));
  applyFilter();
  const total = cards.length;
  let done = 0;
  setStatus(`加载缩略图 0/${total}…`);
  const queue = cards.slice();
  const workers = Array.from({ length: 5 }, async () => {
    while (queue.length) {
      if (token !== renderToken) return;
      const item = queue.shift();
      const url = item.card.href;
      const title = item.card.querySelector('.card-title').textContent;
      // 优先显示已生成的网页截图（IndexedDB）——切换文件夹来回也不丢
      const shot = await getCachedShot(url);
      if (token !== renderToken) return;
      if (shot) {
        item.img.onerror = () => applyFallback(item.img, title, url, 'title');
        item.img.style.display = 'block';
        item.img.src = shot;
      } else if (mode === 'title') {
        applyFallback(item.img, title, url, mode);
      } else {
        const result = await getThumbUrl(url, mode);
        if (token !== renderToken) return;
        if (result.src) {
          item.img.onerror = () => applyFallback(item.img, title, url, mode);
          item.img.style.display = 'block';
          item.img.src = result.src;
        } else applyFallback(item.img, title, url, mode);
      }
      done += 1;
      if (token === renderToken) setStatus(`缩略图 ${done}/${total}`);
    }
  });
  await Promise.all(workers);
  if (token === renderToken) setStatus(`共 ${total} 个链接`);
}

function applyFilter() {
  const kw = searchInput.value.trim().toLowerCase();
  let visible = 0;
  for (const card of grid.children) {
    const match = !kw || card.dataset.title.includes(kw) || card.dataset.url.includes(kw);
    card.style.display = match ? '' : 'none';
    if (match) visible += 1;
  }
  if (currentLinks.length) setStatus(visible === currentLinks.length ? `共 ${visible} 个链接` : `显示 ${visible} / ${currentLinks.length} 个`);
}
function applyColumns(n) { document.documentElement.style.setProperty('--columns', String(n)); }
function setCollapsed(v) {
  appEl.classList.toggle('collapsed', v);
  expandBtn.hidden = !v;
  saveSetting('sidebarCollapsed', v);
}

/* ---------- 卡片右键菜单（单张截图控制） ---------- */
let ctxEl = null;

function getCtxEl() {
  if (ctxEl) return ctxEl;
  ctxEl = document.createElement('div');
  ctxEl.id = 'ctx-menu';
  ctxEl.className = 'ctx-menu';
  ctxEl.hidden = true;
  document.body.appendChild(ctxEl);
  return ctxEl;
}

function hideCtxMenu() {
  if (ctxEl && !ctxEl.hidden) ctxEl.hidden = true;
}

function ctxItem(label, hint, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ctx-item';
  const name = document.createElement('span');
  name.className = 'ctx-label';
  name.textContent = label;
  btn.appendChild(name);
  if (hint) {
    const h = document.createElement('span');
    h.className = 'ctx-hint';
    h.textContent = hint;
    btn.appendChild(h);
  }
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideCtxMenu();
    onClick();
  });
  return btn;
}

function showCtxMenu(card, x, y) {
  const el = getCtxEl();
  el.textContent = '';
  el.appendChild(ctxItem('重拍这张截图', '', () => refreshOneShot(card)));
  el.appendChild(ctxItem('清除这张的截图', '', () => clearOneShot(card)));

  const sep = document.createElement('div');
  sep.className = 'ctx-sep';
  el.appendChild(sep);

  const total = grid.children.length;
  el.appendChild(ctxItem('重拍本文件夹全部', `${total} 张`, () => generateScreenshots(true)));

  el.hidden = false;
  // 贴边时把菜单收回视口内
  const rect = el.getBoundingClientRect();
  let left = x, top = y;
  if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
  if (top + rect.height > window.innerHeight - 8) top = window.innerHeight - rect.height - 8;
  el.style.left = `${Math.max(8, left)}px`;
  el.style.top = `${Math.max(8, top)}px`;
}

// 单张重拍：拍成功才覆盖，失败保留原图
async function refreshOneShot(card) {
  if (!card || !card.href) return;
  if (shotBtn.disabled) { setStatus('正在批量截图，等这一批结束再单张重拍'); return; }
  const url = card.href;
  const title = card.querySelector('.card-title').textContent;
  setStatus('正在重拍这张截图…');
  shotBtn.disabled = true;
  try {
    const shot = await captureShot(url);
    if (typeof shot !== 'string' || !shot.startsWith('data:image/')) throw new Error('未取得图像');
    const thumb = card.querySelector('.thumb');
    const cover = thumb.querySelector('.title-cover');
    if (cover) cover.remove();
    const img = thumb.querySelector('img');
    img.onerror = () => applyFallback(img, title, url, 'title');
    img.style.display = 'block';
    img.src = shot;
    setStatus('这张截图已更新');
  } catch (e) {
    setStatus(`这张重拍失败：${e && e.message ? e.message : String(e)}（原图保留）`);
  } finally {
    shotBtn.disabled = false;
  }
}

// 单张清除：只删这条网址的截图，卡片回到标题封面
async function clearOneShot(card) {
  if (!card || !card.href) return;
  const url = card.href;
  const title = card.querySelector('.card-title').textContent;
  await deleteCachedShots([url]);
  delete cache[url];
  saveCache();
  const img = card.querySelector('.thumb img');
  if (img) applyFallback(img, title, url, 'title');
  setStatus('已清除这张的截图（右键可重拍）');
}

/* ---------- 初始化 ---------- */
async function init() {
  try { versionEl.textContent = 'v' + chrome.runtime.getManifest().version; } catch (_) { /* 忽略 */ }
  // 系统深浅主题切换时，只重刷已有封面的灰阶，不重建卡片（避免闪烁与滚动位置丢失）
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    document.querySelectorAll('.title-cover').forEach((el) => applyCoverColors(el));
  });
  collapseBtn.addEventListener('click', () => setCollapsed(true));
  expandBtn.addEventListener('click', () => setCollapsed(false));
  columnsSelect.addEventListener('change', () => {
    const n = Number(columnsSelect.value);
    applyColumns(n);
    saveSetting('columns', n);
  });
  thumbModeSelect.addEventListener('change', () => {
    saveSetting('thumbMode', thumbModeSelect.value);
    renderBoard();
  });
  shotBtn.addEventListener('click', () => generateScreenshots(false));
  clearBtn.addEventListener('click', async () => {
    cache = {};
    saveCache();
    await clearCachedShots();     // 全局清空——只有这个按钮作用于所有文件夹
    setStatus('已清除所有文件夹的缓存（点「生成 / 更新截图」可只重拍当前文件夹）');
  });
  grid.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.card');
    if (!card) { hideCtxMenu(); return; }
    e.preventDefault();
    showCtxMenu(card, e.clientX, e.clientY);
  });
  // 点空白、滚动、缩放、按 Esc 都收起菜单
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ctx-menu')) hideCtxMenu();
  });
  document.addEventListener('scroll', hideCtxMenu, true);
  window.addEventListener('resize', hideCtxMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCtxMenu(); });
  searchInput.addEventListener('input', applyFilter);

  const settings = await loadSettings();
  cache = await loadCache();
  setCollapsed(settings.sidebarCollapsed);

  const tree = await withTimeout(new Promise((resolve) => chrome.bookmarks.getTree(resolve)), 6000, []);
  bookmarkTree = buildTree(unwrapRoots(tree));
  allFolders = [];
  const flatten = (nodes) => nodes.forEach((n) => { if (n.hasLinks) allFolders.push(n); flatten(n.children); });
  flatten(bookmarkTree);

  if (!allFolders.length) {
    currentPathEl.textContent = '没有可用文件夹';
    empty.hidden = false;
    emptyText.textContent = '没有找到含链接的收藏夹文件夹';
    setStatus('');
    return;
  }
  selectedFolder = findByPath(bookmarkTree, settings.folderPath) || allFolders[0];
  currentPathEl.textContent = selectedFolder.path || selectedFolder.name;

  function expandAncestors(node) {
    if (!node) return;
    const parts = node.path.split(' / ');
    let cursor = bookmarkTree;
    for (let i = 0; i < parts.length - 1; i++) {
      const found = cursor.find((n) => n.name === parts[i]);
      if (!found) break;
      expanded.add(found.id);
      cursor = found.children;
    }
    expanded.add(node.id);
  }
  expandAncestors(selectedFolder);
  renderTree();

  columnsSelect.value = String(VALID_COLS.includes(settings.columns) ? settings.columns : 6);
  thumbModeSelect.value = VALID_MODES.includes(settings.thumbMode) ? settings.thumbMode : 'title';
  applyColumns(Number(columnsSelect.value));

  renderBoard();
  // 后台静默清理：遗留的截图窗口 + 过期/失效截图，不阻塞界面
  setTimeout(() => { cleanupStaleWindows(); pruneShotCache(); }, 1500);
}

init().catch((err) => {
  setStatus('加载失败：' + (err && err.message ? err.message : String(err)));
});
