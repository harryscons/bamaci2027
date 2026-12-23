// Background Service Worker: orchestrates direct sync between Race Manager and Roster Athletics
const activeSync = {
  running: false,
  aborted: false,
  rmTabId: null,
  rosterTabId: null,
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

function notifyRaceManager(tabId, type, payload = {}) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, { source: 'RM_ROSTER_BG', type, payload }).catch(() => {});
}

async function waitForTabComplete(tabId, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab && tab.status === 'complete') return tab;
    } catch (_) {
      throw new Error('Η καρτέλα του Roster Athletics έκλεισε.');
    }
    await sleep(250);
  }
  return chrome.tabs.get(tabId);
}

async function findOrOpenRosterTab(targetUrl, makeActive = true) {
  const existing = await chrome.tabs.query({ url: 'https://admin.rosterathletics.com/*' });
  if (existing && existing.length > 0) {
    const tab = existing[0];
    await chrome.tabs.update(tab.id, { url: targetUrl, active: makeActive });
    await waitForTabComplete(tab.id);
    return tab.id;
  }
  const created = await chrome.tabs.create({ url: targetUrl, active: makeActive });
  await waitForTabComplete(created.id);
  return created.id;
}

async function checkRosterPageState(tabId) {
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const href = location.href;
      const bodyText = (document.body?.innerText || '').trim();
      const hasPassword = Boolean(document.querySelector('input[type="password"]'));
      const onLoginUrl = /login|signin|sign-in|auth|cognito/i.test(href);
      const isMeetingAdmin = location.hostname.includes('admin.rosterathletics.com') && /\/admin\/meeting\/\d+/i.test(location.pathname);
      const hasMeetingUI = Boolean(document.querySelector('input[type="checkbox"], table, mat-table, [role="tab"]')) || /Events|Schedule|Details/i.test(bodyText);
      return {
        href,
        isLogin: hasPassword || onLoginUrl,
        isMeetingReady: isMeetingAdmin && !hasPassword && hasMeetingUI,
        isMeetingAdmin,
      };
    },
  });
  return res && res[0] ? res[0].result : { href: '', isLogin: false, isMeetingReady: false };
}

async function tryAutoFillLogin(tabId, creds) {
  if (!creds || !creds.email || !creds.password) return false;
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    args: [creds.email, creds.password],
    func: (email, password) => {
      const passInp = document.querySelector('input[type="password"]');
      if (!passInp) return false;
      const emailInp =
        document.querySelector('input[type="email"]') ||
        document.querySelector('input[name*="email" i], input[name*="user" i], input[autocomplete="username"]') ||
        Array.from(document.querySelectorAll('input')).find(i => i !== passInp && (i.type === 'text' || !i.type) && i.offsetParent !== null);
      if (!emailInp) return false;

      const setVal = (el, val) => {
        const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
        el.focus();
        proto.set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };

      setVal(emailInp, email);
      setVal(passInp, password);

      const submitBtn =
        document.querySelector('button[type="submit"], input[type="submit"]') ||
        Array.from(document.querySelectorAll('button')).find(b => /sign in|log in|login|είσοδος|σύνδεση/i.test((b.textContent || '').trim()));
      if (submitBtn && !submitBtn.disabled) {
        submitBtn.click();
        return true;
      }
      return false;
    },
  });
  return Boolean(res && res[0] && res[0].result);
}

async function handleOpenPortal(rmTabId, payload) {
  const url = payload?.url || 'https://admin.rosterathletics.com/admin/meeting/30231/details';
  const creds = payload?.creds || null;
  const tabId = await findOrOpenRosterTab(url, true);
  if (creds && creds.email && creds.password) {
    await sleep(1200);
    const st = await checkRosterPageState(tabId).catch(() => ({ isLogin: false }));
    if (st.isLogin) {
      const submitted = await tryAutoFillLogin(tabId, creds).catch(() => false);
      if (submitted) {
        notifyRaceManager(rmTabId, 'LOG', { message: '🔑 Έγινε αυτόματη συμπλήρωση του προσωπικού σας Roster login.' });
      }
    }
  }
}

async function handleStartSync(rmTabId, payload) {
  if (activeSync.running) {
    notifyRaceManager(rmTabId, 'ERROR', { message: 'Εκτελείται ήδη συγχρονισμός. Περιμένετε ή πατήστε «Διακοπή».' });
    return;
  }

  activeSync.running = true;
  activeSync.aborted = false;
  activeSync.rmTabId = rmTabId;
  activeSync.rosterTabId = null;

  const meetingId = String(payload?.meetingId || '30231');
  const targetUrl = `https://admin.rosterathletics.com/admin/meeting/${meetingId}/events?g=Male`;
  const creds = payload?.creds || null;

  try {
    notifyRaceManager(rmTabId, 'PROGRESS', { status: 'Άνοιγμα Roster Athletics...', pct: 4 });
    notifyRaceManager(rmTabId, 'LOG', { message: `🌐 Άνοιγμα διοργάνωσης #${meetingId} στο Roster Athletics...` });

    const rosterTabId = await findOrOpenRosterTab(targetUrl, true);
    activeSync.rosterTabId = rosterTabId;
    await sleep(1200);

    // Wait for authentication & SPA boot (auto-filling user's local credentials once if on login screen)
    let autoLoginTried = false;
    let notifiedLogin = false;
    const authDeadline = Date.now() + 180000; // up to 3 minutes if manual login needed

    while (Date.now() < authDeadline) {
      if (activeSync.aborted) throw new Error('ABORTED');
      const st = await checkRosterPageState(rosterTabId).catch(() => ({ isLogin: false, isMeetingReady: false }));

      if (st.isMeetingReady) {
        break;
      }

      if (st.isLogin) {
        if (!autoLoginTried && creds && creds.email && creds.password) {
          autoLoginTried = true;
          notifyRaceManager(rmTabId, 'PROGRESS', { status: 'Αυτόματη σύνδεση στο Roster Athletics...', pct: 7 });
          notifyRaceManager(rmTabId, 'LOG', { message: `🔑 Είσοδος με τα αποθηκευμένα στοιχεία (${creds.email})...` });
          await tryAutoFillLogin(rosterTabId, creds).catch(() => false);
          await sleep(2500);
          continue;
        }
        if (!notifiedLogin) {
          notifiedLogin = true;
          notifyRaceManager(rmTabId, 'NEED_LOGIN', {
            status: 'Απαιτείται σύνδεση στο Roster Athletics...',
            message: 'Συνδεθείτε στην καρτέλα του Roster Athletics. Ο συγχρονισμός θα ξεκινήσει αυτόματα μόλις ολοκληρωθεί η σύνδεση.',
          });
        }
      } else if (st.href && !st.isMeetingAdmin && /rosterathletics\.com/i.test(st.href) && !/login|signin|auth|cognito/i.test(st.href)) {
        // Logged in, landed on home/dashboard -> navigate to target meeting events page
        await chrome.tabs.update(rosterTabId, { url: targetUrl });
        await waitForTabComplete(rosterTabId);
        await sleep(1200);
        continue;
      }
      await sleep(800);
    }

    if (activeSync.aborted) throw new Error('ABORTED');

    const finalCheck = await checkRosterPageState(rosterTabId).catch(() => ({ isMeetingReady: false }));
    if (!finalCheck.isMeetingReady) {
      throw new Error('Έληξε ο χρόνος αναμονής φόρτωσης/σύνδεσης στο Roster Athletics.');
    }

    notifyRaceManager(rmTabId, 'PROGRESS', { status: 'Εκκίνηση συγχρονισμού στο Roster...', pct: 10 });
    notifyRaceManager(rmTabId, 'LOG', { message: '⚡ Φόρτωση μηχανής συγχρονισμού στη σελίδα του Roster...' });

    // Strip credentials before injecting sync data into Roster page
    const syncData = { ...payload };
    delete syncData.creds;

    await chrome.scripting.executeScript({
      target: { tabId: rosterTabId },
      files: ['roster-runner.js'],
    });

    await sleep(250);
    await chrome.tabs.sendMessage(rosterTabId, { type: 'RUN_ROSTER_SYNC', data: syncData });
  } catch (err) {
    activeSync.running = false;
    if (err && err.message === 'ABORTED') {
      notifyRaceManager(rmTabId, 'ERROR', { aborted: true, message: '⏹ Ο συγχρονισμός διακόπηκε από τον χρήστη.' });
    } else {
      notifyRaceManager(rmTabId, 'ERROR', { message: err && err.message ? err.message : String(err) });
    }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  // Messages from Race Manager bridge.js
  if (msg.type === 'START_SYNC') {
    const rmTabId = sender.tab ? sender.tab.id : null;
    handleStartSync(rmTabId, msg.payload);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'STOP_SYNC') {
    activeSync.aborted = true;
    if (activeSync.rosterTabId) {
      chrome.tabs.sendMessage(activeSync.rosterTabId, { type: 'ABORT_ROSTER_SYNC' }).catch(() => {});
    }
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'OPEN_PORTAL') {
    const rmTabId = sender.tab ? sender.tab.id : null;
    handleOpenPortal(rmTabId, msg.payload).catch(err => {
      notifyRaceManager(rmTabId, 'ERROR', { message: err?.message || String(err) });
    });
    sendResponse({ ok: true });
    return true;
  }

  // Messages from roster-runner.js running inside Roster Athletics tab
  if (msg.source === 'RM_ROSTER_RUNNER') {
    if (msg.type === 'DONE' || msg.type === 'ERROR') {
      activeSync.running = false;
    }
    notifyRaceManager(activeSync.rmTabId, msg.type, msg.payload || {});
    sendResponse({ ok: true });
    return true;
  }
});
