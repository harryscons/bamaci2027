// Race Manager <-> Extension Bridge (runs on Race Manager page)
(() => {
  const EXT_VERSION = '1.0.8';

  function postToPage(type, payload = {}) {
    window.postMessage({ ...payload, source: 'RM_ROSTER_EXT', type, version: EXT_VERSION }, '*');
  }

  // Announce presence immediately and after DOMContentLoaded
  postToPage('EXT_READY');
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => postToPage('EXT_READY'));
  }

  // Forward messages from Race Manager web app to Extension background worker
  window.addEventListener('message', event => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'RM_APP') return;

    if (msg.type === 'PING') {
      postToPage('EXT_READY');
      return;
    }

    if (msg.type === 'START_SYNC' || msg.type === 'STOP_SYNC' || msg.type === 'OPEN_PORTAL' || msg.type === 'FETCH_ROSTER_STATS') {
      const isStatsFetch = msg.type === 'FETCH_ROSTER_STATS';
      try {
        chrome.runtime.sendMessage({ type: msg.type, payload: msg.payload || null }, resp => {
          if (chrome.runtime.lastError) {
            const rawErr = chrome.runtime.lastError.message || 'Σφάλμα επικοινωνίας με το Extension';
            const friendly = /context invalidated/i.test(rawErr)
              ? 'Το Extension ανανεώθηκε — κάντε Hard Refresh (⌘⇧R / Ctrl+Shift+R) στο Race Manager και δοκιμάστε ξανά.'
              : rawErr;
            postToPage(isStatsFetch ? 'ROSTER_STATS_ERROR' : 'ERROR', { message: friendly });
            return;
          }
          if (resp && resp.error) {
            postToPage(isStatsFetch ? 'ROSTER_STATS_ERROR' : 'ERROR', { message: resp.error });
          }
        });
      } catch (err) {
        const rawErr = err && err.message ? err.message : String(err);
        const friendly = /context invalidated/i.test(rawErr)
          ? 'Το Extension ανανεώθηκε — κάντε Hard Refresh (⌘⇧R / Ctrl+Shift+R) στο Race Manager και δοκιμάστε ξανά.'
          : rawErr;
        postToPage(isStatsFetch ? 'ROSTER_STATS_ERROR' : 'ERROR', { message: friendly });
      }
    }
  });

  // Forward live progress/logs/results from Extension background worker back to Race Manager
  chrome.runtime.onMessage.addListener(msg => {
    if (!msg || msg.source !== 'RM_ROSTER_BG') return;
    postToPage(msg.type, msg.payload || {});
  });
})();
