// Race Manager <-> Extension Bridge (runs on Race Manager page)
(() => {
  const EXT_VERSION = '1.0.6';

  function postToPage(type, payload = {}) {
    window.postMessage({ source: 'RM_ROSTER_EXT', type, version: EXT_VERSION, ...payload }, '*');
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
      try {
        chrome.runtime.sendMessage({ type: msg.type, payload: msg.payload || null }, resp => {
          if (chrome.runtime.lastError) {
            postToPage('ERROR', { message: chrome.runtime.lastError.message || 'Σφάλμα επικοινωνίας με το Extension' });
            return;
          }
          if (resp && resp.error) {
            postToPage('ERROR', { message: resp.error });
          }
        });
      } catch (err) {
        postToPage('ERROR', { message: err && err.message ? err.message : String(err) });
      }
    }
  });

  // Forward live progress/logs/results from Extension background worker back to Race Manager
  chrome.runtime.onMessage.addListener(msg => {
    if (!msg || msg.source !== 'RM_ROSTER_BG') return;
    postToPage(msg.type, msg.payload || {});
  });
})();
