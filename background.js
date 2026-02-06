// コンテキストメニューは onInstalled 時に一度だけ作成して、重複エラーを防ぐ
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "copy-as-markdown",
    title: "Generate ConText",
    contexts: ["all"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "copy-as-markdown") return;

  // Gemini 以外のページでは動作させない
  if (!tab || !tab.id || !tab.url || !tab.url.startsWith("https://gemini.google.com/")) {
    console.warn("このメニューは https://gemini.google.com/ 上でのみ動作します。");
    return;
  }

  try {
    // 1. タブ内で選択テキスト＋スレッド全文を取得
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selection = window.getSelection()?.toString() || "";

        // いま表示中の会話スレッド全体をざっくり取得
        // Gemini の DOM 構造が変わる可能性はあるが、まずは main 要素のテキストを採用
        let fullChat = "";
        const main = document.querySelector("main");
        if (main) {
          fullChat = main.innerText || "";
        }

        return { selection, fullChat };
      },
    });

    const selectionText = result?.result?.selection || "";
    const fullChatText = result?.result?.fullChat || "";

    const rawText = selectionText;
    if (!rawText) {
      console.warn("選択テキストが取得できませんでした");
      return;
    }

    // 2. 設定画面で保存された Gemini API キーと言語を取得
    const { apiKey, language } = await chrome.storage.sync.get(["apiKey", "language"]);
    if (!apiKey) {
      console.error("Gemini API キーが設定されていません。拡張機能のオプション画面から API キーを設定してください。");
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            alert("Gemini API キーが設定されていません。拡張機能のオプション画面から API キーを設定してください。");
          },
        });
      } catch (e) {
        console.error("API キー未設定のアラート表示に失敗しました:", e);
      }
      return;
    }

    // Language の空チェック
    if (!language) {
      console.error("Language が設定されていません。拡張機能のオプション画面から Language を設定してください。");
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            alert("Language が設定されていません。拡張機能のオプション画面から Language を設定してください。");
          },
        });
      } catch (e) {
        console.error("Language 未設定のアラート表示に失敗しました:", e);
      }
      return;
    }

    // 3. Gemini API を叩くためのプロンプト
    const prompt = `
    キーワードをもとに、適切な見出しをつけて文脈をMarkdown形式に整形してください。
    - 重要なポイントを箇条書きにする
    - 枕詞を含めない
    - 必ず指定された言語で出力してください

    言語：${language}
    キーワード：${rawText}
    文脈：${fullChatText}`;

    console.log("[Gemini Markdown Clipper] prompt:", prompt);

    // --- Gemini REST API を直接叩いて Markdown を生成 ---
    let formattedText = "";
    try {
      await chrome.action.setIcon({ path: { "16": "icons/icon16_waiting.png" } });

      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: prompt }],
              },
            ],
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        console.error("Gemini API エラー:", response.status, response.statusText, errorText);
        formattedText = "### 整形に失敗しました\n" + rawText;
      } else {
        const data = await response.json();
        const text =
          data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";

        if (!text) {
          console.warn("Gemini からの応答が空でした。元テキストを返します。");
          formattedText = "### Gemini 応答が空でした\n" + rawText;
        } else {
          formattedText = text;
        }
      }
    } catch (e) {
      console.error("Gemini API 呼び出し中にエラーが発生しました:", e);
      formattedText = "### 整形中にエラーが発生しました\n" + rawText;
    } finally {
      await chrome.action.setIcon({ path: { "16": "icons/icon16.png" } });
    }

    // 3. クリップボードにコピー（service worker では navigator.clipboard が使えないため、ページ側で実行）
    try {
      const [clipResult] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [formattedText],
        func: (text) => {
          try {
            // フォーカスがないと Clipboard API が失敗することがあるため、古典的な textarea + execCommand("copy") で対応
            const textarea = document.createElement("textarea");
            textarea.value = text;
            textarea.style.position = "fixed";
            textarea.style.opacity = "0";
            textarea.style.left = "-9999px";
            document.body.appendChild(textarea);
            textarea.focus();
            textarea.select();
            const ok = document.execCommand("copy");
            document.body.removeChild(textarea);

            if (!ok) {
              alert("コピーに失敗しました: document.execCommand('copy') が失敗しました");
              return { ok: false, message: "document.execCommand('copy') が失敗しました" };
            }
            alert("AI整形したテキストをクリップボードにコピーしました。");
            return { ok: true };
          } catch (e) {
            console.error("ページ側でのクリップボード書き込みに失敗しました:", e);
            alert("コピーに失敗しました: " + (e?.message ?? String(e)));
            return { ok: false, message: e?.message ?? String(e) };
          }
        },
      });

      if (clipResult?.result?.ok) {
        console.log("クリップボードへのコピーに成功しました");
      } else {
        console.error("クリップボードへのコピーに失敗しました:", clipResult?.result?.message);
      }
    } catch (error) {
      console.error("クリップボード書き込み用スクリプト実行中にエラーが発生しました:", error);
    }
  } catch (error) {
    console.error("タブ内スクリプト実行中にエラーが発生しました:", error);
  }
});