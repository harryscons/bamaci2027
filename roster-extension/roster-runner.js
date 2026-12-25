// Roster Athletics In-Page Automation Engine (injected by Race Manager Extension v1.0.5)
(() => {
  if (window.__RM_ROSTER_RUNNER_BOUND__) return;
  window.__RM_ROSTER_RUNNER_BOUND__ = true;

  // Prevent browser beforeunload popup from halting automated sync
  try {
    window.onbeforeunload = null;
    window.addEventListener('beforeunload', e => {
      e.stopImmediatePropagation();
    }, true);
  } catch (_) {}

  let ABORTED = false;
  let DIALOG_WATCHER = null;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function sendToBg(type, payload = {}) {
    try {
      chrome.runtime.sendMessage({ source: 'RM_ROSTER_RUNNER', type, payload }).catch(() => {});
    } catch (_) {}
  }

  function ensureHud() {
    let hud = document.getElementById('rm-roster-hud');
    if (hud) return hud;
    hud = document.createElement('div');
    hud.id = 'rm-roster-hud';
    hud.style.cssText = 'position:fixed;top:16px;right:16px;z-index:999999;width:360px;background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:12px;padding:14px 16px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;box-shadow:0 16px 40px rgba(0,0,0,0.45);';
    hud.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="font-size:13px;">🚀 Race Manager → Roster Sync v1.0.5</strong>
        <button id="rm-hud-stop" style="background:#ef4444;color:#fff;border:none;border-radius:6px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">⏹ Διακοπή</button>
      </div>
      <div id="rm-hud-status" style="color:#93c5fd;margin-bottom:6px;">Προετοιμασία...</div>
      <div style="height:6px;background:#1e293b;border-radius:99px;overflow:hidden;margin-bottom:8px;">
        <div id="rm-hud-bar" style="height:100%;width:10%;background:#3b82f6;transition:width 0.2s;"></div>
      </div>
      <div id="rm-hud-log" style="max-height:150px;overflow-y:auto;font-size:11px;color:#cbd5e1;line-height:1.45;font-family:ui-monospace,monospace;"></div>
    `;
    document.body.appendChild(hud);
    document.getElementById('rm-hud-stop').onclick = () => {
      ABORTED = true;
      setStatus('⏹ Διακόπτεται...');
    };
    return hud;
  }

  function setStatus(msg, pct = null) {
    ensureHud();
    const el = document.getElementById('rm-hud-status');
    if (el) el.textContent = msg;
    if (pct !== null) {
      const bar = document.getElementById('rm-hud-bar');
      if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
    sendToBg('PROGRESS', { status: msg, pct });
  }

  function addLog(msg) {
    ensureHud();
    const el = document.getElementById('rm-hud-log');
    if (el) {
      const d = document.createElement('div');
      d.textContent = msg;
      el.appendChild(d);
      el.scrollTop = el.scrollHeight;
    }
    sendToBg('LOG', { message: msg });
  }

  async function waitFor(fn, timeout = 12000, interval = 120) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (ABORTED) throw new Error('ABORTED');
      const res = fn();
      if (res) return res;
      await sleep(interval);
    }
    return null;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function clickEl(el) {
    if (!el) return false;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    el.click();
    return true;
  }

  function pressEscape() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  }

  function setAngularInput(inp, value) {
    if (!inp) return;
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    inp.focus();
    proto.set.call(inp, value);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    inp.blur();
  }

  function findSidebarTab(name) {
    const want = String(name).trim();
    const candidates = Array.from(document.querySelectorAll('a, button, div, span')).filter(el => {
      if (el.closest('table') || el.closest('#rm-roster-hud') || el.closest('.cdk-overlay-container')) return false;
      if (!isVisible(el)) return false;
      return (el.textContent || '').trim() === want;
    });
    return candidates[candidates.length - 1] || null;
  }

  function findButton(nameRegex, root = document) {
    return Array.from(root.querySelectorAll('button')).find(b => {
      if (b.closest('#rm-roster-hud')) return false;
      if (!isVisible(b)) return false;
      const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
      return typeof nameRegex === 'string' ? t === nameRegex : nameRegex.test(t);
    }) || null;
  }

  function findOverlayItem(text) {
    const overlay = document.querySelector('.cdk-overlay-container');
    if (!overlay) return null;
    const want = String(text).trim().toLowerCase();
    const primary = Array.from(overlay.querySelectorAll('[role="menuitem"], [role="option"], mat-option, button, li')).filter(isVisible);
    for (const el of primary) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (t === want || t.endsWith(want) || t.includes(want)) return el;
    }
    const fallback = Array.from(overlay.querySelectorAll('div, span')).filter(isVisible);
    for (const el of fallback) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (t === want) return el.closest('[role="menuitem"], [role="option"], button, li') || el;
    }
    return null;
  }

  function getOpenDialog() {
    const dlgs = Array.from(document.querySelectorAll('[role="dialog"], mat-dialog-container, .mdc-dialog__surface')).filter(isVisible);
    return dlgs.length ? dlgs[dlgs.length - 1] : null;
  }

  function isAgeGroupDialog(dlg) {
    if (!dlg) return false;
    const txt = (dlg.textContent || '');
    return /Select age group/i.test(txt) || Boolean(dlg.querySelector('input[type="checkbox"]'));
  }

  async function dismissUnsavedOrConfirmDialog() {
    const dlg = getOpenDialog();
    if (!dlg || isAgeGroupDialog(dlg)) return false;
    const txt = (dlg.textContent || '').replace(/\s+/g, ' ').trim();
    if (/unsaved changes|will be lost|continue\?|discard|leave without saving|are you sure/i.test(txt)) {
      const btn =
        findButton(/^(Continue|OK|Yes|Confirm|Proceed|Discard|Leave|Delete)$/i, dlg) ||
        Array.from(dlg.querySelectorAll('button')).find(b => isVisible(b) && !b.disabled && !/cancel|close|no/i.test((b.textContent || '').trim()));
      if (btn) {
        addLog('↪️ Αυτόματη επιβεβαίωση παραθύρου: «' + (btn.textContent || '').trim() + '»');
        clickEl(btn);
        await waitFor(() => !getOpenDialog(), 6000).catch(() => {});
        await sleep(250);
        return true;
      }
    }
    return false;
  }

  function startDialogAutoConfirmer() {
    stopDialogAutoConfirmer();
    DIALOG_WATCHER = setInterval(() => {
      if (ABORTED) return;
      const dlg = getOpenDialog();
      if (!dlg || isAgeGroupDialog(dlg)) return;
      const txt = (dlg.textContent || '').replace(/\s+/g, ' ').trim();
      if (/unsaved changes|will be lost|continue\?|discard|leave without saving/i.test(txt)) {
        const btn =
          findButton(/^(Continue|OK|Yes|Confirm|Proceed|Discard|Leave)$/i, dlg) ||
          Array.from(dlg.querySelectorAll('button')).find(b => isVisible(b) && !b.disabled && !/cancel|close|no/i.test((b.textContent || '').trim()));
        if (btn) btn.click();
      }
    }, 500);
  }

  function stopDialogAutoConfirmer() {
    if (DIALOG_WATCHER) {
      clearInterval(DIALOG_WATCHER);
      DIALOG_WATCHER = null;
    }
  }

  async function waitSnackbarClear() {
    await waitFor(() => !document.querySelector('div.snack-bar.warn'), 10000).catch(() => {});
  }

  async function clickSaveAndWait() {
    await dismissUnsavedOrConfirmDialog();
    await waitSnackbarClear();
    const saveBtn = findButton(/^save$/i);
    if (saveBtn && !saveBtn.disabled) {
      clickEl(saveBtn);
      await waitFor(() => {
        const b = findButton(/^save$/i);
        return !b || b.disabled;
      }, 15000);
      await sleep(400);
      await dismissUnsavedOrConfirmDialog();
    }
  }

  // Angular Material mat-checkbox label extractor (works when <label for="id"> is a sibling of <input>)
  function getCheckboxLabel(cb, root = document) {
    if (!cb) return '';
    if (cb.id) {
      try {
        const forLbl = root.querySelector('label[for="' + CSS.escape(cb.id) + '"]');
        if (forLbl) return (forLbl.textContent || '').replace(/\s+/g, ' ').trim();
      } catch (_) {}
    }
    const closestLbl = cb.closest('label');
    if (closestLbl) return (closestLbl.textContent || '').replace(/\s+/g, ' ').trim();
    const aria = (cb.getAttribute('aria-label') || '').trim();
    if (aria) return aria;
    const matCb = cb.closest('mat-checkbox, .mdc-form-field');
    if (matCb) return (matCb.textContent || '').replace(/\s+/g, ' ').trim();
    return '';
  }

  function getCheckboxClickTarget(cb, root = document) {
    if (!cb) return null;
    if (cb.id) {
      try {
        const forLbl = root.querySelector('label[for="' + CSS.escape(cb.id) + '"]');
        if (forLbl) return forLbl;
      } catch (_) {}
    }
    return cb.closest('label') || cb.closest('mat-checkbox') || cb;
  }

  function findCheckboxByLabel(labelText, root = document) {
    const want = String(labelText).trim();
    const cbs = Array.from(root.querySelectorAll('input[type="checkbox"]'));
    for (const cb of cbs) {
      if (getCheckboxLabel(cb, root) === want) {
        return { input: cb, target: getCheckboxClickTarget(cb, root) };
      }
    }
    return null;
  }

  async function waitCheckingDone(dlg, timeout = 12000) {
    await waitFor(() => !/Checking/i.test(dlg.textContent || ''), timeout);
  }

  async function waitDialogReady(timeout = 8000) {
    const dlg = await waitFor(() => getOpenDialog(), timeout);
    if (!dlg) throw new Error('Δεν άνοιξε το παράθυρο διαλόγου επιλογής ηλικιακής κατηγορίας.');
    await waitCheckingDone(dlg, 12000);
    await sleep(200);
    return dlg;
  }

  async function setDialogAges(dlg, targetAgeCodes, removeSenior) {
    const want = new Set(targetAgeCodes);
    await waitCheckingDone(dlg, 12000);
    let toggled = 0;

    // Fast path for all 16 Masters categories (Pentathlon & combined)
    if (targetAgeCodes.length === 16) {
      const masterCb = findCheckboxByLabel('Master', dlg);
      if (masterCb && !masterCb.input.disabled && !masterCb.input.checked) {
        clickEl(masterCb.target);
        toggled++;
        await sleep(250);
        await waitCheckingDone(dlg, 12000);
      }
    }

    const cbs = Array.from(dlg.querySelectorAll('input[type="checkbox"]'));
    for (const cb of cbs) {
      if (ABORTED) throw new Error('ABORTED');
      if (cb.disabled) continue;
      const label = getCheckboxLabel(cb, dlg);
      if (!label || label === 'Master' || label === 'Youth') continue;
      if (label === 'Senior') {
        if (removeSenior && cb.checked) { clickEl(getCheckboxClickTarget(cb, dlg)); toggled++; await sleep(45); }
        continue;
      }
      if (/^[MWX]\d{2,3}$/.test(label)) {
        const shouldBe = want.has(label);
        if (cb.checked !== shouldBe) {
          clickEl(getCheckboxClickTarget(cb, dlg));
          toggled++;
          await sleep(40);
        }
      }
    }
    if (toggled > 0) {
      await sleep(300);
      await waitCheckingDone(dlg, 12000);
      await waitFor(() => {
        const b = findButton('Save', dlg);
        return b && !b.disabled;
      }, 3000).catch(() => {});
    }
    const saveBtn = findButton('Save', dlg);
    if (!saveBtn || saveBtn.disabled) {
      const closeBtn = findButton('Close', dlg) || findButton('Cancel', dlg);
      if (closeBtn) clickEl(closeBtn);
      else pressEscape();
    } else {
      clickEl(saveBtn);
    }
    await waitFor(() => !getOpenDialog(), 10000);
    await sleep(350);
  }

  function getScheduleRowsForEvent(eventName, gTabName = '') {
    const rows = Array.from(document.querySelectorAll('tbody tr'));
    const re = new RegExp('^' + eventName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s*\\(|$|\\s)', 'i');
    return rows.filter(r => {
      const txt = (r.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || /^\d{2}\/\d{2}\/\d{4}$/.test(txt)) return false;
      if (gTabName && /\b(Men|Women|Mixed)\b/.test(txt) && !new RegExp('\\b' + gTabName + '\\b').test(txt)) return false;
      if (eventName === 'Pentathlon') return txt.startsWith('Pentathlon') && !txt.includes('Pent:');
      return re.test(txt);
    });
  }

  function getRowTextboxes(row) {
    return Array.from(row.querySelectorAll('input')).filter(i => i.type !== 'checkbox' && isVisible(i));
  }

  function setRowDateAndTime(row, dateStr, timeStr) {
    const inputs = getRowTextboxes(row);
    for (const inp of inputs) {
      const v = (inp.value || '').trim();
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(v) && v !== dateStr) {
        setAngularInput(inp, dateStr);
      } else if (/^\d{1,2}:\d{2}$/.test(v) && v !== timeStr) {
        setAngularInput(inp, timeStr);
      }
    }
  }

  function findRowAgeCell(row) {
    const els = Array.from(row.querySelectorAll('div, span, td')).filter(el => {
      if (el.children.length > 0) return false;
      const t = (el.textContent || '').trim();
      return /^(Senior|[MWX]\d{2,3}(?:[,–\s-]+[MWX]\d{2,3})*)$/.test(t);
    });
    return els[0] || null;
  }

  function getRowAgeText(row) {
    const ac = findRowAgeCell(row);
    if (ac) return (ac.textContent || '').trim();
    const m = (row.textContent || '').match(/\b(Senior|[MWX]\d{2,3}(?:[,–\s-]+[MWX]\d{2,3})*)\b/);
    return m ? m[1].trim() : '';
  }

  function rowMatchesTargetAges(row, targetAgeCodes) {
    const txt = getRowAgeText(row);
    if (!txt) return false;
    if (targetAgeCodes.length === 1) return txt === targetAgeCodes[0];
    const first = targetAgeCodes[0];
    const last = targetAgeCodes[targetAgeCodes.length - 1];
    if (txt === `${first}–${last}` || txt === `${first}-${last}`) return true;
    if (txt === targetAgeCodes.join(', ')) return true;
    return targetAgeCodes.every(c => new RegExp('\\b' + c + '\\b').test(txt));
  }

  function isRowExpandableOrSenior(row) {
    const txt = getRowAgeText(row);
    if (!txt) return false;
    return txt === 'Senior' || /[,–-]/.test(txt);
  }

  function getRowActionButtons(row) {
    const addBtn = row.querySelector('button mat-icon[data-mat-icon-name="add_circle"]')?.closest('button') || null;
    const moreBtn = row.querySelector('button mat-icon[data-mat-icon-name="more_vert"]')?.closest('button') || null;
    if (addBtn || moreBtn) return { plusBtn: addBtn, moreBtn };
    const btns = Array.from(row.querySelectorAll('button')).filter(isVisible);
    return {
      plusBtn: btns.length >= 2 ? btns[btns.length - 2] : (btns[0] || null),
      moreBtn: btns.length >= 1 ? btns[btns.length - 1] : null,
    };
  }

  async function openChangeAgeGroupDialog(row) {
    const ageCell = findRowAgeCell(row);
    if (ageCell && isVisible(ageCell)) {
      clickEl(ageCell);
      const dlg = await waitFor(() => getOpenDialog(), 2000);
      if (dlg) {
        await waitCheckingDone(dlg, 12000);
        await sleep(180);
        return dlg;
      }
    }
    const { moreBtn } = getRowActionButtons(row);
    if (!moreBtn) throw new Error('Δεν βρέθηκε κουμπί αλλαγής ηλικιακής κατηγορίας στη γραμμή.');
    clickEl(moreBtn);
    const changeItem = await waitFor(() => findOverlayItem('Change age group'), 4000);
    if (!changeItem) {
      pressEscape();
      throw new Error('Δεν βρέθηκε η επιλογή «Change age group».');
    }
    clickEl(changeItem);
    return waitDialogReady(8000);
  }

  async function deleteRowViaMenu(row) {
    const { moreBtn } = getRowActionButtons(row);
    if (!moreBtn) return false;
    clickEl(moreBtn);
    const delItem = await waitFor(() => findOverlayItem('Delete'), 3500);
    if (!delItem) {
      pressEscape();
      return false;
    }
    clickEl(delItem);
    const confirmDlg = await waitFor(() => getOpenDialog(), 1500);
    if (confirmDlg) {
      const confirmBtn = findButton(/Delete|Confirm|Yes|OK/i, confirmDlg);
      if (confirmBtn) clickEl(confirmBtn);
      await waitFor(() => !getOpenDialog(), 8000);
    }
    await sleep(350);
    return true;
  }

  async function addAgeGroupFromRow(row, targetAgeCodes, removeSenior) {
    if (findOverlayItem('Add age group')) {
      pressEscape();
      await sleep(200);
    }
    const { plusBtn } = getRowActionButtons(row);
    if (!plusBtn) throw new Error('Δεν βρέθηκε κουμπί + (Add age group) στη γραμμή.');
    clickEl(plusBtn);
    const menuItem = await waitFor(() => findOverlayItem('Add age group'), 5000);
    if (!menuItem) {
      pressEscape();
      throw new Error('Δεν βρέθηκε η επιλογή «Add age group» στο μενού (+).');
    }
    const isDisabled = menuItem.disabled || menuItem.getAttribute('aria-disabled') === 'true' || menuItem.classList.contains('mat-mdc-menu-item-disabled');
    if (isDisabled) {
      pressEscape();
      await sleep(200);
      return { skipped: true };
    }
    clickEl(menuItem);
    const dlg = await waitDialogReady(8000);
    await setDialogAges(dlg, targetAgeCodes, removeSenior);
    return { skipped: false };
  }

  async function setScheduleSearch(query) {
    const searchInp =
      document.querySelector('input[placeholder*="Search" i], input[aria-label*="Search" i]') ||
      Array.from(document.querySelectorAll('input')).find(i => isVisible(i) && (i.closest('div')?.textContent || '').includes('Search'));
    if (searchInp) {
      setAngularInput(searchInp, query);
      await sleep(750);
    }
  }

  async function ensureEventNameSort() {
    const clearBtn = findButton('Clear filter');
    if (clearBtn && !clearBtn.disabled) {
      clickEl(clearBtn);
      await sleep(500);
    }
    const sortInp = Array.from(document.querySelectorAll('input')).find(i => isVisible(i) && /Time \(ascending\)|Event name/i.test(i.value || ''));
    if (sortInp && !/Event name/i.test(sortInp.value || '')) {
      clickEl(sortInp);
      const opt = await waitFor(() => findOverlayItem('Event name (ascending)'), 4000);
      if (opt) { clickEl(opt); await sleep(500); }
      else pressEscape();
    }
  }

  // Phase 1 worker: runs on /events?g=<gender> directly navigated by background.js
  async function runEventsGender(gender, DATA) {
    ABORTED = false;
    ensureHud();
    startDialogAutoConfirmer();
    try {
      await dismissUnsavedOrConfirmDialog();
      setStatus(`Φάση 1/2: Ρύθμιση αγωνισμάτων (${gender})...`, gender === 'Male' ? 12 : (gender === 'Female' ? 16 : 20));
      await waitFor(() => findCheckboxByLabel('60m') || findCheckboxByLabel('4x200m'), 12000);
      await sleep(450);

      const wanted = new Set(DATA.requiredEvents?.[gender] || []);
      const allCbs = Array.from(document.querySelectorAll('input[type="checkbox"]'));

      if (DATA.actionMode === 'replace') {
        let unchecked = 0;
        for (const cb of allCbs) {
          if (ABORTED) throw new Error('ABORTED');
          if (cb.checked) {
            clickEl(getCheckboxClickTarget(cb));
            unchecked++;
            await sleep(70);
          }
        }
        if (unchecked > 0) {
          addLog(`🗑️ ${gender}: διαγραφή ${unchecked} υπαρχόντων αγωνισμάτων...`);
          await clickSaveAndWait();
          await sleep(600);
        }
      } else if (DATA.pruneExtras) {
        let pruned = 0;
        for (const cb of allCbs) {
          if (ABORTED) throw new Error('ABORTED');
          if (!cb.checked) continue;
          const lbl = getCheckboxLabel(cb);
          if (lbl && !wanted.has(lbl)) {
            clickEl(getCheckboxClickTarget(cb));
            pruned++;
            await sleep(80);
          }
        }
        if (pruned > 0) {
          addLog(`✂️ ${gender}: αφαίρεση ${pruned} περιττών αγωνισμάτων...`);
          await clickSaveAndWait();
          await sleep(500);
        }
      }

      let enabled = 0;
      for (const evName of wanted) {
        if (ABORTED) throw new Error('ABORTED');
        const found = findCheckboxByLabel(evName);
        if (found && !found.input.checked) {
          clickEl(found.target);
          enabled++;
          await sleep(100);
        }
      }
      if (enabled > 0) {
        addLog(`✅ ${gender}: ενεργοποίηση ${enabled} αγωνισμάτων...`);
        await clickSaveAndWait();
        await sleep(500);
      } else {
        await clickSaveAndWait();
        addLog(`✓ ${gender}: τα αγωνίσματα (${wanted.size}) είναι ήδη σωστά ρυθμισμένα.`);
      }

      stopDialogAutoConfirmer();
      sendToBg('STEP_DONE', { step: 'events', gender });
    } catch (err) {
      stopDialogAutoConfirmer();
      if (err && err.message === 'ABORTED') {
        setStatus('⏹ Διακόπηκε από τον χρήστη.');
        sendToBg('ERROR', { aborted: true, message: '⏹ Ο συγχρονισμός διακόπηκε από τον χρήστη.' });
      } else {
        const msg = err && err.message ? err.message : String(err);
        setStatus('❌ Σφάλμα: ' + msg);
        addLog('❌ ' + msg);
        sendToBg('ERROR', { message: msg });
      }
    }
  }

  // Phase 2 worker: runs on /schedule directly navigated by background.js
  async function runSchedule(DATA) {
    ABORTED = false;
    ensureHud();
    startDialogAutoConfirmer();
    try {
      await dismissUnsavedOrConfirmDialog();
      setStatus('Φάση 2/2: Προετοιμασία Προγράμματος (Schedule)...', 25);
      await waitFor(() => !/Loading\.\.\./i.test(document.body?.innerText || '') && document.querySelectorAll('tbody tr').length > 0, 20000);
      await sleep(500);
      await ensureEventNameSort();

      const groupsMap = new Map();
      for (const e of DATA.entries) {
        const k = e.gender + '::' + e.parent;
        if (!groupsMap.has(k)) groupsMap.set(k, { gender: e.gender, parent: e.parent, items: [] });
        groupsMap.get(k).items.push(e);
      }
      const groups = Array.from(groupsMap.values());
      let doneGroups = 0;

      for (const grp of groups) {
        if (ABORTED) throw new Error('ABORTED');
        doneGroups++;
        const pct = 26 + Math.round((doneGroups / Math.max(1, groups.length)) * 72);
        const gTabName = grp.gender === 'Female' ? 'Women' : (grp.gender === 'Mixed' ? 'Mixed' : 'Men');
        setStatus(`Φάση 2/2 (${doneGroups}/${groups.length}): ${grp.parent} (${gTabName})`, pct);

        // Always save any pending changes before switching gender filter or search so "Unsaved changes" never triggers
        await clickSaveAndWait();
        const gTab = findSidebarTab(gTabName);
        if (gTab) {
          clickEl(gTab);
          await sleep(300);
          await dismissUnsavedOrConfirmDialog();
          await sleep(350);
        }
        await setScheduleSearch(grp.parent);
        await dismissUnsavedOrConfirmDialog();

        const parentEntries = grp.items.filter(x => !x.isPentSub);
        const subEntries = grp.items.filter(x => x.isPentSub);

        // Pentathlon ALWAYS competes with ALL Masters categories together at the EXACT SAME time
        const isPentathlon = grp.parent === 'Pentathlon';
        const targetBlocks = [];
        if (isPentathlon && subEntries.length) {
          const allPfx = grp.gender === 'Female' ? 'W' : 'M';
          const allMastersCodes = [35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110].map(a => allPfx + a);
          const earliestSub = subEntries[0];
          targetBlocks.push({ date: earliestSub.date, time: earliestSub.time, ageCodes: allMastersCodes });
        } else {
          for (const pe of parentEntries) {
            if (DATA.categoryMode === 'separate' && !pe.forceCombined) {
              for (const code of pe.ageCodes) {
                targetBlocks.push({ date: pe.date, time: pe.time, ageCodes: [code] });
              }
            } else {
              targetBlocks.push({ date: pe.date, time: pe.time, ageCodes: pe.ageCodes });
            }
          }
        }

        let curRows = getScheduleRowsForEvent(grp.parent, gTabName);
        if (!curRows.length) {
          addLog('⚠️ Δεν βρέθηκε γραμμή για ' + grp.parent + ' (' + gTabName + ')');
          continue;
        }

        if (isPentathlon && curRows.length > 1) {
          addLog('🔄 Πένταθλο (' + gTabName + '): ενοποίηση ' + curRows.length + ' ξεχωριστών κατηγοριών σε 1 ενιαία (όλες μαζί)...');
          let safety = curRows.length + 2;
          while (safety-- > 0) {
            if (ABORTED) throw new Error('ABORTED');
            curRows = getScheduleRowsForEvent(grp.parent, gTabName);
            if (curRows.length <= 1) break;
            const deleted = await deleteRowViaMenu(curRows[curRows.length - 1]);
            if (!deleted) break;
          }
          await clickSaveAndWait();
          await sleep(400);
          curRows = getScheduleRowsForEvent(grp.parent, gTabName);
        }

        for (let idx = 0; idx < targetBlocks.length; idx++) {
          if (ABORTED) throw new Error('ABORTED');
          const tb = targetBlocks[idx];
          curRows = getScheduleRowsForEvent(grp.parent, gTabName);
          if (!curRows.length) break;

          let matchedRow = curRows.find(r => rowMatchesTargetAges(r, tb.ageCodes));
          if (!matchedRow) {
            const reusableRow = isPentathlon
              ? curRows[0]
              : (curRows.find(r => isRowExpandableOrSenior(r)) || (idx === 0 && curRows.length === 1 ? curRows[0] : null));
            if (reusableRow) {
              const dlg = await openChangeAgeGroupDialog(reusableRow);
              await setDialogAges(dlg, tb.ageCodes, DATA.removeSenior);
            } else {
              const res = await addAgeGroupFromRow(curRows[0], tb.ageCodes, DATA.removeSenior);
              if (res && res.skipped) {
                addLog('ℹ️ ' + grp.parent + ' (' + gTabName + '): η κατηγορία ' + tb.ageCodes.join(',') + ' υπάρχει ήδη.');
                continue;
              }
            }
            curRows = getScheduleRowsForEvent(grp.parent, gTabName);
            matchedRow = curRows.find(r => rowMatchesTargetAges(r, tb.ageCodes)) || curRows[curRows.length - 1];
          }
          if (matchedRow) setRowDateAndTime(matchedRow, tb.date, tb.time);
        }

        if (isPentathlon && DATA.includePentSub && subEntries.length) {
          const earliest = subEntries[0];
          for (let pass = 0; pass < 2; pass++) {
            for (const pr of getScheduleRowsForEvent('Pentathlon', gTabName)) {
              setRowDateAndTime(pr, earliest.date, earliest.time);
            }
            for (const sub of subEntries) {
              if (ABORTED) throw new Error('ABORTED');
              const subRows = getScheduleRowsForEvent(sub.event, gTabName);
              for (const sr of subRows) {
                setRowDateAndTime(sr, sub.date, sub.time);
              }
            }
            if (pass === 0) await sleep(250);
          }
        }

        await clickSaveAndWait();
        if (isPentathlon) {
          addLog('✓ Πένταθλο (' + gTabName + '): ' + subEntries.length + ' αγωνίσματα — όλες οι κατηγορίες μαζί στην ίδια ώρα');
        } else {
          addLog('✓ ' + grp.parent + ' (' + gTabName + '): ' + targetBlocks.length + ' γραμμές');
        }
      }

      await clickSaveAndWait();
      stopDialogAutoConfirmer();
      setStatus('✅ Ο συγχρονισμός ολοκληρώθηκε!', 100);
      addLog('🎉 Έτοιμο! Όλα τα αγωνίσματα ενημερώθηκαν στο Roster Athletics.');
      sendToBg('STEP_DONE', { step: 'schedule' });
    } catch (err) {
      stopDialogAutoConfirmer();
      if (err && err.message === 'ABORTED') {
        setStatus('⏹ Διακόπηκε από τον χρήστη.');
        addLog('⏹ Η διαδικασία σταμάτησε.');
        sendToBg('ERROR', { aborted: true, message: '⏹ Ο συγχρονισμός διακόπηκε από τον χρήστη.' });
      } else {
        const msg = err && err.message ? err.message : String(err);
        setStatus('❌ Σφάλμα: ' + msg);
        addLog('❌ ' + msg);
        sendToBg('ERROR', { message: msg });
      }
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'RUN_EVENTS_GENDER') {
      runEventsGender(msg.gender, msg.data);
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'RUN_SCHEDULE') {
      runSchedule(msg.data);
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'ABORT_ROSTER_SYNC') {
      ABORTED = true;
      sendResponse({ ok: true });
      return true;
    }
  });
})();
