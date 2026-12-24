/* Shared behaviour: header, data loading/saving, plan checks, charts, and one render function per page.
   Data lives in /data/*.json. Reading is public. Writing goes through the GitHub contents API with a
   token the owner pastes into this browser (kept in localStorage, never sent anywhere but api.github.com). */
(() => {
  const CFG = { owner: 'Yang-Hyeonwoo', repo: 'yang-hyeonwoo.github.io', branch: 'main', research: 'https://yang-hyeonwoo.github.io/why-ions-compute/' };
  const ROOT = document.body.dataset.root || './';
  const PAGE = document.body.dataset.page || '';
  // Temporary, while the link is shared on a story (2026-12-01): no way to Main (Research). false brings it back. (The InBody tab came back 2026-12-02.)
  const SHARE = true;
  const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const KEY = 'site.gh';
  const VERSION = '1210a';   // same value as version.txt and the ?v= on the pages; tools/bump.py changes all three

  // ---------- small helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
  const KO = ['일', '월', '화', '수', '목', '금', '토'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const nbs = (t, sep = ' · ') => String(t || '').split(sep).map((x) => `<span class="nb">${esc(x)}</span>`).join(sep);
  const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], NTH = ['1st', '2nd', '3rd', '4th', '5th'];
  // "Nov 4th": the week (given its Monday) belongs to the month its Thursday falls in, same rule as the plan's "11월 넷째 주"
  const weekLabel = (mon) => { const thu = addDays(mon, 3); return `${MON[thu.getMonth()]} ${NTH[Math.floor((thu.getDate() - 1) / 7)]}`; };
  const NOW = new Date(); const TODAY = iso(NOW);
  const mins = (s) => { if (!s) return null; const [a, b] = String(s).split(':').map(Number); return Number.isFinite(a) ? a * 60 + (b || 0) : null; };
  const hm = (m) => { if (m == null) return ''; const t = Math.round(m); return `${Math.floor(t / 60)}:${pad(t % 60)}`; };
  const n0 = (v) => (v == null || v === '' ? '–' : Number(v).toLocaleString('en-US'));
  const numOrNull = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

  // ---------- storage ----------
  const token = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const canWrite = () => !!token() || LOCAL;
  const api = (name) => `https://api.github.com/repos/${CFG.owner}/${CFG.repo}/contents/data/${name}.json`;
  const enc = (str) => { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  const cacheGet = (name) => { try { const t = localStorage.getItem('cache.v1.' + name); return t ? JSON.parse(t) : null; } catch { return null; } };
  async function remote(name) {
    const r = await fetch(`${api(name)}?ref=${CFG.branch}`, { headers: { Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!r.ok) { const e = new Error(`GitHub ${r.status}`); e.status = r.status; throw e; }
    const j = await r.json();
    return { sha: j.sha, data: JSON.parse(dec(j.content)) };
  }
  // What went wrong while fetching, so the page can say so instead of quietly showing an older copy.
  const sync = { auth: false, stale: false };
  const seen = () => { try { localStorage.setItem('cache.v1.at', String(Date.now())); } catch { /* ignore */ } };
  async function fresh(name) {
    if (token()) {
      try { const d = (await remote(name)).data; seen(); return d; }
      catch (e) { console.warn('fresh read failed', e);
        if ([401, 403, 404].includes(e.status)) sync.auth = true;          // the token is dead: show the published copy and say so
        else { sync.stale = true; if (cacheGet(name)) throw e; } }         // a save takes a minute to publish, so this browser's copy may be the newer one: keep it
    }
    if (LOCAL) { try { const l = localStorage.getItem('preview.' + name); if (l) return JSON.parse(l); } catch { /* ignore */ } }
    const r = await fetch(`${ROOT}data/${name}.json?v=${Date.now()}`);
    if (!r.ok) throw new Error(`${name}.json ${r.status}`);
    const d = await r.json(); if (!token()) seen(); return d;
  }
  // Pages draw from the copy this browser kept from last time, so a tab appears at once. The fresh copy is
  // fetched meanwhile; if it turns out different, the page is drawn again with it (see the end of this file).
  const CACHE = 'cache.v1.'; const pending = []; let settled = false;
  const cachePut = (name, data) => { try { localStorage.setItem(CACHE + name, JSON.stringify(data)); } catch { /* storage full or blocked: just slower */ } };
  async function load(name) {
    const kept = cacheGet(name);
    if (kept && settled) return kept;
    if (kept) {
      pending.push(fresh(name).then((d) => { const changed = JSON.stringify(d) !== JSON.stringify(kept); if (changed) cachePut(name, d); return changed; }).catch(() => { sync.stale = true; return false; }));
      return kept;
    }
    const d = await fresh(name); cachePut(name, d); return d;
  }
  async function save(name, mutate, message) {
    if (!token()) {
      if (!LOCAL) throw new Error('입력 설정에서 토큰을 먼저 넣어주세요.');
      const cur = await load(name); const next = mutate(cur) || cur;
      localStorage.setItem('preview.' + name, JSON.stringify(next)); cachePut(name, next); return next;
    }
    // a dropped connection or a dead token gets a plain sentence, not "Failed to fetch"
    const net = (p) => p.catch((e) => { throw e instanceof TypeError ? new Error('연결이 불안정해서 저장하지 못했어요. 적은 내용은 그대로 있으니 잠시 뒤 다시 저장해 주세요.')
      : [401, 403, 404].includes(e.status) ? new Error('토큰이 만료됐거나 권한이 없어요. 오른쪽 위 열쇠 버튼에서 새 토큰을 넣어주세요.') : e; });
    for (let attempt = 0; attempt < 3; attempt++) {
      const { sha, data } = await net(remote(name));
      const next = mutate(data) || data;
      const r = await net(fetch(api(name), { method: 'PUT', headers: { Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json' },
        body: JSON.stringify({ message, branch: CFG.branch, sha, content: enc(JSON.stringify(next, null, 1) + '\n') }) }));
      if (r.ok) { cachePut(name, next); seen(); return next; }
      if (r.status !== 409) throw new Error(r.status === 401 || r.status === 403 ? '토큰이 맞지 않거나 권한이 없어요.' : `저장 실패 (GitHub ${r.status})`);
    }
    throw new Error('저장이 겹쳤어요. 다시 시도해주세요.');
  }

  // ---------- header + settings ----------
  function chrome() {
    // The hub only has the two doors. Inside Training the header becomes that section's own menu, with a way back.
    const t = (p) => (PAGE === p ? ' class="on" aria-current="page"' : '');
    const sub = PAGE !== 'hub';
    document.body.prepend(el(sub ? `<header class="site-head sub"><div class="wrap">
      <a class="brand" href="${ROOT}training/"><em>Fitness Tracker</em></a>
      <nav class="nav" aria-label="Training 메뉴">
        <a href="${ROOT}training/"${t('training')}>Home</a><a href="${ROOT}training/records.html"${t('records')}>Daily Records</a>
        <a href="${ROOT}training/log.html"${t('log')}>Training Log</a><a href="${ROOT}training/plan.html"${t('plan')}>Hyrox Plan</a>
      </nav>
      ${SHARE ? '' : `<a class="back" href="${ROOT}">← Main</a>`}
      ${token() ? `<button class="icon-btn" id="syncBtn" type="button" aria-label="가민 동기화" title="가민 기록 지금 가져오기">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2"/><path d="M18.5 2v4h-4M5.5 22v-4h4"/></svg>
      </button>` : ''}
      <button class="icon-btn${token() ? ' ok' : ''}" id="keyBtn" type="button" aria-label="입력 설정" title="입력 설정">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3m-3 3 3 3m-6 0 2 2"/></svg>
      </button></div></header>` : `<header class="site-head"><div class="wrap">
      <a class="brand" href="${ROOT}">Hyeonwoo <em>Yang</em></a>
      <nav class="nav" aria-label="주 메뉴"><a href="${CFG.research}">Research</a><a href="${ROOT}training/">Fitness Tracker</a></nav></div></header>`));
    document.body.append(el(`<footer class="foot"><div class="wrap">${sub ? `<p class="foot-l">${SHARE ? '' : `<a class="foot-main" href="${ROOT}">← Main</a>`}<button type="button" id="keyLink">입력 설정</button></p>` : ''}© 2026 Hyeonwoo Yang. All rights reserved.</div></footer>`));
    // fetch the other tabs ahead of time, so the first visit to each is as quick as a return visit
    ['', 'plan.html', 'log.html', 'records.html'].forEach((f) => { const l = document.createElement('link'); l.rel = 'prefetch'; l.href = `${ROOT}training/${f}?v=${VERSION}`; document.head.append(l); });
    const head = $('.site-head'); if (head) { const hh = () => document.documentElement.style.setProperty('--hh', `${head.offsetHeight}px`); hh(); window.addEventListener('resize', hh); }
    const here = $('.nav a.on'); if (here && here.scrollIntoView) here.scrollIntoView({ block: 'nearest', inline: 'center' });   // on a phone the menu scrolls sideways
    if (!sub) return;
    const dlg = el(`<dialog id="keyDlg"><h3>입력 설정</h3>
      <p class="note">이 사이트는 누구나 볼 수 있지만, 기록을 저장하려면 본인 확인용 GitHub 토큰이 필요해요. 토큰은 이 브라우저에만 저장돼요.</p>
      <ol><li>GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token</li>
      <li>Repository access: <b>${CFG.repo}</b> 하나만 선택</li><li>Permissions → Contents: <b>Read and write</b> · 가민 동기화 버튼까지 쓰려면 Actions: <b>Read and write</b>도</li><li>만든 토큰을 아래에 붙여넣기</li></ol>
      <label class="note" for="keyIn">토큰</label><input class="in" id="keyIn" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…">
      <div class="form-foot"><button class="btn" id="keySave" type="button">저장</button><button class="btn line" id="keyDel" type="button">이 기기에서 지우기</button>
      <button class="btn line" id="keyClose" type="button">닫기</button></div><p class="note" id="keyMsg" style="margin-top:12px"></p></dialog>`);
    document.body.append(dlg);
    $('#keyLink').onclick = () => $('#keyBtn').click();
    $('#keyBtn').onclick = () => { $('#keyMsg').textContent = token() ? '이 기기에 토큰이 저장되어 있어요.' : ''; dlg.showModal(); };
    $('#keyClose').onclick = () => dlg.close();
    if ($('#syncBtn')) $('#syncBtn').onclick = () => garminSync($('#syncBtn'));
    $('#keyDel').onclick = () => { localStorage.removeItem(KEY); location.reload(); };
    $('#keySave').onclick = () => { const v = $('#keyIn').value.trim(); if (!v) return; localStorage.setItem(KEY, v); location.reload(); };
  }

  // ---------- Garmin sync on demand ----------
  // Starts the same GitHub Actions job that runs every hour (garmin.yml), waits for it, then draws the page again from the
  // repository. Needs the token to also have Actions: Read and write; without it GitHub answers 403 and the page says what to add.
  const syncMsg = (t, ok) => { const old = $('#garminSync'); if (old) old.remove(); const m = $('main'); if (!t || !m) return;
    m.prepend(el(`<div class="wrap" id="garminSync"><div class="banner${ok ? ' ok' : ''}" role="status" style="margin:16px 0 0">${t}</div></div>`)); };
  async function garminSync(btn) {
    if (btn.classList.contains('busy')) return;
    const h = { Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json' };
    const base = `https://api.github.com/repos/${CFG.owner}/${CFG.repo}/actions/workflows/garmin.yml`;
    const done = (t, ok) => { btn.classList.remove('busy'); syncMsg(t, ok); };
    btn.classList.add('busy'); syncMsg('가민 기록을 가져오는 중이에요. 보통 20–30초 걸려요.');
    const t0 = Date.now() - 30000;
    try {
      const r = await fetch(`${base}/dispatches`, { method: 'POST', headers: h, body: JSON.stringify({ ref: CFG.branch }) });
      if (r.status === 401) return done('토큰이 만료됐어요. 오른쪽 위 열쇠 버튼에서 새 토큰을 넣어주세요.');
      if (r.status === 403 || r.status === 404) return done('이 토큰에는 동기화 권한이 없어요. GitHub → Settings → Developer settings → Fine-grained tokens에서 사이트에 넣은 토큰(Contents: Read and write가 있는 것)을 열고 Permissions에 <b>Actions: Read and write</b>를 추가해 주세요. 토큰 값은 바뀌지 않아서 다시 넣을 필요 없어요.');
      if (!r.ok) return done(`동기화를 시작하지 못했어요 (GitHub ${r.status}). 잠시 뒤 다시 눌러주세요.`);
      // A run takes about 20 s, most of it GitHub starting a machine: wait 8 s, then look every 2 s (up to about 5 minutes,
      // since a scheduled run already going makes this one wait its turn), saying where it is meanwhile.
      const start = Date.now(); const STEP = { queued: '순서 기다리는 중', waiting: '순서 기다리는 중', pending: '순서 기다리는 중', in_progress: '가민에서 읽는 중' };
      await new Promise((res) => setTimeout(res, 8000));
      for (let i = 0; i < 150; i++) {
        if (i) await new Promise((res) => setTimeout(res, 2000));
        const q = await fetch(`${base}/runs?event=workflow_dispatch&per_page=5`, { headers: h, cache: 'no-store' });
        if (!q.ok) continue;
        const run = ((await q.json()).workflow_runs || []).find((x) => Date.parse(x.created_at) >= t0);
        if (!run || run.status !== 'completed') { syncMsg(`가민 기록을 가져오는 중이에요 · ${run ? STEP[run.status] || '진행 중' : '시작하는 중'} · ${Math.round((Date.now() - start) / 1000)}초`); continue; }
        if (run.conclusion !== 'success') return done(`동기화가 실패했어요. <a href="${run.html_url}" target="_blank" rel="noopener">GitHub에서 보기</a>`);
        ['log', 'daily'].forEach((n) => { try { localStorage.removeItem(CACHE + n); } catch { /* ignore */ } });
        try { sessionStorage.setItem('site.synced', String(Date.now())); } catch { /* ignore */ }
        location.reload(); return;
      }
      done('아직 끝나지 않았어요. 조금 뒤 새로고침하면 들어와 있을 거예요.');
    } catch (e) { done('연결이 불안정해서 동기화를 시작하지 못했어요. 잠시 뒤 다시 눌러주세요.'); }
  }

  // ---------- sessions: three kinds, Hyrox / Running / Weight ----------
  const HYROX = ['Functional Training', 'Hyrox Double', 'Hyrox Single', 'Strength', 'Interval', 'Open Gym', 'Simulation', 'Test', 'Hyrox Training', 'Race'];
  const RUNS = ['Run commute', 'Jogging', 'Easy run', 'Tempo run', 'Interval run', 'Long run', 'Uphill training', 'Recovery run', 'Time trial', 'Trail run', 'Run'];
  const SESSIONS = [...HYROX.slice(0, 9), ...RUNS, 'Weight Training', 'Core', 'Cardio', 'Race'];
  const FORMATS = ['AMRAP', 'For Time', 'EMOM', 'Timed Sets', 'Interval', 'Chipper', 'Strength', 'Steady', 'Upper Body', 'Lower Body', 'Full Body'];
  const isRun = (e) => RUNS.includes(e.session);
  const kindOf = (e) => (HYROX.includes(e.session) ? 'hyrox' : isRun(e) ? 'run' : e.session === 'Weight Training' ? 'weights' : 'other');
  const KINDS = [{ k: 'hyrox', name: 'Hyrox', color: '#153594' }, { k: 'run', name: 'Running', color: '#7fb596' }, { k: 'weights', name: 'Weight', color: '#cdd2da' }];   // checked for colour-blind separation
  // The log entry that makes a plan item count as done (none = not done yet).
  function doneEntry(item, date, log) {
    const next = item.wk ? iso(addDays(parse(date), 1)) : '';      // the weekend run may be done on Sunday instead
    const es = log.filter((e) => e.date === date || e.date === next);
    if (item.k === 'hyrox') return es.find((e) => HYROX.includes(e.session));
    if (item.k === 'cycle') return es.find((e) => HYROX.includes(e.session));      // biked to the class: done with the class
    if (item.k === 'run' || item.k === 'commute') return es.find(isRun);
    if (item.k === 'weights') return es.find((e) => e.session === 'Weight Training');
    if (item.k === 'core') return es.find((e) => e.session === 'Core' || /hanging|행잉|레이즈|toes/i.test(`${e.workout || ''} ${e.notes || ''} ${e.result || ''}`));
    return undefined;
  }
  const isDone = (item, date, log) => !!doneEntry(item, date, log);
  // Korean public holidays, substitute days included (2026: 노동절 and 제헌절 became holidays). HY5 is likely closed on them.
  const KR_HOL = Object.fromEntries(Object.entries({
    2023: '01-01 신정|01-21 설날|01-22 설날|01-23 설날|01-24 대체공휴일|03-01 삼일절|05-05 어린이날|05-27 부처님오신날|05-29 대체공휴일|06-06 현충일|08-15 광복절|09-28 추석|09-29 추석|09-30 추석|10-02 임시공휴일|10-03 개천절|10-09 한글날|12-25 성탄절',
    2024: '01-01 신정|02-09 설날|02-10 설날|02-11 설날|02-12 대체공휴일|03-01 삼일절|04-10 국회의원선거|05-05 어린이날|05-06 대체공휴일|05-15 부처님오신날|06-06 현충일|08-15 광복절|09-16 추석|09-17 추석|09-18 추석|10-01 국군의날|10-03 개천절|10-09 한글날|12-25 성탄절',
    2025: '01-01 신정|01-27 임시공휴일|01-28 설날|01-29 설날|01-30 설날|03-01 삼일절|03-03 대체공휴일|05-05 어린이날·부처님오신날|05-06 대체공휴일|06-03 대통령선거|06-06 현충일|08-15 광복절|10-03 개천절|10-05 추석|10-06 추석|10-07 추석|10-08 대체공휴일|10-09 한글날|12-25 성탄절',
    2026: '01-01 신정|02-16 설날|02-17 설날|02-18 설날|03-01 삼일절|03-02 대체공휴일|05-01 노동절|05-05 어린이날|05-24 부처님오신날|05-25 대체공휴일|06-03 지방선거|06-06 현충일|07-17 제헌절|08-15 광복절|08-17 대체공휴일|09-24 추석|09-25 추석|09-26 추석|10-03 개천절|10-05 대체공휴일|10-09 한글날|12-25 성탄절',
    2027: '01-01 신정|02-06 설날|02-07 설날|02-08 설날|02-09 대체공휴일|03-01 삼일절|05-01 노동절|05-03 대체공휴일|05-05 어린이날|05-13 부처님오신날|06-06 현충일|07-17 제헌절|07-19 대체공휴일|08-15 광복절|08-16 대체공휴일|09-14 추석|09-15 추석|09-16 추석|10-03 개천절|10-04 대체공휴일|10-09 한글날|10-11 대체공휴일|12-25 성탄절|12-27 대체공휴일',
  }).flatMap(([y, t]) => t.split('|').map((x) => [`${y}-${x.slice(0, 5)}`, x.slice(6)])));
  const holiday = (ds) => KR_HOL[ds] || '';
  const KIND = { hyrox: 'Hyrox', cycle: 'Cycle', commute: 'Run', run: 'Run', weights: 'Weight', core: 'Core', rest: 'Rest', free: 'Free' };
  const doneChip = '<span class="chip g">완료</span>';
  const PEN_BTN = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const ICON_PEN = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const doneMark = '<span class="tick" role="img" aria-label="완료">✓</span>';

  // ---------- sums ----------
  const runSum = (log, a, b) => { const r = log.filter((e) => e.date >= a && e.date <= b && isRun(e)); return { n: r.length, km: r.reduce((s, e) => s + (Number(e.km) || 0), 0) }; };
  const weekRun = (mon, plan, log) => ({ km: runSum(log, iso(mon), iso(addDays(mon, 6))).km, meta: plan.weeks.find((w) => w.start === iso(mon)) });
  const hyroxCount = (log, a, b) => log.filter((e) => e.date >= a && e.date <= b && HYROX.includes(e.session)).length;
  const live = (arr) => arr.filter((e) => !e.deleted);   // a deleted entry stays in the file, flagged: that is the trash can
  // An entry written ahead (a class's WOD posted the day before) carries planned: true. It counts as done once an
  // outcome is in it (result, RPE, notes, or heart rate from the watch), or once it is checked off on Home.
  const ahead = (e) => !!e.planned && !['result', 'rpe', 'avg_hr', 'notes'].some((k) => e[k] != null && e[k] !== '');
  const done = (arr) => live(arr).filter((e) => !ahead(e));
  const avgOf = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  // A run always reads the same way: distance, pace, then a few words on how it went (full adds the kind and the time).
  const briefOf = (e) => e.brief || String(e.notes || '').split('\n')[0].slice(0, 28);
  // A test day ("5km 기록 측정 21:29" in the workout): the test is the headline; the jog before and after is told apart.
  const ttOf = (e) => { if (e.session !== 'Time trial') return null; const m = /(\d+(?:\.\d+)?)km 기록 측정 (\d+):(\d{2})/.exec(e.workout || ''); if (!m) return null;
    const jog = [...String(e.workout).matchAll(/조깅 (\d+(?:\.\d+)?)km/g)].reduce((t, x) => t + +x[1], 0);
    return { km: +m[1], time: `${m[2]}:${m[3]}`, pace: durClock((+m[2] + +m[3] / 60) / +m[1]), jog: Math.round(jog * 10) / 10 }; };
  const ttName = (t) => `${t.km}km TT ${t.time}`;
  const runText = (e, full) => { const t = ttOf(e); if (t) return [ttName(t), `${t.pace}/km`, t.jog && `조깅 ${t.jog}km`].filter(Boolean).join(' · ');
    return [full && e.session, e.km ? `${Number(e.km).toFixed(1)}km` : '', e.pace ? `${e.pace}/km` : '', full && e.minutes != null ? durText(e.minutes) : '', briefOf(e)].filter(Boolean).join(' · ') || e.session; };
  // "Jogging 8.3km 5:45": the kind of run, distance and pace (worked out from the time when none was written)
  const runPace = (e) => e.pace || (e.km > 0 && e.minutes > 0 ? durClock(e.minutes / e.km) : '');
  const runLabel = (e) => { const t = ttOf(e); return t ? ttName(t) : [e.session, e.km ? `${+Number(e.km).toFixed(1)}km` : '', runPace(e)].filter(Boolean).join(' '); };
  const runLabels = (e) => { const t = ttOf(e); return t ? [ttName(t), t.jog ? `Jogging ${t.jog}km` : ''].filter(Boolean) : [runLabel(e)]; };
  const hyLabel = (e) => (e.session === 'Race' ? 'Hyrox Mini Race' : e.session === 'Functional Training' ? 'Hyrox Functional' : /^hyrox/i.test(e.session) ? e.session : `Hyrox ${e.session}`);
  // A Hyrox class day at HY5 (from 11/23) with no run that day: the trip there and back was by bike, 8.3 km.
  // A plan day with "bike": false (rain: bus; a day off) never gets the bike ride, planned or counted.
  const CYCLE_KM = 8.3, CYCLE_FROM = '2026-11-23', CYCLE_TO = '2026-12-22';     // last HY5 day; after it: Seoul, then HyRun by bus
  const NOBIKE = new Set();
  const noBike = (pl) => { Object.entries((pl && pl.days) || {}).forEach(([d, x]) => { if (x.bike === false) NOBIKE.add(d); }); return pl; };
  const cycled = (d, es) => d >= CYCLE_FROM && d <= CYCLE_TO && !NOBIKE.has(d) && es.some((e) => kindOf(e) === 'hyrox' && e.session !== 'Race' && !ahead(e) && !e.deleted) && !es.some((e) => isRun(e) && !e.deleted);
  // One record per date: the daily row plus what was trained that day, by kind, as short text.
  function dayIndex(daily, log) {
    const ix = {}; const at = (d) => (ix[d] = ix[d] || { date: d, rec: null, log: [] });
    daily.forEach((r) => { at(r.date).rec = r; });
    log.forEach((e) => { at(e.date).log.push(e); });
    Object.values(ix).forEach((x) => { const of = (k) => x.log.filter((e) => kindOf(e) === k);
      x.hyrox = of('hyrox').map((e) => (e.session === 'Hyrox Training' || e.session === 'Race' ? e.workout || e.session : e.session)).join(', ');
      x.hyroxL = of('hyrox').map((e) => (e.session === 'Hyrox Training' ? e.workout || e.session : hyLabel(e))).join(', ');
      x.runL = of('run').flatMap(runLabels).join(' + ');
      x.run = of('run').map((e) => runText(e)).join(' + '); x.runFull = of('run').map((e) => runText(e, true)).join(' + ');
      x.weights = of('weights').map((e) => e.format || 'Weight').join(', ');
      x.etc = x.log.filter((e) => e.session === 'Cardio').map((e) => e.workout || 'Cardio').join(', ');
      x.cycle = cycled(x.date, x.log) ? `Cycle ${CYCLE_KM}km` : '';
      x.any = !!(x.hyrox || x.run || x.weights || x.etc); });
    return ix;
  }

  // ---------- charts ----------
  // each " · " chunk stays on one line, so a line breaks between chunks and never inside one
  const coach = (title, lines) => `<b>${title}</b><ul>${lines.filter(Boolean).map((l) => `<li>${l.split(' · ').map((x) => `<span class="nb">${x}</span>`).join(' · ')}</li>`).join('')}</ul>`;
  // The plan's running for a month: weekly base km of its weeks (by the Thursday rule), recovery weeks set apart
  const kmMonth = (plan, ym) => { const ws = plan.weeks.filter((w) => iso(addDays(parse(w.start), 3)).slice(0, 7) === ym); const main = ws.filter((w) => !w.recovery).map((w) => w.run_km);
    return ws.length ? { lo: Math.round(Math.min(...main)), hi: Math.round(Math.max(...main)), total: Math.round(ws.reduce((a, w) => a + w.run_km, 0) / 10) * 10 } : null; };
  // Weekly running mileage (shown in the Training Log under the calendar): the last 12 weeks (Mon–Sun), every bar labelled,
  // the plan's base distance as a black tick, this week drawn lighter while it is still going.
  function runWeeks(nowEl, chartEl, plan, log, noteEl) {
    const mon = monday(NOW); const bars = [];
    for (let i = 11; i >= 0; i--) { const m = addDays(mon, -7 * i); const st = weekRun(m, plan, log);
      bars.push({ label: md(m), tipx: `${weekLabel(m)} (${md(m)}–${md(addDays(m, 6))})`, y: st.km, plan: st.meta ? st.meta.run_km : 0, cur: i === 0 }); }
    const done4 = bars.slice(-5, -1); const avg4 = done4.reduce((a, b) => a + b.y, 0) / done4.length; const cur = bars[bars.length - 1];
    nowEl.innerHTML = `${cur.y.toFixed(1)}<small>km · 이번 주${cur.plan ? ` / 기본 계획 ${cur.plan}km` : ''}</small><span class="hd-d num"><b>${avg4.toFixed(1)}km</b><em>지난 4주 평균</em></span>`;
    barChart(chartEl, bars, { label: '주간 러닝 거리', labels: true, wide: true, h: 220, color: PAGE === 'log' ? '#3567cf' : KINDS[1].color, vfmt: (v) => v.toFixed(1),
      tip: (b) => `${b.tipx} · <b>${b.y.toFixed(1)}</b>km${b.plan ? ` (기본 계획 ${b.plan}km)` : ''}${b.cur ? ' · 진행 중' : ''}` });
    if (!noteEl) return;
    const nxt = plan.weeks.find((w) => w.start === iso(addDays(mon, 7))); const left = cur.plan ? Math.max(0, cur.plan - cur.y) : 0;
    // coach notes: what this week is for, what changes next week, the one rule for easy runs, and where the running is headed
    const wk = plan.weeks.find((w) => w.start === iso(mon)); const up = nxt && cur.plan ? nxt.run_km - cur.plan : 0;
    const tenK = (plan.goals || []).find((g) => g.label === '10km'); const retest = plan.weeks.filter((w) => w.recovery).pop();
    noteEl.innerHTML = coach(`이번 주 ${cur.y.toFixed(1)} / ${cur.plan || '–'}km${cur.plan ? (left > 0.05 ? ` · ${left.toFixed(1)}km 남음` : ' · 계획 달성') : ''}${nxt ? ` · 다음 주 ${nxt.run_km}km` : ''}`, [
      wk && wk.concept ? `이번 주 · ${wk.concept}` : '',
      nxt && nxt.recovery ? `다음 주는 회복 주 ${nxt.run_km}km · 거리와 강도 모두 낮추기`
        : up > 5 ? `다음 주 +${up.toFixed(1)}km · 발바닥·종아리가 아프면 왕복 러닝 1회 빼기`
        : '왕복 러닝·주말 조깅은 심박 150 이하 · 빠르게 달리는 건 수요일 하루만',
      retest && tenK && TODAY <= iso(addDays(parse(retest.start), 6)) ? `1월까지 주 35–40km · ${md(addDays(parse(retest.start), 2))} 5km 재측정이 19:30 안쪽이면 10K ${tenK.value} 도전` : '']);
  }
  // Small monthly charts print their values on the marks (o.labels), like the old spreadsheet; every chart also has a hover tooltip.
  const vl = (x, y, t, anchor = 'middle') => `<text class="vl" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}">${t}</text>`;
  // Line with a dot on every point. o.labels prints values on the dots (thinned out when there are many), o.area tints the area under the line.
  function lineChart(box, pts, o) {
    const W = o.w || 520, H = o.h || 170, L = 36, R = 14, T = o.labels ? 24 : 12, B = 22; const xf = o.xfmt || md; const color = o.color || '#2b59c3';
    if (pts.length < 2) { box.innerHTML = '<p class="note">기록이 더 쌓이면 그래프가 보여요.</p>'; return; }
    const xs = pts.map((p) => p.x.getTime()), ys = pts.map((p) => p.y); const n = pts.length;
    let lo = Math.min(...ys, o.target ?? Infinity), hi = Math.max(...ys, o.target ?? -Infinity);
    const padY = (hi - lo || 1) * 0.15; lo -= padY * (o.area ? 2 : 1); hi += padY;
    const D = o.domain; const slot = D ? (W - L - R) / D.n : 0;     // with a domain, week i sits at the centre of slot i, exactly where barChart puts bar i
    const X = D ? (t) => L + (Math.round((t - D.start.getTime()) / (7 * 864e5)) + 0.5) * slot : (t) => L + ((t - xs[0]) / (xs[n - 1] - xs[0] || 1)) * (W - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
    const grid = [0, 0.5, 1].map((f) => { const v = Math.min(...ys) + f * (Math.max(...ys) - Math.min(...ys) || 1); return `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(0,0,0,.06)"/><text class="ax" x="${L - 6}" y="${Y(v) + 3.5}" text-anchor="end">${o.fmt(v)}</text>`; }).join('');
    const every = o.labels ? (o.every || Math.ceil(n / Math.floor((W - 50) / 40))) : 0; const on = (i) => every && (n - 1 - i) % every === 0;
    const xe = o.labels ? Math.max(every, Math.ceil(n / Math.floor((W - 50) / 80))) : 0;
    const idx = o.labels ? pts.map((_, i) => i).filter((i) => (n - 1 - i) % xe === 0) : n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : [0, n - 1];
    const anchor = (i) => (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle');
    const xl = D ? Array.from({ length: D.n }, (_, i) => i).filter((i) => (D.n - 1 - i) % Math.ceil(D.n / 6) === 0).map((i) => `<text class="ax" x="${L + (i + 0.5) * slot}" y="${H - 4}" text-anchor="middle">${xf(addDays(D.start, 7 * i))}</text>`).join('')
      : idx.map((i) => `<text class="ax" x="${X(xs[i])}" y="${H - 4}" text-anchor="${anchor(i)}">${xf(pts[i].x)}</text>`).join('');
    const tgt = o.target == null ? '' : `<line x1="${L}" x2="${W - R}" y1="${Y(o.target)}" y2="${Y(o.target)}" stroke="#a1a1a6" stroke-dasharray="3 4"/><text class="ax" x="${W - R}" y="${Y(o.target) + (Y(pts[n - 1].y) < Y(o.target) && Y(o.target) - Y(pts[n - 1].y) < 30 ? 13 : -6)}" text-anchor="end">목표 ${o.fmt(o.target)}</text>`;
    const gid = `g${Math.random().toString(36).slice(2, 8)}`;
    const area = o.area ? `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".24"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${path} L${X(xs[n - 1]).toFixed(1)} ${H - B} L${X(xs[0]).toFixed(1)} ${H - B} Z" fill="url(#${gid})"/>` : '';
    const dots = o.labels ? pts.map((p, i) => `<circle cx="${X(xs[i]).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${i === n - 1 ? 5 : 3.5}" fill="${i === n - 1 ? color : '#fff'}" stroke="${i === n - 1 ? '#fff' : color}" stroke-width="2"/>${on(i) ? vl(X(xs[i]), Y(p.y) - 10, o.fmt(p.y), anchor(i)) : ''}`).join('')
      : `<circle cx="${X(xs[n - 1])}" cy="${Y(pts[n - 1].y)}" r="4.5" fill="${color}" stroke="#fff" stroke-width="2"/>`;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${grid}${tgt}${xl}${area}
      <path d="${path}" fill="none" stroke="${color}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>${dots}
      <g class="hv" style="display:none"><line y1="${T}" y2="${H - B}" stroke="rgba(0,0,0,.18)"/><circle r="5.5" fill="${color}" stroke="#fff" stroke-width="2"/></g>
      <rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent"/></svg><div class="tip"></div>`;
    const svg = $('svg', box), hv = $('.hv', box), tip = $('.tip', box);
    const move = (ev) => {
      const r = svg.getBoundingClientRect(); const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) / r.width * W;
      let bi = 0, bd = 1e9; xs.forEach((t, i) => { const dd = Math.abs(X(t) - px); if (dd < bd) { bd = dd; bi = i; } });
      const cx = X(xs[bi]), cy = Y(pts[bi].y);
      hv.style.display = ''; $('line', hv).setAttribute('x1', cx); $('line', hv).setAttribute('x2', cx); $('circle', hv).setAttribute('cx', cx); $('circle', hv).setAttribute('cy', cy);
      tip.innerHTML = `${pts[bi].tip || xf(pts[bi].x)} · <b>${o.fmt(pts[bi].y)}</b>${o.unit || ''}${pts[bi].n ? ` · ${pts[bi].n}일 기록` : ''}`; tip.style.left = `${Math.min(84, Math.max(16, cx / W * 100))}%`; tip.style.top = `${cy / H * r.height}px`; tip.style.opacity = 1;
    };
    const out = () => { hv.style.display = 'none'; tip.style.opacity = 0; };
    svg.addEventListener('mousemove', move); svg.addEventListener('touchstart', move, { passive: true }); svg.addEventListener('touchmove', move, { passive: true }); svg.addEventListener('mouseleave', out);
  }
  // o.zoom = step: start the axis just under the smallest value, so small differences show (values are printed on the bars).
  function barChart(box, bars, o) {
    const W = o.wide && box.clientWidth > 700 ? 1040 : 520, H = o.h || 170, L = 36, R = 14, T = o.labels ? 20 : 12, B = 22;
    const vals = bars.filter((b) => b.y > 0).map((b) => b.y); let base = 0, ticks;
    if (o.zoom && vals.length) { const st = o.zoom, mn = Math.min(...vals); base = Math.floor(mn / st) * st; if (mn - base < st * 0.2) base -= st; base = Math.max(0, base);
      const top = Math.ceil(Math.max(...vals) / st) * st; ticks = []; for (let v = base; v <= top; v += st) ticks.push(v);
    } else { const mx = Math.max(...bars.map((b) => Math.max(b.y, b.plan || 0)), 10); const p10 = 10 ** Math.floor(Math.log10(mx / 2)); const fr = mx / 2 / p10;
      const step = (fr <= 1 ? 1 : fr <= 1.5 ? 1.5 : fr <= 2 ? 2 : fr <= 2.5 ? 2.5 : fr <= 5 ? 5 : 10) * p10; ticks = [0, step, step * 2]; }
    const hi = ticks[ticks.length - 1] + (ticks[ticks.length - 1] - base) * 0.04;
    const bw = (W - L - R) / bars.length; const Y = (v) => T + (1 - (v - base) / (hi - base)) * (H - T - B);
    const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(0,0,0,.06)"/><text class="ax" x="${L - 6}" y="${Y(v) + 3.5}" text-anchor="end">${o.fmt ? o.fmt(v) : v}</text>`).join('');
    const marks = bars.map((b, i) => { const pad = Math.min(8, bw * 0.16), x = L + i * bw + pad, w = Math.max(bw - 2 * pad, 2), y = Y(b.y), hgt = H - B - y, rr = Math.min(4, hgt, w / 2);
      const bar = b.y > 0 ? `<path d="M${x} ${H - B}V${y + rr}q0-${rr} ${rr}-${rr}h${w - 2 * rr}q${rr} 0 ${rr} ${rr}V${H - B}z" fill="${b.color || o.color || 'var(--accent)'}"${b.cur ? ' fill-opacity="0.45"' : ''}/>${o.labels ? vl(x + w / 2, y - 4, o.vfmt ? o.vfmt(b.y) : b.y) : ''}` : '';
      const plan = b.plan ? `<line x1="${x - 2}" x2="${x + w + 2}" y1="${Y(b.plan)}" y2="${Y(b.plan)}" stroke="#111827" stroke-width="2"/>` : '';
      return `${bar}${plan}<rect data-i="${i}" x="${L + i * bw}" y="0" width="${bw}" height="${H - B}" fill="transparent"/>`; }).join('');
    const every = o.xevery || (o.labels ? 1 : Math.ceil(bars.length / 6));
    const xl = bars.map((b, i) => ((bars.length - 1 - i) % every === 0 ? `<text class="ax" x="${L + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${b.label}</text>` : '')).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${grid}${marks}${xl}</svg><div class="tip"></div>`;
    const tip = $('.tip', box);
    box.querySelectorAll('rect[data-i]').forEach((r) => {
      const b = bars[+r.dataset.i];
      const show = () => { tip.innerHTML = o.tip ? o.tip(b) : `${b.label} 주 · <b>${b.y.toFixed(1)}</b>km${b.plan ? ` (계획 ${b.plan}km)` : ''}`; tip.style.left = `${Math.min(85, Math.max(15, (L + (+r.dataset.i + 0.5) * bw) / W * 100))}%`; tip.style.top = `${Y(Math.max(b.y, b.plan || 0, base)) / H * box.offsetHeight}px`; tip.style.opacity = 1; };
      r.addEventListener('mouseenter', show); r.addEventListener('touchstart', show, { passive: true }); r.addEventListener('mouseleave', () => { tip.style.opacity = 0; });
    });
  }
  // Days trained per month, the way the old tracker drew it: one column per month as tall as the days trained (out of the
  // month's 31-day scale), split by kind in proportion to how many days each kind had, each part labelled with its count.
  // A day with two kinds counts in both, so the parts can add up to more than the total on top.
  function daysChart(box, cats, o) {
    const W = 520, H = o.h || 210, L = 26, R = 8, T = 22, B = 22; const top = 31;
    const gw = (W - L - R) / cats.length, bw = Math.min(40, gw * 0.56); const Y = (v) => T + (1 - v / top) * (H - T - B);
    // no number axis: the bar's height is the days trained, the numbers inside are each kind's days, which need not add up to it
    const grid = `<line x1="${L}" x2="${W - R}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="rgba(0,0,0,0.14)"/>`;
    let pick = o.pick ?? cats.length - 1;
    const marks = cats.map((c, i) => { const x = L + i * gw + (gw - bw) / 2; const sum = c.v.reduce((a, b) => a + b, 0); let y = H - B; let out = '';
      const parts = c.v.map((v, k) => ({ v, k })).filter((q) => q.v);
      parts.forEach((q, j) => { const h = sum ? (q.v / sum) * (H - B - Y(c.total)) : 0; const y0 = y - h; const last = j === parts.length - 1; const r = last ? Math.min(4, h, bw / 2) : 0; const gap = j ? 1 : 0;
        out += `<path d="M${x.toFixed(1)} ${(y - gap).toFixed(1)}V${(y0 + r).toFixed(1)}${r ? `q0-${r} ${r}-${r}h${(bw - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}` : `h${bw.toFixed(1)}`}V${(y - gap).toFixed(1)}z" fill="${KINDS[q.k].color}"/>`;
        if (h >= 13) out += `<text class="vl in${q.k === 2 ? ' dk' : ''}" x="${(x + bw / 2).toFixed(1)}" y="${(y0 + h / 2 + 3.5).toFixed(1)}" text-anchor="middle">${q.v}</text>`;
        y = y0; });
      out += c.total ? `<text class="vl tot" x="${(x + bw / 2).toFixed(1)}" y="${(Y(c.total) - 5).toFixed(1)}" text-anchor="middle">${c.total}</text>` : '';
      return `${out}<rect data-i="${i}" x="${(L + i * gw).toFixed(1)}" y="0" width="${gw.toFixed(1)}" height="${H}" fill="transparent"/>`; }).join('');
    const xl = cats.map((c, i) => `<text class="ax" data-x="${i}" x="${(L + i * gw + gw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${c.label}</text>`).join('');
    box.innerHTML = `      <svg class="days-ch" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${grid}${marks}${xl}</svg><div class="tip"></div>`;
    const tip = $('.tip', box), svg = $('svg', box);
    box.querySelectorAll('rect[data-i]').forEach((r) => { const i = +r.dataset.i, c = cats[i];
      const show = () => { tip.innerHTML = `${c.tip || c.label} · <b>${c.total}</b>일 운동 · ${KINDS.map((q, k) => `${q.name} ${c.v[k]}`).join(' · ')}`; tip.style.left = `${Math.min(72, Math.max(28, (L + (i + 0.5) * gw) / W * 100))}%`;
        tip.style.top = `${svg.offsetTop + Y(c.total) / H * svg.getBoundingClientRect().height - 12}px`; tip.style.opacity = 1; };
      r.addEventListener('mouseenter', show); r.addEventListener('touchstart', show, { passive: true }); r.addEventListener('mouseleave', () => { tip.style.opacity = 0; });
    });
    if (o.onPick && cats[pick]) o.onPick(cats[pick]);
  }
  // One bar per kind (Hyrox, Running, Weight) in each group. cats: [{ label, tip, v: [hyrox, run, weights] }]
  function kindChart(box, cats, o) {
    const W = 520, H = o.h || 170, L = 28, R = 12, T = 20, B = 22; const K = KINDS.length;
    const top = Math.max(2, Math.ceil(Math.max(...cats.map((c) => Math.max(...c.v))) / 2) * 2);
    const gw = (W - L - R) / cats.length, bw = Math.min(16, (gw - 8 - (K - 1) * 2) / K); const Y = (v) => T + (1 - v / top) * (H - T - B);
    const grid = [0, top / 2, top].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(0,0,0,.06)"/><text class="ax" x="${L - 6}" y="${Y(v) + 3.5}" text-anchor="end">${v}</text>`).join('');
    const bar = (x, v, color) => { if (!v) return ''; const y = Y(v), h = H - B - y, r = Math.min(3, h, bw / 2);
      return `<path d="M${x} ${H - B}V${y + r}q0-${r} ${r}-${r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${H - B}z" fill="${color}"/>${vl(x + bw / 2, y - 3, v)}`; };
    const marks = cats.map((c, i) => { const x0 = L + i * gw + (gw - K * bw - (K - 1) * 2) / 2;
      return `${c.v.map((v, k) => bar(x0 + k * (bw + 2), v, KINDS[k].color)).join('')}<rect data-i="${i}" x="${L + i * gw}" y="0" width="${gw}" height="${H - B}" fill="transparent"/>`; }).join('');
    const every = Math.ceil(cats.length / 7);
    const xl = cats.map((c, i) => ((cats.length - 1 - i) % every === 0 ? `<text class="ax" x="${L + i * gw + gw / 2}" y="${H - 4}" text-anchor="middle">${c.label}</text>` : '')).join('');
    box.innerHTML = `<div class="legend">${KINDS.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${grid}${marks}${xl}</svg><div class="tip"></div>`;
    const tip = $('.tip', box), svg = $('svg', box);
    box.querySelectorAll('rect[data-i]').forEach((r) => { const i = +r.dataset.i, c = cats[i];
      const show = () => { tip.innerHTML = `${c.tip || c.label} · ${KINDS.map((s, k) => `${s.name} <b>${c.v[k]}</b>`).join(' · ')}${o.unit}`; tip.style.left = `${Math.min(72, Math.max(28, (L + (i + 0.5) * gw) / W * 100))}%`;
        tip.style.top = `${svg.offsetTop + Y(Math.max(...c.v)) / H * svg.getBoundingClientRect().height - 8}px`; tip.style.opacity = 1; };
      r.addEventListener('mouseenter', show); r.addEventListener('touchstart', show, { passive: true }); r.addEventListener('mouseleave', () => { tip.style.opacity = 0; }); });
  }
  function rolling(daily, key, days, conv = (v) => v) {
    const from = iso(addDays(NOW, -days)); const rows = daily.filter((r) => r[key] != null && conv(r[key]) != null);
    const out = [];
    rows.forEach((r, i) => { if (r.date < from) return; const win = rows.slice(Math.max(0, i - 6), i + 1).filter((w) => (parse(r.date) - parse(w.date)) / 864e5 < 7);
      out.push({ x: parse(r.date), y: win.reduce((s, w) => s + conv(w[key]), 0) / win.length }); });
    return out;
  }

  // ---------- pages ----------
  function dday(plan) { return Math.ceil((parse(plan.race.date) - parse(TODAY)) / 864e5); }

  const ddayText = (n) => (n > 0 ? `D-${n}` : n === 0 ? 'D-Day' : `D+${-n}`);
  const MONTH0 = `${TODAY.slice(0, 8)}01`;

  async function hub() {
    const [plan, log, daily] = await Promise.all([load('plan').then(noBike), load('log').then(done), load('daily')]);
    $('#hubDday').textContent = ddayText(dday(plan));
    $('#hubHyrox').textContent = `${hyroxCount(log, MONTH0, TODAY)}회`;
    $('#hubRun').textContent = `${runSum(log, MONTH0, TODAY).km.toFixed(1)}km`;
  }

  // durations: stored as minutes, typed as 37:54, shown as "37분 54초"; sleep shown as "6시간 47분"
  const hmHtml = (m) => { const t = Math.round(m); return `${Math.floor(t / 60)}<small>시간</small> ${t % 60}<small>분</small>`; };
  const goalList = (t, cls = 'goals') => `<ul class="${cls}">${String(t || '').split(' · ').filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const durText = (min) => { const s = Math.round(min * 60); if (!(s % 60)) return `${s / 60} min`; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`; };
  const durClock = (min) => { const s = Math.round(min * 60); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const parseDur = (v) => { const t = String(v || '').trim(); if (!t) return null; if (!t.includes(':')) return numOrNull(t);
    const p = t.split(':').map(Number); if (p.length > 3 || p.some(Number.isNaN)) return null; return Math.round((p.length === 3 ? p[0] * 60 + p[1] + p[2] / 60 : p[0] + p[1] / 60) * 100) / 100; };
  // which log session a plan item most likely becomes, so "기록" can open the form already filled in
  const HX = { 1: 'Functional Training', 2: 'Hyrox Double', 4: 'Interval', 5: 'Hyrox Single' };
  function sessionFor(it, d) {
    if (it.k === 'hyrox') return d >= '2026-12-27' ? 'Hyrox Training' : HX[parse(d).getDay()] || 'Functional Training';     // HyRun from 12/28
    if (it.k === 'commute') return 'Jogging';
    if (it.k === 'weights') return 'Weight Training~Upper Body';
    if (it.k === 'run') return /기록 측정/.test(it.t) ? 'Time trial' : /지속주|연속/.test(it.t) ? 'Tempo run' : /×|세트/.test(it.t) ? 'Interval run' : /조깅/.test(it.t) ? 'Jogging' : 'Interval run';
    return '';
  }

  // Today's check: a small round button to mark a session done, and the same mark filled in once it is.
  const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ckBtn = (key) => `<button class="ck" type="button" data-done="${key}" title="완료로 표시" aria-label="완료로 표시">${CHECK}</button>`;
  const ckOn = `<span class="ck on" role="img" aria-label="완료">${CHECK}</span>`;
  function todayCard(plan, log, daily) {
    const day = plan.days[TODAY]; const rec = daily.find((r) => r.date === TODAY) || {};
    // One tap marks a session done; distance, time and notes can be added later from "자세히".
    const row = (it, i, d = TODAY) => { const m = /^(\d{1,2}:\d{2})\s*·?\s*(.*)$/.exec(it.d || ''); const de = doneEntry(it, d, log); let act = ''; const key = `${d}|${i}`;
      if (de) act = `${it.k === 'core' && de.result ? `<span class="small num muted">${esc(de.result)}</span>` : ''}${ckOn}`;
      else if (canWrite() && it.k === 'core') act = `<input class="in sm" data-reps inputmode="text" placeholder="12, 10, 8" aria-label="세트별 개수">${ckBtn(key)}`;
      else if (canWrite() && sessionFor(it, d)) act = ckBtn(key);
      return `<div class="todo${it.key ? ' key' : ''}"><span class="kind">${m ? `<b class="num">${m[1]}</b>` : ''}${KIND[it.k] || ''}</span><div class="b"><div class="t">${esc(it.t)}</div><div class="d">${esc(m ? m[2] : it.d || '')}</div></div><div class="act">${act}</div></div>`; };
    // Today's sessions: kind and time, the session, its detail; a check beside the name when done.
    const titem = (k, t, d, act, key, sub) => `<div class="td-i tr${key ? ' key' : ''}${sub ? ' sub' : ''}"><span class="l">${k}</span><span class="v"><span class="vt">${t}</span>${act ? `<span class="act">${act}</span>` : ''}</span>${d ? `<span class="s">${d}</span>` : ''}</div>`;
    const cellOf = (it, i) => { const m = /^(\d{1,2}:\d{2})\s*·?\s*(.*)$/.exec(it.d || ''); const de = doneEntry(it, TODAY, log); const key = `${TODAY}|${i}`;
      const act = de ? ckOn : canWrite() && sessionFor(it, TODAY) && it.k !== 'core' ? ckBtn(key) : '';
      const idle = it.k === 'rest' || it.k === 'free';
      return titem(`${m ? `<span class="num">${m[1]}</span> · ` : ''}${KIND[it.k] || ''}`, nbs(it.t), nbs(m ? m[2] : it.d || ''), act, it.key, idle && day.items.some((x) => !['core', 'rest', 'free'].includes(x.k))); };
    const used = new Set(day ? day.items.map((it) => doneEntry(it, TODAY, log)).filter(Boolean).map((e) => e.id) : []);
    const extra = log.filter((e) => e.date === TODAY && kindOf(e) !== 'other' && !used.has(e.id));
    const extraCell = (e) => { const run = kindOf(e) === 'run';
      const facts = [run ? '' : e.format, e.minutes ? durText(e.minutes) : '', e.pace && `${e.pace}/km`, e.avg_hr && `Avg HR ${e.avg_hr}`].filter(Boolean).map((x) => `<span class="nb">${esc(x)}</span>`).join(' · ');
      return titem(KIND[kindOf(e)] || '', esc(run && e.km ? `러닝 ${e.km}km` : e.session), facts, ckOn); };
    const cells = (day ? day.items.map((it, i) => (it.k === 'core' || (extra.length && (it.k === 'free' || it.k === 'rest')) ? '' : cellOf(it, i))) : []).concat(extra.map(extraCell)).filter(Boolean);
    const items = cells.length ? `<div class="td-sess">${cells.join('')}</div>` : '<p class="note">오늘은 정해진 계획이 없어요.</p>';
    // The last three days' planned sessions not checked yet, so a session logged the next day is still one tap (owner only).
    // Runs and classes the Garmin sync already filled count as done and don't show here.
    const back = canWrite() ? [1, 2, 3].map((n) => iso(addDays(parse(TODAY), -n))).map((d) => ({ d, rows: ((plan.days[d] || {}).items || [])
      .map((it, i) => (it.opt || it.k === 'free' || it.k === 'rest' || isDone(it, d, log) || !(it.k === 'core' || sessionFor(it, d)) ? '' : row(it, i, d))).join('') })).filter((x) => x.rows) : [];
    const past = back.length ? `<div class="past"><div class="past-h">아직 체크 안 한 지난 운동</div>${back.map((x) => { const dt = parse(x.d);
      return `<div class="past-d num">${md(dt)} <span class="muted">${WD[dt.getDay()]}</span></div>${x.rows}`; }).join('')}</div>` : '';
    const pen = (href, label) => `<a class="td-pen" href="${href}" title="${label}" aria-label="${label}">${PEN_BTN}</a>`;
    const stat = (l, v, sub) => `<div class="td-i"><span class="l">${l}</span><span class="v num">${v}</span>${sub ? `<span class="s num">${sub}</span>` : ''}</div>`;
    const goal = (l, got, g, unit) => (got == null ? stat(l, `${n0(g)}<small>${unit}</small>`, '목표')
      : `<div class="td-i got"><span class="l">${l}</span><span class="v num">${n0(got)}<small>${unit}</small></span><i class="td-bar${got > g * 1.08 ? ' over' : ''}" aria-hidden="true"><s style="width:${Math.min(100, got / g * 100).toFixed(1)}%"></s></i><span class="s num">목표 ${n0(g)}${unit}</span></div>`);
    const slept = mins(rec.sleep);
    const grp = (k, body, w) => `<div class="td-row"><div class="td-k">${k}${w || ''}</div><div class="td-v">${body}</div></div>`;
    return `<div class="td-head"><h3 class="date">${NOW.getMonth() + 1}월 ${NOW.getDate()}일 <em>${KO[NOW.getDay()]}요일</em></h3></div>
      <div class="td">
        ${grp('Training', items + (past ? `<div class="today td-past">${past}</div>` : ''), pen('log.html#new', '운동 기록'))}
        ${day ? grp('Nutrition', `<div class="td-stats n4">${goal('Calories', rec.kcal, day.kcal, 'kcal')}${goal('Carbs', rec.carb, day.carb, 'g')}${goal('Protein', rec.prot, day.prot, 'g')}${goal('Fat', rec.fat, day.fat, 'g')}</div>`, pen('records.html#new', '식단 · 체중 기록')) : ''}
        ${grp('Sleep', `<div class="td-stats n2">${stat('Last night', slept == null ? '–' : hmHtml(slept), rec.bed ? `${rec.bed} → ${rec.wake || ''}` : '기록 없음')}${stat('Bedtime', plan.targets.bed, `목표 · 기상 ${plan.targets.wake} · ${plan.targets.sleep} 수면`)}</div>`)}
      </div>`;
  }
  // This week, one card per day, one check per session. A day is tinted only when every planned session is logged;
  // no "1/2" or "미기록" badge (the user's call, 2026-11-30): the checks say it. Bonus items and core work don't count.
  function weekStrip(mon, plan, log) {
    return `<div class="week">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const dt = addDays(mon, i), d = iso(dt), day = plan.days[d];
      const idle = (it) => it.k === 'free' || it.k === 'rest';
      const items = day ? day.items.filter((it) => it.k !== 'core') : [];
      const need = items.filter((it) => !it.opt && !idle(it));
      const got = need.filter((it) => isDone(it, d, log)).length;
      const did = log.filter((e) => e.date === d && kindOf(e) !== 'other');
      const planned = new Set(items.map((it) => (it.k === 'commute' ? 'run' : it.k)));
      const lines = items.filter((it) => !(idle(it) && did.length)).map((it) => ({ ok: !idle(it) && isDone(it, d, log), k: idle(it) ? '' : it.k === 'commute' ? 'run' : it.k, t: `${esc(it.t)}${it.opt && !idle(it) ? ' (보너스)' : ''}`, quiet: it.opt || idle(it) }))
        .concat(did.filter((e) => !planned.has(kindOf(e))).map((e) => ({ ok: true, k: kindOf(e), t: `${esc(kindOf(e) === 'run' && e.km ? `러닝 ${e.km}km` : e.session)}` })));   // logged, though not in the plan
      const its = lines.map((l) => `<div class="it${l.quiet ? ' optional' : ''}${l.ok ? ' did' : !l.quiet && d < TODAY ? ' missed' : ''}"><i class="dot${l.k ? ` k-${l.k}` : ' none'}${l.ok ? ' on' : ''}" aria-hidden="true"></i><span>${l.t}</span></div>`).join('');
      const state = need.length ? (got === need.length ? 'done' : got ? 'part' : d < TODAY ? 'miss' : '') : did.length ? 'done' : 'off';
      return `<div class="day${d === TODAY ? ' today' : ''}${d < TODAY ? ' past' : ''}${state ? ` ${state}` : ''}"><div class="dn"><span class="w">${WD[dt.getDay()]}</span><b class="num">${dt.getDate()}</b></div><div class="its">${its}</div></div>`; }).join('')}</div>
      <p class="note wk-key"><span><i class="dot k-run on"></i>기록한 운동</span><span><i class="dot k-run"></i>남은 운동</span></p>`;
  }

  // The race countdown with this week's aim (top of Hyrox Plan).
  function ddayBanner(plan) {
    const cur = [...plan.roadmap].reverse().find((r) => r.from <= TODAY) || plan.roadmap[0];
    const wkNow = plan.weeks.find((w) => w.start === iso(monday(NOW)) && w.concept);
    return `<div class="dday"><div class="count"><div class="t">${esc(plan.race.name)} · ${esc(plan.race.division)}</div><div class="n num">${ddayText(dday(plan)).replace('-', '<i class="dash"></i>')}</div>
      <div class="r"><span class="lbl">${wkNow ? '이번 주 목표' : '이번 달 테마'}</span><span class="th">${esc(wkNow ? wkNow.concept : cur.theme).split(' · ').map((x) => `<span class="nb">${x}</span>`).join('<span class="sep"> · </span>')}</span><span class="dd-f"><span>${esc(plan.race.date_note)}</span>${wkNow ? `<a class="wk-go" href="#w-${wkNow.start}">이번 주 계획 →</a>` : ''}</span></div></div>
      </div>`;
  }
  // The year in seasons (top of Home): each season with its aim and its phases on one line, today marked. Kept sparse on
  // purpose: it is the first thing on the site. Weight phases are read from the record (weight rose to a July peak, then fell);
  // the Hyrox phases follow the roadmap, cut at month ends so they sit on the month ticks.
  const SEASONS = [
    { no: '01', name: 'Weight Training', aim: '기본기를 다지고, 근력과 근육을 키운 뒤 체지방을 덜어낸 11개월', from: '2026-01-01', to: '2026-11-21', phases: [
      { n: '재적응', m: '1–2월', to: '2026-02-28', t: 'PT로 웨이트 다시 다지기' },
      { n: '벌크업', m: '3–7월', to: '2026-07-31', t: '섭취와 체중을 늘리며 중량 올리기' },
      { n: '커팅', m: '8–11월', to: '2026-11-21', t: '중량은 지키고 체지방 줄이기' }] },
    { no: '02', name: 'Hyrox Pro Single', race: true, aim: '근력은 유지하며, 근지구력과 러닝을 끌어올려 Pro Single에 도전', from: '2026-11-22', to: null, phases: [
      { n: 'Hyrox 적응', m: '11–12월', to: '2026-12-31', t: 'Hyrox Training 적응 · 러닝 페이스 찾기' },
      { n: '러닝 강화', m: '1–2월', to: '2027-02-28', t: '러닝 거리와 스피드 · 프로 무게' },
      { n: '10K 대회', m: '3월', to: '2027-03-31', t: '10K 대회 · 목표 페이스 훈련' },
      { n: '레이스 준비', m: '4–5월', to: null, t: '레이스 리허설 · 조절 후 출전' }] },
  ];
  function seasonBanner(plan) {
    const days = (a, b) => (parse(b) - parse(a)) / 864e5 + 1;
    const dotD = (d) => d.replace(/-/g, '.');
    const blocks = SEASONS.map((se) => { const to = se.to || plan.race.date; const len = days(se.from, to);
      const pos = (d) => (((parse(d) - parse(se.from)) / 864e5) / len * 100).toFixed(2);
      let from = se.from;
      const ph = se.phases.map((x) => { const end = x.to || to; const w = days(from, end); const st = TODAY > end ? 'past' : TODAY >= from ? 'now' : 'next';
        const out = `<div class="ph ${st}" style="flex:${w}" title="${esc(x.t)}"><i></i><b>${x.n}</b><span class="num">${x.m}</span></div>`; from = iso(addDays(parse(end), 1)); return out; }).join('');
      // months as a scale under the bar: a tick where each month starts, its number in the middle of the month
      let mo = ''; const s0 = parse(se.from), s1 = addDays(parse(to), 1);
      for (let m = new Date(s0.getFullYear(), s0.getMonth(), 1); m < s1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
        const a = m < s0 ? s0 : m, nx = new Date(m.getFullYear(), m.getMonth() + 1, 1), z = nx > s1 ? s1 : nx;
        if (m >= s0 && m > s0) mo += `<i class="tk" style="left:${pos(iso(m))}%"></i>`;
        if ((z - a) / 864e5 >= 12) mo += `<span class="ml num" style="left:${(((a - s0) + (z - a) / 2) / 864e5 / len * 100).toFixed(2)}%">${m.getMonth() + 1}</span>`; }
      const now = TODAY >= se.from && TODAY <= to ? `<span class="ss-now" style="left:${((days(se.from, TODAY) - 0.5) / len * 100).toFixed(2)}%">오늘</span>` : '';
      const span = `${se.from.slice(0, 4)}.${se.from.slice(5, 7)} – ${to.slice(0, 4) === se.from.slice(0, 4) ? to.slice(5, 7) : to.slice(0, 7).replace('-', '.')}`;
      const fold = TODAY > to ? `<button type="button" class="ss-tg" aria-expanded="false"><span class="tg-n"><span class="ch">Chapter ${se.no}</span>${se.name}<span class="st">완료</span></span><span class="tg-s num"><b>${span}</b> · ${se.phases.map((x) => x.n).join(' · ')}</span><i class="tg-c" aria-hidden="true"></i></button>` : '';
      return `<div class="ss ${TODAY > to ? 'done' : TODAY >= se.from ? 'cur' : ''}" style="flex:${len}">${fold}
        <div class="ss-k"><span class="num">${se.no}</span>${se.name}</div><div class="ss-d num">${dotD(se.from)} – ${dotD(to)}<span class="ss-st">${TODAY > to ? '완료' : TODAY >= se.from ? '진행 중' : '예정'}${se.race && TODAY <= to ? `<b class="ss-dd">${ddayText(dday(plan))}</b>` : ''}</span></div><p class="ss-a">${se.aim}</p>
        <div class="ss-ph">${now}<div class="ss-mo">${mo}</div>${ph}</div></div>`; }).join('');
    return `<div class="seasons"><div class="ss-top"><span class="ss-eye">Chapters</span></div>
      <div class="ss-row">${blocks}</div></div>`;
  }

  async function training() {
    const [plan, daily] = await Promise.all([load('plan').then(noBike), load('daily')]); let log = await load('log').then(done);
    $('#goals').innerHTML = seasonBanner(plan);
    $('#goals').onclick = (ev) => { const b = ev.target.closest('.ss-tg'); if (b) b.setAttribute('aria-expanded', b.parentElement.classList.toggle('open')); };
    if ($('#goalList')) $('#goalList').innerHTML = `<ul class="sg">${plan.goals.map((g) => `<li><span class="l">${esc(g.label)}</span><b class="v num">${esc(g.value)}</b><span class="s">${nbs(g.sub)}</span></li>`).join('')}</ul>`;
    const mon = monday(NOW), m0 = iso(mon), mo = NOW.getMonth() + 1;
    const paint = () => {
      $('#today').innerHTML = todayCard(plan, log, daily);
      const s = weekRun(mon, plan, log); const wkRows = daily.filter((r) => r.date >= m0 && r.date <= TODAY);
      const wk = wkRows.map((r) => mins(r.sleep)).filter((v) => v != null), kc = wkRows.map((r) => r.kcal).filter((v) => v != null);
      const hyPlan = [0, 1, 2, 3, 4, 5, 6].reduce((a, i) => a + (((plan.days[iso(addDays(mon, i))] || {}).items || []).filter((it) => it.k === 'hyrox').length), 0);
      $('#weekSide').textContent = `${s.meta ? s.meta.label : ''} · ${md(mon)}–${md(addDays(mon, 6))}`;
      $('#week').innerHTML = `${weekStrip(mon, plan, log)}<div class="stats" style="margin:16px 0 0">
        <div class="stat"><div class="l">Hyrox Training · 이번 주</div><div class="v num">${hyroxCount(log, m0, TODAY)}<small>회</small></div><div class="s num">계획 ${hyPlan}회</div></div>
        <div class="stat"><div class="l">Running · 이번 주</div><div class="v num">${s.km.toFixed(1)}<small>km</small></div><div class="s num">${s.meta ? `기본 계획 ${s.meta.run_km}km` : '계획 없음'}</div></div>
        <div class="stat"><div class="l">Sleep · 이번 주 평균</div><div class="v num">${wk.length ? hmHtml(avgOf(wk)) : '–'}</div><div class="s num">목표 ${plan.targets.sleep} · ${wk.length ? `${wk.length}일 기록` : '아직 기록 없음'}</div></div>
        <div class="stat"><div class="l">Intake · 이번 주 평균</div><div class="v num">${kc.length ? `${Math.round(avgOf(kc)).toLocaleString('en-US')}<small>kcal</small>` : '–'}</div><div class="s num">${kc.length ? `${kc.length}일 기록` : '아직 기록 없음'}</div></div></div>`;
    };
    paint();
    $('#today').onclick = async (ev) => { const b = ev.target.closest('[data-done]'); if (!b) return;
      const [d, i] = b.dataset.done.split('|'); const it = plan.days[d].items[+i]; const [session, format] = (it.k === 'core' ? 'Core' : sessionFor(it, d)).split('~');
      const e = { id: `e${Date.now().toString(36)}`, date: d, session }; if (format) e.format = format;
      if (it.k === 'core') { e.workout = '행잉 레그레이즈'; const reps = $('[data-reps]', b.parentElement).value.trim(); if (reps) e.result = reps; }
      b.disabled = true;
      try { log = done(await save('log', (arr) => { const pre = arr.find((x) => x.date === d && !x.deleted && ahead(x) && kindOf(x) === kindOf(e));
          if (pre) { delete pre.planned; if (e.result && !pre.result) pre.result = e.result; } else arr.push(e);
          arr.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)); return arr; }, `log: ${e.date} ${e.session}`)); paint(); }
      catch (err) { alert(err.message); b.disabled = false; } };
    // ---- Training / Nutrition / Recovery charts ----
    // The four weekly charts share one x-axis: the same weeks, in the same positions, with the same labels.
    const C = { weight: '#2b59c3', sleep: '#6b4fc8', kcal: '#d9731a', run: '#4487eb' };
    const firstDay = daily.length ? daily[0].date : TODAY; const firstMon = monday(parse(firstDay));
    const allWeeks = Math.round((mon - firstMon) / (7 * 864e5)) + 1;
    const draw = (nw) => {
      const ix = dayIndex(daily, log); const n = nw || allWeeks; const start = addDays(mon, -7 * (n - 1)); const wk = [];
      for (let i = 0; i < n; i++) { const m = addDays(start, 7 * i); const a = { m, w: [], s: [], k: [], tip: `${weekLabel(m)} (${md(m)}–${md(addDays(m, 6))})` };
        for (let j = 0; j < 7; j++) { const r = (ix[iso(addDays(m, j))] || {}).rec; if (!r) continue; if (r.weight != null) a.w.push(r.weight); const sm = mins(r.sleep); if (sm != null) a.s.push(sm / 60); if (r.kcal != null) a.k.push(r.kcal); }
        wk.push(a); }
      const ser = (key) => wk.filter((a) => a[key].length).map((a) => ({ x: a.m, y: avgOf(a[key]), n: a[key].length, tip: a.tip }));
      // headline: the latest weekly average, and how far it moved over the period (green when it moved the way the plan wants)
      const head = (id, pts, fmtBig, fmtDelta, unit, want) => { const el = $(id); if (!pts.length) { el.innerHTML = '–'; return; }
        const d = pts[pts.length - 1].y - pts[0].y; const cls = !want || Math.abs(d) < 1e-9 ? '' : d * want > 0 ? ' g' : ' w';
        el.innerHTML = `${fmtBig(pts[pts.length - 1].y)}${pts.length > 1 ? `<span class="hd-d${cls} num"><b>${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmtDelta(Math.abs(d))}${unit}</b><em>지난 ${pts.length}주</em></span>` : ''}`; };
      const kcal = (v) => Math.round(v).toLocaleString('en-US'); const w = ser('w'), sl = ser('s'), kc = ser('k');
      const wkKo = (m) => { const thu = addDays(m, 3); return `${thu.getMonth() + 1}월 ${Math.floor((thu.getDate() - 1) / 7) + 1}주`; };
      const opt = { labels: true, area: true, h: 200, xfmt: wkKo, domain: { start, n } };
      head('#nowW', w, (v) => `${v.toFixed(1)}<small>kg</small>`, (v) => v.toFixed(1), 'kg', -1);
      head('#nowS', sl, (v) => hmHtml(v * 60), (v) => `${Math.round(v * 60)}`, '분', 1);
      head('#nowK', kc, (v) => `${kcal(v)}<small>kcal</small>`, kcal, 'kcal', 0);
      lineChart($('#chW'), w, { ...opt, label: '주 평균 체중', fmt: (v) => v.toFixed(1), unit: 'kg', color: C.weight });
      lineChart($('#chS'), sl, { ...opt, label: '주 평균 수면', fmt: (v) => hm(v * 60), target: mins(plan.targets.sleep) / 60, color: C.sleep });
      lineChart($('#chK'), kc, { ...opt, label: '주 평균 섭취 칼로리', fmt: kcal, unit: 'kcal', color: C.kcal });
      // Training: days per month, by kind
      const by = {}; const KEYS = ['hyrox', 'run', 'weights'];
      Object.values(ix).forEach((x) => { const k = x.date.slice(0, 7); const a = (by[k] = by[k] || { ym: k, v: [0, 0, 0], any: 0, days: 0 }); KEYS.forEach((key, i) => { if (x[key]) a.v[i]++; }); if (x.any) a.any++; a.days++; });
      const thisYm = TODAY.slice(0, 7); const months = Object.values(by).filter((a) => a.days >= 7 || a.ym === thisYm).sort((a, b) => (a.ym < b.ym ? -1 : 1));
      const mNow = by[thisYm] || { any: 0, v: [0, 0, 0] };
      // the headline is the month picked on the chart (this month to start): days trained, then each kind's days in its colour
      const showMonth = (c) => { $('#nowMD').innerHTML = `${c.total}<small>일 · ${c.label} 운동한 날</small><span class="mks">${KINDS.map((q, k) => `<span class="mk num"><i style="background:${q.color}"></i>${q.name} ${c.v[k]}일</span>`).join('')}</span>`; };
      void mNow;
      daysChart($('#chMD'), months.map((a) => ({ label: `${+a.ym.slice(5)}월`, tip: `${a.ym.slice(0, 4)}년 ${+a.ym.slice(5)}월`, v: a.v, total: a.any })), { label: '월별 운동한 날', h: 210, onPick: showMonth });
      // running distance per month, same months as the chart beside it
      const mk = months.map((a) => { const [y, m] = a.ym.split('-').map(Number); return { label: `${m}월`, tip: `${y}년 ${m}월`, y: runSum(log, `${a.ym}-01`, iso(new Date(y, m, 0))).km, cur: a.ym === thisYm }; });
      const mPrev = mk.length > 1 ? mk[mk.length - 2] : null;
      $('#nowRM').innerHTML = `${mk.length ? mk[mk.length - 1].y.toFixed(1) : '0'}<small>km · ${NOW.getMonth() + 1}월 러닝</small>${mPrev ? `<span class="hd-d num"><b>${mPrev.y.toFixed(1)}km</b><em>${mPrev.label}</em></span>` : ''}`;
      // what to focus on: the Hyrox season's monthly mix, and how far running has to grow
      const ymAt = (n) => { const d = new Date(NOW.getFullYear(), NOW.getMonth() + n, 1); return iso(d).slice(0, 7); };
      const pre = mk.filter((m) => { const ym = months[mk.indexOf(m)].ym; return ym < HYROX_START.slice(0, 7); }); const lastW = pre[pre.length - 1];
      const n1 = kmMonth(plan, ymAt(1)), n2 = kmMonth(plan, ymAt(2)); const mon1 = +ymAt(1).slice(5), mon2 = +ymAt(2).slice(5);
      if ($('#noteMD')) $('#noteMD').innerHTML = coach('Hyrox와 러닝을 늘리고, 웨이트는 주 1회로', [
        '한 달 기준 Hyrox 16일 · 러닝 16일 · 웨이트 4일',
        `${NOW.getMonth() + 1}월 지금까지 Hyrox ${mNow.v[0]}일 · 러닝 ${mNow.v[1]}일 · 웨이트 ${mNow.v[2]}일`,
        '일정이 꼬이면 금요일 Single · 수요일 러닝부터']);
      if ($('#noteRM')) $('#noteRM').innerHTML = coach('러닝 거리를 꾸준히 두 배로', [
        `웨이트 시즌 월 ${lastW ? `${Math.round(lastW.y)}km 안팎` : '70km 안팎'} · 이제 그 두 배`,
        [n1 && `${mon1}월 주 ${n1.lo}–${n1.hi}km`, n2 && `${mon2}월 주 ${n2.lo}–${n2.hi}km`].filter(Boolean).join(' · '),
        '2월부터 주 40km 이상 · 10K 37:59–38:15 준비']);
      barChart($('#chRM'), mk, { label: '월별 러닝 거리', labels: true, h: 210, color: C.run, vfmt: (v) => v.toFixed(0), tip: (b) => `${b.tip} · <b>${b.y.toFixed(1)}</b>km${b.cur ? ' (진행 중)' : ''}` });
      // Recovery: the last four weeks in numbers
      const from = iso(addDays(NOW, -27)); const rec = daily.filter((r) => r.date >= from && r.date <= TODAY && mins(r.sleep) != null);
      const late = (t) => { const v = mins(t); return v == null ? null : v < 18 * 60 ? v + 1440 : v; };      // 1:30 counts as later than 23:30
      const beds = rec.map((r) => late(r.bed)).filter((v) => v != null), wakes = rec.map((r) => mins(r.wake)).filter((v) => v != null);
      const cell = (l, v, sub) => `<div><div class="l">${l}</div><div class="v num">${v}</div><div class="s num">${sub}</div></div>`;
      $('#recov').innerHTML = rec.length ? cell('평균 수면', hmHtml(avgOf(rec.map((r) => mins(r.sleep)))), `목표 ${plan.targets.sleep} · ${rec.length}일 기록`)
        + cell('목표만큼 잔 날', `${rec.filter((r) => mins(r.sleep) >= mins(plan.targets.sleep)).length}<small>일</small>`, `${rec.length}일 중`)
        + cell('평균 취침', beds.length ? hm(avgOf(beds) % 1440) : '–', `목표 ${plan.targets.bed}`)
        + cell('평균 기상', wakes.length ? hm(avgOf(wakes)) : '–', `목표 ${plan.targets.wake}`) : '<p class="note">최근 4주 수면 기록이 없어요.</p>';
    };
    // Nutrition and recovery: is it going the way the plan wants, and what to do about it (always the recent weeks, whatever the range)
    const notes2 = () => {
      const back = (n) => iso(addDays(NOW, -n)); const recent = (n) => daily.filter((r) => r.date > back(n) && r.date <= TODAY);
      const r14 = recent(14), r28 = recent(28); const planned = r14.filter((r) => plan.days[r.date] && r.kcal != null);
      const k = (v) => Math.round(v).toLocaleString('en-US');
      if ($('#noteK')) { if (planned.length >= 3) { const avg = avgOf(planned.map((r) => r.kcal)), tgt = avgOf(planned.map((r) => plan.days[r.date].kcal)); const d = avg - tgt;
          const pr = planned.filter((r) => r.prot != null).map((r) => r.prot);
          $('#noteK').innerHTML = coach(Math.abs(d) <= 150 ? '계획대로 먹고 있어요 · 이대로 유지' : d > 0 ? `목표보다 하루 ${k(d)}kcal 많아요 · 간식부터 줄이기` : `목표보다 하루 ${k(-d)}kcal 적어요 · 훈련 날은 채우기`,
            [`최근 ${planned.length}일 평균 ${k(avg)}kcal · 목표 평균 ${k(tgt)}kcal`, pr.length ? `단백질 평균 ${Math.round(avgOf(pr))}g · 목표 140g` : '']); }
        else $('#noteK').innerHTML = coach('식단 기록을 쌓는 중이에요', ['계획 시작 후 3일 이상 기록하면 목표와 비교해요', '훈련 날 2,300–2,500kcal · 단백질 140g']); }
      if ($('#noteW')) { const wt = (a, b) => { const v = daily.filter((r) => r.date > back(a) && r.date <= back(b) && r.weight != null).map((r) => r.weight); return v.length ? avgOf(v) : null; };
        const now = wt(7, 0), then = wt(28, 21); const rate = now != null && then != null ? (now - then) / 3 : null; const left = now != null ? now - 68 : null;
        $('#noteW').innerHTML = coach(rate == null ? '체중을 꾸준히 재 주세요' : rate <= -0.7 ? '너무 빨리 빠져요 · 하루 +200kcal' : rate <= -0.2 ? '감량 속도가 좋아요 · 이대로' : '정체예요 · 2주 더 그대로면 하루 −150kcal',
          [now != null ? `지금 7일 평균 ${now.toFixed(1)}kg${rate != null ? ` · 최근 4주 주당 ${rate > 0 ? '+' : rate < 0 ? '−' : ''}${Math.abs(rate).toFixed(1)}kg` : ''}` : '',
            left != null && left > 0 ? `목표 67–68kg까지 ${left.toFixed(1)}kg · 2월 말까지 주 0.3–0.5kg` : '목표 체중 범위 안이에요 · 3월부터 퍼포먼스 식단']); }
      const sl14 = r14.map((r) => mins(r.sleep)).filter((v) => v != null); const goal = mins(plan.targets.sleep);
      const late = (t) => { const v = mins(t); return v == null ? null : v < 18 * 60 ? v + 1440 : v; };
      if ($('#noteS')) { if (sl14.length) { const avg = avgOf(sl14); const short = sl14.filter((v) => v < 360).length; const beds = r14.map((r) => late(r.bed)).filter((v) => v != null);
          $('#noteS').innerHTML = coach(avg >= goal - 15 ? '수면은 충분해요 · 이대로' : avg >= 390 ? '조금 부족해요 · 취침을 30분 당기기' : '부족해요 · 회복이 먼저',
            [`최근 2주 평균 ${hm(avg)} · 목표 ${plan.targets.sleep}`, `6시간 미만 ${short}일${beds.length ? ` · 평균 취침 ${hm(avgOf(beds) % 1440)} (목표 ${plan.targets.bed})` : ''}`]); }
        else $('#noteS').innerHTML = coach('수면 기록이 없어요', ['가민 수면이 자동으로 들어와요', `목표 ${plan.targets.sleep} · 취침 ${plan.targets.bed}`]); }
      if ($('#noteL')) { const short28 = r28.map((r) => mins(r.sleep)).filter((v) => v != null && v < 360).length;
        $('#noteL').innerHTML = coach(short28 >= 6 ? `짧게 잔 날이 ${short28}일 · 강도 조절 필요` : '회복 기준', ['6시간 미만 잔 다음 날 · 왕복 러닝은 자전거로', '통증 3/10 넘으면 휴식 · 다음 날까지 남으면 러닝 하나 줄이기']); }
      // side-by-side notes get the same height, so the boxes line up
      const even = () => document.querySelectorAll('.grid.g2').forEach((g) => { const ns = [...g.querySelectorAll(':scope > * > .note.coach')]; ns.forEach((n) => { n.style.minHeight = ''; });
        if (ns.length === 2 && matchMedia('(min-width: 861px)').matches) { const h = Math.max(...ns.map((n) => n.offsetHeight)); ns.forEach((n) => { n.style.minHeight = `${h}px`; }); } });
      even(); if (!notes2.bound) { notes2.bound = true; window.addEventListener('resize', even); }
    };
    draw(0);   // the whole record by default: the long view is the point of this section
    notes2();
    document.querySelectorAll('#range button').forEach((b) => { b.onclick = () => { document.querySelectorAll('#range button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); draw(+b.dataset.w); }; });
    // races, newest first; the fastest result of each event gets a PB mark
    const secsOf = (t) => t.split(':').reduce((acc, v) => acc * 60 + Number(v), 0); const best = {};
    plan.races.forEach((r) => { const v = secsOf(r.result); if (best[r.event] == null || v < best[r.event]) best[r.event] = v; });
    $('#races').innerHTML = `<div class="scroll-x"><table class="t races"><thead><tr><th>Date</th><th>Race</th><th class="dev">Event</th><th>Result</th></tr></thead><tbody>${plan.races.map((r) => `<tr><td class="num dt">${esc(r.date)}</td><td class="rn"><b>${esc(r.name)}</b><div class="mev">${esc(r.event || '')}</div></td><td class="dev">${esc(r.event || '')}</td><td class="num res">${secsOf(r.result) === best[r.event] ? `<b title="개인 최고 기록 (PB)">${esc(r.result)}<span class="pb-m">PB</span></b>` : `<b>${esc(r.result)}</b>`}</td></tr>`).join('')}</tbody></table></div>`;
  }

  async function planPage() {
    const [plan, log, daily] = await Promise.all([load('plan').then(noBike), load('log').then(done), load('daily')]);
    if ($('#planDday')) $('#planDday').innerHTML = ddayBanner(plan);
    const recOf = Object.fromEntries(daily.map((r) => [r.date, r]));
    // what was actually done: a run as distance, pace, time and heart rate; anything else as its time and heart rate
    const facts = (e) => [isRun(e) && e.km ? `${(+e.km).toFixed(1)}km` : '', isRun(e) && runPace(e) ? `${runPace(e)}/km` : '', e.minutes ? durText(e.minutes) : '', e.avg_hr ? `평균 심박 ${e.avg_hr}` : ''].filter(Boolean);
    const extraTitle = (e) => { const k = kindOf(e); return k === 'run' ? `${e.km >= 10 ? '롱런' : '러닝'} ${e.km ? `${(+e.km).toFixed(1)}km` : ''}`.trim() : k === 'hyrox' ? hyLabel(e) : k === 'weights' ? `웨이트${e.format ? ` · ${e.format}` : ''}` : e.session; };
    const thisMon = iso(monday(NOW)), nextMon = iso(addDays(monday(NOW), 7));
    const phase = [...plan.roadmap].reverse().find((r) => r.from <= TODAY) || plan.roadmap[0];
    { const R = plan.roadmap, race = parse(plan.race.date), t0 = parse(TODAY);
      const span = (i) => [parse(R[i].from), i + 1 < R.length ? parse(R[i + 1].from) : addDays(race, 1)];
      const ph = R.map((r, i) => { const [a, b] = span(i); const fill = Math.max(0, Math.min(1, (t0 - a) / (b - a)));
        const st = r === phase ? 'now' : r.from < phase.from ? 'past' : 'next';
        return `<li class="rm-p ${st}"><div class="rm-bar"><s style="--f:${(fill * 100).toFixed(1)}%"></s>${st === 'now' ? `<i class="rm-pin" style="--f:${(fill * 100).toFixed(1)}%"></i>` : ''}</div>
          <div class="rm-m"><b>${esc(r.m)}</b><span class="num">${md(a)} – ${md(addDays(b, -1))}</span>${st === 'now' ? '<em>지금</em>' : ''}</div>
          <div class="rm-th">${esc(r.theme)}</div>${goalList(r.focus, 'rm-f')}</li>`; }).join('');
      const dd = dday(plan);
      $('#road').innerHTML = `<ol class="rm">${ph}<li class="rm-race"><div class="rm-bar"><i></i></div><div class="rm-m"><b>Race</b><span class="num">${md(race)} ${WD[race.getDay()]}</span></div><div class="rm-th">${esc(plan.race.name)}</div><div class="rm-sub">${esc(plan.race.division)}${dd > 0 ? ` · <span class="num">D-${dd}</span>` : ''}</div></li></ol>`; }
    // the weeks at a glance, under the roadmap: one small card per week (what it is for and its base running distance, with a bar
    // to compare weeks). The Wednesday session and the day-by-day detail are in the week's own plan below; a card opens it.
    $('#weekTable').innerHTML = `<div class="wk-grid">${plan.weeks.map((w, i) => { const mon = parse(w.start); const now = w.start === thisMon;
      return `<a class="wkc${now ? ' now' : ''}${w.recovery ? ' rec' : ''}" href="#w-${w.start}"><div class="n"><b class="num">${i + 1}주차</b><span class="num">${md(mon)}–${md(addDays(mon, 6))}</span></div>
        <div class="t">${esc(w.label)}${now ? ' <span class="chip a">이번 주</span>' : ''}${w.recovery ? ' <span class="chip w">회복</span>' : ''}</div>
        ${goalList(w.concept, 'c goals')}
        ${w.start <= thisMon ? (() => { const got = runSum(log, w.start, iso(addDays(mon, 6))).km;
          return `<div class="km run"><span class="num"><b>${got.toFixed(1)}</b> / ${w.run_km}km${now ? '<small> · 진행 중</small>' : ''}</span><i title="계획의 ${Math.round(got / w.run_km * 100)}%"><s style="width:${Math.min(100, got / w.run_km * 100).toFixed(1)}%"></s></i></div>`; })()
          : `<div class="km"><span class="num"><b>${w.run_km}</b>km${w.bonus_km ? `<small> · 보너스 +${w.bonus_km}</small>` : ''}</span><i></i></div>`}</a>`; }).join('')}</div>`;
    $('#weeks').innerHTML = plan.weeks.map((w, wi) => { const mon = parse(w.start);
      const tone = (it) => (it.k === 'commute' ? 'run' : it.k);     // bullet colour: the same three kinds as the charts
      const used = new Set(); let nPlan = 0, nDone = 0;
      const pdOf = (d) => { if (!d) return ''; const ps = d.split(' · '); const head = ps.filter((x, i) => (i === 0 && /^\d{1,2}:\d{2}/.test(x)) || /^총 [\d.]+km$/.test(x)); const rest = ps.filter((x) => !head.includes(x));
        return head.length && rest.length && d.length > 26 ? `<div class="pd hd1">${nbs(head.join(' · '))}</div><div class="pd">${nbs(rest.join(' · '))}</div>` : `<div class="pd">${nbs(d)}</div>`; };
      const li = (it, d) => { const quiet = it.k === 'free' || it.k === 'rest'; const de = quiet ? null : doneEntry(it, d, log); const ok = !!de; if (de) used.add(de); if (!quiet) { nPlan++; if (ok) nDone++; }
        const tags = [it.key && '<span class="tag a">핵심</span>', it.first && '<span class="tag w">첫 Hyrox Training</span>', ok && '<span class="tag g">완료</span>'].filter(Boolean).join('');
        const got = de && isRun(de) ? facts(de) : [];      // a run done as planned also shows how far and how fast it really went
        return `<li class="${quiet ? 'quiet' : `k-${tone(it)}`}${ok ? ' done' : ''}"><i class="dot${quiet ? ' none' : ` k-${tone(it)}`}${ok ? ' on' : ''}" aria-hidden="true"></i><div class="pb"><div class="pt"><b>${nbs(it.t)}</b>${tags}</div>${pdOf(it.d)}${got.length ? `<div class="pa num"><em>기록</em>${nbs(got.join(' · '))}</div>` : ''}</div></li>`; };
      // a session logged on a day the plan left free (or not planned at all) is shown as it was done, in place of "자유"
      const xli = (e) => { const k = kindOf(e); const f = facts(e).filter((x) => !(k === 'run' && /^[\d.]+km$/.test(x)));      // the distance is already in the title
        return `<li class="k-${k} done x"><i class="dot k-${k} on" aria-hidden="true"></i><div class="pb"><div class="pt"><b>${esc(extraTitle(e))}</b><span class="tag g">기록</span></div>${f.length ? `<div class="pa num">${nbs(f.join(' · '))}</div>` : ''}</div></li>`; };
      const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => { const dt = addDays(mon, i), d = iso(dt), day = plan.days[d];
        const planned = day.items.map((it) => li(it, d));
        const extra = log.filter((e) => e.date === d && !used.has(e) && kindOf(e) !== 'other');
        const items = extra.length ? day.items.map((it, j) => (it.k === 'free' || it.k === 'rest' ? '' : planned[j])).join('') + extra.map(xli).join('') : planned.join('');
        const r = recOf[d]; const ate = r && r.kcal != null ? r : null;      // what was really eaten, under the day's target
        const kc = `${n0(day.kcal)}kcal`;
        const hol = holiday(d);      // HY5 is likely closed on a public holiday
        return `<tr${hol ? ' class="hol"' : ''}><td class="dcol"><span class="dw">${WD[dt.getDay()]}</span><span class="dd num">${md(dt)}</span>${hol ? `<span class="dh">${esc(hol)}</span>` : ''}</td><td class="tr"><ul class="plan-items pi2">${items}</ul><div class="m-nut num">${ate ? nbs(`목표 ${kc} · 기록 ${n0(ate.kcal)}kcal`) : kc}</div></td>
          <td class="num d-only nut"><b>${n0(day.kcal)}</b>kcal${ate ? `<span class="ate">기록 <b>${n0(ate.kcal)}</b></span>` : ''}</td></tr>`; }).join('');
      const past = iso(addDays(mon, 6)) < TODAY, fold = past || w.start > nextMon;
      const sun = iso(addDays(mon, 6)), inW = log.filter((e) => e.date >= w.start && e.date <= sun);
      const rs = runSum(log, w.start, sun), cnt = (k) => inW.filter((e) => kindOf(e) === k).length;
      const doneLine = `러닝 <b class="num">${rs.km.toFixed(1)}km</b> · <span class="num">${rs.n}회 (계획 ${w.run_km}km)</span><span class="sep"> · </span>Hyrox <b class="num">${cnt('hyrox')}회</b><span class="sep"> · </span>웨이트 <b class="num">${cnt('weights')}회</b><span class="sep"> · </span>계획 완료 <b class="num">${nDone}/${nPlan}</b>`;
      return `<section class="plate plan-week${w.start === thisMon ? ' now' : ''}${fold ? ' past' : ''}" id="w-${w.start}"><div class="hd"${fold ? ` role="button" tabindex="0" aria-expanded="false" aria-controls="wb-${w.start}"` : ''}><div class="hd-t"><h3>${esc(w.label)}</h3><span class="wkno num">${wi + 1}주차</span><span class="num muted">${md(mon)}–${md(addDays(mon, 6))}</span>${w.recovery ? '<span class="tag w">회복 주</span>' : ''}${w.start === thisMon ? '<span class="tag a">이번 주</span>' : ''}</div>
        <div class="hd-r">${past ? doneLine : `러닝 기본 <b class="num">${w.run_km}km</b><span class="sep"> · </span>${nbs(w.run_note, ' + ')}${w.bonus_km ? `<span class="sep"> · </span><span class="nb">보너스 +${w.bonus_km}km</span>` : ''}`}</div>${fold ? '<i class="pw-c" aria-hidden="true"></i>' : ''}</div>
        <div class="pw-b" id="wb-${w.start}">${w.concept ? goalList(w.concept, 'concept goals') : ''}
        <div class="scroll-x"><table class="t"><thead><tr><th class="dcol">Day</th><th>Training</th><th class="d-only nut">Calories</th></tr></thead><tbody>${rows}</tbody></table></div></div></section>`; }).join('');
    const openWeek = (sec, on) => { sec.classList.toggle('open', on); const h = $('.hd', sec); if (h) h.setAttribute('aria-expanded', on); };
    $('#weeks').onclick = (ev) => { const h = ev.target.closest('.plan-week.past > .hd'); if (h) openWeek(h.parentElement, !h.parentElement.classList.contains('open')); };
    $('#weeks').onkeydown = (ev) => { const h = ev.target.closest('.plan-week.past > .hd'); if (h && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); h.click(); } };
    // a link to a week that has ended (the week cards above, or an address with #w-…) opens it
    const openHash = () => { const sec = /^#w-/.test(location.hash) && document.getElementById(location.hash.slice(1)); if (sec && sec.classList.contains('past')) openWeek(sec, true); };
    openHash(); window.addEventListener('hashchange', openHash);
    const now = document.getElementById(`w-${thisMon}`); if (now && location.hash === '#now') now.scrollIntoView();
    const jn = $('.jump a.now'); if (jn) { if (now) { const m0 = parse(thisMon), m6 = addDays(m0, 6); jn.href = `#w-${thisMon}`;
      jn.textContent = `이번 주 계획 · ${md(m0)}–${m0.getMonth() === m6.getMonth() ? m6.getDate() : md(m6)}`; } else jn.hidden = true; }      // the jump link goes to this week's own plan

    // Paces: the newest row is "now"; older rows stay behind the fold so the change over time is visible.
    const P = plan.paces || []; const cur = P[P.length - 1]; if (!cur) { $('#paces').innerHTML = '<p class="note" style="margin:0">페이스는 5km 기록 측정 뒤에 정해요.</p>'; return; }
    const secs = (s) => { const m = /(\d+):(\d+)/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
    const clock = (v) => `${Math.floor(v / 60)}:${pad(Math.round(v) % 60)}`;
    const lap = (s) => s.split('–').map((x) => secs(x)).filter((v) => v != null).map((v) => clock(Math.round(v * 0.4))).join('–');
    const when = (d) => { const x = parse(d); return `${x.getFullYear()}.${x.getMonth() + 1}.${x.getDate()}`; };
    const row = (name, v, lapv, how) => `<tr><td><b>${name}</b></td><td class="num">${esc(v)}</td><td class="num">${lapv || '–'}</td><td>${nbs(how)}</td></tr>`;
    $('#paces').innerHTML = `<div class="scroll-x"><table class="t"><thead><tr><th>구분</th><th>페이스 /km</th><th>400m</th><th>어떻게</th></tr></thead><tbody>
      ${row('조깅', cur.easy, '', '심박 150 이하가 우선')}${row('템포 지속주', cur.tempo, lap(cur.tempo), '8km보다 길게 쉬지 않고 갈 때')}${row('역치 지속주', cur.threshold, lap(cur.threshold), '6–8km 쉬지 않고 · 끝까지 같은 페이스')}
      ${row('1km 인터벌', cur.rep1k, lap(cur.rep1k), '세트 사이 400m 조깅')}${row('400m 인터벌', cur.rep400 || cur.rep300, cur.rep400 ? lap(cur.rep400) : '', '세트 사이 200m 조깅')}${row('200m 빠르게', '44–46초', '', '전력 아님 · 걸어서 회복')}</tbody></table></div>
      <p class="note" style="margin-top:12px">끝까지 페이스를 지키고 여유가 있으면 다음 주에 km당 5초 빠르게, 못 지켰으면 5초 느리게. 쉬는 구간은 1km·400m 인터벌처럼 지속주로는 낼 수 없는 페이스에만 둬요.</p>
      <details class="more"><summary>이전 페이스와 변화 보기 <span class="muted num">· 기록 ${P.length}개</span></summary>
        ${P.length > 1 ? '<h3 style="font-size:.95rem;color:var(--ink);margin-top:16px">Threshold Pace</h3><div class="chart" id="paceChart" style="max-width:560px"></div><p class="note">아래로 내려갈수록 빨라진 거예요.</p>' : '<p class="note" style="margin-top:12px">아직 첫 기록뿐이에요. 1월 넷째 주 5km 재측정 뒤에 두 번째 줄이 생기고, 그때부터 변화 그래프가 보여요.</p>'}
        <div class="scroll-x" style="margin-top:12px"><table class="t"><thead><tr><th>적용일</th><th>근거</th><th>조깅</th><th>템포</th><th>역치</th><th>1km</th><th>400m</th></tr></thead><tbody>
        ${[...P].reverse().map((p, i) => `<tr><td class="num" style="white-space:nowrap"><b>${when(p.date)}</b>${i === 0 ? ' <span class="chip a">지금</span>' : ''}</td><td>${esc(p.basis)}</td><td class="num">${esc(p.easy)}</td><td class="num">${esc(p.tempo)}</td><td class="num">${esc(p.threshold)}</td><td class="num">${esc(p.rep1k)}</td><td class="num">${esc(p.rep400 || p.rep300)}</td></tr>`).join('')}</tbody></table></div></details>`;
    if (P.length > 1) lineChart($('#paceChart'), P.map((p) => ({ x: parse(p.date), y: secs(p.threshold) })).filter((p) => p.y != null), { label: '역치 페이스 변화', fmt: clock, unit: '/km' });
  }

  // ---------- 2026, the year of weight training: a recap shown at the bottom of Daily Records ----------
  const WEIGHT_END = '2026-11-18';     // the last session of the weight-training year
  const HYROX_START = '2026-11-22';     // the race that opened the Hyrox chapter; the recap covers everything before it
  // sets of one weight session: [{ name, sets: [{ kg (null for bodyweight or a pin number), reps }] }]
  const liftSets = (e) => (e.workout || '').split('\n').map((l) => /^(.+?) · (?:(.+?) × )?(.+)$/.exec(l.trim())).filter(Boolean).map((m) => { const base = m[2] || '';
    const kgOf = (t) => { const k = /(\d+(?:\.\d+)?)\s*kg/.exec(t); if (k) return +k[1]; const p = /(\d+(?:\.\d+)?)\s*lb/.exec(t); return p ? +p[1] * 0.4536 : null; };
    const sets = m[3].split(',').map((tok) => { const r = /(\d+)\s*$/.exec(tok.replace(/\([^)]*\)/g, '').trim()); return r ? { kg: kgOf(tok) ?? kgOf(base), reps: +r[1] } : null; }).filter(Boolean);
    return { name: m[1], sets }; });
  function weightRecap(log) {
    const W = log.filter((e) => e.session === 'Weight Training' && e.date < HYROX_START).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!W.length) return null;
    const withSets = W.map((e) => ({ e, lifts: liftSets(e) })).filter((s) => s.lifts.length);
    let nSets = 0, nReps = 0, vol = 0;
    withSets.forEach((s) => s.lifts.forEach((l) => l.sets.forEach((x) => { nSets++; nReps += x.reps; if (x.kg) vol += x.kg * x.reps; })));
    const first = parse(W[0].date), last = parse(W[W.length - 1].date); const weeks = Math.max(1, Math.round((last - first) / (7 * 864e5)) + 1);
    const dot = (d) => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
    const t = (l, v, u, sub) => `<li><div class="v num">${v}<small>${u}</small></div><div class="l">${l}</div><div class="s num">${sub}</div></li>`;
    const runs = log.filter((e) => isRun(e) && e.date >= W[0].date && e.date < HYROX_START); const runDays = new Set(runs.map((e) => e.date)).size;
    const runKm = runs.reduce((k, e) => k + (Number(e.km) || 0), 0); const per = (v) => (v / weeks).toFixed(1);
    const tiles = t('웨이트 한 날', W.length, '일', `${first.getMonth() + 1}/${first.getDate()} – ${last.getMonth() + 1}/${last.getDate()}`)
      + t('러닝 한 날', runDays, '일', `${runKm.toFixed(0)}km`)
      + t('주 평균 운동', per(W.length + runDays), '회', `웨이트 ${per(W.length)} · 러닝 ${per(runDays)}`)
      + t('반복', nReps.toLocaleString('en-US'), '회', `${nSets.toLocaleString('en-US')}세트`)
      + t('들어 올린 무게', (vol / 1000).toFixed(0), '톤', '무게 × 횟수');
    const by = {}; W.forEach((e) => { const k = e.date.slice(0, 7); by[k] = (by[k] || 0) + 1; });
    const sp = {}; W.forEach((e) => { const k = e.format || '기타'; sp[k] = (sp[k] || 0) + 1; });
    const spl = Object.entries(sp).sort((a, b) => b[1] - a[1]);
    const SPC = ['#153594', '#2d59c0', '#4487eb', '#86aeea', '#bcd0f0', '#d8e3f5'];
    const spTot = spl.reduce((a, [, v]) => a + v, 0);
    const split = `<div class="sp-stack">${spl.map(([k, v], i) => `<i style="flex:${v};background:${SPC[i % SPC.length]}" title="${esc(k)} ${v}"></i>`).join('')}</div>
      <ul class="sp-list">${spl.map(([k, v], i) => `<li><i style="background:${SPC[i % SPC.length]}"></i><span>${esc(k)}</span><b class="num">${v}</b><em class="num">${Math.round(v / spTot * 100)}%</em></li>`).join('')}</ul>`;
    const html = `<section class="plate recap" id="wtRecap">
      <h3>웨이트 트레이닝에 집중한 <em>2026</em></h3>
      <p class="lead"><span class="nb">더 무거운 무게, 더 많은 근육량이 목표였던 한 해</span> · <span class="nb">Hyrox를 시작한 11/22 전까지</span></p>
      <ul class="wt-stats">${tiles}</ul>
      <div class="grid g2" style="margin-top:20px">
        <div><h4>Sessions <span class="muted">· 월별 웨이트 일수</span></h4><div class="chart" id="wtMonths"></div></div>
        <div><h4>Split <span class="muted">· 부위별로 한 날 수</span></h4>${split}</div>
      </div></section>`;
    const draw = () => { const box = $('#wtMonths'); if (!box) return; const ks = Object.keys(by).sort(); const top = Math.max(...ks.map((k) => by[k]));
      barChart(box, ks.map((k) => ({ label: MON[+k.slice(5) - 1], y: by[k], color: by[k] === top ? '#153594' : '#b9cdf0' })), { label: '월별 웨이트 일수', labels: true, h: 170, tip: (b) => `${b.label} · <b>${b.y}</b>일` }); };
    return { html, draw };
  }

  const fmtDate = (d) => { const x = parse(d); return `<b class="num">${x.getMonth() + 1}/${x.getDate()}</b>${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getDay()]}`; };
  async function logPage() {
    let all = await load('log'); let log = live(all); let filter = 'all'; let editing = null;
    const planP = load('plan').then(noBike).catch(() => null);
    const dayRec = {}; (await load('daily').catch(() => [])).forEach((r) => { dayRec[r.date] = r; });
    const form = $('#logForm'), list = $('#logList'), msg = $('#logMsg'); const f = form.elements;
    const search = $('#logSearch') || document.createElement('input'); let query = search.value.trim();   // (a page copy from before the search box existed)
    const opt = (arr, v) => arr.map((s) => `<option${s === v ? ' selected' : ''}>${esc(s)}</option>`).join('');
    const FIELDS = ['date', 'session', 'format', 'km', 'minutes', 'pace', 'rpe', 'avg_hr', 'max_hr', 'workout', 'notes', 'result'];
    const vals = () => { const o = {}; FIELDS.forEach((k) => { o[k] = f[k].value.trim(); }); return o; };
    let base = {};          // what the form showed when it opened: saving an edit writes only the fields changed since then
    // A new entry being typed is kept in this browser until it is saved, so a lost connection or a closed tab does not lose it.
    const DRAFT = 'draft.log';
    const draftGet = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
      return d && Date.now() - d.at < 3 * 864e5 && (d.v.workout || d.v.notes || d.v.result || d.v.km || d.v.minutes) ? d.v : null; } catch { return null; } };
    const draftDrop = () => { try { localStorage.removeItem(DRAFT); } catch { /* ignore */ } };
    form.oninput = () => { if (editing) return; try { localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), v: vals() })); } catch { /* ignore */ } };
    // Only the fields that fit the session are shown: a run asks for distance and time first, a class for the workout.
    const kind = () => kindOf({ session: f.session.value });
    const applyKind = () => { const k = kind();
      form.querySelectorAll('[data-k]').forEach((n) => { n.hidden = !n.dataset.k.split(' ').includes(k); });
      const w = $('#lfWorkout'); if (k === 'run') $('#lfMoreGrid').append(w); else $('#lfMain').insertBefore(w, $('#lfResult'));
      $('#lfWorkoutLabel').textContent = k === 'run' ? '세부 구성 (세트, 휴식)' : 'Workout · 운동 내용'; };
    const fill = (e) => { f.date.value = e.date || TODAY; f.session.innerHTML = opt(SESSIONS, e.session || 'Functional Training'); f.format.innerHTML = `<option value="">–</option>${opt(e.format && !FORMATS.includes(e.format) ? [e.format, ...FORMATS] : FORMATS, e.format)}`;
      ['km', 'pace', 'rpe', 'avg_hr', 'max_hr', 'workout', 'notes', 'result'].forEach((k) => { f[k].value = e[k] ?? ''; }); f.minutes.value = e.minutes != null ? durClock(e.minutes) : '';
      applyKind(); $('#lfMore').open = !!(e.avg_hr || e.max_hr || (kind() === 'run' && e.workout)); base = vals(); };
    const open = (e, preset) => { editing = e ? e.id : null; fill(e || preset || {}); msg.textContent = '';
      const d = e ? null : draftGet();
      if (d) { if (SESSIONS.includes(d.session)) f.session.value = d.session; applyKind(); FIELDS.forEach((k) => { if (k !== 'session' && d[k] != null) f[k].value = d[k]; });
        msg.innerHTML = '저장하지 않고 닫았던 내용을 다시 불러왔어요. <button class="btn line sm" type="button" id="draftDrop">비우기</button>'; }
      $('#logFormWrap').hidden = false; $('#logFormTitle').textContent = e ? '기록 고치기' : '운동 기록'; $('#logFormWrap').scrollIntoView({ block: 'start' }); };
    msg.onclick = (ev) => { if (ev.target.id === 'draftDrop') { draftDrop(); open(null); } };
    f.session.onchange = applyKind;
    // A weight session written as "Exercise · 60kg × 8, 8, 7" lines reads best as a table; "Exercise: memo" note lines go in its last column.
    // Anything written differently falls back to plain text.
    const liftRows = (e) => { const rows = (e.workout || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => /^(.+?) · (?:(.+?) × )?(.+)$/.exec(l));
      return !rows.length || rows.some((m) => !m || !/^[\d[]/.test(m[3])) ? null : rows; };
    const liftTable = (e) => { const rows = liftRows(e); if (!rows) return '';
      const memo = {}; const rest = [];
      (e.notes || '').split('\n').forEach((l) => { const m = rows.find((r) => l.startsWith(`${r[1]}: `));
        if (m) memo[m[1]] = [memo[m[1]], l.slice(m[1].length + 2)].filter(Boolean).join(' · '); else if (l.trim()) rest.push(l); });
      return `<div class="scroll-x"><table class="t lifts"><thead><tr><th>Exercise</th><th class="r">Weight</th><th>Reps</th><th>Memo</th></tr></thead><tbody>${rows.map((m) =>
        `<tr><td><b>${esc(m[1])}</b></td><td class="r num">${esc(m[2] || '–')}</td><td class="num">${esc(m[3])}</td><td class="muted">${esc(memo[m[1]] || '')}</td></tr>`).join('')}</tbody></table></div>${rest.length ? `<p class="note pre" style="margin-top:8px">${esc(rest.join('\n'))}</p>` : ''}`;
    };
    const ICON = { edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>', del: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>' };
    const tools = (id) => (canWrite() ? `<span class="tools"><button class="ic" type="button" data-edit="${esc(id)}" title="고치기" aria-label="고치기">${ICON.edit}</button><button class="ic" type="button" data-del="${esc(id)}" title="지우기" aria-label="지우기">${ICON.del}</button></span>` : '');

    // ---- the list: one fold per month, newest first. An entry shows its result (or, for a run, distance · time · pace);
    //      the long workout text and the notes open on demand. Search looks through everything, whatever is folded. ----
    const ALIAS = [['썰매', '슬레드', 'sled'], ['월볼', '월 볼', 'wall ball', 'wallball'], ['로잉', '로우', 'row'], ['스키', 'ski'], ['버피', 'burpee'], ['런지', 'lunge'], ['파머', 'farmer'], ['케틀벨', 'kettlebell', 'kb'],
      ['스쿼트', 'squat'], ['벤치', 'bench'], ['데드', '데드리프트', 'deadlift'], ['풀업', 'pull-up', 'pull up'], ['팔꿈치', 'elbow']];
    const words = () => query.toLowerCase().split(/\s+/).filter(Boolean).map((w) => ALIAS.find((a) => a.includes(w)) || [w]);
    const hit = (text, ws) => ws.every((alts) => alts.some((a) => text.includes(a)));
    const hay = (e) => [md(parse(e.date)), e.date, e.session, e.format, e.workout, e.result, e.notes, e.brief].filter(Boolean).join('\n').toLowerCase();
    const short = (t) => !!t && t.length <= 90 && t.split('\n').length <= 2;
    const block = (t, v) => `<div><h4>${t}</h4><div class="pre">${esc(v)}</div></div>`;
    const item = (e, ws) => { const k = kindOf(e); const vis = [md(parse(e.date)), e.date, e.session, e.format];
      const tt = ttOf(e);
      const meta = tt ? [ttName(tt).replace(' TT', ''), `${tt.pace}/km`, tt.jog && `앞뒤 조깅 ${tt.jog}km`, e.km != null && `총 ${+Number(e.km).toFixed(1)}km`, e.max_hr && `Max HR ${e.max_hr}`].filter(Boolean).map(esc) : [e.km != null && `${e.km}km`, e.minutes != null && durText(e.minutes), e.pace && `${e.pace}/km`, e.rpe != null && `RPE ${e.rpe}`, e.avg_hr && `Avg HR ${e.avg_hr}`, e.max_hr && `Max HR ${e.max_hr}`].filter(Boolean).map(esc);
      if (e.approx) meta.push('<span title="엑셀에 실제 날짜가 없어서 순서와 부위로 맞춘 기록이에요">세트 기록 날짜 추정</span>');
      let shown = '', hidden = '', label = ''; const rows = k === 'weights' ? liftRows(e) : null;
      if (rows) { const sum = rows.map((m) => (m[2] && /\d/.test(m[2]) ? `${m[1]} ${m[2]}` : m[1])).join(' · '); vis.push(sum);
        shown = `<p class="sum clamp">${esc(sum)}</p>`; hidden = liftTable(e); label = '세트 기록'; }
      else { const w = e.workout, n = e.notes; const parts = [];
        // the WOD is what the day was about: always shown in full, with the result beside it (under it on a phone)
        const res = e.result ? `<div class="res"><h4>Result</h4><div class="pre">${esc(e.result)}</div></div>` : '';
        if (w && res) shown += `<div class="wod"><div><h4>${k === 'hyrox' ? 'WOD' : 'Workout'}</h4><div class="pre">${esc(w)}</div></div>${res}</div>`;
        else if (w) shown += `<div class="pre sum">${esc(w)}</div>`; else shown += res;
        vis.push(w, e.result);
        if (short(n)) { shown += `<div class="pre sum q">${esc(n)}</div>`; vis.push(n); }
        else if (n) { if (e.brief) { shown += `<div class="pre sum q">${esc(e.brief)}</div>`; vis.push(e.brief); } hidden += block('Notes', n); parts.push('메모'); }
        if (hidden) hidden = `<div class="cols">${hidden}</div>`; label = parts.join(' · '); }
      const openIt = ws.length > 0 && hidden && !hit(vis.filter(Boolean).join('\n').toLowerCase(), ws);
      return `<div class="item k-${k}"><div class="top"><span class="ttl">${esc(k === 'hyrox' ? hyLabel(e) : e.session)}</span>${e.format && e.format !== e.session ? `<span class="fmt">${esc(e.format)}</span>` : ''}${ahead(e) ? ' <span class="chip a">예정</span>' : ''}${tools(e.id)}</div>
        ${meta.length ? `<p class="meta num${k === 'run' ? ' fact' : ''}">${meta.join(' · ')}</p>` : ''}${shown}${hidden ? `<details class="ed"${openIt ? ' open' : ''}><summary>${label}</summary>${hidden}</details>` : ''}</div>`; };
    // a day is one row: the date once on the left, each session of that day stacked on the right
    const days = (rows, ws) => { const out = []; rows.forEach((e) => { const d = out[out.length - 1]; if (d && d.date === e.date) d.rows.push(e); else out.push({ date: e.date, rows: [e] }); });
      return out.map((d) => `<article class="entry${d.rows.length > 1 ? ' multi' : ''}" id="d-${d.date}"><div class="when">${fmtDate(d.date)}${d.rows.length > 1 ? `<span class="n num">${d.rows.length} sessions</span>` : ''}</div><div class="items">${d.rows.map((e) => item(e, ws)).join('')}</div></article>`).join(''); };
    const NAMES = { hyrox: 'Hyrox training', run: 'Running', weights: 'Weight training' };
    // Calendar names: "Hyrox Single", "Jogging 8.3km 5:45", the weight split; core work is not shown.
    const tagText = (e) => { const k = kindOf(e); return k === 'run' ? runLabel(e) : k === 'weights' ? (e.format || 'Weight') : k === 'hyrox' ? hyLabel(e) : e.workout || e.session; };
    const SHORTK = { hyrox: 'Hyrox', run: '러닝', weights: '웨이트', other: '기타' };
    const DUMB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>';
    const tag = (e) => { const t = ttOf(e); if (t) return `<span class="p k-run" title="${esc(e.session)}"><span class="lf">${esc(ttName(t))}</span><span class="ls">TT</span></span>${t.jog ? `<span class="p k-run tt-jog" title="워밍업·쿨다운 조깅"><span class="lf">Jogging ${t.jog}km</span><span class="ls">조깅</span></span>` : ''}`;
      return `<span class="p k-${kindOf(e)}${ahead(e) ? ' plan' : ''}" title="${esc(e.session)}${e.format ? ` · ${esc(e.format)}` : ''}"><span class="lf">${esc(tagText(e))}</span><span class="ls">${SHORTK[kindOf(e)]}</span></span>`; };
    const BIKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9l3 8h-1M14 6h2.5"/></svg>';
    const MOON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 1.8a6.3 6.3 0 1 0 3.7 10.6A5.2 5.2 0 0 1 10.5 1.8Z" fill="currentColor"/></svg>';
    const FORK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5v5a1.7 1.7 0 0 0 1.2 1.6V14.5h1.4V8.1A1.7 1.7 0 0 0 7.8 6.5v-5H6.8v4.3H6.2V1.5H5.4v4.3h-.6V1.5Zm6.6 0c-1.3.6-2 2.3-2 4.2 0 1.2.5 2.2 1.3 2.6v6.2h1.4v-13Z" fill="currentColor"/></svg>';
    const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return iso(d).slice(0, 7); };
    const ymText = (ym) => `${ym.slice(0, 4)}년 ${+ym.slice(5)}월`;
    let curYM = TODAY.slice(0, 7);
    let planD = null;
    // planned sessions for a day, as calendar chips: only what no log entry has covered yet; core, rest and bonus items left out
    const planTone = (it) => (it.k === 'commute' ? 'run' : it.k);
    const planText = (it) => (it.k === 'hyrox' ? it.t.replace('Hyrox Training · ', 'Hyrox ') : it.k === 'weights' ? 'Upper' : it.t.replace('체육관 왕복 러닝', '왕복 러닝'));
    const planChips = (ds) => { const day = planD && planD.days[ds]; if (!day || ds < TODAY) return '';
      const chips = day.items.filter((it) => ['hyrox', 'run', 'commute', 'weights'].includes(it.k) && !it.opt && !doneEntry(it, ds, log) && (filter === 'all' || filter === planTone(it)))
        .map((it) => `<span class="p k-${planTone(it)} plan" title="계획 · ${esc(it.t)}"><span class="lf">${esc(planText(it))}</span><span class="ls">${SHORTK[planTone(it)]}</span></span>`).join('');
      // a class day with no run planned: the trip to the gym and back is by bike (shown until the day itself says so)
      const es = log.filter((e) => e.date === ds && !e.deleted);
      const bike = ds >= CYCLE_FROM && day.bike !== false && day.items.some((it) => it.k === 'hyrox') && !day.items.some((it) => (it.k === 'commute' || it.k === 'run') && !it.opt) && !es.some(isRun) && !cycled(ds, es) && (filter === 'all' || filter === 'cycle');
      return chips + (bike ? `<span class="p k-cycle plan" title="계획 · 체육관까지 자전거 왕복"><span class="lf">Cycle ${CYCLE_KM}km</span><span class="ls">라이딩</span></span>` : ''); };
    // one day of the calendar: number, a chip per session (in the order they were done), a Cycle chip on a biked class day,
    // the start of Hyrox training and the end of the weight year, and that day's sleep and kcal together at the foot
    const dayCell = (dt, by, adj) => { if (adj) return '<span class="cal-d adj"></span>'; const ds = iso(dt); const es = by[ds] || []; const wd = dt.getDay(); const r = dayRec[ds] || {}; const sl = mins(r.sleep);
      const cyc = cycled(ds, log.filter((e) => e.date === ds)) && (filter === 'all' || filter === 'cycle');
      const hol = holiday(ds);
      const cls = ['cal-d', hol && 'hol', ds === TODAY && 'today', ds > TODAY && 'future', (es.length || cyc) && 'has', !es.length && planD && planChips(ds) && 'planned', wd === 6 && 'sat', wd === 0 && 'sun'].filter(Boolean).join(' '); const mark = '';
      const meta = sl != null || r.kcal != null ? `<span class="cal-m num">${sl != null ? `<span class="sl${sl < 360 ? ' low' : ''}" title="수면 ${esc(r.sleep)}">${MOON}${esc(r.sleep)}</span>` : ''}${r.kcal != null ? `<span class="kc" title="섭취 ${n0(r.kcal)}kcal">${FORK}${n0(r.kcal)}</span>` : ''}</span>` : '';
      const pc = planChips(ds);
      const chips = es.map(tag).join('') + pc + (cyc ? `<span class="p k-cycle" title="체육관까지 자전거 왕복"><span class="lf">Cycle ${CYCLE_KM}km</span><span class="ls">라이딩</span></span>` : '');
      const inner = `<span class="cal-top"><span class="dn num">${dt.getDate()}</span>${hol ? `<span class="hol-n" title="${esc(hol)}">${esc(hol)}</span>` : ''}</span>${mark}<span class="cal-ps">${chips}</span>${meta}`;
      return !adj && es.length ? `<a class="${cls}" href="#d-${ds}" data-day="${ds}">${inner}</a>` : `<span class="${cls}">${inner}</span>`; };
    // the month's numbers: days trained, days (and for runs times and kilometres) per kind, average sleep and food
    const stats = (ym, rows) => { const inM = rows.filter((e) => e.date.slice(0, 7) === ym && !ahead(e) && e.session !== 'Core');
      const daysOf = (k) => new Set(inM.filter((e) => kindOf(e) === k).map((e) => e.date)).size;
      const runs = inM.filter(isRun); const km = runs.reduce((t, e) => t + (Number(e.km) || 0), 0);
      const [y, m] = ym.split('-').map(Number); const dates = []; for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) dates.push(`${ym}-${pad(d)}`);
      const cyc = filter === 'all' || filter === 'cycle' ? dates.filter((d) => cycled(d, log.filter((e) => e.date === d))).length : 0;
      const trained = new Set(inM.map((e) => e.date).concat(dates.filter((d) => cyc && cycled(d, log.filter((e) => e.date === d))))).size;
      const recs = dates.map((d) => dayRec[d]).filter(Boolean); const sl = recs.map((r) => mins(r.sleep)).filter((v) => v != null); const kc = recs.filter((r) => r.kcal != null).map((r) => r.kcal);
      const it = (cls, l, v) => `<span class="cs ${cls}"><i></i>${l} <b class="num">${v}</b></span>`;
      return `<div class="cal-stats"><span class="cs-g">${it('k-hyrox', NAMES.hyrox, `${daysOf('hyrox')}일`)}${it('k-run', NAMES.run, `${new Set(runs.map((e) => e.date)).size}회${km ? ` (${km.toFixed(1)}km)` : ''}`)}${it('k-weights', NAMES.weights, `${daysOf('weights')}일`)}${cyc ? it('k-cycle', 'Cycle', `${cyc}회 (${(cyc * CYCLE_KM).toFixed(1)}km)`) : ''}</span>`
        + `<span class="cs-g sub"><span class="cs">운동한 날 <b class="num">${trained}일</b></span><span class="cs">평균 수면 <b class="num">${sl.length ? hm(avgOf(sl)) : '–'}</b></span><span class="cs">평균 섭취 <b class="num">${kc.length ? `${n0(Math.round(avgOf(kc)))}kcal` : '–'}</b></span></span></div>`; };
    const cal = (ym, rows) => { const [y, mo] = ym.split('-').map(Number); const first = new Date(y, mo - 1, 1), last = new Date(y, mo, 0);
      const by = {}; rows.filter((e) => e.session !== 'Core').slice().sort((a2, b2) => (a2.date < b2.date ? -1 : a2.date > b2.date ? 1 : 0)).forEach((e) => { (by[e.date] = by[e.date] || []).push(e); });
      // file order within a day is the order things were done; the sort above is stable, so it keeps it
      const start = addDays(first, -first.getDay()); const end = addDays(last, 6 - last.getDay()); let cells = '';      // weeks run Sunday to Saturday
      for (let dt = start; dt <= end; dt = addDays(dt, 1)) cells += dayCell(dt, by, dt.getMonth() !== mo - 1);
      const lo = minYM(), hi = maxYM();
      const notes = [];
      return `<div class="calbox"><div class="cal-head"><button class="cal-nav" type="button" data-go="-1" aria-label="이전 달"${ym <= lo ? ' disabled' : ''}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h3 class="cal-title">${ymText(ym)}</h3>
          <button class="cal-nav" type="button" data-go="1" aria-label="다음 달"${ym >= hi ? ' disabled' : ''}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>${ym !== TODAY.slice(0, 7) ? '<button class="btn line sm cal-today" type="button" data-go="0">이번 달</button>' : ''}</div>
        ${stats(ym, rows)}
        <div class="cal"><div class="cal-w">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w, i) => `<span${i === 6 ? ' class="sat"' : i === 0 ? ' class="sun"' : ''}>${w}</span>`).join('')}</div><div class="cal-g">${cells}</div>
        <div class="cal-lg"><span class="m">${MOON}수면 <em class="low">· 주황은 6시간 미만</em></span><span class="m">${FORK}섭취 kcal</span></div></div>
        ${notes.length ? `<p class="cal-note">${notes.join('<br>')}</p>` : ''}</div>`; };
    const minYM = () => (log.length ? log.reduce((m, e) => (e.date < m ? e.date : m), TODAY).slice(0, 7) : TODAY.slice(0, 7));
    const maxYM = () => [log.reduce((m, e) => (e.date > m ? e.date : m), TODAY), ...(planD ? Object.keys(planD.days) : [])].reduce((m, d) => (d > m ? d : m)).slice(0, 7);
    const render = () => { const ws = words();
      const rows = log.filter((e) => e.session !== 'Core' && (filter === 'all' || kindOf(e) === filter) && (!ws.length || hit(hay(e), ws))).sort((a2, b2) => (a2.date < b2.date ? 1 : a2.date > b2.date ? -1 : 0));
      let out = '';
      if (ws.length) {          // searching: every match, newest first, under month headings
        const months = []; rows.forEach((e) => { const ym = e.date.slice(0, 7); let m = months[months.length - 1]; if (!m || m.ym !== ym) { m = { ym, rows: [] }; months.push(m); } m.rows.push(e); });
        out = months.map((m) => `<h3 class="srch-m">${ymText(m.ym)} <span class="num">${m.rows.length}건</span></h3>${days(m.rows, ws)}`).join('');
        out = out || `<p class="note" style="padding:24px 0">‘${esc(query)}’에 맞는 기록이 없어요.</p>`;
      } else {
        const inM = rows.filter((e) => e.date.slice(0, 7) === curYM);
        out = cal(curYM, rows) + `<div class="plate chart-card run-wk"><h3>Weekly Mileage <span class="muted" style="font-weight:500">· Last 12 weeks</span></h3><div class="now num" id="nowR"></div><div class="chart" id="chR"></div>
          <p class="note coach" id="noteR"></p></div>` + (inM.length ? `<section class="mo-log" id="moLog"><h3 class="mo-log-h">${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+curYM.slice(5) - 1]} Training Log</h3><div class="mo-b">${days(inM, ws)}</div></section>`
          : curYM > TODAY.slice(0, 7) ? '' : `<p class="note" style="margin-top:16px">${+curYM.slice(5)}월에는 적힌 운동 기록이 없어요.</p>`);
      }
      list.innerHTML = out;
      if (!ws.length) planP.then((pl) => { const n = $('#nowR'), c = $('#chR'); if (pl && n && c) runWeeks(n, c, pl, log.filter((e) => !ahead(e)), $('#noteR')); });
    };
    // month arrows, "이번 달", a swipe on the calendar; a day opens the folded log at that day
    const go = (n) => { const lo = minYM(), hi = maxYM(); const next = n === 0 ? TODAY.slice(0, 7) : ymAdd(curYM, n); if (next < lo || next > hi) return; curYM = next; render(); };
    if (!list._cal) { list._cal = true;
      list.addEventListener('click', (ev) => { const nb = ev.target.closest('[data-go]'); if (nb) { go(+nb.dataset.go); return; }
        const dc = ev.target.closest('a.cal-d[data-day]'); if (!dc) return; ev.preventDefault(); 
        const row = document.getElementById(`d-${dc.dataset.day}`); if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'start' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); } });
      let x0 = null, y0 = null;
      list.addEventListener('touchstart', (ev) => { if (!ev.target.closest('.cal')) { x0 = null; return; } x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; }, { passive: true });
      list.addEventListener('touchend', (ev) => { if (x0 == null) return; const dx = ev.changedTouches[0].clientX - x0, dy = ev.changedTouches[0].clientY - y0; x0 = null;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1); }, { passive: true }); }
    render();
    planP.then((pl) => { if (pl && !planD) { planD = pl; if (!words().length) render(); } });
    document.querySelectorAll('#logFilter button').forEach((b) => { b.onclick = () => { filter = b.dataset.f; document.querySelectorAll('#logFilter button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); render(); }; });
    let timer; search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { query = search.value.trim(); render(); }, 150); };
    if (!canWrite()) { $('#logNew').hidden = true; const lt = $('.log-top'); if (lt) lt.style.display = 'none'; }
    if (LOCAL && !token()) $('#logPreview').hidden = false;
    $('#logNew').onclick = () => open(null); $('#logCancel').onclick = () => { $('#logFormWrap').hidden = true; };
    const change = async (mutate, message) => { try { all = await save('log', mutate, message); log = live(all); render(); } catch (e) { alert(e.message); } };
    list.onclick = (ev) => { const ed = ev.target.closest('[data-edit]'), del = ev.target.closest('[data-del]');
      if (ed) open(log.find((e) => e.id === ed.dataset.edit));
      if (del && confirm('이 기록을 지울까요?\n휴지통으로 옮겨지고, 목록 맨 아래 휴지통에서 되살릴 수 있어요.')) change((arr) => { const x = arr.find((e) => e.id === del.dataset.del); if (x) x.deleted = TODAY; return arr; }, `log: trash ${del.dataset.del}`); };
    form.onsubmit = async (ev) => { ev.preventDefault(); const btn = $('#logSave'); const k = kind();
      const dur = parseDur(f.minutes.value); if (f.minutes.value.trim() && dur == null) { msg.textContent = '시간은 37:54 처럼 분:초로 적어주세요.'; return; }
      btn.disabled = true; msg.textContent = '저장하는 중…';
      const e = { id: editing || `e${Date.now().toString(36)}`, date: f.date.value, session: f.session.value };
      if (k !== 'run' && f.format.value) e.format = f.format.value;
      if (dur != null) e.minutes = dur;
      ['km', 'rpe', 'avg_hr', 'max_hr'].forEach((n) => { if (n === 'km' && k !== 'run') return; const v = numOrNull(f[n].value); if (v != null) e[n] = v; });
      ['pace', 'workout', 'notes', 'result'].forEach((n) => { if ((n === 'pace' && k !== 'run') || (n === 'result' && (k === 'run' || k === 'weights'))) return; const v = f[n].value.trim(); if (v) e[n] = v; });
      if (k === 'run' && !e.pace && e.km > 0 && e.minutes > 0) e.pace = durClock(e.minutes / e.km);
      const now = vals(); const changed = FIELDS.filter((n) => now[n] !== base[n]); const wasNew = !editing;
      try { all = await save('log', (arr) => { const i = arr.findIndex((x) => x.id === e.id);
          if (i < 0) arr.push(e);
          else { // an edit starts from the entry as it is stored now and changes only what was changed in the form;
            // a different session is a rewrite, so then every field follows the form
            const next = { ...arr[i] }; (changed.includes('session') ? FIELDS : changed).forEach((n) => { if (n in e) next[n] = e[n]; else delete next[n]; });
            if (e.pace && !now.pace && (changed.includes('km') || changed.includes('minutes'))) next.pace = e.pace;   // worked out only when distance or time was edited: a day of jog + sprints keeps no overall pace
            if (changed.includes('date')) delete next.approx; if (changed.includes('notes')) delete next.brief;
            arr[i] = next; }
          arr.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); return arr; }, `log: ${e.date} ${e.session}`); log = live(all);
        if (wasNew) draftDrop();
        msg.textContent = token() ? '저장했어요. 다른 사람에게 보이기까지 1분쯤 걸려요.' : '이 기기에만 저장했어요 (미리보기).'; $('#logFormWrap').hidden = true; render();
      } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; } };
    const h = decodeURIComponent(location.hash);
    if (h.startsWith('#edit=') && canWrite()) { const e = log.find((x) => x.id === h.slice(6)); if (e) open(e); }
    if (h.startsWith('#new') && canWrite()) { const [s, fm] = h.slice(5).split('~'); open(null, s && SESSIONS.includes(s) ? { session: s, format: fm } : null); }
    else if (h.startsWith('#new') && $('#keyBtn')) $('#keyBtn').click();
  }


  // Records: every day since the first record, newest first, with the form to add or fix a day.
  async function recordsPage() {
    let daily = await load('daily'); const [plan, log] = await Promise.all([load('plan').then(noBike), load('log').then(done)]); let body = await load('inbody');
    const form = $('#dayForm'), msg = $('#dayMsg'); const f = form.elements;
    const NUM = ['weight', 'kcal', 'carb', 'prot', 'fat'], TXT = ['bed', 'wake', 'note'], MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
    const OLD = { kcal: 2000, carb: 226, prot: 150, fat: 55 };          // the tracker's goals before this plan started
    const goalOf = (d) => plan.days[d] || OLD; const sleepGoal = mins(plan.targets.sleep);
    let ix = dayIndex(daily, log);
    const bar = (txt, p, cls = '') => `<span class="cellbar ${cls}" style="--p:${Math.round(Math.max(0, Math.min(100, p || 0)))}%">${txt}</span>`;
    const clip = (t, cls = '') => `<td class="clip d-only ${cls}" title="${esc(t)}">${esc(t)}</td>`;
    // Two tables, split where the Hyrox chapter began (the 11/22 race): Hyrox days show Hyrox | Running & Weight, the earlier
    // weight-training days show Weight | Cardio (Hyrox classes, runs, bike, stairs). Sleep, then body and food, then the workout on the right.
    const EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    function rowsFor(to, from, hy) { let out = '', month = '', count = 0;
      for (let dt = parse(to); iso(dt) >= from; dt = addDays(dt, -1)) { const ds = iso(dt); count++;
        if (ds.slice(0, 7) !== month) { month = ds.slice(0, 7); out += `<tr class="month-row"><td colspan="15">${month.slice(0, 4)}년 ${+month.slice(5)}월</td></tr>`; }
        const x = ix[ds] || { rec: null, hyrox: '', hyroxL: '', run: '', runL: '', cycle: '', weights: '', etc: '' }; const r = x.rec || {}; const g = goalOf(ds); const wd = dt.getDay(); const sl = mins(r.sleep);
        const ml = r.meals || {}; const snk = [ml.snack, ml.late].filter(Boolean).join(' · ');
        const mealsT = [['아침', ml.breakfast], ['점심', ml.lunch], ['저녁', ml.dinner], ['간식', snk]].filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(' · ');
        const noteT = [mealsT, r.note].filter(Boolean).join(' · '); const wt = [x.weights, x.etc].filter(Boolean).join(' · ');
        const kc = r.kcal == null ? '' : bar(n0(r.kcal), r.kcal / (g.kcal + 200) * 100, `g${r.kcal > g.kcal + 200 ? ' over2' : r.kcal > g.kcal ? ' over1' : ''}`);
        const mac = (k) => (r[k] == null ? '' : n0(r[k]));
        const dayLabel = `<b>${md(dt)}</b>`; const hol = holiday(ds); const wdCell = `<td class="wdc"><span class="wd ${wd === 0 || hol ? 'sun' : wd === 6 ? 'sat' : 'muted'}"${hol ? ` title="${esc(hol)}"` : ''}>${EN[wd]}</span></td>`;
        const w1 = hy ? x.hyroxL : x.weights, w2 = hy ? [x.runL, x.cycle, x.weights, x.etc].filter(Boolean).join(' · ') : [x.hyrox, x.runL, x.etc].filter(Boolean).join(' · ');
        const allT = [w1, w2].filter(Boolean).join(' · ');
        const kmRun = (x.log || []).filter(isRun).reduce((a, e) => a + (Number(e.km) || 0), 0);
        const shortT = [hy ? x.hyroxL : x.weights, hy ? '' : x.hyrox && 'Hyrox', kmRun ? `러닝 ${kmRun.toFixed(1)}km` : x.run && '러닝', hy && x.cycle && '라이딩', hy && x.weights && '웨이트', x.etc && '기타'].filter(Boolean).join(' · ');
        const part = (l, t) => (t ? `<div><b>${l}</b><span>${esc(t)}</span></div>` : '');
        const detail = part('Hyrox', hy ? x.hyroxL : x.hyrox) + part('Running', x.runFull) + part('Cycle', hy ? x.cycle : '') + part('Weight', wt) + part('Sleep', r.bed ? `${r.sleep || ''} (${r.bed} → ${r.wake || ''})` : '')
          + part('Nutrition', r.kcal != null ? `${n0(r.kcal)}kcal · 탄 ${r.carb ?? '–'}g · 단 ${r.prot ?? '–'}g · 지 ${r.fat ?? '–'}g` : '') + part('Note', noteT);
        out += `<tr><td class="num">${canWrite() ? `<button class="dbtn" type="button" data-edit="${ds}" title="이 날 기록 고치기" aria-label="${ds} 기록 고치기">${dayLabel}<span class="pen">${ICON_PEN}</span></button>` : dayLabel}</td>${wdCell}
          <td class="num gs sl">${sl == null ? '' : bar(esc(r.sleep), sl / sleepGoal * 100)}</td><td class="num muted d-only">${esc(r.bed || '')}</td><td class="num muted d-only">${esc(r.wake || '')}</td>
          <td class="num gs bw">${r.weight != null ? r.weight.toFixed(2) : ''}</td><td class="num kc">${kc}</td><td class="num d-only">${mac('carb')}</td><td class="num d-only">${mac('prot')}</td><td class="num d-only">${mac('fat')}</td>
          ${clip(w1, 'c gs')}${clip(w2, 'c')}<td class="m-only clip" title="${esc(allT)}">${esc(shortT)}</td>
          <td class="m-only"><button class="xp" type="button" aria-expanded="false" aria-label="${md(dt)} 자세히 보기">▾</button></td></tr>
          <tr class="more-row" hidden><td colspan="15" class="wrap">${detail || '<span class="muted">추가 기록 없음</span>'}</td></tr>`; }
      return { out, count }; }
    const tableOf = (body, hy) => `<div class="scroll-x"><table class="t days"><colgroup>${[7, 5, 6.5, 5.5, 5.5, 7, 8.5, 7, 7, 7, 17, 17.5].map((w) => `<col style="width:${w}%">`).join('')}</colgroup>
      <thead><tr class="grp"><th colspan="2"></th><th colspan="3" class="gs g-sl">Sleep</th><th colspan="5" class="gs g-nu">Body · Nutrition</th><th colspan="2" class="gs g-wo">Workout</th></tr>
      <tr><th>날짜</th><th>요일</th><th class="gs"><span class="dt">총수면</span><span class="mt">수면</span></th><th class="d-only">취침</th><th class="d-only">기상</th>
        <th class="gs">체중<small>kg</small></th><th>섭취<small>kcal</small></th><th class="d-only">탄수<small>g</small></th><th class="d-only">단백질<small>g</small></th><th class="d-only">지방<small>g</small></th>
        <th class="d-only gs">${hy ? 'Hyrox' : 'Weight'}</th><th class="d-only">${hy ? 'Running &amp; Weight' : 'Cardio'}</th><th class="m-only tl">운동</th><th class="m-only"></th></tr></thead>
      <tbody>${body || '<tr><td colspan="15" class="muted">기록이 없어요.</td></tr>'}</tbody></table></div>`;
    function table() {
      const first = daily.length ? daily[0].date : TODAY; const end = iso(addDays(parse(HYROX_START), -1));
      const a = rowsFor(TODAY, HYROX_START, true), b = first <= end ? rowsFor(end, first, false) : { out: '', count: 0 };
      const dot = (d) => d.replace(/-/g, '.');
      $('#dayCount').textContent = '';
      const rb = $('#recapBox'); if (rb) rb.remove();     // kept across a re-render, with its chart
      $('#dayList').innerHTML = `<h3 class="dl-h">Hyrox Training <span class="num">${dot(HYROX_START)} – ${dot(plan.race.date)}</span></h3>${tableOf(a.out, true)}`
        + (b.count ? `<h3 class="dl-h second">Weight Training <span class="num">2026.01.01 – ${dot(end)}</span></h3><div id="recapSlot"></div>${tableOf(b.out, false)}` : '');
      const slot = $('#recapSlot'); if (slot && rb) { slot.append(rb); if ($('#recapSec')) $('#recapSec').hidden = true; }
    }
    // The form remembers what it showed when it was filled. Saving writes only the fields changed since then, so a form left open
    // (or opened from an older copy) never blanks what another device saved in the meantime.
    const ALLF = NUM.concat(TXT, MEALS); const snap = () => { const o = {}; ALLF.forEach((k) => { o[k] = f[k].value.trim(); }); return o; }; let base = {};
    const fill = (d) => { const r = daily.find((x) => x.date === d) || {}; NUM.concat(TXT).forEach((k) => { f[k].value = r[k] ?? ''; }); MEALS.forEach((k) => { f[k].value = (r.meals && r.meals[k]) || ''; }); if (r.meals && r.meals.late) f.snack.value = [f.snack.value, r.meals.late].filter(Boolean).join(' · '); base = snap();
      const t = plan.days[d]; $('#dayTarget').textContent = t ? `이날 목표: ${n0(t.kcal)}kcal · 탄 ${t.carb}g · 단 ${t.prot}g · 지 ${t.fat}g` : ''; };
    const open = (d) => { f.date.value = d; fill(d); msg.textContent = ''; $('#dayFormWrap').hidden = false; $('#dayFormWrap').scrollIntoView({ block: 'center' }); };
    // Discipline: how many days were actually written down, and what they average
    const care = () => { const span = daily.length ? Math.round((parse(TODAY) - parse(daily[0].date)) / 864e5) + 1 : 0;
      const sl = daily.map((r) => mins(r.sleep)).filter((v) => v != null), kc = daily.filter((r) => r.kcal != null), bw = daily.filter((r) => r.weight != null), pr = daily.filter((r) => r.prot != null);
      const it = (l, v, sub) => `<span class="cs">${l} <b>${v}</b>${sub ? ` <span class="sub">${sub}</span>` : ''}</span>`;
      $('#careKv').innerHTML = it('수면 기록', `${sl.length}일`, sl.length ? `평균 ${hm(avgOf(sl))}` : '') + it('체중 기록', `${bw.length}일`, '')
        + it('식단 기록', `${kc.length}일`, kc.length ? `평균 ${Math.round(avgOf(kc.map((r) => r.kcal))).toLocaleString('en-US')}kcal` : '')
        + it('평균 단백질', pr.length ? `${Math.round(avgOf(pr.map((r) => r.prot)))}g` : '–', pr.length && bw.length ? `체중 1kg당 ${(avgOf(pr.map((r) => r.prot)) / avgOf(bw.map((r) => r.weight))).toFixed(1)}g` : ''); };
    // InBody: the latest measurement first, each number with its change since the one before; then every measurement as plain numbers
    // InBody (970 sheets only, the user's rule): the latest sheet first (the four main numbers, then the rest of the sheet,
    // each with its change since the last sheet that had it), then every sheet side by side.
    // Shown: the four main numbers, then score, visceral fat, BMI and BMR (the user's pick, 2026-11-27). Other sheet values stay in inbody.json, unshown.
    const BX = { weight: ['체중', 'kg', 1, 0], muscle: ['골격근량', 'kg', 1, 1], fat: ['체지방량', 'kg', 1, -1], fat_pct: ['체지방률', '%', 1, -1],
      score: ['인바디 점수', '점', 0, 1], vfa: ['내장지방', 'cm²', 1, -1], bmi: ['BMI', '', 1, 0], bmr: ['기초대사량', 'kcal', 0, 0] };   // label, unit, decimals, which way is better
    const bodyTable = () => { const rows = [...body].sort((a, b) => (a.date < b.date ? 1 : -1));
      const dot = (d) => { const p = parse(d); return `${p.getFullYear()}.${pad(p.getMonth() + 1)}.${pad(p.getDate())}`; };
      const val = (r, k) => (r[k] == null ? null : k === 'fat_pct' ? r[k] * 100 : r[k]);
      const fmt = (k, v) => (v == null ? '' : BX[k][2] === 0 ? Math.round(v).toLocaleString('en-US') : v.toFixed(BX[k][2]));
      const sg = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
      if (!rows.length) { $('#bodyNote').textContent = ''; $('#bodyTable').innerHTML = '<p class="note">측정 기록이 없어요.</p>'; return; }
      const [cur, prev] = rows;
      $('#bodyNote').textContent = '';
      // the change since the last earlier measurement that has this number (its date is named when it is not the one just before)
      const delta = (k) => { const v = val(cur, k); if (v == null) return null; const was = rows.slice(1).find((r) => val(r, k) != null); if (!was) return '첫 측정';
        const step = BX[k][2] === 3 ? 0.001 : BX[k][2] === 2 ? 0.01 : BX[k][2] === 0 ? 1 : 0.1; const d = Math.round((v - val(was, k)) / step) * step; const want = BX[k][3];
        const when = was !== prev ? ` <span class="muted">· ${md(parse(was.date))} 대비</span>` : '';
        if (Math.abs(d) < step / 2) return `직전과 같음${when}`;
        return `<span class="${!want ? '' : d * want > 0 ? 'd-good' : 'd-bad'}">${d > 0 ? '+' : '−'}${BX[k][2] === 0 ? Math.round(Math.abs(d)) : Math.abs(d).toFixed(BX[k][2])}${k === 'fat_pct' ? '%p' : BX[k][1]}</span>${when}`; };
      const tile = (k) => `<div class="tc"><span class="l">${BX[k][0]}</span><b class="v num">${fmt(k, val(cur, k))}<small>${BX[k][1]}</small></b><span class="s num">${delta(k)}</span></div>`;
      const more = ['score', 'vfa', 'bmi', 'bmr'].filter((k) => cur[k] != null);
      const SEG = [['la', '왼팔'], ['ra', '오른팔'], ['tr', '몸통'], ['ll', '왼다리'], ['rl', '오른다리']];
      const seg = cur.seg ? `<div class="body-box"><h4>부위별 근육 <span class="muted">· 표준 대비</span></h4><table class="t body-seg"><tbody>${SEG.filter(([k]) => cur.seg[k]).map(([k, n]) =>
        `<tr><td>${n}</td><td class="r num">${cur.seg[k][0].toFixed(2)}<small>kg</small></td><td class="r num">${cur.seg[k][1].toFixed(1)}<small>%</small></td></tr>`).join('')}</tbody></table></div>` : '';
      const side = cur.target != null ? `<div class="body-box"><h4>체중 조절 <span class="muted">· 결과지 권장</span></h4><dl class="body-dl"><dt>적정 체중</dt><dd class="num">${cur.target.toFixed(1)}<small>kg</small></dd><dt>지방 조절</dt><dd class="num">${sg(cur.fat_ctrl ?? 0)}<small>kg</small></dd><dt>근육 조절</dt><dd class="num">${sg(cur.muscle_ctrl ?? 0)}<small>kg</small></dd></dl></div>` : '';
      // every InBody 970 sheet side by side, oldest first: the only measurements the user compares
      const cmpKeys = ['weight', 'muscle', 'fat', 'fat_pct', 'score', 'vfa', 'bmi', 'bmr'].filter((k) => rows.some((r) => r[k] != null));
      const asc = [...rows].reverse();
      const cmp = rows.length > 1 ? `<h4 class="body-hist">InBody Records <span class="muted">(InBody 970)</span></h4><div class="scroll-x body-cmp"><table class="t body-all"><thead><tr><th></th>${asc.map((r) => `<th class="num">${dot(r.date)}</th>`).join('')}</tr></thead><tbody>${cmpKeys.map((k) =>
        `<tr${['weight', 'muscle', 'fat', 'fat_pct'].includes(k) ? ' class="key"' : ''}><td>${BX[k][0]} <small>${BX[k][1]}</small></td>${asc.map((r) => `<td class="num">${fmt(k, val(r, k))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
      $('#bodyTable').innerHTML = `${cmp}<p class="body-h">최근 측정 <b class="num">${dot(cur.date)}</b>${cur.device ? ` <span class="chip num">InBody ${esc(cur.device)}</span>` : ''}${prev ? `<span class="num">변화는 직전 측정(${dot(prev.date)}) 대비</span>` : ''}</p>
        <div class="tg-row n4 body-tc">${['weight', 'muscle', 'fat', 'fat_pct'].map(tile).join('')}</div>
        ${more.length ? `<div class="tg-row n4 body-tc more">${more.map(tile).join('')}</div>` : ''}
        ${seg || side ? `<div class="body-two">${seg}${side}</div>` : ''}`;
    };

    const bf = $('#bodyForm'); $('#bodyNew').hidden = !canWrite();
    $('#bodyNew').onclick = () => { bf.elements.date.value = TODAY; bf.hidden = false; }; $('#bodyCancel').onclick = () => { bf.hidden = true; };
    bf.onsubmit = async (ev) => { ev.preventDefault(); const e = bf.elements; const v = (k) => numOrNull(e[k].value); const m = $('#bodyMsg');
      if ([v('weight'), v('muscle'), v('fat'), v('fat_pct')].some((x) => x == null)) { m.textContent = '위의 네 칸은 숫자로 채워주세요.'; return; }
      const row = { date: e.date.value, device: '970', weight: v('weight'), muscle: v('muscle'), fat: v('fat'), fat_pct: Math.round(v('fat_pct') * 10) / 1000 };
      ['score', 'vfa', 'bmi', 'bmr'].forEach((k) => { if (v(k) != null) row[k] = v(k); });     // the rest of the sheet, when it is typed in
      m.textContent = '저장하는 중…';
      // a measurement already stored for that day keeps what this form does not ask for (segmental lean, phase angle...)
      try { body = await save('inbody', (arr) => { const had = arr.find((x) => x.date === row.date); if (had) Object.assign(had, row); else arr.push(row); arr.sort((x, y) => (x.date < y.date ? -1 : 1)); return arr; }, `inbody: ${row.date}`);
        m.textContent = ''; bf.hidden = true; bf.reset(); bodyTable(); } catch (err) { m.textContent = err.message; } };
    care(); bodyTable(); table(); f.date.value = TODAY; fill(TODAY);
    f.date.onchange = () => fill(f.date.value);
    if (!canWrite()) { $('#dayNew').hidden = true; }
    if (LOCAL && !token()) $('#dayPreview').hidden = false;
    $('#dayNew').onclick = () => open(TODAY); $('#dayCancel').onclick = () => { $('#dayFormWrap').hidden = true; };
    // a row opens to show everything written for that day; the date itself opens the form
    $('#dayList').onclick = (ev) => { const b = ev.target.closest('[data-edit]'); if (b) { open(b.dataset.edit); return; }
      // a row opens only on a phone, where bed, wake and the macros have no column of their own; on a wide screen everything is already in the row
      if (!matchMedia('(max-width: 640px)').matches) return;
      const tr = ev.target.closest('tbody tr'); if (!tr || tr.classList.contains('month-row') || tr.classList.contains('more-row')) return;
      const row = tr.nextElementSibling; row.hidden = !row.hidden; tr.classList.toggle('open', !row.hidden);
      const x = tr.querySelector('.xp'); if (x) { x.setAttribute('aria-expanded', String(!row.hidden)); x.textContent = row.hidden ? '▾' : '▴'; } };
    form.onsubmit = async (ev) => { ev.preventDefault(); const btn = $('#daySave'); const d = f.date.value;
      const now = snap(); const changed = ALLF.filter((k) => now[k] !== base[k]);
      if (!changed.length) { msg.textContent = '바뀐 내용이 없어요.'; return; }
      const bad = ['bed', 'wake'].find((k) => changed.includes(k) && now[k] && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(now[k]));
      if (bad) { msg.textContent = '시각은 1:30이나 23:40처럼 적어주세요.'; f[bad].focus(); return; }
      btn.disabled = true; msg.textContent = '저장하는 중…';
      // the time in bed, as the site works it out; a measured sleep (a watch) is shorter than that and is never overwritten here
      const span = (r) => { const b = mins(r.bed), w = mins(r.wake); return b != null && w != null ? (w - b + 1440) % 1440 : null; };
      try { daily = await save('daily', (arr) => { let r = arr.find((x) => x.date === d); if (!r) { r = { date: d }; arr.push(r); }
          const worked = r.sleep_src !== 'garmin' && (r.sleep == null || mins(r.sleep) === span(r));     // was the stored sleep worked out from bed and wake?
          changed.forEach((k) => { const v = now[k];
            if (NUM.includes(k)) { const n = numOrNull(v); if (n == null) delete r[k]; else r[k] = n; }
            else if (TXT.includes(k)) { if (v) r[k] = v; else delete r[k]; }
            else { r.meals = r.meals || {}; if (v) r.meals[k] = v; else delete r.meals[k]; if (k === 'snack') delete r.meals.late; } });
          if (r.meals && !Object.keys(r.meals).length) delete r.meals;
          if (worked && (changed.includes('bed') || changed.includes('wake'))) { const m = span(r); if (m == null) delete r.sleep; else r.sleep = hm(m); }
          arr.sort((a, b2) => (a.date < b2.date ? -1 : 1)); return arr; }, `daily: ${d}`);
        msg.textContent = token() ? '저장했어요. 다른 사람에게 보이기까지 1분쯤 걸려요.' : '이 기기에만 저장했어요 (미리보기).';
        ix = dayIndex(daily, log); table(); care(); if (f.date.value === d) fill(d);      // the form now shows the day as it is stored, other devices' fields included
      } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; } };

    if (location.hash === '#new' && canWrite()) open(TODAY); else if (location.hash === '#new' && $('#keyBtn')) $('#keyBtn').click();
    const view = (v) => { document.querySelectorAll('[data-view]').forEach((n) => { n.hidden = n.dataset.view !== v; });
      document.querySelectorAll('#recView button').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }); };
    document.querySelectorAll('#recView button').forEach((b) => { b.onclick = () => { view(b.dataset.v); history.replaceState(null, '', b.dataset.v === 'body' ? '#body' : location.pathname + location.search); }; });
    view(location.hash === '#body' ? 'body' : 'daily');
    const rc = weightRecap(log); const box = $('#recapBox');
    if (rc && box) { box.innerHTML = rc.html; rc.draw(); if (location.hash === '#wtRecap') $('#wtRecap').scrollIntoView(); }
  }

  chrome();
  // Pull down at the top of the page and let go to reload (on any touch screen: the page's sideways clip can stop Safari's own).
  if (matchMedia('(pointer: coarse)').matches) {
    const ptr = el('<div class="ptr" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg></div>');
    document.body.append(ptr); let y0 = null, dy = 0; const GO = 64;   // finger travel that triggers the reload
    window.addEventListener('touchstart', (e) => { y0 = window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    window.addEventListener('touchmove', (e) => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (window.scrollY > 0) { y0 = null; dy = 0; }
      const d = Math.min(GO * 1.3, dy); ptr.style.opacity = String(Math.min(1, dy / GO)); ptr.style.transform = `translateY(${d * 0.8 - 24}px)`; ptr.classList.toggle('ready', dy >= GO); }, { passive: true });
    window.addEventListener('touchend', () => { if (y0 == null) return; y0 = null;
      if (dy >= GO) { ptr.classList.remove('ready'); ptr.classList.add('spin'); ptr.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-3-6.7"/></svg>'; location.reload(); }
      else { ptr.style.opacity = '0'; ptr.style.transform = 'translateY(-40px)'; } }, { passive: true });
  }
  try { const v = Number(sessionStorage.getItem('site.synced')); if (v) { sessionStorage.removeItem('site.synced'); if (Date.now() - v < 60000) syncMsg('가민 기록을 가져왔어요.', true); } } catch { /* ignore */ }
  const run = { hub, training, plan: planPage, log: logPage, records: recordsPage }[PAGE];
  const fail = (e) => { console.error(e); const m = $('main'); if (m) m.prepend(el(`<div class="wrap"><div class="banner" style="margin-top:16px">기록을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요. (${esc(e.message)})</div></div>`)); };
  // After the background fetch: say so when the page is showing an older copy, or when the saved token no longer works.
  const notice = () => { if (PAGE === 'hub') return; const old = $('#syncNote'); if (old) old.remove(); let t = '';
    if (sync.auth) t = '이 기기에 넣어둔 토큰이 만료됐거나 권한이 없어요. 지금은 공개된 기록을 보여주고 있고, 저장은 되지 않아요. 오른쪽 위 열쇠 버튼에서 새 토큰을 넣어주세요.';
    else if (sync.stale) { let at = ''; try { const v = Number(localStorage.getItem('cache.v1.at')); if (v) { const d = new Date(v); at = `${md(d)} ${d.getHours()}:${pad(d.getMinutes())}에 `; } } catch { /* ignore */ }
      t = `연결이 불안정해서 새 기록을 받아오지 못했어요. ${at}받아둔 기록을 보여주고 있어요.`; }
    const m = $('main'); if (t && m) m.prepend(el(`<div class="wrap" id="syncNote"><div class="banner" role="status" style="margin:16px 0 0">${t}</div></div>`)); };
  // The watch sync (tools/garmin_sync.py, hourly on GitHub) leaves a mark in data/garmin.json when its Garmin login stops working.
  // Only the owner can do anything about it, so only a device with a token shows the note.
  const garminNote = () => { if (PAGE !== 'training' || !token() || $('#garminNote')) return;
    fetch(`${ROOT}data/garmin.json?v=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).then((g) => { const m = $('main');
      if (g && g.error === 'auth' && m && !$('#garminNote')) m.prepend(el('<div class="wrap" id="garminNote"><div class="banner" role="status" style="margin:16px 0 0">Garmin 연결이 끊겨서 워치 기록이 자동으로 들어오지 않고 있어요. PC에서 Garmin 로그인 도구(tools/garmin_login.py)를 한 번 다시 실행하면 이어져요.</div></div>')); }).catch(() => { /* no note is fine */ }); };
  const typing = () => !!document.querySelector('#logFormWrap:not([hidden]), #dayFormWrap:not([hidden]), dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
  if (run) run().then(() => { performance.mark('site-drawn'); return Promise.all(pending.splice(0)); }).then((changed) => { settled = true; notice(); garminNote(); if (changed.some(Boolean) && !typing()) return run(); return null; }).catch(fail);
  // Every link inside the site carries this page's version, so the page it opens is fetched afresh and never an
  // older copy the browser still holds: all tabs then show the same menu, wording and behaviour.
  const stamp = (ev) => { const a = ev.target.closest && ev.target.closest('a[href]'); if (!a) return; let u; try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin !== location.origin || u.pathname.startsWith('/why-ions-compute') || (u.pathname === location.pathname && u.hash)) return;
    u.searchParams.set('v', VERSION); a.href = u.href; };
  document.addEventListener('click', stamp, true); document.addEventListener('auxclick', stamp, true);
  // Browsers keep each page for up to ten minutes. If the site has moved on since this copy was fetched, reload once to get the new one.
  fetch(`${ROOT}version.txt?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((v) => { const live = v.trim();
    if (live && live !== VERSION && !typing() && sessionStorage.getItem('site.reloaded') !== live) { sessionStorage.setItem('site.reloaded', live); location.reload(); } }).catch(() => {});
})();
