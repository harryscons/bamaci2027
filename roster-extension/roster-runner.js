// Roster Athletics In-Page Automation Engine (injected by Race Manager Extension)
(() => {
  if (window.__RM_ROSTER_RUNNER_BOUND__) return;
  window.__RM_ROSTER_RUNNER_BOUND__ = true;

  let ABORTED = false;
  let RUNNING = false;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function sendToBg(type, payload = {}) {
    try {
      chrome.runtime.sendMessage({ source: 'RM_ROSTER_RUNNER', type, payload }).catch(() => {});
    } catch (_) {}
  }

  function createHud() {
    document.getElementById('rm-roster-hud')?.remove();
    const hud = document.createElement('div');
    hud.id = 'rm-roster-hud';
    hud.style.cssText = 'position:fixed;top:16px;right:16px;z-index:999999;width:360px;background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:12px;padding:14px 16px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:12px;box-shadow:0 16px 40px rgba(0,0,0,0.45);';
    hud.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="font-size:13px;">🚀 Race Manager → Roster Sync</strong>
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
  }

  function setStatus(msg, pct = null) {
    const el = document.getElementById('rm-hud-status');
    if (el) el.textContent = msg;
    if (pct !== null) {
      const bar = document.getElementById('rm-hud-bar');
      if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
    sendToBg('PROGRESS', { status: msg, pct });
  }

  function addLog(msg) {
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

  function clickEl(el) {
    if (!el) return false;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.click();
    return true;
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

  function findByExactText(selector, text, root = document) {
    const want = String(text).trim();
    return Array.from(root.querySelectorAll(selector)).find(el => (el.textContent || '').trim() === want) || null;
  }

  function findButton(nameRegex, root = document) {
    return Array.from(root.querySelectorAll('button')).find(b => {
      const t = (b.textContent || '').trim();
      return (typeof nameRegex === 'string' ? t === nameRegex : nameRegex.test(t)) && b.offsetParent !== null;
    }) || null;
  }

  async function waitSnackbarClear() {
    await waitFor(() => !document.querySelector('div.snack-bar.warn'), 10000).catch(() => {});
  }

  async function clickSaveAndWait() {
    await waitSnackbarClear();
    const saveBtn = findButton('Save');
    if (saveBtn && !saveBtn.disabled) {
      clickEl(saveBtn);
      await waitFor(() => {
        const b = findButton('Save');
        return !b || b.disabled;
      }, 15000);
      await sleep(300);
    }
  }

  function findCheckboxByLabel(labelText, root = document) {
    const want = String(labelText).trim();
    const labels = Array.from(root.querySelectorAll('label'));
    for (const lbl of labels) {
      if ((lbl.textContent || '').trim() === want) {
        const inp = lbl.querySelector('input[type="checkbox"]') || (lbl.htmlFor ? root.getElementById?.(lbl.htmlFor) : null);
        if (inp) return { input: inp, target: lbl };
      }
    }
    const cbs = Array.from(root.querySelectorAll('input[type="checkbox"]'));
    for (const cb of cbs) {
      const aria = (cb.getAttribute('aria-label') || '').trim();
      if (aria === want) return { input: cb, target: cb };
    }
    return null;
  }

  async function openSidebarSection(sectionName) {
    const wantPath = sectionName.toLowerCase();
    if (location.pathname.includes('/' + wantPath)) return true;
    let item = findByExactText('a, button, div, span', sectionName);
    if (!item) {
      const allIcons = Array.from(document.querySelectorAll('[class*="menu"], [aria-label*="menu" i], button'));
      for (const b of allIcons) {
        if ((b.textContent || '').trim() === 'menu') { clickEl(b); await sleep(400); break; }
      }
      item = findByExactText('a, button, div, span', sectionName);
    }
    if (item) {
      clickEl(item);
      await waitFor(() => location.pathname.includes('/' + wantPath), 10000);
      await sleep(600);
      return true;
    }
    throw new Error('Δεν βρέθηκε το μενού «' + sectionName + '» στο Roster Athletics.');
  }

  async function waitDialogReady() {
    const dlg = await waitFor(() => document.querySelector('[role="dialog"]'), 8000);
    if (!dlg) throw new Error('Δεν άνοιξε το παράθυρο επιλογής ηλικιακής κατηγορίας.');
    await waitFor(() => !(dlg.textContent || '').includes('Checking...'), 10000);
    await sleep(150);
    return dlg;
  }

  async function setDialogAges(dlg, targetAgeCodes, removeSenior) {
    const want = new Set(targetAgeCodes);
    const cbs = Array.from(dlg.querySelectorAll('input[type="checkbox"]'));
    for (const cb of cbs) {
      if (ABORTED) throw new Error('ABORTED');
      const lblEl = cb.closest('label') || dlg.querySelector('label[for="' + cb.id + '"]');
      const label = ((lblEl ? lblEl.textContent : '') || cb.getAttribute('aria-label') || '').trim();
      if (!label) continue;
      if (label === 'Senior') {
        if (removeSenior && cb.checked) { clickEl(lblEl || cb); await sleep(40); }
        continue;
      }
      if (/^[MWX]\d{2,3}$/.test(label)) {
        const shouldBe = want.has(label);
        if (cb.checked !== shouldBe) {
          clickEl(lblEl || cb);
          await sleep(35);
        }
      }
    }
    await sleep(150);
    const saveBtn = findButton('Save', dlg);
    if (!saveBtn || saveBtn.disabled) {
      const closeBtn = findButton('Close', dlg) || findButton('Cancel', dlg);
      if (closeBtn) clickEl(closeBtn);
    } else {
      clickEl(saveBtn);
    }
    await waitFor(() => !document.querySelector('[role="dialog"]'), 10000);
    await sleep(250);
  }

  function getScheduleRowsForEvent(eventName) {
    const rows = Array.from(document.querySelectorAll('tbody tr'));
    const re = new RegExp('^' + eventName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s*\\(|$|\\s)', 'i');
    return rows.filter(r => {
      const txt = (r.textContent || '').replace(/\s+/g, ' ').trim();
      if (eventName === 'Pentathlon') return txt.startsWith('Pentathlon') && !txt.includes('Pent:');
      return re.test(txt);
    });
  }

  function getRowTextboxes(row) {
    return Array.from(row.querySelectorAll('input')).filter(i => i.type !== 'checkbox' && i.offsetParent !== null);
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
    return Array.from(row.querySelectorAll('div, span, td')).find(el => {
      const t = (el.textContent || '').trim();
      return /^(Senior|[MWX]\d{2,3}([,–\s-]+[MWX]\d{2,3})*)$/.test(t) && el.children.length === 0;
    }) || null;
  }

  async function addAgeGroupFromRow(row, targetAgeCodes, removeSenior) {
    const btns = Array.from(row.querySelectorAll('button'));
    const plusBtn = btns.length >= 2 ? btns[btns.length - 2] : btns[0];
    if (!plusBtn) throw new Error('Δεν βρέθηκε κουμπί + (Add age group) στη γραμμή.');
    clickEl(plusBtn);
    const menuItem = await waitFor(() => findByExactText('button, div, span, li', 'Add age group'), 5000);
    if (!menuItem) throw new Error('Δεν βρέθηκε η επιλογή «Add age group».');
    clickEl(menuItem);
    const dlg = await waitDialogReady();
    await setDialogAges(dlg, targetAgeCodes, removeSenior);
  }

  async function setScheduleSearch(query) {
    const searchInp = document.querySelector('input[placeholder*="Search" i], input[aria-label*="Search" i]') ||
      Array.from(document.querySelectorAll('input')).find(i => (i.closest('div')?.textContent || '').includes('Search'));
    if (searchInp) {
      setAngularInput(searchInp, query);
      await sleep(500);
    }
  }

  async function ensureEventNameSort() {
    const sortInp = Array.from(document.querySelectorAll('input')).find(i => /Time \(ascending\)|Event name/i.test(i.value || ''));
    if (sortInp && !/Event name/i.test(sortInp.value || '')) {
      clickEl(sortInp);
      const opt = await waitFor(() => findByExactText('div, span, li, mat-option', 'Event name (ascending)'), 4000);
      if (opt) { clickEl(opt); await sleep(400); }
    }
  }

  async function runSync(DATA) {
    if (RUNNING) return;
    RUNNING = true;
    ABORTED = false;
    createHud();

    async function syncEventsTab(gender) {
      setStatus('Φάση 1/2: Ρύθμιση αγωνισμάτων (' + gender + ')...', 15);
      const tab = findByExactText('div, span, button, a', gender);
      if (tab) {
        clickEl(tab);
        await sleep(700);
      }
      await waitFor(() => findCheckboxByLabel('60m') || findCheckboxByLabel('4x200m'), 10000);
      await sleep(400);

      const wanted = new Set(DATA.requiredEvents[gender] || []);
      const allCbs = Array.from(document.querySelectorAll('input[type="checkbox"]'));

      if (DATA.actionMode === 'replace') {
        let unchecked = 0;
        for (const cb of allCbs) {
          if (ABORTED) throw new Error('ABORTED');
          if (cb.checked) {
            clickEl(cb);
            unchecked++;
            await sleep(60);
          }
        }
        if (unchecked > 0) {
          addLog('🗑️ ' + gender + ': διαγραφή ' + unchecked + ' υπαρχόντων αγωνισμάτων...');
          await clickSaveAndWait();
          await sleep(600);
        }
      } else if (DATA.pruneExtras) {
        let pruned = 0;
        for (const cb of allCbs) {
          if (ABORTED) throw new Error('ABORTED');
          if (!cb.checked) continue;
          const lbl = (cb.closest('label')?.textContent || cb.getAttribute('aria-label') || '').trim();
          if (lbl && !wanted.has(lbl)) {
            clickEl(cb);
            pruned++;
            await sleep(80);
          }
        }
        if (pruned > 0) {
          addLog('✂️ ' + gender + ': αφαίρεση ' + pruned + ' περιττών αγωνισμάτων...');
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
        addLog('✅ ' + gender + ': ενεργοποίηση ' + enabled + ' αγωνισμάτων...');
        await clickSaveAndWait();
        await sleep(500);
      }
    }

    try {
      addLog('🚀 Έναρξη συγχρονισμού Meeting #' + DATA.meetingId + '...');

      // Phase 1: /events
      await openSidebarSection('Events');
      for (const gender of ['Male', 'Female', 'Mixed']) {
        if (ABORTED) throw new Error('ABORTED');
        if (DATA.actionMode === 'replace' || (DATA.requiredEvents[gender] && DATA.requiredEvents[gender].length) || DATA.pruneExtras) {
          await syncEventsTab(gender);
        }
      }

      // Phase 2: /schedule
      setStatus('Φάση 2/2: Μετάβαση στο Πρόγραμμα (Schedule)...', 22);
      await openSidebarSection('Schedule');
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
        const pct = 24 + Math.round((doneGroups / Math.max(1, groups.length)) * 74);
        const gTabName = grp.gender === 'Female' ? 'Women' : (grp.gender === 'Mixed' ? 'Mixed' : 'Men');
        setStatus(`Φάση 2/2 (${doneGroups}/${groups.length}): ${grp.parent} (${gTabName})`, pct);

        const gTab = findByExactText('div, span, button', gTabName);
        if (gTab) { clickEl(gTab); await sleep(450); }
        await setScheduleSearch(grp.parent === 'Pentathlon' ? 'Pent' : grp.parent);
        await sleep(450);

        const parentEntries = grp.items.filter(x => !x.isPentSub);
        const subEntries = grp.items.filter(x => x.isPentSub);

        // For Pentathlon, derive Masters age blocks from the earliest sub-event
        const sourceForBlocks = (grp.parent === 'Pentathlon' && !parentEntries.length && subEntries.length)
          ? [subEntries[0]]
          : parentEntries;

        const targetBlocks = [];
        for (const pe of sourceForBlocks) {
          if (DATA.categoryMode === 'separate') {
            for (const code of pe.ageCodes) {
              targetBlocks.push({ date: pe.date, time: pe.time, ageCodes: [code] });
            }
          } else {
            targetBlocks.push({ date: pe.date, time: pe.time, ageCodes: pe.ageCodes });
          }
        }

        let curRows = getScheduleRowsForEvent(grp.parent);
        if (!curRows.length && grp.parent !== 'Pentathlon') {
          addLog('⚠️ Δεν βρέθηκε γραμμή για ' + grp.parent + ' (' + gTabName + ')');
          continue;
        }

        if (curRows.length > 0 && targetBlocks.length > 0) {
          const firstAgeCell = findRowAgeCell(curRows[0]);
          if (firstAgeCell) {
            clickEl(firstAgeCell);
            const dlg = await waitDialogReady();
            await setDialogAges(dlg, targetBlocks[0].ageCodes, DATA.removeSenior);
          }
          curRows = getScheduleRowsForEvent(grp.parent);
          if (curRows[0]) {
            setRowDateAndTime(curRows[0], targetBlocks[0].date, targetBlocks[0].time);
          }

          for (let idx = 1; idx < targetBlocks.length; idx++) {
            if (ABORTED) throw new Error('ABORTED');
            const tb = targetBlocks[idx];
            curRows = getScheduleRowsForEvent(grp.parent);
            const existingMatch = curRows.find(r => {
              const ac = findRowAgeCell(r);
              const txt = ac ? (ac.textContent || '').trim() : '';
              return tb.ageCodes.length === 1 ? txt === tb.ageCodes[0] : tb.ageCodes.every(c => txt.includes(c));
            });
            if (!existingMatch) {
              await addAgeGroupFromRow(curRows[0], tb.ageCodes, DATA.removeSenior);
              curRows = getScheduleRowsForEvent(grp.parent);
            }
            const matchedRow = curRows.find(r => {
              const ac = findRowAgeCell(r);
              const txt = ac ? (ac.textContent || '').trim() : '';
              return tb.ageCodes.length === 1 ? txt === tb.ageCodes[0] : txt.includes(tb.ageCodes[0]);
            }) || curRows[curRows.length - 1];
            if (matchedRow) setRowDateAndTime(matchedRow, tb.date, tb.time);
          }
        }

        // Apply exact schedule dates & times to each Pentathlon sub-event row (Pent: 60m Hurdles, etc.)
        if (grp.parent === 'Pentathlon' && DATA.includePentSub && subEntries.length) {
          for (const sub of subEntries) {
            if (ABORTED) throw new Error('ABORTED');
            const subRows = getScheduleRowsForEvent(sub.event);
            for (const sr of subRows) {
              setRowDateAndTime(sr, sub.date, sub.time);
            }
          }
        }

        await clickSaveAndWait();
        if (grp.parent === 'Pentathlon') {
          addLog('✓ Πένταθλο (' + gTabName + '): ' + subEntries.length + ' επιμέρους αγωνίσματα × ' + targetBlocks.length + ' κατηγορίες');
        } else {
          addLog('✓ ' + grp.parent + ' (' + gTabName + '): ' + targetBlocks.length + ' γραμμές');
        }
      }

      setStatus('✅ Ο συγχρονισμός ολοκληρώθηκε!', 100);
      addLog('🎉 Έτοιμο! Όλα τα αγωνίσματα ενημερώθηκαν στο Roster Athletics.');
      sendToBg('DONE', { message: 'Ο συγχρονισμός με το Roster Athletics ολοκληρώθηκε επιτυχώς!' });
    } catch (err) {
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
    } finally {
      RUNNING = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'RUN_ROSTER_SYNC') {
      runSync(msg.data);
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
