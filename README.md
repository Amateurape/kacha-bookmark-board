# Edge 浏览器收藏夹看板 · edge-bookmark-board

把 Edge 收藏夹里某个文件夹的所有链接生成一屏卡片看板：每张卡展示该网页的真实截图，按网格并排，点击在新标签页打开。

- 一份代码，Windows / Mac 双端 Edge 通用（Manifest V3 解包扩展）
- 左侧边栏树状目录，保留收藏夹原有层级
- 截图本地生成（`chrome.tabs.captureVisibleTab`），**不依赖任何第三方截图 API**
- 截图存 IndexedDB，以网址为主键；60 天自动回收，删掉的书签下次打开看板自动清理
- 卡片右键可单独「重拍这张 / 清除这张 / 重拍本文件夹全部」

## 安装

1. 打开 `edge://extensions`，开启左下角「开发人员模式」
2. 点「加载解压缩的扩展」，选择本文件夹
3. 工具栏若没看到红色卡片图标：点拼图图标 → 找到「书签看板」→ 点图钉固定

详细说明与常见问题见 [使用说明.md](使用说明.md)。

## 文件结构

| 文件 | 作用 |
|---|---|
| `manifest.json` | 扩展清单（MV3），权限：bookmarks / storage / tabs / system.display / scripting |
| `background.js` | 点击工具栏图标时打开看板标签页 |
| `board.html` / `board.css` / `board.js` | 看板界面：书签树、卡片网格、截图生成与缓存 |
| `icon16/48/128.png` | 图标（底色 #D41020） |
| `使用说明.md` | 面向使用者的完整说明与 FAQ |

## 开发约定

- 改完代码在 `edge://extensions` 按 **F5 刷新**，不要「移除后重装」——移除会连 IndexedDB 里的截图缓存一起清掉。
- 页面运行在 MV3 环境，**禁止内联脚本**，也不要用 `DOMParser` 解析第三方页面（会触发 CSP 报错）。
- 项目文档（交接文档 / 项目卡 / 日志）不在本仓库，在同步盘的 `07_DevProjects/Proj002_Edge浏览器收藏夹看板/`。
