// Background Service Worker: orchestrates multi-page direct sync & Roster Stats fetch/export (v1.0.8)
const activeSync = {
  running: false,
  aborted: false,
  rmTabId: null,
  rosterTabId: null,
  stepResolve: null,
  stepReject: null,
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

function notifyRaceManager(tabId, type, payload = {}) {
  if (!tabId) return;
  chrome.tabs.sendMessage(tabId, { source: 'RM_ROSTER_BG', type, payload }).catch(() => {});
}

async function waitForTabComplete(tabId, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (activeSync.aborted) throw new Error('ABORTED');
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

async function prepareTabForNavigation(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const isVis = el => {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      // Suppress native browser beforeunload prompt during automated navigation
      try {
        window.onbeforeunload = null;
        window.addEventListener('beforeunload', e => {
          e.stopImmediatePropagation();
        }, true);
      } catch (_) {}

      // If a Save button is currently active, click it first so nothing is lost
      const saveBtn = Array.from(document.querySelectorAll('button')).find(b => {
        if (b.closest('#rm-roster-hud') || !isVis(b) || b.disabled) return false;
        const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
        return /^save$/i.test(t);
      });
      if (saveBtn) {
        saveBtn.click();
        const end = Date.now() + 8000;
        while (Date.now() < end) {
          if (!saveBtn.isConnected || saveBtn.disabled || !isVis(saveBtn)) break;
          await sleep(150);
        }
        await sleep(300);
      }

      // If an "Unsaved changes will be lost. Continue?" dialog is open, click Continue
      const dlgs = Array.from(document.querySelectorAll('[role="dialog"], mat-dialog-container, .mdc-dialog__surface')).filter(isVis);
      for (const dlg of dlgs) {
        const txt = (dlg.textContent || '').replace(/\s+/g, ' ');
        if (/unsaved changes|will be lost|continue\?|leave without saving/i.test(txt)) {
          const contBtn = Array.from(dlg.querySelectorAll('button')).find(b => isVis(b) && !b.disabled && /^(continue|ok|yes|confirm|discard|leave)$/i.test((b.textContent || '').trim()));
          if (contBtn) {
            contBtn.click();
            await sleep(300);
          }
        }
      }
    },
  }).catch(() => {});
}

async function navigateRosterTab(tabId, targetUrl) {
  await prepareTabForNavigation(tabId);
  await chrome.tabs.update(tabId, { url: targetUrl });
  await waitForTabComplete(tabId);
  await sleep(900);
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
      const checkboxCount = document.querySelectorAll('input[type="checkbox"]').length;
      const rowCount = document.querySelectorAll('tbody tr').length;
      const hasMeetingUI = checkboxCount > 3 || rowCount > 0 || /Sprint|Throw|Jump|Full schedule|Details/i.test(bodyText);
      return {
        href,
        isLogin: hasPassword || onLoginUrl,
        isMeetingReady: isMeetingAdmin && !hasPassword && hasMeetingUI,
        isMeetingAdmin,
        checkboxCount,
        rowCount,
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

async function waitForEventsPageReady(tabId, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (activeSync.aborted) throw new Error('ABORTED');
    const st = await checkRosterPageState(tabId).catch(() => ({ checkboxCount: 0 }));
    if (st.checkboxCount > 10) return true;
    await sleep(350);
  }
  return false;
}

async function waitForSchedulePageReady(tabId, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (activeSync.aborted) throw new Error('ABORTED');
    const res = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const txt = (document.body?.innerText || '');
        const loading = /Loading\.\.\./i.test(txt);
        const rows = document.querySelectorAll('tbody tr').length;
        const hasFilter = Boolean(document.querySelector('input[placeholder*="Search" i], input[aria-label*="Search" i]')) || /Full schedule/i.test(txt);
        return { ready: !loading && hasFilter && rows > 0, loading, rows };
      },
    }).catch(() => null);
    if (res && res[0] && res[0].result && res[0].result.ready) return true;
    await sleep(400);
  }
  return false;
}

function runRunnerStep(tabId, message) {
  return new Promise(async (resolve, reject) => {
    activeSync.stepResolve = resolve;
    activeSync.stepReject = reject;
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['roster-runner.js'],
      });
      await sleep(200);
      await chrome.tabs.sendMessage(tabId, message);
    } catch (err) {
      activeSync.stepResolve = null;
      activeSync.stepReject = null;
      reject(err);
    }
  });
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
  activeSync.stepResolve = null;
  activeSync.stepReject = null;

  const meetingId = String(payload?.meetingId || '30231');
  const baseMeetingUrl = `https://admin.rosterathletics.com/admin/meeting/${meetingId}`;
  const firstEventsUrl = `${baseMeetingUrl}/events?g=Male`;
  const creds = payload?.creds || null;

  // Strip credentials before passing syncData to page runner
  const syncData = { ...payload };
  delete syncData.creds;

  try {
    notifyRaceManager(rmTabId, 'PROGRESS', { status: 'Άνοιγμα Roster Athletics...', pct: 4 });
    notifyRaceManager(rmTabId, 'LOG', { message: `🌐 Άνοιγμα διοργάνωσης #${meetingId} στο Roster Athletics...` });

    const rosterTabId = await findOrOpenRosterTab(firstEventsUrl, true);
    activeSync.rosterTabId = rosterTabId;
    await sleep(1200);

    // Wait for authentication & SPA boot
    let autoLoginTried = false;
    let notifiedLogin = false;
    const authDeadline = Date.now() + 180000;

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
        await navigateRosterTab(rosterTabId, firstEventsUrl);
        continue;
      }
      await sleep(700);
    }

    if (activeSync.aborted) throw new Error('ABORTED');

    // Phase 1: Direct URL navigation per gender on /events (never relies on collapsed sidebar or occluded sub-tabs!)
    const gendersToSync = ['Male', 'Female', 'Mixed'].filter(
      g => syncData.actionMode === 'replace' || (syncData.requiredEvents?.[g] && syncData.requiredEvents[g].length) || syncData.pruneExtras
    );

    for (let i = 0; i < gendersToSync.length; i++) {
      if (activeSync.aborted) throw new Error('ABORTED');
      const gender = gendersToSync[i];
      const genderUrl = `${baseMeetingUrl}/events?g=${gender}`;
      const pct = 10 + Math.round(((i + 0.3) / Math.max(1, gendersToSync.length)) * 12);
      notifyRaceManager(rmTabId, 'PROGRESS', { status: `Φάση 1/2: Ρύθμιση αγωνισμάτων (${gender})...`, pct });
      notifyRaceManager(rmTabId, 'LOG', { message: `📂 Μετάβαση σε Events (${gender})...` });

      const curTab = await chrome.tabs.get(rosterTabId);
      if (!curTab.url || !curTab.url.includes(`/events?g=${gender}`)) {
        await navigateRosterTab(rosterTabId, genderUrl);
      }
      const evReady = await waitForEventsPageReady(rosterTabId, 20000);
      if (!evReady) {
        throw new Error(`Δεν φόρτωσαν τα αγωνίσματα (Events) για ${gender}.`);
      }

      await runRunnerStep(rosterTabId, { type: 'RUN_EVENTS_GENDER', gender, data: syncData });
    }

    if (activeSync.aborted) throw new Error('ABORTED');

    // Phase 2: Direct URL navigation to /schedule
    const scheduleUrl = `${baseMeetingUrl}/schedule`;
    notifyRaceManager(rmTabId, 'PROGRESS', { status: 'Φάση 2/2: Μετάβαση στο Πρόγραμμα (Schedule)...', pct: 24 });
    notifyRaceManager(rmTabId, 'LOG', { message: '📅 Άνοιγμα σελίδας Schedule στο Roster Athletics...' });

    await navigateRosterTab(rosterTabId, scheduleUrl);
    await waitForSchedulePageReady(rosterTabId, 25000);

    await runRunnerStep(rosterTabId, { type: 'RUN_SCHEDULE', data: syncData });

    activeSync.running = false;
    notifyRaceManager(rmTabId, 'DONE', { message: 'Ο συγχρονισμός με το Roster Athletics ολοκληρώθηκε επιτυχώς!' });
  } catch (err) {
    activeSync.running = false;
    activeSync.stepResolve = null;
    activeSync.stepReject = null;
    if (err && err.message === 'ABORTED') {
      notifyRaceManager(rmTabId, 'ERROR', { aborted: true, message: '⏹ Ο συγχρονισμός διακόπηκε από τον χρήστη.' });
    } else {
      notifyRaceManager(rmTabId, 'ERROR', { message: err && err.message ? err.message : String(err) });
    }
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function apiLoginRoster(creds) {
  if (!creds || !creds.email || !creds.password) return false;
  try {
    const body = new URLSearchParams();
    body.set('username', creds.email);
    body.set('password', creds.password);
    const resp = await fetchWithTimeout('https://api.admin.rosterathletics.com/api/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: body.toString(),
    }, 15000);
    return resp.ok;
  } catch (_) {
    return false;
  }
}

async function fetchCsvEndpoint(url) {
  let resp;
  try {
    resp = await fetchWithTimeout(url, {
      method: 'GET',
      credentials: 'include',
      headers: { 'Accept': 'text/csv,text/plain,*/*' },
    }, 25000);
  } catch (err) {
    return { status: 0, unauthorized: false, ok: false, networkError: err?.message || 'Timeout', text: '' };
  }
  if (resp.status === 401 || resp.status === 403) {
    return { status: resp.status, unauthorized: true, ok: false, text: '' };
  }
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  const text = await resp.text();
  if (!resp.ok) {
    return { status: resp.status, unauthorized: false, ok: false, text: '' };
  }
  // Guard against HTML login page returned with 200
  if (ct.includes('text/html') || /^\s*<!doctype html|^\s*<html/i.test(text)) {
    return { status: 401, unauthorized: true, ok: false, text: '' };
  }
  return { status: resp.status, unauthorized: false, ok: true, text };
}

async function ensureRosterApiAuth(rmTabId, meetingId, creds) {
  const probeUrl = `https://api.admin.rosterathletics.com/api/admin/meeting/${meetingId}/export-csv`;
  notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
    status: `Έλεγχος ενεργής συνεδρίας Roster Athletics (#${meetingId})...`,
    pct: 16,
  });
  let probe = await fetchCsvEndpoint(probeUrl);
  if (probe.ok) return { authed: true, cachedStartLists: probe.text };
  if (!probe.unauthorized && probe.status >= 400 && probe.status !== 401 && probe.status !== 403) {
    // Authenticated, endpoint just returned 404/empty (e.g. results-only)
    return { authed: true, cachedStartLists: null };
  }

  // 1. Try direct API login with user's saved personal Roster credentials
  if (creds && creds.email && creds.password) {
    notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
      status: `Αυτόματη σύνδεση στο Roster Athletics (${creds.email})...`,
      pct: 22,
    });
    const ok = await apiLoginRoster(creds);
    if (ok) {
      probe = await fetchCsvEndpoint(probeUrl);
      if (!probe.unauthorized) return { authed: true, cachedStartLists: probe.ok ? probe.text : null };
    }
  }

  // 2. Fallback: open Roster Athletics meeting page so user signs in (auto-filling saved creds if available)
  notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
    status: 'Άνοιγμα Roster Athletics — συνδεθείτε στην καρτέλα που άνοιξε...',
    pct: 28,
    needLogin: true,
  });
  const targetUrl = `https://admin.rosterathletics.com/admin/meeting/${meetingId}/details`;
  const tabId = await findOrOpenRosterTab(targetUrl, true);
  await sleep(1200);

  let autoTried = false;
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const st = await checkRosterPageState(tabId).catch(() => ({ isLogin: false, isMeetingAdmin: false }));
    if (st.isLogin && !autoTried && creds && creds.email && creds.password) {
      autoTried = true;
      await tryAutoFillLogin(tabId, creds).catch(() => false);
      await sleep(2200);
      continue;
    }
    if (st.isMeetingAdmin && !st.isLogin) {
      probe = await fetchCsvEndpoint(probeUrl);
      if (!probe.unauthorized) {
        return { authed: true, cachedStartLists: probe.ok ? probe.text : null };
      }
    }
    await sleep(1000);
  }
  return { authed: false, cachedStartLists: null };
}

async function handleFetchRosterStats(rmTabId, payload) {
  const meetingId = String(payload?.meetingId || '').replace(/[^\d]/g, '');
  const mode = payload?.mode || 'fetch'; // 'fetch' | 'export'
  const dataSource = payload?.dataSource || payload?.source || 'both'; // 'both' | 'results' | 'startlists'
  const format = payload?.format || 'xlsx'; // 'xlsx' | 'csv'
  const saveLocalXlsx = Boolean(payload?.saveLocalXlsx);
  const creds = payload?.creds || null;

  if (!meetingId) {
    notifyRaceManager(rmTabId, 'ROSTER_STATS_ERROR', {
      message: 'Δεν έχει οριστεί Meeting ID για τη διοργάνωση. Εισάγετε το Link ή το ID του Roster Athletics.',
    });
    return;
  }

  try {
    notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
      status: `Έλεγχος σύνδεσης για διοργάνωση #${meetingId}...`,
      pct: 10,
    });

    const authRes = await ensureRosterApiAuth(rmTabId, meetingId, creds);
    if (!authRes.authed) {
      notifyRaceManager(rmTabId, 'ROSTER_STATS_ERROR', {
        message: 'Δεν ολοκληρώθηκε η σύνδεση στο Roster Athletics. Συνδεθείτε στο admin.rosterathletics.com και δοκιμάστε ξανά.',
      });
      return;
    }

    let resultsCsv = '';
    let startListsCsv = '';

    if (dataSource === 'both' || dataSource === 'results') {
      notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
        status: `Ανάγνωση πίνακα Αποτελεσμάτων (#${meetingId})...`,
        pct: 45,
      });
      let r1 = await fetchCsvEndpoint(`https://api.admin.rosterathletics.com/api/admin/meeting/${meetingId}/export-results-csv/v2`);
      if (!r1.ok || !r1.text.trim()) {
        const rFallback = await fetchCsvEndpoint(`https://api.admin.rosterathletics.com/api/admin/meeting/${meetingId}/export-results-csv`);
        if (rFallback.ok && rFallback.text.trim()) r1 = rFallback;
      }
      if (r1.ok && r1.text.trim()) {
        resultsCsv = r1.text;
      }
    }

    if (dataSource === 'both' || dataSource === 'startlists') {
      notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
        status: `Ανάγνωση Λιστών Εκκίνησης, Συμμετοχών & Ωραρίου (#${meetingId})...`,
        pct: 75,
      });
      if (authRes.cachedStartLists && authRes.cachedStartLists.trim()) {
        startListsCsv = authRes.cachedStartLists;
      } else {
        const r2 = await fetchCsvEndpoint(`https://api.admin.rosterathletics.com/api/admin/meeting/${meetingId}/export-csv`);
        if (r2.ok && r2.text.trim()) {
          startListsCsv = r2.text;
        }
      }
    }

    if (!resultsCsv.trim() && !startListsCsv.trim()) {
      notifyRaceManager(rmTabId, 'ROSTER_STATS_ERROR', {
        message: `Η διοργάνωση #${meetingId} δεν επέστρεψε δεδομένα (ούτε αποτελέσματα ούτε λίστες εκκίνησης). Βεβαιωθείτε ότι υπάρχουν εγγεγραμμένοι αθλητές στο Roster Athletics.`,
      });
      return;
    }

    notifyRaceManager(rmTabId, 'ROSTER_STATS_PROGRESS', {
      status: 'Επεξεργασία & συγχώνευση δεδομένων...',
      pct: 92,
    });

    notifyRaceManager(rmTabId, 'ROSTER_STATS_DATA', {
      meetingId,
      mode,
      dataSource,
      format,
      saveLocalXlsx,
      resultsCsv,
      startListsCsv,
      fetchedAt: Date.now(),
    });
  } catch (err) {
    notifyRaceManager(rmTabId, 'ROSTER_STATS_ERROR', {
      message: err && err.message ? err.message : String(err),
    });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'FETCH_ROSTER_STATS') {
    const rmTabId = sender.tab ? sender.tab.id : null;
    handleFetchRosterStats(rmTabId, msg.payload);
    sendResponse({ ok: true });
    return true;
  }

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
    if (activeSync.stepReject) {
      const rej = activeSync.stepReject;
      activeSync.stepResolve = null;
      activeSync.stepReject = null;
      rej(new Error('ABORTED'));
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

  if (msg.source === 'RM_ROSTER_RUNNER') {
    if (msg.type === 'STEP_DONE') {
      const res = activeSync.stepResolve;
      activeSync.stepResolve = null;
      activeSync.stepReject = null;
      if (res) res(msg.payload || {});
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'ERROR') {
      const rej = activeSync.stepReject;
      activeSync.stepResolve = null;
      activeSync.stepReject = null;
      if (rej) {
        rej(new Error(msg.payload?.aborted ? 'ABORTED' : (msg.payload?.message || 'Σφάλμα συγχρονισμού')));
      } else {
        activeSync.running = false;
        notifyRaceManager(activeSync.rmTabId, 'ERROR', msg.payload || {});
      }
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'DONE') {
      const res = activeSync.stepResolve;
      activeSync.stepResolve = null;
      activeSync.stepReject = null;
      if (res) res(msg.payload || {});
      else {
        activeSync.running = false;
        notifyRaceManager(activeSync.rmTabId, 'DONE', msg.payload || {});
      }
      sendResponse({ ok: true });
      return true;
    }
    notifyRaceManager(activeSync.rmTabId, msg.type, msg.payload || {});
    sendResponse({ ok: true });
    return true;
  }
});
