const notice = document.querySelector("[data-apk-update-notice]");

if (notice && /Android/i.test(navigator.userAgent)) {
  const storageKey = "fast-trip:apk-update:" + notice.dataset.apkUpdateNotice;
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(storageKey) === "dismissed";
  } catch {
    // The notice still works when the browser blocks local storage.
  }

  if (!dismissed) {
    notice.hidden = false;
    notice.querySelector("button").addEventListener("click", () => {
      notice.hidden = true;
      try {
        localStorage.setItem(storageKey, "dismissed");
      } catch {
        // The notice remains closed for this visit.
      }
    });
  }
}
