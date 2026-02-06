// 右クリックした要素のテキストを一時保存する変数
let selectedText = "";

document.addEventListener("contextmenu", (event) => {
  // 選択しているテキストがあればそれを取得、なければクリックした要素のテキストを取得
  selectedText = window.getSelection().toString() || event.target.innerText;
});

// background.jsからのリクエストを待機
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getSelectedText") {
    sendResponse({ text: selectedText });
  }
});