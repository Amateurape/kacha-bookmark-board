// 点击工具栏图标时，打开一个完整标签页显示看板
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('board.html') });
});
