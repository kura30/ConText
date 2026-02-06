document.addEventListener("DOMContentLoaded", () => {
  const apiKeyInput = document.getElementById("apiKey");
  const languageInput = document.getElementById("language");
  const form = document.getElementById("api-form");
  const statusEl = document.getElementById("status");
  const saveButton = document.getElementById("save");

  // Load existing settings
  chrome.storage.sync.get(["apiKey", "language"], ({ apiKey, language }) => {
    if (apiKey && typeof apiKey === "string") {
      apiKeyInput.value = apiKey;
    }
    if (language && typeof language === "string") {
      languageInput.value = language;
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = apiKeyInput.value.trim();
    const language = languageInput.value.trim();

    saveButton.disabled = true;
    statusEl.textContent = "Saving...";
    statusEl.className = "status";

    chrome.storage.sync
      .set({ apiKey: value, language })
      .then(() => {
        statusEl.textContent = "Saved. It will be applied immediately.";
        statusEl.className = "status ok";
      })
      .catch((error) => {
        console.error("API キーの保存に失敗しました:", error);
        statusEl.textContent = "Failed to save settings. Please try again.";
        statusEl.className = "status error";
      })
      .finally(() => {
        saveButton.disabled = false;
      });
  });
});

