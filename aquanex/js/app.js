// AQUANEX — application shell: session, organization, routing, actions.

const App = (() => {
  const t = (k, v) => I18n.t(k, v);
  const esc = UI.esc;
  const S = API.state;
  let pendingAttendance = new Map();
  let currentSwimmer = null;
  let currentPayRows = [];
  let currentInvoices = [];
  let currentMessages = [];
  let currentReports = null;
  let currentPackages = [];
  let currentPassport = null;
  let lastRoute = '';
  let currentPeople = {};
  let currentAuditNames = {};
  let currentImportPreview = null;
  let currentImportText = '';
  let currentImportRows = [];
  const levelPicks = {};   // what the owner chose per level name, kept across re-renders

  const NAV = [
    { id: 'overview', icon: 'M3 12h4l2.5 6 3-12 2.5 6H21', staff: true },
    { id: 'groups', icon: 'M4 6h16M4 12h16M4 18h10', staff: true },
    { id: 'attendance', icon: 'M5 4h14v16H5zM8 2v4M16 2v4M8 12l2.5 2.5L16 9', staff: true },
    { id: 'timer', icon: 'M9 2h6M12 5a8 8 0 100 16 8 8 0 000-16zM12 9v4l3 2', staff: true },
    { id: 'quest', icon: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.2l5.9-.9z', staff: true },
    { id: 'schedule', icon: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M9 15h2M14 15h2', staff: true },
    { id: 'swimmers', icon: 'M12 4a3 3 0 100 6 3 3 0 000-6zM5 20c0-3.3 3.1-6 7-6s7 2.7 7 6', staff: true },
    { id: 'assess', icon: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.2l5.9-.9z', staff: true },
    { id: 'hours', icon: 'M12 8v4l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', staff: true },
    { id: 'payroll', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', staff: true, manage: true },
    { id: 'close', icon: 'M5 11V7a7 7 0 0114 0v4M5 11h14v9H5zM12 15v2', staff: true, manage: true },
    { id: 'export', icon: 'M12 3v12m0 0l-4-4m4 4l4-4M4 19h16', staff: true, manage: true },
    { id: 'import', icon: 'M12 21V9m0 0l-4 4m4-4l4 4M4 5h16', staff: true, manage: true },
    { id: 'setup', icon: 'M4 6h16M4 12h10M4 18h7M17 15l2 2 3-3', staff: true, owner: true },
    { id: 'packages', icon: 'M3 8l9-5 9 5-9 5-9-5zM3 8v8l9 5 9-5V8', staff: true },
    { id: 'payments', icon: 'M3 7h18v10H3zM3 11h18', staff: true, manage: true },
    { id: 'store', icon: 'M5 8h14l-1.2 12H6.2L5 8zM9 8V6.5a3 3 0 016 0V8', staff: true, parent: true },
    { id: 'renewals', icon: 'M4 12a8 8 0 108-8M4 4v4h4M12 8v4l3 2', staff: true, manage: true },
    { id: 'expenses', icon: 'M3 6h18M3 12h12M3 18h7M18 15v6M15 18h6', staff: true, manage: true },
    { id: 'reports', icon: 'M4 19V5M4 19h16M8 15l3-4 3 3 4-6', staff: true, cap: 'reports' },
    { id: 'inbox', icon: 'M4 6h16v12H4zM4 7l8 6 8-6', staff: true, cap: 'messages' },
    { id: 'audit', icon: 'M4 5h16M4 11h16M4 17h9M17 15l2 2 3-3', staff: true, owner: true },
    { id: 'settings', icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4', staff: true, cap: 'settings' },
    { id: 'team', icon: 'M8 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-2.8 2.7-5 6-5s6 2.2 6 5M17 11a3 3 0 100-6 3 3 0 000 6zM22 20c0-2.2-1.6-4-3.8-4.7', staff: true, cap: 'team' },
    { id: 'me', icon: 'M12 4a3 3 0 100 6 3 3 0 000-6zM5 20c0-3.3 3.1-6 7-6s7 2.7 7 6', self: true },
    { id: 'children', icon: 'M12 3l8 4v6c0 4.4-3.4 7.4-8 8-4.6-.6-8-3.6-8-8V7l8-4z', parent: true },
    { id: 'linkrequests', icon: 'M9 12l2 2 4-4M7 4h10a2 2 0 012 2v12a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2z', staff: true, manage: true },
  ];

  // the rail and the phone menu read as three jobs: running the club, money, administration
  const NAV_GROUPS = [
    { id: 'ops', ids: ['overview', 'schedule', 'groups', 'attendance', 'timer', 'quest', 'swimmers'] },
    { id: 'money', ids: ['packages', 'payments', 'expenses', 'store', 'renewals', 'reports', 'close'] },
    { id: 'admin', ids: ['inbox', 'linkrequests', 'audit', 'team', 'settings', 'children', 'me'] },
  ];

  function svg(path) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  }

  function navItems() {
    const staff = API.isStaff();
    const isParent = API.roles().includes('parent');
    const isSelf = !!S.hasSwimmer;
    const isOwner = API.roles().includes('owner');
    return NAV.filter((n) => {
      if (n.self) return isSelf;
      if (n.owner) return isOwner;
      if (n.cap) return API.can(n.cap);
      if (n.manage) return API.canManage();
      return (n.staff && staff) || (n.parent && isParent);
    });
  }

  function renderShell() {
    const items = navItems();
    const orgName = S.org?.name || 'AQUANEX';
    // thirteen flat rows are thirteen equal choices; headings turn them into three jobs
    const railButton = (n) => {
      const waiting = n.id === 'inbox' && S.inboxAwaiting ? `<span class="nav-badge">${esc(UI.num(S.inboxAwaiting))}</span>` : '';
      return `<button class="nav-item" data-route="${n.id}">${svg(n.icon)}<span>${esc(t('nav.' + n.id))}</span>${waiting}</button>`;
    };
    const placed = new Set();
    let railHtml = '';
    NAV_GROUPS.forEach((g) => {
      const list = g.ids.map((id) => items.find((n) => n.id === id)).filter(Boolean);
      if (!list.length) return;
      list.forEach((n) => placed.add(n.id));
      railHtml += `<div class="nav-group-label">${esc(t('nav.group.' + g.id))}</div>${list.map(railButton).join('')}`;
    });
    const rest = items.filter((n) => !placed.has(n.id));
    if (rest.length) railHtml += rest.map(railButton).join('');
    document.getElementById('rail-nav').innerHTML = railHtml;
    // the rail is longer than a laptop screen: bring the current screen's row into view
    // instead of leaving the reader on a list that looks like it ends early
    const here = document.querySelector('#rail-nav .nav-item.active');
    if (here) here.scrollIntoView({ block: 'nearest' });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = `#/${btn.dataset.route}`;
        if (location.hash === target) route();
        else location.hash = target;
      });
    });
    // a family account has one page; «المزيد» was a dead end, so it carries the two
    // sections they open it for
    if (!API.isStaff() && API.roles().includes('parent')) {
      const railNav = document.getElementById('rail-nav');
      const jump = (target, label, icon) => {
        const btn = document.createElement('button');
        btn.className = 'nav-item';
        btn.dataset.portal = target;
        btn.innerHTML = `${svg(icon)}<span>${esc(label)}</span>`;
        btn.addEventListener('click', () => {
          if (location.hash !== '#/children') location.hash = '#/children';
          document.getElementById('rail').classList.remove('open');
          setTimeout(() => {
            const el = document.getElementById(target);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 600);
        });
        railNav.appendChild(btn);
      };
      jump('portal-invoices', t('portal.invoices'), 'M3 7h18v10H3zM3 11h18');
      jump('portal-messages', t('portal.messages'), 'M4 6h16v12H4zM4 7l8 6 8-6');
    }
    document.getElementById('org-name').textContent = orgName;
    document.getElementById('org-locale').textContent = t((S.org?.locale || 'ar') === 'en' ? 'common.english' : 'common.arabic');
    document.getElementById('user-name').textContent = S.session?.user?.email || '';
    const myRoles = API.roles();
    const primaryRole = ['owner', 'manager', 'coach', 'parent'].find((r) => myRoles.includes(r))
      || (S.hasSwimmer ? 'swimmer' : (myRoles[0] || ''));
    document.getElementById('user-role').textContent = primaryRole ? t('roles.' + primaryRole) : '';
    document.querySelectorAll('.lang-toggle button').forEach((b) => {
      b.classList.toggle('on', b.dataset.lang === I18n.locale());
    });
    renderBottomNav();
  }

  // a row menu is a popover: a tap anywhere outside it puts it away
  document.addEventListener('click', (e) => {
    document.querySelectorAll('details.row-menu[open]').forEach((d) => {
      if (!d.contains(e.target)) d.open = false;
    });
  });

  // the attendance sheet takes the page with it: the same scrim as «المزيد», and a locked body
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d || !d.classList || !d.classList.contains('att-more')) return;
    document.body.classList.toggle('att-sheet-open', !!d.open);
  }, true);
  document.addEventListener('click', (e) => {
    const d = e.target.closest && e.target.closest('details.att-more[open]');
    if (d && e.target === d) d.open = false;   // a tap on the scrim puts it away
  });

  // phones get five destinations at the bottom: the four daily ones and the rest of the rail
  const BOTTOM_IDS = ['overview', 'attendance', 'swimmers', 'payments', 'children', 'me', 'groups', 'schedule', 'packages', 'reports'];
  function renderBottomNav() {
    const host = document.getElementById('bottom-nav');
    if (!host) return;
    const allowed = navItems().map((n) => n.id);
    const picks = BOTTOM_IDS.filter((id) => allowed.includes(id)).slice(0, 4);   // four plus «المزيد»
    const items = picks.map((id) => {
      const n = NAV.find((x) => x.id === id);
      return `<button class="bn-item" data-route="${id}">${svg(n.icon)}<span>${esc(t('nav.' + id))}</span></button>`;
    });
    items.push(`<button class="bn-item" id="bn-more">${svg('M4 7h16M4 12h16M4 17h16')}<span>${esc(t('nav.more'))}</span></button>`);
    // a family account has one destination plus «المزيد»; a single lonely bar reads as broken
    host.style.display = picks.length < 1 ? 'none' : '';
    host.style.gridTemplateColumns = `repeat(${items.length}, 1fr)`;
    host.innerHTML = items.join('');
    host.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = `#/${btn.dataset.route}`;
        if (location.hash === target) route();
        else location.hash = target;
      });
    });
    const more = host.querySelector('#bn-more');
    if (more) more.addEventListener('click', openMoreSheet);
    setActiveBottom((location.hash.replace(/^#\/?/, '') || 'overview').split('/')[0]);
  }

  // one menu on a phone, grouped the same way as the rail: the burger beside it opened the
  // same drawer, which made two doors to one room
  function openMoreSheet() {
    const sheet = document.getElementById('more-sheet');
    const body = document.getElementById('more-body');
    if (!sheet || !body) return;
    const items = navItems();
    body.innerHTML = NAV_GROUPS.map((g) => {
      const list = g.ids.map((id) => items.find((n) => n.id === id)).filter(Boolean);
      if (!list.length) return '';
      return `<div class="more-group"><div class="nav-group-label">${esc(t('nav.group.' + g.id))}</div>
        ${list.map((n) => `<button class="more-item" data-route="${n.id}">${svg(n.icon)}<span>${esc(t('nav.' + n.id))}</span></button>`).join('')}</div>`;
    }).join('');
    body.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeMoreSheet();
        const target = `#/${btn.dataset.route}`;
        if (location.hash === target) route();
        else location.hash = target;
      });
    });
    sheet.hidden = false;
    document.body.classList.add('more-open');
    requestAnimationFrame(() => sheet.classList.add('on'));
  }

  function closeMoreSheet() {
    const sheet = document.getElementById('more-sheet');
    if (!sheet) return;
    sheet.classList.remove('on');
    document.body.classList.remove('more-open');
    setTimeout(() => { sheet.hidden = true; }, 180);
  }

  function bindMoreSheet() {
    const sheet = document.getElementById('more-sheet');
    if (!sheet) return;
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet || e.target.closest('#more-close')) closeMoreSheet();
    });
    const out = document.getElementById('more-signout');
    if (out) out.addEventListener('click', () => {
      const real = document.getElementById('sign-out');
      if (real) real.click();
    });
  }

  function setActiveBottom(routeName) {
    document.querySelectorAll('#bottom-nav .bn-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === routeName);
    });
  }

  let lastRender = null;
  let currentScheduleGroups = [];
  let lastGoodRoute = '';   // the route and the data currently on screen, for repaint on resize

  function scheduleState() {
    if (!S._sch) S._sch = { offset: 0, filters: { branch: '', coach: '', group: '' } };
    return S._sch;
  }

  // one place that turns a group + a slot into the row the table wants
  const slotRow = (day, start, end) => ({ day_of_week: Number(day), starts_at: start, ends_at: end });

  function openSlotForm(group, slot, dayIndex) {
    const groups = (currentScheduleGroups || []).filter((g) => g.is_active !== false);
    if (!groups.length) { UI.toast(t('schedule.noGroups'), 'error'); return; }
    const editing = !!slot;
    const start = slot ? String(slot.starts_at).slice(0, 5) : '16:00';
    const end = slot && slot.ends_at ? String(slot.ends_at).slice(0, 5) : '17:00';
    const sh = from24(start); const eh = from24(end);
    const days = t('groups.days');
    UI.openModal({
      title: editing ? t('schedule.editSession') : t('schedule.addSession'),
      confirmLabel: t('common.save'),
      body: `
        <div class="field"><label>${esc(t('nav.groups'))}</label>
          <select class="select" name="group_id" ${editing ? 'disabled' : ''}>
            ${groups.map((g) => `<option value="${g.id}" ${group && g.id === group.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select></div>
        <div class="field"><label>${esc(t('groups.daysLabel'))}</label>
          <select class="select" name="day_of_week">
            ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<option value="${i}" ${Number(slot ? slot.day_of_week : dayIndex) === i ? 'selected' : ''}>${esc(days[i])}</option>`).join('')}
          </select></div>
        <div class="form-row">
          <div class="field"><label>${esc(t('schedule.from'))}</label>${timeSelects('ss', sh.h, sh.m, sh.p)}</div>
          <div class="field"><label>${esc(t('schedule.to'))}</label>${timeSelects('se', eh.h, eh.m, eh.p)}</div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`) || {}).value || '';
        const day = Number(val('day_of_week'));
        const a = readTime(modal, 'ss'); const b = readTime(modal, 'se');
        const startT = to24(a.h, a.m, a.p); const endT = to24(b.h, b.m, b.p);
        if (endT <= startT) { UI.toast(t('help.slotOrder'), 'error'); return; }
        const targetId = editing ? group.id : val('group_id');
        const target = groups.find((g) => g.id === targetId);
        if (!target) return;
        try {
          if (editing) await API.updateSlot(slot.id, slotRow(day, startT, endT));
          else await API.addSlots(target.id, [slotRow(day, startT, endT)]);
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function removeSlot(group, slot) {
    UI.openModal({
      title: t('schedule.deleteSession'),
      confirmLabel: t('common.delete'),
      danger: true,
      body: `<p>${esc(t('schedule.deleteAsk', { group: group.name, day: t('groups.days')[Number(slot.day_of_week)], time: UI.time(String(slot.starts_at).slice(0, 5)) }))}</p>`,
      onConfirm: async () => {
        try {
          await API.deleteSlot(slot.id);
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function skeleton() {
    const card = (h) => `<div class="card sk-card"><div class="sk sk-title"></div>${Array.from({ length: h })
      .map(() => '<div class="sk sk-line"></div>').join('')}</div>`;
    return `<div class="sk-wrap">
      <div class="sk sk-head"></div>
      <div class="grid grid-4">${card(3)}${card(3)}${card(3)}${card(3)}</div>
      <div class="grid grid-2">${card(6)}${card(6)}</div>
    </div>`;
  }

  function setActive(route) {
    document.querySelectorAll('.nav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
    // the rail scrolls on a laptop, so the current screen's row has to be brought into view;
    // otherwise the reader sees the top of a list that looks like it ends at the store
    const here = document.querySelector('#rail-nav .nav-item.active');
    if (here && here.scrollIntoView) here.scrollIntoView({ block: 'nearest' });
    setActiveBottom(route);
  }

  async function loadFor(route, param) {
    switch (route) {
      case 'overview': {
        const [swimmers, groups, attendance, payments, packages, members, alerts] = await Promise.all([
          API.swimmers(), API.groups(), API.attendance(), API.payments(200), API.packages(), API.members(),
          API.orgAlerts().catch(() => null),
        ]);
        return { swimmers, groups, attendance, payments, packages, members, alerts };
      }
      case 'close': {
        const month = S._closeMonth || UI.localISO().slice(0, 7);
        const summary = await API.periodSummary(month);
        return { month, summary };
      }
      case 'groups': {
        const [groups, branches, members, swimmers] = await Promise.all([
          API.groups(), API.branches(), API.members(), API.swimmers(),
        ]);
        return { groups, branches, members, swimmers, grpSort: S._grpSort || 'name', grpDir: S._grpDir || 'asc' };
      }
      case 'schedule': {
        const [groups, members, branches] = await Promise.all([API.groups(), API.members(), API.branches()]);
        const st = scheduleState();
        return { groups, members, branches, weekOffset: st.offset, filters: st.filters };
      }
      case 'attendance': {
        const [groups, swimmers, attendance, members] = await Promise.all([
          API.groups(), API.swimmers(), API.attendance(), API.members(),
        ]);
        const state = attendanceState();
        if (!state.group && groups.length) state.group = groups[0].id;
        // the day's own numbers ride along with the sheet: the office marks and reads in one place
        const day = await API.dailyReport(state.date).catch(() => null);
        return { groups, swimmers, attendance, members, day, selectedGroup: state.group, selectedDate: state.date };
      }
      case 'assess': {
        const [swimmers, members] = await Promise.all([API.swimmers(), API.members()]);
        const wanted = param || (swimmers[0] && swimmers[0].id) || null;
        const swimmer = swimmers.find((x) => x.id === wanted) || null;
        const payload = swimmer ? await API.assessmentPayload(swimmer.id) : null;
        const unknown = await API.unknownLevels().catch(() => []);
        const canAssess = API.roles().includes('owner') || API.roles().includes('manager');
        return { swimmers, members, swimmer, payload, unknown, canAssess, picks: levelPicks };
      }
      case 'hours': {
        const roles = API.roles();
        const month = S._hoursMonth || UI.localISO().slice(0, 7);
        const { from: mFrom, to: mTo } = API.monthBounds ? API.monthBounds(month) : { from: null, to: null };
        const [rows, membersAll, absences, groupsAll, report] = await Promise.all([
          API.coachHours(month), API.members(), API.coachAbsences(mFrom, mTo).catch(() => []),
          API.groups().catch(() => []), API.payrollReport(month).catch(() => null),
        ]);
        const me = (API.state.session && API.state.session.user) || {};
        const boss = roles.includes('owner') || roles.includes('manager');
        const coaches = membersAll.filter((m) => m.is_active && ['owner', 'manager', 'coach'].includes(m.role));
        return {
          rows, members: membersAll, month, today: UI.localISO(), absences, groups: groupsAll, report,
          coaches: boss ? coaches : coaches.filter((m) => m.user_id === me.id),
          canApprove: roles.includes('owner'),
        };
      }
      case 'setup': {
        const [branches, packages, groups, membersAll] = await Promise.all([
          API.branches(), API.packages(), API.groups(), API.members(),
        ]);
        return { step: S._setupStep || 1, org: S.org || {}, branches, packages, groups,
                 members: membersAll.filter((m) => m.is_active) };
      }
      case 'import': {
        const roles = API.roles();
        return {
          canImport: roles.includes('owner') || roles.includes('manager'),
          preview: currentImportPreview,
          text: currentImportText,
        };
      }
      case 'export': {
        const roles = API.roles();
        return { canExport: roles.includes('owner') || roles.includes('manager') };
      }
      case 'payroll': {
        const roles = API.roles();
        const month = S._payMonth || UI.localISO().slice(0, 7);
        const [report, membersAll] = await Promise.all([API.payrollReport(month), API.members()]);
        return { report, members: membersAll, month, canEdit: roles.includes('owner') || roles.includes('manager') };
      }
      case 'swimmers': {
        const [swimmers, groups, members] = await Promise.all([API.swimmers(), API.groups(), API.members()]);
        const savedGroup = localStorage.getItem('aquanex.swGroup') || '';
        const wanted = param || savedGroup || '';
        return { swimmers, groups, members, filterGroup: groups.some((g) => g.id === wanted) ? wanted : null, swSort: S._swSort || 'name', swDir: S._swDir || 'asc', swBalance: S._swBalance || '' };
      }
      case 'swimmer': {
        const [swimmers, attendance, payments, groups, members] = await Promise.all([
          API.swimmers(), API.attendance(), API.payments(), API.groups(), API.members(),
        ]);
        const swimmer = swimmers.find((s) => s.id === param);
        if (!swimmer) throw new Error('swimmer_not_found');
        currentSwimmer = swimmer;
        const states = await API.subscriptionStates().catch(() => []);
        return { swimmer, attendance, payments, groups, members, states };
      }
      case 'swimiq': {
        // one swimmer, their own times: the same rows the passport reads
        const swimmer = await API.swimmerOne(param);
        const marks = await API.marks(param);
        return { swimmer, marks };
      }
      case 'timer': {
        // the coach's set: the swimmers who can be timed
        const swimmers = await API.swimmers();
        return { swimmers };
      }
      case 'quest': {
        // no id: pick a swimmer first, so the menu link is never a dead end
        if (!param) {
          const swimmers = await API.swimmers();
          return { swimmers };
        }
        // one swimmer's path, from the club's own evaluation
        const swimmer = await API.swimmerOne(param);
        const payload = await API.assessmentPayload(param);
        // ?cert=1 asks the database for the certificate, not the screen
        const certQs = location.hash.split('?')[1] || '';
        const wantCert = /(?:^|[?&])cert=1(?:&|$)/.test(certQs);
        const certFor = (/[?&]a=([0-9a-f-]{36})/.exec(certQs) || [])[1] || null;
        const cert = wantCert ? await API.questCertificate(param, certFor).catch(() => null) : null;
        const org = S.org || {};
        const branch = (swimmer.branch_id && (S.branches || []).find((b) => b.id === swimmer.branch_id))
          ? (S.branches.find((b) => b.id === swimmer.branch_id).name) : null;
        return { swimmer, payload, cert, org: { name: org.name, branch } };
      }
      case 'passport': {
        // ?design=card|dossier|certificate — three structures over the same rows
        const designParam = (location.hash.split('?')[1] || '');
        const design = /design=(card|dossier|certificate)/.exec(designParam);
        S._ppDesign = design ? design[1] : null;
        // one swimmer, their own sessions, their coach: the whole roster and every
        // attendance row in the academy were being fetched to show a single card
        // one request answers the whole card: six parallel round trips were ~700ms on a phone
        const payload = await API.passportPayload(param);
        const swimmer = payload.swimmer;
        const attendance = payload.attendance;
        const marks = payload.marks;
        const skills = payload.skills;
        const coachName = payload.coachName;
        const groups = swimmer.groups || [];
        const members = [];
        currentSwimmer = swimmer;
        const myAtt = attendance.filter((a) => a.swimmer_id === swimmer.id && a.status === 'present')
          .slice().sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)));
        const nthDate = {};
        [10, 25, 50, 100].forEach((n) => { if (myAtt[n - 1]) nthDate[n] = myAtt[n - 1].session_date; });

        // joined date = the earliest real evidence of the swimmer being here:
        // first subscription start or first recorded session. No guesswork, no "today".
        const joinedOn = [
          swimmer.subscription && swimmer.subscription.starts_on,
          myAtt.length ? myAtt[0].session_date : null,
        ].filter(Boolean).sort()[0] || null;
        // the family's own money: RLS decides what comes back, the filter keeps it to this swimmer
        const pays = (await API.payments(200).catch(() => []))
          .filter((p) => p.swimmer_id === swimmer.id);
        // a package name is the club's own words, so it has an English side; the passport
        // shows the one that matches the page
        const pkgs = await API.packages().catch(() => []);
        return { swimmer, attendance, groups, members, marks, skills, nthDate, coachName, joinedOn,
          payments: pays, packages: pkgs, design: S._ppDesign, orgName: S.org?.name || 'AQUANEX' };
      }
      case 'packages': {
        const [packages, swimmers, payments] = await Promise.all([API.packages(), API.swimmers(), API.payments()]);
        currentPackages = packages;
        // what each package actually brought in, counted from the payments themselves.
        // keyed by the package id: renaming a package must not move its money to another one
        const revenue = {};
        for (const pay of payments || []) {
          const sub = pay.subscriptions || {};
          const key = sub.package_id || (sub.packages && sub.packages.name);
          if (!key) continue;
          revenue[key] = (revenue[key] || 0) + Number(pay.amount || 0);
        }
        // how many live subscriptions ride on each package: archiving one must say so
        const subsByPackage = {};
        for (const sw of swimmers || []) {
          for (const sub of sw.subscriptions || []) {
            if (sub.status !== 'active' || !sub.package_id) continue;
            subsByPackage[sub.package_id] = (subsByPackage[sub.package_id] || 0) + 1;
          }
        }
        S._pkgSubs = subsByPackage;
        return { packages, swimmers, revenue, subsByPackage };
      }
      case 'payments': {
        const [payments, swimmers, refundRows] = await Promise.all([
          API.payments(), API.swimmers(), API.refunds().catch(() => []),
        ]);
        // a refund is shown on the payment it gives back, never as a payment of its own
        S.refundsByPayment = {};
        for (const r of refundRows) {
          (S.refundsByPayment[r.payment_id] = S.refundsByPayment[r.payment_id] || []).push(r);
        }
        return { payments, swimmers, refunds: refundRows, refundsByPayment: S.refundsByPayment, payFilter: payState(), payPeriod: payState().period || 'month', paySort: S._paySort || 'date', payDir: S._payDir || 'desc' };
      }
      case 'team': {
        const [members, invites, swimmers] = await Promise.all([API.members(), API.invites(), API.swimmers()]);
        const contacts = API.canManage() ? await API.memberContacts().catch(() => ({})) : {};
        return { members, invites, swimmers, contacts };
      }
      case 'audit': {
        const filter = auditState();
        const [membersAll, facets, swimmers, groups, packages] = await Promise.all([
          API.members(), API.auditFacets(), API.swimmers(), API.groups(), API.packages(),
        ]);
        // a name typed in the search box should find that person's actions, not just entities
        const needle = (filter.q || '').trim().toLowerCase();
        const actorIds = needle
          ? membersAll.filter((m) => String(m.full_name || '').toLowerCase().includes(needle)).map((m) => m.user_id)
          : [];
        const auditFilter = { ...filter };
        if (actorIds.length) { auditFilter.actorIds = actorIds; auditFilter.q = ''; }
        const audit = await API.audit(auditFilter);
        const members = membersAll;
        const people = {};
        for (const m of members) people[m.user_id] = m.full_name || m.role;
        // ids in the trail become names, so a delete line reads like a sentence
        const names = { swimmer_id: {}, group_id: {}, package_id: {}, branch_id: {}, coach_member_id: {} };
        for (const s of swimmers) names.swimmer_id[s.id] = s.full_name;
        for (const g of groups) names.group_id[g.id] = g.name;
        for (const p of packages) names.package_id[p.id] = p.name;
        for (const m of members) names.coach_member_id[m.id] = m.full_name;
        currentPeople = people;
        currentAuditNames = names;
        const whoSummary = await API.auditActorSummary(filter.from, filter.to).catch(() => []);
        return { audit, people, facets, auditFilter: filter, swimmerNames: names.swimmer_id, names, whoSummary };
      }
      case 'expenses': {
        const rows = await API.expenses().catch(() => []);
        return { expenses: rows, month: S._expMonth || UI.localISO().slice(0, 7) };
      }

      case 'store': {
        // a family reads the shelf and its prices; the office also reads the two logs
        const products = await StoreAPI.products();
        if (!API.canManage()) return { products };
        const [sales, moves, swimmers, members] = await Promise.all([
          StoreAPI.sales(100), StoreAPI.moves(100),
          API.swimmers().catch(() => []), API.members().catch(() => []),
        ]);
        const people = {};
        for (const m of members) people[m.user_id] = m.full_name || m.role;
        return { products, sales, moves, swimmers, members, people };
      }

      case 'renewals': {
        const [swimmers, history, packages] = await Promise.all([
          API.swimmers(), RenewalsAPI.history(60).catch(() => []), API.packages().catch(() => []),
        ]);
        const within = Number(S.renewWithin) === 30 ? 30 : 7;
        const prices = {};
        for (const pkg of packages) prices[pkg.id] = pkg.price;
        return { swimmers, history, within, prices, rows: RenewalsAPI.dueList(swimmers, within, prices) };
      }
      case 'reports': {
        const range = [1, 3, 12].includes(Number(S._repRange)) ? Number(S._repRange) : 1;
        const now = new Date();
        const iso = (d) => UI.localISO(d);
        const firstOf = (monthsBack) => new Date(now.getFullYear(), now.getMonth() - monthsBack, 1, 12);
        const customFrom = S._repFrom && UI.parseDmy(S._repFrom);
        const customTo = S._repTo && UI.parseDmy(S._repTo);
        const custom = !!(customFrom && customTo);
        const fromD = custom ? new Date(`${customFrom}T12:00:00`) : firstOf(range - 1);
        const toD = custom ? new Date(`${customTo}T12:00:00`) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 12);
        // the comparison period is the same span one month back: 1–26 against 1–26,
        // not a 26-day month against a full 30-day one
        const prevFromD = new Date(fromD.getFullYear(), fromD.getMonth() - 1, fromD.getDate(), 12);
        const prevToD = new Date(toD.getFullYear(), toD.getMonth() - 1, toD.getDate(), 12);
        const months = [];
        for (let i = 0; i < 12; i += 1) {
          const dd = new Date(now.getFullYear(), now.getMonth() - i, 1);
          months.push(`${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, '0')}`);
        }
        // one gated call per period: the screen no longer reads attendance/payments directly
        // the six-month chart is context, not the range: it needs the months around the range too
        const [cur, prevPayload, groups, swimmers, monthAtt, allExpenses] = await Promise.all([
          API.reportPayload(iso(fromD), iso(toD)),
          API.reportPayload(iso(prevFromD), iso(prevToD)).catch(() => ({ attendance: [], payments: [] })),
          API.groups(),
          API.swimmers(),
          API.attendance().catch(() => []),
          API.expenses().catch(() => []),
        ]);
        const attendance = cur.attendance || [];
        const payments = cur.payments || [];
        const prevAtt = prevPayload.attendance || [];
        const prevPay = prevPayload.payments || [];
        const swimmerMeta = {};
        for (const s of swimmers) {
          swimmerMeta[s.id] = {
            group: (s.groups || []).map((g) => g.name).join(' · '),
            age: UI.age(s.birth_date) || '',
            birth: s.birth_date || '',
            level: s.level || '',
          };
        }
        const balance = cur.balance || [];
        const states = cur.states || [];
        const compare = await API.branchCompare(iso(fromD), iso(toD)).catch(() => ({ branches: [] }));
        const rangeExpenses = (allExpenses || []).filter((e) => String(e.spent_on) >= iso(fromD) && String(e.spent_on) <= iso(toD));
        const data = { balance, states, range, custom, from: iso(fromD), to: iso(toD), months, attendance, payments, groups, compare, monthAtt, expenses: rangeExpenses,
          swimmerNames: Object.fromEntries(swimmers.map((s) => [s.id, s.full_name])), swimmerMeta,
          prev: { attendance: prevAtt, payments: prevPay } };
        currentReports = data;
        return data;
      }
      case 'me': {
        const [me, myStates] = await Promise.all([API.mySwimmer(), API.mySubscriptionStates().catch(() => [])]);
        if (!me) return { me: null, attendance: [], payments: [], myStates: [] };
        // a payment row on this screen opens the same invoice the parent portal shows,
        // so the invoice renderer needs the swimmer name and the period it covers
        const pays = (me.payments || []).map((p) => ({ ...p, swimmers: { full_name: me.full_name } }));
        currentInvoices = pays;
        return { me, attendance: me.attendance || [], payments: pays, myStates };
      }
      case 'settings': {
        const [org, branches, hours, perms] = await Promise.all([
          API.currentOrg(), API.branches(), API.branchHours().catch(() => []), API.rolePermissions().catch(() => []),
        ]);
        return { org, branches, hours, perms };
      }
      case 'perf':
      case 'notif':
      case 'coach':
      case 'children': {
        // the parent app: one swimmer card, their times, their notifications
        // mySwimmer() hands back the swimmer row itself; the screens want card.swimmer
        const [raw, messages, link, notifications, prefs] = await Promise.all([
          API.mySwimmer().catch(() => null), API.myMessages().catch(() => []),
          API.myLinkState().catch(() => ({ state: 'none', requests: [] })),
          API.myNotifications().catch(() => []), API.notificationPrefs().catch(() => null),
        ]);
        if (!raw) return { card: null, messages, notifications, prefs, marks: [], assessments: [], link };
        const card = raw ? { ...raw, swimmer: raw } : null;
        // the card only lists a live package. A parent still needs the one that just ended:
        // its remaining sessions and end date are what the home screen says out loud.
        if (card && !card.subscription && !(card.subscriptions || []).length) {
          const states = await API.mySubscriptionStates().catch(() => []);
          const own = (states || []).filter((x) => x.swimmer_id === card.swimmer.id)
            .sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)))[0];
          if (own) {
            card.subscription = {
              sessions_total: own.sessions_total, sessions_used: own.sessions_used,
              status: own.status, starts_on: own.starts_on,
              ends_on: own.ends_on_effective || own.ends_on, package: null, package_en: null,
            };
            card.subscriptions = [card.subscription];
          }
        }
        const marks = card && card.swimmer ? await API.marks(card.swimmer.id).catch(() => []) : [];
        const payload = card && card.swimmer
          ? (await API.assessmentPayload(card.swimmer.id).catch(() => null)) || {}
          : {};
        return { card, messages, notifications, prefs, marks, assessments: payload.history || [],
          levels: payload.levels || [], link };
      }
      case 'linkrequests': {
        const requests = await API.linkRequests().catch(() => []);
        return { requests };
      }
      case 'inbox': {
        // expiry is a date passing, so the box catches up on it once per visit
        await API.catchUpNotices().catch(() => 0);
        const [messages, notices] = await Promise.all([
          API.inbox(),
          API.subscriptionEvents(40).catch(() => []),
        ]);
        currentMessages = messages;
        // the counter on the rail is the number of families still waiting for an answer
        S.inboxAwaiting = messages.filter((m) => !m.reply_body).length;
        renderShell();
        return { messages, notices, inboxFilter: inboxState(), inboxTab: S._inboxTab || 'messages' };
      }
      default:
        return {};
    }
  }

  function payState() {
    if (!S._pay) S._pay = { q: '', method: '', month: '', period: 'month' };
    return S._pay;
  }

  function inboxState() {
    if (!S._inbox) S._inbox = { q: '', status: '' };
    return S._inbox;
  }

  function auditState() {
    if (!S._audit) S._audit = { entity: '', action: '', from: '', to: '', q: '', actor: '', page: 0, size: 25 };
    return S._audit;
  }


  // leaving attendance with marks that were never saved: ask in the product's own dialog
  function askLeaveUnsaved(onLeave) {
    UI.openModal({
      title: t('attendance.unsavedTitle'),
      confirmLabel: t('attendance.leave'),
      danger: true,
      body: `<p>${esc(t('attendance.unsavedLeave'))}</p>`,
      onConfirm: () => {
        pendingAttendance.clear();
        UI.closeModal();
        onLeave();
      },
    });
  }


  // the lane rope above the roster mirrors the row buttons, so every status change
  // redraws it in the same tick — one source of truth, no observer on the side
  function syncLane() {
    const segs = [...document.querySelectorAll('.lane-seg[data-swimmer]')];
    if (!segs.length) return;
    let done = 0;
    let present = 0;
    segs.forEach((seg) => {
      const id = seg.dataset.swimmer;
      const on = document.querySelector(`.att-btn[data-swimmer="${id}"].on-present, .att-btn[data-swimmer="${id}"].on-absent, .att-btn[data-swimmer="${id}"].on-excused`);
      const status = on ? on.dataset.status : 'none';
      seg.className = `lane-seg lane-${status}`;
      if (status !== 'none') done += 1;
      if (status === 'present') present += 1;
    });
    const summary = document.querySelector('.lane-summary');
    if (summary) summary.textContent = t('attendance.laneSummary', { done: UI.num(done), total: UI.num(segs.length), present: UI.num(present) });
  }

  function attendanceState() {
    if (!S._att) S._att = { group: null, date: UI.localISO() };
    return S._att;
  }

  // two directions: «أداء» for staff work, «مائي» for the family side
  function setDirection(routeName) {
    // the family side stays «مائي»: every page a non-staff user can reach,
    // plus the swimmer card they open from it. Staff work stays «أداء».
    // a passport opened by staff is a document they print, not a family page: switching the
    // whole app to the light direction for it made every screen behind it flash light
    const family = routeName === 'children' || routeName === 'me'
      || (routeName === 'passport' && !API.isStaff());
    const aqua = family || !API.isStaff();
    document.body.classList.toggle('theme-aqua', aqua);
    document.body.classList.toggle('theme-performance', !aqua);
  }

  function homeRoute() {
    if (API.isStaff()) return 'overview';
    if (API.roles().includes('parent')) return 'children';
    return 'me';
  }

  // a route is reachable only when the same rules that build the rail allow it
  function canRoute(name) {
    const item = NAV.find((n) => n.id === name);
    if (item) {
      if (item.self) return !!S.hasSwimmer;
      if (item.owner) return API.roles().includes('owner');
      if (item.cap) return API.can(item.cap);   // the rail's rule is the route's rule
      if (item.manage) return API.canManage();
      if (item.parent) return API.roles().includes('parent') || (!!item.staff && API.isStaff());
      return API.isStaff();
    }
    if (name === 'swimmer') return API.isStaff();
    if (name === 'swimiq') return API.isStaff();
    if (name === 'timer') return API.isStaff();
    if (name === 'quest') return API.isStaff();
    if (name === 'perf' || name === 'notif') return API.roles().includes('parent');
  if (name === 'coach') return API.roles().includes('parent') || API.isStaff();
  if (name === 'linkrequests') return API.canManage();
    if (name === 'passport') return !!S.hasSwimmer || API.isStaff() || API.roles().includes('parent');
    return false;
  }

  // a route that exists but is closed to this role is not the same as a route that does not exist
  function isKnownRoute(name) {
    return NAV.some((n) => n.id === name) || name === 'swimmer' || name === 'passport' || name === 'swimiq' || name === 'timer' || name === 'quest' || name === 'perf' || name === 'notif' || name === 'coach' || name === 'linkrequests';
  }

  function notFoundCard() {
    const home = homeRoute();
    const path = (location.hash || '').replace(/^#\/?/, '');
    const remembered = lastGoodRoute || (() => { try { return sessionStorage.getItem('aquanex.lastRoute') || ''; } catch (err) { return ''; } })();
    const order = [home, 'swimmers', 'groups', 'attendance', 'schedule', 'packages', 'payments', 'reports', 'inbox', 'team', 'audit', 'settings', 'me', 'children'];
    const links = order.filter((r, i, arr) => arr.indexOf(r) === i && isKnownRoute(r) && canRoute(r));
    return `<div class="nf-page">
      <div class="nf-mark" aria-hidden="true">404</div>
      <h1>${esc(t('errors.notFound'))}</h1>
      <p class="nf-text">${esc(t('errors.notFoundHint'))}</p>
      ${path ? `<p class="nf-path"><span class="muted small">${esc(t('errors.notFoundPath'))}</span> <code dir="ltr">#/${esc(path)}</code></p>` : ''}
      ${remembered && remembered !== path && isKnownRoute(remembered) && canRoute(remembered) ? `<div class="row" style="justify-content:center;margin-top:4px">
        <a class="btn" href="#/${esc(remembered)}">${esc(t('errors.backToLast', { page: t('nav.' + remembered) }))}</a>
      </div>` : ''}
      <div class="nf-search">
        <input class="input" data-role="nf-search" placeholder="${esc(t('errors.searchPlace'))}" aria-label="${esc(t('errors.searchPlace'))}">
      </div>
      <p class="small muted" data-role="nf-none" hidden>${esc(t('errors.noMatch'))}</p>
      <div class="nf-links" data-role="nf-results">
        ${links.map((r) => `<a class="btn ${r === home ? 'btn-primary' : ''}" data-route-label="${esc(t('nav.' + r))}" href="#/${r}">${esc(t('nav.' + r))}</a>`).join('')}
      </div>
    </div>`;
  }

  function noAccessCard() {
    const home = homeRoute();
    return `<div class="card"><div class="empty">
      <h3>${esc(t('errors.noAccess'))}</h3>
      <p class="muted">${esc(t('errors.noAccessHint'))}</p>
      <button class="btn btn-primary" onclick="location.hash='#/${home}'">${esc(t('nav.' + home))}</button>
    </div></div>`;
  }

  let routeSeq = 0;
  // a deep link can arrive before the session, the memberships and the org are in hand: until
  // they are, the guard has no role to judge, so it shows the loading sheet instead of a refusal
  let authReady = false;

  // a signed-in person must never be left staring at an empty shell: a blip is retried,
  // and a real failure says so on screen with a way out instead of a blank page
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  async function withRetry(fn, tries = 3) {
    let last;
    for (let i = 0; i < tries; i += 1) {
      try { return await fn(); } catch (err) {
        last = err;
        if (isAuthErr(err)) throw err;          // a dead session is not a network problem
        if (i < tries - 1) await sleep(500 * (i + 1));
      }
    }
    throw last;
  }

  function bootFailed(err) {
    const shell = document.getElementById('shell');
    const onboard = document.getElementById('onboard');
    const view = document.getElementById('view');
    if (onboard) onboard.classList.add('hidden');
    if (shell) shell.classList.remove('hidden');
    if (!view) return;
    const detail = (err && (err.message || err.error_description)) || '';
    view.innerHTML = `<div class="card"><div class="empty">
      <h3>${esc(t('boot.failed'))}</h3>
      <p class="muted small">${esc(t('boot.failedHint'))}</p>
      ${detail ? `<p class="small muted" style="opacity:.7">${esc(detail)}</p>` : ''}
      <div class="row" style="gap:8px;justify-content:center;margin-top:12px">
        <button class="btn btn-primary" data-action="boot-retry">${esc(t('boot.retry'))}</button>
        <button class="btn" data-action="boot-signout">${esc(t('boot.signout'))}</button>
      </div></div></div>`;
    const retry = view.querySelector('[data-action="boot-retry"]');
    if (retry) retry.addEventListener('click', () => { retry.disabled = true; start(); });
    const out = view.querySelector('[data-action="boot-signout"]');
    if (out) out.addEventListener('click', () => {
      sessionStorage.removeItem('aquanex.bounced');
      API.signOut().catch(() => {}).then(() => location.replace('index.html?signedout=1'));
    });
  }

  // the one entry point: boot, and whatever happens, the screen ends up saying something
  let starting = false;
  async function start() {
    if (starting) return;
    starting = true;
    // a hung request would otherwise leave the skeleton up forever
    const watchdog = setTimeout(() => { if (!authReady) bootFailed(new Error(t('boot.slow'))); }, 20000);
    try {
      await boot();
    } catch (err) {
      if (isAuthErr(err)) goSignIn();
      else bootFailed(err);
    } finally {
      clearTimeout(watchdog);
      starting = false;
    }
  }

  function paint(name, data) {
    const view = document.getElementById('view');
    if (name === 'overview') view.innerHTML = Views1.dashboard(data) + ViewsAdmin.alertsCard(data);
    else if (name === 'groups') view.innerHTML = Views1.groups(data);
    else if (name === 'attendance') view.innerHTML = Views1.attendance(data);
    else if (name === 'schedule') view.innerHTML = Views1.weekSchedule(data);
    else if (name === 'assess') view.innerHTML = Views2.assessment(data) + ViewsAdmin.skillEvidence(data);
    else if (name === 'swimmers') view.innerHTML = Views2.swimmers(data);
    else if (name === 'swimmer') {
      currentPayRows = (data.payments || []).filter((p) => p.swimmer_id === data.swimmer.id);
      view.innerHTML = Views2.swimmerProfile(data);
    }
    else if (name === 'packages') view.innerHTML = Views2.packages(data);
    else if (name === 'payments') {
      const f = data.payFilter || {};
      const q = (f.q || '').trim().toLowerCase();
      currentPayRows = (data.payments || []).filter((p) => {
        if (f.method && p.method !== f.method) return false;
        if (f.month && !String(p.paid_on).startsWith(f.month)) return false;
        if (!q) return true;
        const name2 = (p.swimmers?.full_name || '').toLowerCase();
        return name2.includes(q) || String(p.reference || '').toLowerCase().includes(q);
      });
      view.innerHTML = Views2.payments(data);
    }
    else if (name === 'quest') {
      // ?cert=1 is the certificate for a finished level, printed to PDF from the browser
      const wantCert = /(?:^|[?&])cert=1(?:&|$)/.test(location.hash.split('?')[1] || '');
      if (typeof Quest === 'undefined') {
        view.innerHTML = `<div class="empty"><h3>${esc(t('boot.failed'))}</h3></div>`;
      } else {
        view.innerHTML = Quest.render(data, { cert: wantCert, cert_row: data.cert });
        Quest.mount(view, data, { API, refresh: () => route() });
      }
    }
    else if (name === 'timer') {
      // the clock keeps its own state, so coming back to the screen finds the set still running
      if (typeof Timer === 'undefined') {
        view.innerHTML = `<div class="empty"><h3>${esc(t('boot.failed'))}</h3></div>`;
      } else {
        view.innerHTML = Timer.render(data);
        Timer.mount(view, data, { API, refresh: () => route() });
      }
    }
    else if (name === 'swimiq') {
      // the filters live in the hash, so a narrowed screen can be sent to someone
      const qs = (location.hash.split('?')[1] || '');
      const pick = (k) => {
        const m = new RegExp(`${k}=([^&]+)`).exec(qs);
        return m ? decodeURIComponent(m[1]) : '';
      };
      const opts = { stroke: pick('stroke') || 'all', distance: pick('distance') || '' };
      if (typeof SwimIQ === 'undefined') {
        view.innerHTML = `<div class="empty"><h3>${esc(t('boot.failed'))}</h3></div>`;
      } else {
        view.innerHTML = SwimIQ.render(data, { opts });
        for (const el of view.querySelectorAll('[data-iq]')) {
          el.addEventListener('change', () => {
            const stroke = (view.querySelector('[data-iq="stroke"]') || {}).value || 'all';
            const distance = (view.querySelector('[data-iq="distance"]') || {}).value || '';
            const parts = [];
            if (stroke !== 'all') parts.push(`stroke=${encodeURIComponent(stroke)}`);
            if (distance) parts.push(`distance=${encodeURIComponent(distance)}`);
            location.hash = `#/swimiq/${data.swimmer.id}${parts.length ? `?${parts.join('&')}` : ''}`;
          });
        }
      }
    }
    else if (name === 'passport') {
      // the merged page is the passport now; the three studies stay behind ?design=
      currentPassport = data;
      // a missing passport-designs.js must not take the page down: fall back to the older view
      const designs = typeof ViewsDesigns === 'undefined' ? null : ViewsDesigns;
      if (!designs) view.innerHTML = Views3.passport(data);
      else {
        const design = data.design && designs[data.design] ? data.design : 'merged';
        view.innerHTML = designs[design](data);
      }
    }
    else if (name === 'team') view.innerHTML = Views2.team(data) + Views2.invitesBlock(data);
    else if (name === 'hours') view.innerHTML = Views2.coachHours(data) + ViewsAdmin.absenceSection(data);
    else if (name === 'payroll') view.innerHTML = Views2.payroll(data);
    else if (name === 'export') view.innerHTML = Views2.exportData(data);
    else if (name === 'import') view.innerHTML = Views2.importSheet(data);
    else if (name === 'setup') view.innerHTML = Views2.setup(data);
    else if (name === 'audit') view.innerHTML = ViewsAdmin.auditWhoCard(data) + Views2.audit(data);
    else if (name === 'expenses') view.innerHTML = ViewsAdmin.expenses(data);
    else if (name === 'store') { view.innerHTML = ViewsStore.page(data); ViewsStore.bind(view, data); }
    else if (name === 'renewals') { view.innerHTML = ViewsRenewals.page(data); ViewsRenewals.bind(view, data); }
    else if (name === 'reports') view.innerHTML = Views2.reports(data) + ViewsAdmin.branchCompareCard(data);
    else if (name === 'close') view.innerHTML = ViewsAdmin.closeMonth(data);
    else if (name === 'me') view.innerHTML = Views2.me(data);
    else if (name === 'coach') {
      // the coach: the design's chat screen, answering from the guide and the club's rows
      if (typeof CoachApp === 'undefined') {
        view.innerHTML = `<div class="empty"><h3>${esc(t('boot.failed'))}</h3></div>`;
      } else {
        document.body.classList.add('pa-mode');
        view.innerHTML = CoachApp.render(data, { role: API.roles().includes('parent') ? 'parent' : 'coach' });
        CoachApp.mount(view, data, { API, refresh: () => route() });
      }
    }
    else if (name === 'children' || name === 'perf' || name === 'notif') {
      // the parent app, in the design Claude made: navy and gold, the time is the hero
      if (typeof ParentApp === 'undefined') {
        view.innerHTML = `<div class="empty"><h3>${esc(t('boot.failed'))}</h3></div>`;
      } else {
        const screen = name === 'perf' ? 'perf' : (name === 'notif' ? 'notif' : 'home');
        // the design is the whole screen: no rail, no top bar, its own bottom nav
        document.body.classList.add('pa-mode');
        // no swimmer yet: the waiting screen or the code field, never an empty home
        const link = data.link || { state: 'none' };
        if (!data.card && typeof ParentSignup !== 'undefined' && name === 'children' && link.state !== 'linked') {
          const state = link.state === 'pending' ? 'pending' : 'none';
          view.innerHTML = ParentSignup.render(state, { requests: link.requests || [] });
          ParentSignup.mount(view, state, {
            link: async (code) => { await API.requestGuardianLink(code); route(); },
            refresh: () => route(),
            signOut: () => API.signOut().then(() => location.replace('index.html')),
          });
        } else if (name === 'children' && link.state === 'linked' && !localStorage.getItem('aquanex.linkSeen') && typeof ParentSignup !== 'undefined') {
          // the approval just landed: say so once, with the swimmer's name, then the home
          const s0 = data.card && data.card.swimmer;
          const g0 = data.card && (data.card.groups || [])[0];
          view.innerHTML = ParentSignup.render('linked', {
            swimmer: s0, group: g0 ? [g0.name, g0.level].filter(Boolean).join(' · ') : (s0 && s0.level) || '',
          });
          ParentSignup.mount(view, 'linked', {});
          const go = view.querySelector('a.btn');
          if (go) go.addEventListener('click', () => {
            try { localStorage.setItem('aquanex.linkSeen', '1'); } catch (e) { /* private mode */ }
          });
        } else {
          view.innerHTML = ParentApp.render(data, { screen });
          ParentApp.mount(view, data, { API, refresh: () => route() });
        }
      }
    }
    else if (name === 'linkrequests') {
      if (typeof ViewsLinkRequests === 'undefined') {
        view.innerHTML = `<div class="empty"><h3>${esc(t('boot.failed'))}</h3></div>`;
      } else {
        view.innerHTML = ViewsLinkRequests.page(data);
        ViewsLinkRequests.bind(view, data, { API, refresh: () => route() });
      }
    }
    else if (name === 'inbox') view.innerHTML = Views2.inbox(data);
    else if (name === 'settings') view.innerHTML = Views2.settings(data);
    else {
      // unknown route: say so instead of silently pretending it is the overview
      view.innerHTML = `<div class="card"><div class="empty"><h3>${esc(t('errors.route_unknown'))}</h3>
        <p class="muted">${esc(t('errors.route_unknown_hint'))}</p>
        <button class="btn btn-primary" data-action="go" data-route="${homeRoute()}">${esc(t('nav.' + homeRoute()))}</button></div></div>`;
    }
  }

  // an expired or broken token is not a page error: it is a reason to sign in again
  const isAuthErr = (err) => {
    const code = String((err && err.code) || '');
    const msg = String((err && err.message) || err || '');
    return code === 'PGRST301' || code === '401' || /JWT expired|invalid claim|invalid jwt|Invalid login credentials/i.test(msg);
  };
  function goSignIn() {
    if (sessionStorage.getItem('aquanex.bounced') === '1') return;   // one bounce, never a loop
    sessionStorage.setItem('aquanex.bounced', '1');
    location.replace('index.html?expired=1');
  }

  async function route() {
    if (!authReady) {                           // the role is not resolved yet: this is loading, not a refusal
      const v = document.getElementById('view');
      if (v && !lastRender) v.innerHTML = skeleton();
      return;
    }
    const current = (location.hash.replace(/^#\/?/, '') || 'overview').split('/')[0];
    if (pendingAttendance.size && lastRoute === 'attendance' && current !== 'attendance') {
      const target = location.hash;
      location.hash = '#/attendance';
      askLeaveUnsaved(() => { pendingAttendance.clear(); location.hash = target; });
      return;
    }
    lastRoute = current;
    const seq = ++routeSeq;                     // only the newest navigation may paint
    const rawHash = location.hash.replace(/^#\/?/, '') || 'overview';
    const [hashPath, hashQuery] = rawHash.split('?');
    const hashParams = new URLSearchParams(hashQuery || '');
    const [name, param] = hashPath.split('/');
    setDirection(name);
    if (name === 'attendance' && hashParams.toString()) {
      const st = attendanceState();
      const g = hashParams.get('group');
      const d0 = hashParams.get('date');
      if (g) st.group = g;
      if (d0 && UI.parseDmy(d0)) st.date = UI.parseDmy(d0);
    }
    const view = document.getElementById('view');
    if (name === 'overview' && !API.isStaff()) {   // the default hash is not everyone's home
      location.replace(`#/${homeRoute()}`);
      return;
    }
    if (!isKnownRoute(name)) {                     // a typo or an old link: say so plainly
      setActive('');
      document.getElementById('rail').classList.remove('open');
      view.innerHTML = notFoundCard();
      lastRender = null;
      return;
    }
    if (!canRoute(name)) {                         // typed URL, not a nav click
      setActive('');
      document.getElementById('rail').classList.remove('open');
      view.innerHTML = noAccessCard();
      lastRender = null;
      return;
    }
    setActive(name);
    document.getElementById('rail').classList.remove('open');
    view.innerHTML = skeleton();
    try {
      const data = await loadFor(name, param);
      if (seq !== routeSeq) return;
      paint(name, data);
      lastRender = { name, param, data };
      lastGoodRoute = name;
      try { sessionStorage.setItem('aquanex.lastRoute', name); } catch (err) { /* private mode */ }
      bindView(name, data);
    } catch (err) {
      if (seq !== routeSeq) return;
      if (isAuthErr(err)) { goSignIn(); return; }
      view.innerHTML = `<div class="card"><div class="empty"><h3>${esc(t('common.error'))}</h3><p class="muted">${esc(UI.errorText(err))}</p>
        <button class="btn" onclick="App.route()">${esc(t('common.retry'))}</button></div></div>`;
    }
  }


  // ---- import: a CSV pasted from Excel, header row in Arabic or English ----
  const IMPORT_ALIASES = {
    child: ['child', 'name', 'الاسم', 'اسم الطفل', 'اسم السباح', 'اسم السبّاح', 'السباح', 'السبّاح'],
    guardian: ['guardian', 'parent', 'ولي الامر', 'ولي الأمر', 'اسم ولي الامر', 'اسم ولي الأمر'],
    phone: ['phone', 'mobile', 'tel', 'التليفون', 'الهاتف', 'الموبايل', 'رقم الموبايل', 'رقم الهاتف'],
    email: ['email', 'mail', 'الايميل', 'البريد', 'البريد الالكتروني', 'البريد الإلكتروني'],
    birth_date: ['birth_date', 'birth', 'dob', 'تاريخ الميلاد'],
    group: ['group', 'المجموعة'],
    package: ['package', 'الباقة'],
    level: ['level', 'المستوى'],
    gender: ['gender', 'النوع'],
  };

  function importSplit(line) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  }

  function parseImportCsv(text) {
    const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim().length);
    if (lines.length < 2) return [];
    const head = importSplit(lines[0]).map((h) => {
      const low = h.toLowerCase().trim();
      const key = Object.keys(IMPORT_ALIASES).find((k) => IMPORT_ALIASES[k].includes(low) || IMPORT_ALIASES[k].includes(h.trim()));
      return key || low;
    });
    return lines.slice(1).map((line) => {
      const cells = importSplit(line);
      const row = {};
      head.forEach((k, i) => { if (k) row[k] = cells[i] || ''; });
      return row;
    }).filter((r) => Object.values(r).some((v) => String(v).trim()));
  }

  // ---- export helpers: a CSV Excel opens without a fight (BOM + CRLF + quotes) ----
  function downloadFile(name, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function csvText(what, rows) {
    const cols = {
      swimmers: [['full_name', 'الاسم'], ['level', 'المستوى'], ['birth_date', 'تاريخ الميلاد'], ['gender', 'النوع'],
                 ['branch_name', 'الفرع'], ['group_name', 'المجموعة'], ['guardian_name', 'وليّ الأمر'],
                 ['guardian_phone', 'تليفون وليّ الأمر'], ['is_active', 'مفعّل']],
      payments: [['paid_on', 'تاريخ الدفع'], ['swimmer_name', 'السبّاح'], ['amount', 'المبلغ'], ['method', 'طريقة الدفع'],
                 ['package_name', 'الباقة'], ['reference', 'المرجع'], ['invoice_no', 'رقم الفاتورة'], ['note', 'ملاحظة']],
      attendance: [['session_date', 'تاريخ التمرين'], ['swimmer_name', 'السبّاح'], ['group_name', 'المجموعة'], ['status', 'الحالة']],
      subscriptions: [['swimmer_name', 'السبّاح'], ['package_name', 'الباقة'], ['sessions_total', 'إجمالي التمارين'],
                      ['sessions_used', 'التمارين المستخدمة'], ['starts_on', 'يبدأ في'], ['ends_on', 'ينتهي في'], ['status', 'الحالة']],
    }[what] || [];
    const head = cols.map((c) => csvCell(c[1])).join(',');
    const body = rows.map((r) => cols.map((c) => csvCell(r[c[0]])).join(',')).join('\r\n');
    return '\ufeff' + head + '\r\n' + body + '\r\n';
  }

  function bindView(name, data) {
    const view = document.getElementById('view');

    if (name === 'assess') {
      const sel = view.querySelector('[data-role="assess-swimmer"]');
      if (sel) sel.addEventListener('change', () => { location.hash = `#/assess/${sel.value}`; });
      view.querySelectorAll('[data-role="lvl-for"]').forEach((s2) => {
        s2.addEventListener('change', () => { levelPicks[s2.dataset.text] = s2.value; });
      });
    }

    if (name === 'import') {
      const f = view.querySelector('[data-role="import-file"]');
      if (f) f.addEventListener('change', () => {
        const file = f.files && f.files[0];
        if (!file) return;
        const ta = view.querySelector('[name=import-text]');
        if (String(file.name).toLowerCase().endsWith('.xlsx')) {
          // an xlsx is a zip of XML: read it here, no library and no server
          Xlsx.read(file).then((rows) => {
            if (ta) ta.value = Xlsx.toCsv(rows);
          }).catch(() => UI.toast(t('import.xlsxFailed'), 'error'));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (ta) ta.value = String(reader.result || '');
        };
        reader.readAsText(file);
      });
    }

    if (name === 'hours') {
      const m = view.querySelector('[data-role="hours-month"]');
      if (m) m.addEventListener('change', () => { S._hoursMonth = m.value; route(); });
    }

    if (name === 'close') {
      const m = view.querySelector('[data-role="close-month"]');
      if (m) m.addEventListener('change', () => { S._closeMonth = m.value; route(); });
    }

    if (name === 'payroll') {
      const m = view.querySelector('[data-role="payroll-month"]');
      if (m) m.addEventListener('change', () => { S._payMonth = m.value; route(); });
    }

    if (name === 'schedule') {
      currentScheduleGroups = data.groups || [];
      const st = scheduleState();
      const bind = (role, key) => {
        const sel = view.querySelector(`[data-role="${role}"]`);
        if (sel) sel.addEventListener('change', () => { st.filters[key] = sel.value; route(); });
      };
      bind('sch-branch', 'branch');
      bind('sch-coach', 'coach');
      bind('sch-group', 'group');
    }

    if (name === 'team') {
      view.querySelectorAll('.role-select').forEach((sel) => {
        sel.addEventListener('change', () => askRoleChange(sel));
      });
    }

    if (name === 'swimmers') {
      const clearBtn = view.querySelector('[data-action="sw-clear"]');
      if (clearBtn) clearBtn.addEventListener('click', () => {
        localStorage.removeItem('aquanex.swGroup');
        location.hash = '#/swimmers';
        route();
      });
      const balSel = view.querySelector('[data-role="sw-balance"]');
      if (balSel) balSel.addEventListener('change', () => { S._swBalance = balSel.value; route(); });
      const groupSel = view.querySelector('[data-role="sw-group"]');
      if (groupSel) groupSel.addEventListener('change', () => {
        localStorage.setItem('aquanex.swGroup', groupSel.value);
        location.hash = groupSel.value ? `#/swimmers/${groupSel.value}` : '#/swimmers';
        route();
      });
      const sort = view.querySelector('[data-role="sw-sort"]');
      if (sort) sort.addEventListener('change', () => { S._swSort = sort.value; S._swDir = 'asc'; route(); });
      const search = view.querySelector('[data-role="swimmer-search"]');
      if (search) {
        search.addEventListener('input', () => {
          const q = search.value.trim().toLowerCase();
          view.querySelectorAll('#swimmer-table tbody tr').forEach((tr) => {
            tr.classList.toggle('hidden', q && !tr.dataset.name.includes(q));
          });
        });
      }
    }

    if (name === 'settings') {
      const logoInput = view.querySelector('[data-role="org-logo"]');
      const box = view.querySelector('.logo-box');
      if (logoInput && box) {
        logoInput.addEventListener('change', () => {
          const file = logoInput.files && logoInput.files[0];
          if (!file) return;
          const nameEl = view.querySelector('[data-role="logo-name"]');
          if (nameEl) nameEl.textContent = file.name;
          const url = URL.createObjectURL(file);
          box.innerHTML = `<img src="${url}" alt="">`;
        });
      }
      const slugInput = view.querySelector('[name="slug"]');
      const help = slugInput && slugInput.parentElement.querySelector('.field-help');
      if (slugInput && help) {
        const base = help.textContent;
        let timer = null;
        slugInput.addEventListener('input', () => {
          const val = slugInput.value.trim().toLowerCase();
          clearTimeout(timer);
          if (!val || val === (S.org?.slug || '')) { help.textContent = base; help.className = 'field-help'; return; }
          timer = setTimeout(async () => {
            try {
              const free = await API.slugAvailable(val);
              help.textContent = free ? t('settings.slugFree') : t('settings.slugTaken');
              help.className = `field-help ${free ? 'ok' : 'bad'}`;
            } catch { help.textContent = base; help.className = 'field-help'; }
          }, 400);
        });
      }
    }

    if (name === 'payments') {
      const psort = view.querySelector('[data-role="pay-sort"]');
      if (psort) psort.addEventListener('change', () => { S._paySort = psort.value; route(); });
    }

    if (name === 'groups') {
      const gsort = view.querySelector('[data-role="grp-sort"]');
      if (gsort) gsort.addEventListener('change', () => { S._grpSort = gsort.value; S._grpDir = 'asc'; route(); });
    }

    if (name === 'reports') {
      const monthSel = view.querySelector('#report-month');
      if (monthSel) monthSel.addEventListener('change', () => { location.hash = `#/reports/${monthSel.value}`; });
      const csv = (rows) => {
        const body = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
        const blob = new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `aquanex-${data.month}-${csvName}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
      let csvName = 'report';
      const eg = view.querySelector('#export-groups');
      if (eg) eg.addEventListener('click', () => {
        csvName = 'attendance';
        const groups = data.groups || [];
        const rows = [[t('reports.group'), t('reports.count'), t('reports.present'), t('reports.absent'), t('reports.excused'), t('reports.rate')]];
        groups.forEach((g) => {
          const att = (data.attendance || []).filter((a) => a.group_id === g.id);
          if (!att.length) return;
          const p = att.filter((a) => a.status === 'present').length;
          const ab = att.filter((a) => a.status === 'absent').length;
          const ex = att.filter((a) => a.status === 'excused').length;
          rows.push([g.name, att.length, p, ab, ex, Math.round((p / att.length) * 100) + '%']);
        });
        csv(rows);
      });
      const em = view.querySelector('#export-methods');
      if (em) em.addEventListener('click', () => {
        csvName = 'payments';
        const rows = [[t('reports.method'), t('reports.count'), t('reports.total')]];
        ['cash', 'transfer'].forEach((m) => {
          const p = (data.payments || []).filter((x) => x.method === m);
          rows.push([t('payments.' + m), p.length, p.reduce((s2, x) => s2 + Number(x.amount || 0), 0)]);
        });
        rows.push([t('reports.total'), (data.payments || []).length, (data.payments || []).reduce((s2, x) => s2 + Number(x.amount || 0), 0)]);
        csv(rows);
      });
    }

    if (name === 'attendance') {
      const g = view.querySelector('[data-role="att-group"]');
      const d = view.querySelector('[data-role="att-date"]');
      // one path only: the hash is the address of the sheet, and route() reads it. Setting the
      // state and calling route() used to lose the change, because route() then overwrote the
      // state from the old hash — the field showed a new day and the sheet kept the old one.
      const goTo = (patch) => {
        const st = attendanceState();
        const groupId = patch.group !== undefined ? patch.group : st.group;
        const date = patch.date !== undefined ? patch.date : st.date;
        const next = `#/attendance?group=${groupId}&date=${date}`;
        const jump = () => {
          // marks typed for the day we are leaving must not travel to the day we open
          pendingAttendance.clear();
          if (location.hash === next) route();
          else location.hash = next;
        };
        if (pendingAttendance.size) { askLeaveUnsaved(jump); return; }
        jump();
      };
      if (g) g.addEventListener('change', () => goTo({ group: g.value }));
      if (d) d.addEventListener('change', () => {
        const iso = UI.parseDmy(d.value);
        if (!d.value.trim()) { d.classList.add('bad'); UI.toast(t('common.dateRequired'), 'error'); return; }
        if (!iso) { d.classList.add('bad'); UI.toast(t('common.badDate'), 'error'); return; }
        d.classList.remove('bad');
        goTo({ date: iso });
      });
    }

    if (view._clickHandler) view.removeEventListener('click', view._clickHandler);
    view._clickHandler = async (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const action = el.dataset.action;
      try {
        if (action === 'go') { location.hash = `#/${el.dataset.route}`; }
        else if (action === 'team-tab') { API.state.teamTab = el.dataset.tab; route(); }
        else if (action === 'toggle-onb') {
          const body = view.querySelector('.onb-body');
          if (body) {
            body.classList.toggle('hidden');
            el.textContent = body.classList.contains('hidden') ? t('onb.expand') : t('onb.collapse');
          }
        }
        else if (action === 'lane-jump') {
          const row = view.querySelector(`tr[data-row="${el.dataset.swimmer}"]`);
          if (row) {
            row.scrollIntoView({ block: 'center', behavior: 'smooth' });
            row.classList.add('row-flash');
            setTimeout(() => row.classList.remove('row-flash'), 1400);
          }
        }
        else if (action === 'open-swimmer') { location.hash = `#/swimmer/${el.dataset.id}`; }
        else if (action === 'back-swimmers') { location.hash = '#/swimmers'; }
        else if (action === 'group-attendance') {
          attendanceState().group = el.dataset.id;
          location.hash = '#/attendance';
                } else if (action === 'group-swimmers') { location.hash = `#/swimmers/${el.dataset.id}`; }
        else if (action === 'row-present') {
          // one tap on an unrecorded row marks present; the save button still commits
          const swimmerId = el.dataset.swimmer;
          pendingAttendance.set(swimmerId, 'present');
          const row = el.closest('tr');
          if (row) {
            row.classList.remove('row-tap');
            row.removeAttribute('data-action');
            const hint = row.querySelector('.tap-hint');
            if (hint) hint.remove();
            row.querySelectorAll('.att-btn').forEach((b) => {
              b.className = `att-btn ${b.dataset.status === 'present' ? 'on-present' : ''}`;
            });
          }
          syncLane();
        } else if (action === 'mark') {
          const swimmerId = el.dataset.swimmer;
          const status = el.dataset.status;
          pendingAttendance.set(swimmerId, status);
          const cell = el.closest('td');
          cell.querySelectorAll('.att-btn').forEach((b) => {
            b.className = `att-btn ${b.dataset.status === status ? 'on-' + status : ''}`;
          });
          // once a status is chosen the row is no longer a one-tap "present" target
          const tr = el.closest('tr');
          if (tr && tr.dataset.action === 'row-present') {
            tr.classList.remove('row-tap');
            tr.removeAttribute('data-action');
            const hint = tr.querySelector('.tap-hint');
            if (hint) hint.remove();
          }
          syncLane();
        } else if (action === 'pick-logo') {
          const input = document.querySelector('[data-role="org-logo"]');
          if (input) input.click();
        } else if (action === 'export-attendance' || action === 'print-attendance') {
          const st = attendanceState();
          const group = (data.groups || []).find((g) => g.id === st.group);
          const roster = (data.swimmers || []).filter((sw) => (sw.groups || []).some((g) => g.id === st.group));
          if (!group || !roster.length) { UI.toast(t('attendance.noRoster'), 'error'); return; }
          const saved = new Map((data.attendance || [])
            .filter((a) => a.group_id === st.group && a.session_date === st.date)
            .map((a) => [a.swimmer_id, a.status]));
          const body = roster.map((sw) => [sw.full_name, t('attendance.' + (saved.get(sw.id) || 'absent'))]);
          if (action === 'export-attendance') {
            UI.downloadCSV(`attendance-${group.name}-${st.date}.csv`,
              [[t('attendance.sheetTitle'), group.name, st.date], [t('swimmers.fullName'), t('common.status')], ...body]);
            UI.toast(t('common.saved'));
            return;
          }
          UI.printHtml(`<div class="receipt">
            <div class="receipt-head"><h1>${esc(S.org?.name || 'AQUANEX')}</h1>
              <div class="muted">${esc(t('attendance.sheetTitle'))} · ${esc(group.name)} · ${esc(UI.date(st.date))}</div></div>
            <table class="table"><thead><tr><th>${esc(t('swimmers.fullName'))}</th><th>${esc(t('common.status'))}</th><th class="sig">${esc(t('attendance.signature'))}</th></tr></thead>
            <tbody>${body.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td class="sig"></td></tr>`).join('')}</tbody></table>
          </div>`);
        } else if (action === 'export-swimmers') {
          // what the screen shows is what the file holds: group filter, balance filter,
          // search and order all come from the table itself
          const byId = new Map((data.swimmers || []).map((sw) => [sw.id, sw]));
          const shown = [...view.querySelectorAll('#swimmer-table tbody tr:not(.hidden)')]
            .map((tr) => byId.get(tr.dataset.swimmerId)).filter(Boolean);
          const filtered = (() => {
            if (shown.length || view.querySelector('#swimmer-table')) return shown;
            // no table on a narrow screen: rebuild the same filter from the loaded data
            const g = data.filterGroup ? (data.groups || []).find((x) => x.id === data.filterGroup) : null;
            const leftOf = (sw) => (sw.subscription ? sw.subscription.sessions_total - sw.subscription.sessions_used : -1);
            let list = g ? (data.swimmers || []).filter((sw) => (sw.groups || []).some((x) => x.id === g.id)) : (data.swimmers || []);
            if (data.swBalance === 'low') list = list.filter((sw) => leftOf(sw) >= 0 && leftOf(sw) <= 2);
            if (data.swBalance === 'zero') list = list.filter((sw) => leftOf(sw) === 0);
            return list;
          })();
          const rows = [[t('swimmers.fullName'), t('swimmers.level'), t('swimmers.group'), t('swimmers.age'), t('swimmers.remaining'), t('swimmers.guardian')]];
          filtered.forEach((sw) => rows.push([
            sw.full_name, sw.level || '', (sw.groups || []).map((g) => g.name).join(' / '),
            UI.age(sw.birth_date), sw.subscription ? sw.subscription.sessions_total - sw.subscription.sessions_used : '',
            (sw.guardianList || []).map((g) => g.full_name).join(' / '),
          ]));
          UI.downloadCSV(`aquanex-swimmers-${UI.localISO()}.csv`, rows);
          UI.toast(t('common.saved'));
        } else if (action === 'group-full') {
          UI.toast(t('groups.fullBlocked'), 'error');
        } else if (action === 'reset-member-pw') {
          const email = el.dataset.email || '';
          const who = el.dataset.name || email;
          UI.openModal({
            title: t('team.resetPassword'),
            confirmLabel: t('team.sendReset'),
            body: `<p>${esc(t('team.resetAsk', { name: who, email }))}</p>`,
            onConfirm: async () => {
              try {
                await API.resetMemberPassword(email);
                UI.closeModal();
                UI.toast(t('team.resetSent'));
              } catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'toggle-member') {
          const isActive = el.dataset.active !== 'false';
          UI.openModal({
            title: t(isActive ? 'team.deactivate' : 'team.reactivate'),
            confirmLabel: t('common.confirm'),
            danger: isActive,
            body: `<p>${esc(t(isActive ? 'team.deactivateConfirm' : 'team.reactivateConfirm'))}</p>`,
            onConfirm: async () => {
              try { await API.setMemberActive(el.dataset.id, !isActive); UI.closeModal(); UI.toast(t('common.saved')); route(); }
              catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'pay-apply') {
          const val = (r) => (view.querySelector(`[data-role="${r}"]`) || {}).value || '';
          S._pay = { q: val('pay-q'), method: val('pay-method'), month: val('pay-month') };
          route();
        } else if (action === 'pay-period') {
          S._pay = Object.assign({}, payState(), { period: el.dataset.period === 'all' ? 'all' : 'month' });
          route();
        } else if (action === 'pay-clear') {
          S._pay = { q: '', method: '', month: '', period: payState().period || 'month' };
          route();
        } else if (action === 'export-payments') {
          const rows = [[t('common.date'), t('payments.swimmer'), t('payments.method'), t('payments.reference'), t('payments.amount'), t('common.egp')]];
          (currentPayRows || []).forEach((p) => rows.push([
            // the file speaks the interface language, values included: a column headed «جنيه»
            // cannot hold «EGP», and a method column cannot hold a raw enum
            p.paid_on, p.swimmers?.full_name || '', t('payments.' + p.method), p.reference || p.note || '',
            p.amount, t('common.egp'),
          ]));
          UI.downloadCSV(`aquanex-payments-${UI.localISO()}.csv`, rows);
          UI.toast(t('common.saved'));
        } else if (action === 'print-receipt') {
          printReceipt(el.dataset.id);
        } else if (action === 'open-invoice') {
          openInvoice(el.dataset.id);
        } else if (action === 'new-message') {
          openNewMessage();
        } else if (action === 'inbox-apply') {
          const val = (r) => (view.querySelector(`[data-role="${r}"]`) || {}).value || '';
          S._inbox = { q: val('inbox-q'), status: S._inbox?.status || '' };
          route();
        } else if (action === 'sw-sheet-toggle') {
          const sheet = view.querySelector('.sw-sheet');
          if (sheet) sheet.classList.toggle('on');
        } else if (action === 'sw-sheet-close') {
          const sheet = view.querySelector('.sw-sheet');
          if (sheet) sheet.classList.remove('on');
        } else if (action === 'sw-balance-clear') {
          S._swBalance = '';
          route();
        } else if (action === 'inbox-tab') {
          S._inboxTab = el.dataset.tab === 'notices' ? 'notices' : 'messages';
          route();
        } else if (action === 'inbox-status') {
          S._inbox = { q: S._inbox?.q || '', status: el.dataset.status || '' };
          route();
        } else if (action === 'inbox-clear') {
          S._inbox = { q: '', status: '' };
          route();
        } else if (action === 'reply-message') {
          openReplyMessage(el.dataset.id);
        } else if (action === 'cancel-invite') {
          UI.openModal({
            title: t('team.cancelInvite'),
            confirmLabel: t('common.confirm'),
            danger: true,
            body: `<p>${esc(t('team.cancelInviteConfirm'))}</p>`,
            onConfirm: async () => {
              try { await API.cancelInvite(el.dataset.id); UI.closeModal(); UI.toast(t('common.saved')); route(); }
              catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'delete-payment') {
          // money: the dialog names the swimmer and the amount, so a mis-tap is visible before it lands
          const row = (currentPayRows || []).find((p) => p.id === el.dataset.id) || {};
          const who = (row.swimmers && row.swimmers.full_name) || '';
          const amount = row.amount === undefined || row.amount === null ? '' : `${UI.money(row.amount)} ${t('common.egp')}`;
          UI.openModal({
            title: t('payments.delete'),
            confirmLabel: t('common.delete'),
            danger: true,
            body: `<p>${esc(t('payments.deleteConfirm'))}</p>${who || amount ? `<p class="small muted">${esc(who)}${who && amount ? ' · ' : ''}${amount ? `<span class="num">${esc(amount)}</span>` : ''}</p>` : ''}`,
            onConfirm: async () => {
              try { await API.deletePayment(el.dataset.id); UI.closeModal(); UI.toast(t('common.saved')); route(); }
              catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'archive') {
          const isActive = el.dataset.active !== 'false';
          const next = !isActive;                       // state after confirming
          const liveSubs = el.dataset.kind === 'package'
            ? Number((S._pkgSubs || {})[el.dataset.id] || 0) : 0;
          UI.openModal({
            title: t(isActive ? 'common.archive' : 'common.restore'),
            confirmLabel: t('common.confirm'),
            danger: isActive,
            body: `<p>${esc(t(isActive ? 'archive.confirm' : 'archive.restoreConfirm'))}</p>
              ${isActive && liveSubs ? `<p class="small">${esc(t('archive.liveSubs', { n: UI.num(liveSubs) }))}</p>` : ''}`,
            onConfirm: async () => {
              try {
                await API.setActive(el.dataset.kind, el.dataset.id, next);
                UI.closeModal();
                UI.toast(t('common.saved'));
                route();
              } catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'audit-apply') {
          const val = (r) => (view.querySelector(`[data-role="${r}"]`) || {}).value || '';
          const fromRaw = val('audit-from');
          const toRaw = val('audit-to');
          const fromIso = fromRaw ? UI.parseDmy(fromRaw) : '';
          const toIso = toRaw ? UI.parseDmy(toRaw) : '';
          if ((fromRaw && !fromIso) || (toRaw && !toIso)) { UI.toast(t('common.badDate'), 'error'); return; }
          S._audit = { entity: val('audit-entity'), action: val('audit-action'), from: fromIso || '',
            to: toIso || '', q: val('audit-q').trim(), actor: val('audit-actor'), page: 0, size: 25 };
          route();
        } else if (action === 'pkg-tab') { API.state.pkgTab = el.dataset.tab === 'archived' ? 'archived' : 'live'; route(); }
        else if (action === 'grp-tab') { API.state.grpTab = el.dataset.tab === 'archived' ? 'archived' : 'active'; route(); }
        else if (action === 'week-prev') { scheduleState().offset -= 1; route(); }
        else if (action === 'week-next') { scheduleState().offset += 1; route(); }
        else if (action === 'week-today') { scheduleState().offset = 0; route(); }
        else if (action === 'slot-add') { openSlotForm(null, null, Number(el.dataset.day)); }
        else if (action === 'slot-edit') {
          const g = (currentScheduleGroups || []).find((x) => x.id === el.dataset.group);
          const sl = g && (g.slots || []).find((x) => x.id === el.dataset.slot);
          if (g && sl) openSlotForm(g, sl, Number(sl.day_of_week));
        }
        else if (action === 'slot-delete') {
          const g = (currentScheduleGroups || []).find((x) => x.id === el.dataset.group);
          const sl = g && (g.slots || []).find((x) => x.id === el.dataset.slot);
          if (g && sl) removeSlot(g, sl);
        }
        else if (action === 'slot-attendance') {
          const go = () => {
            pendingAttendance.clear();
            const st = attendanceState();
            const g = (currentScheduleGroups || []).find((x) => x.id === el.dataset.group);
            let date = el.dataset.date;
            if (el.dataset.past === '1') {
              // a session that already happened is not a register to fill: open the next one
              const today = new Date();
              const slots = (g && g.slots) || [];
              let best = null;
              slots.forEach((x) => {
                const [hh, mm] = String(x.starts_at).split(':').map(Number);
                for (let add = 0; add < 8; add += 1) {
                  const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + add, hh || 0, mm || 0, 0, 0);
                  if (at.getDay() !== Number(x.day_of_week) || at.getTime() <= today.getTime()) continue;
                  if (!best || at < best) best = at;
                  break;
                }
              });
              if (best) { date = UI.localISO(best); UI.toast(t('schedule.movedToNext')); }
              else { UI.toast(t('schedule.noUpcoming'), 'error'); return; }
            }
            st.group = el.dataset.group;
            st.date = date;
            location.hash = `#/attendance?group=${el.dataset.group}&date=${date}`;
          };
          if (pendingAttendance.size) { askLeaveUnsaved(go); return; }
          go();
        } else if (action === 'rep-range') {
          S._repRange = Number(el.dataset.range) || 1;
          S._repFrom = null;
          S._repTo = null;
          route();
        } else if (action === 'rep-custom') {
          const f = (view.querySelector('[data-role="rep-from"]') || {}).value || '';
          const tt = (view.querySelector('[data-role="rep-to"]') || {}).value || '';
          const fromIso = UI.parseDmy(f);
          const toIso = UI.parseDmy(tt);
          if (!fromIso || !toIso) { UI.toast(t('common.badDate'), 'error'); return; }
          if (fromIso > toIso) { UI.toast(t('reports.badRange'), 'error'); return; }
          S._repFrom = fromIso;
          S._repTo = toIso;
          route();
        } else if (action === 'rep-csv') {
          exportReportsCsv();
        } else if (action === 'rep-pdf') {
          exportReportPdf();
        } else if (action === 'sort') {
          const table = el.dataset.table;
          const key = el.dataset.key;
          const cur = table === 'sw' ? (S._swSort || 'name') : table === 'pay' ? (S._paySort || 'date') : (S._grpSort || 'name');
          const dirKey = table === 'sw' ? '_swDir' : table === 'pay' ? '_payDir' : '_grpDir';
          const sortKey = table === 'sw' ? '_swSort' : table === 'pay' ? '_paySort' : '_grpSort';
          const nextDir = cur === key ? ((S[dirKey] || (table === 'pay' ? 'desc' : 'asc')) === 'asc' ? 'desc' : 'asc') : (table === 'pay' ? 'desc' : 'asc');
          S[sortKey] = key;
          S[dirKey] = nextDir;
          route();
        } else if (action === 'freeze-subscription') { openSubscriptionMove('freeze', el.dataset.id); }
        else if (action === 'extend-subscription') { openSubscriptionMove('extend', el.dataset.id); }
        else if (action === 'resume-subscription') { openSubscriptionMove('resume', el.dataset.id); }
        else if (action === 'edit-subscription') {
          openEditSubscription(el.dataset.id, el.dataset.swimmer);
        } else if (action === 'pay-for-swimmer') {
          openNewPayment({ swimmers: [currentSwimmer].filter(Boolean), presetSwimmer: el.dataset.id });
        } else if (action === 'resend-invite') {
          try {
            await API.cancelInvite(el.dataset.id);          // one clean row, fresh timestamp
            await API.inviteMember(el.dataset.email, el.dataset.role);
            UI.toast(t('team.inviteResent'));
            route();
          } catch (err) {
            UI.toast(UI.errorText(err), 'error');
          }
        } else if (action === 'audit-export') {
          exportAuditCsv();
        } else if (action === 'audit-filters') {
          const box = view.querySelector('.audit-filters');
          if (box) box.classList.toggle('open');
        } else if (action === 'audit-clear') {
          S._audit = { entity: '', action: '', from: '', to: '', q: '', actor: '', page: 0, size: 25 };
          route();
        } else if (action === 'audit-page') {
          const st = auditState();
          st.page = Math.max(0, Number(el.dataset.page) || 0);
          route();
        } else if (action === 'save-hours') {
          const box = el.closest('.hours-card');
          const rows = [...box.querySelectorAll('[data-day]')].map((row) => {
            const day = Number(row.dataset.day);
            const open = row.querySelector('[name=open]').value;
            const close = row.querySelector('[name=close]').value;
            return open && close ? { weekday: day, opens_at: open, closes_at: close } : null;
          }).filter(Boolean);
          try {
            await API.saveBranchHours(el.dataset.id, rows);
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'toggle-permission') {
          // a permission switch changes what a whole role can do, so it names the role and
          // the capability and says which way it is going before it changes anything
          const allowed = el.dataset.allowed !== 'true';
          const roleName = t('roles.' + el.dataset.role);
          const capName = t('cap.' + el.dataset.capability);
          UI.openModal({
            title: t('settings.permConfirmTitle'),
            danger: !allowed,
            body: `<p class="small muted" style="margin:0">${esc(t(allowed ? 'settings.permConfirmOn' : 'settings.permConfirmOff', { role: roleName, cap: capName }))}</p>`,
            confirmLabel: t(allowed ? 'settings.permAllow' : 'settings.permBlock'),
            onConfirm: async () => {
              await API.setRolePermission(el.dataset.role, el.dataset.capability, allowed);
              UI.closeModal();
              UI.toast(t('settings.permSaved', { role: roleName, cap: capName, state: t(allowed ? 'settings.permOn' : 'settings.permOff') }));
              route();
            },
          });
        } else if (action === 'new-expense') {
          const cats = ['rent', 'salaries', 'equipment', 'maintenance', 'marketing', 'other'];
          UI.openModal({
            title: t('expense.add'),
            body: `<div class="stack">
              <div class="field"><label>${esc(t('expense.date'))}</label>${UI.dateInput({ role: 'exp-date', value: UI.localISO() })}</div>
              <div class="field"><label>${esc(t('expense.category'))}</label><select class="input" name="category">${cats.map((c) => `<option value="${c}">${esc(t('expense.cat.' + c))}</option>`).join('')}</select></div>
              <div class="field"><label>${esc(t('expense.amount'))}</label><input class="input" name="amount" type="number" min="0" step="0.01" dir="ltr"></div>
              <div class="field"><label>${esc(t('expense.note'))}</label><input class="input" name="note" dir="auto"></div>
            </div>`,
            confirmLabel: t('common.save'),
            onConfirm: async (root) => {
              const dateIso = UI.parseDmy((root.querySelector('[data-role="exp-date"]') || {}).value || '');
              const amount = Number((root.querySelector('[name=amount]') || {}).value || 0);
              if (!dateIso) { UI.toast(t('common.badDate'), 'error'); return; }
              if (!(amount > 0)) { UI.toast(t('expense.needAmount'), 'error'); return; }
              await API.addExpense({
                spent_on: dateIso,
                category: (root.querySelector('[name=category]') || {}).value || 'other',
                amount,
                note: ((root.querySelector('[name=note]') || {}).value || '').trim() || null,
              });
              UI.closeModal();
              UI.toast(t('common.saved'));
              route();
            },
          });
        } else if (action === 'delete-expense') {
          UI.openModal({
            title: t('expense.deleteTitle'),
            danger: true,
            body: `<p class="small muted" style="margin:0">${esc(t('expense.deleteHint'))}</p>`,
            confirmLabel: t('common.delete'),
            onConfirm: async () => {
              await API.deleteExpense(el.dataset.id);
              UI.closeModal();
              UI.toast(t('common.saved'));
              route();
            },
          });
        } else if (action === 'refund-payment') {
          // money going back: the dialog names the swimmer, what is left of the payment, and why
          const row = (currentPayRows || []).find((p) => p.id === el.dataset.id) || {};
          const paid = Number(row.amount || 0);
          const back = (S.refundsByPayment || {})[row.id] || [];
          const used = back.reduce((sum, r) => sum + Number(r.amount || 0), 0);
          const left = Math.max(0, paid - used);
          const who = (row.swimmers && row.swimmers.full_name) || '';
          UI.openModal({
            title: t('refund.title'),
            confirmLabel: t('refund.confirm'),
            body: `<div class="stack">
              <p class="small muted" style="margin:0">${esc(t('refund.hint', { swimmer: who, amount: UI.money(paid), left: UI.money(left) }))}</p>
              <div class="field"><label>${esc(t('refund.date'))}</label>${UI.dateInput({ role: 'refund-date', value: UI.localISO() })}</div>
              <div class="field"><label>${esc(t('refund.amount'))}</label><input class="input" name="amount" type="number" min="0" step="0.01" dir="ltr"></div>
              <div class="field"><label>${esc(t('refund.reason'))}</label><input class="input" name="reason" dir="auto"></div>
            </div>`,
            onConfirm: async (root) => {
              const dateIso = UI.parseDmy((root.querySelector('[data-role="refund-date"]') || {}).value || '');
              const amount = Number((root.querySelector('[name=amount]') || {}).value || 0);
              const reason = ((root.querySelector('[name=reason]') || {}).value || '').trim();
              if (!dateIso) { UI.toast(t('common.badDate'), 'error'); return; }
              if (!(amount > 0)) { UI.toast(t('refund.needAmount'), 'error'); return; }
              if (amount > left) { UI.toast(t('refund.tooMuch'), 'error'); return; }
              if (reason.length < 3) { UI.toast(t('refund.needReason'), 'error'); return; }
              try {
                await API.addRefund({ paymentId: row.id, amount, reason, refundedOn: dateIso });
                UI.closeModal(); UI.toast(t('refund.saved')); route();
              } catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'delete-refund') {
          UI.openModal({
            title: t('refund.deleteTitle'),
            confirmLabel: t('common.delete'),
            danger: true,
            body: `<p class="small muted" style="margin:0">${esc(t('refund.deleteHint'))}</p>`,
            onConfirm: async () => {
              try { await API.deleteRefund(el.dataset.id); UI.closeModal(); UI.toast(t('common.saved')); route(); }
              catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'wa-guardian') {
          // no paid API and no stored number to trust: the number is typed or confirmed here,
          // and the club's own WhatsApp opens with the message already written
          const swimmer = el.dataset.swimmer || '';
          UI.openModal({
            title: t('whatsapp.action'),
            confirmLabel: t('whatsapp.open'),
            body: `<div class="stack">
              <div class="field"><label>${esc(t('whatsapp.phone'))}</label>
                <input class="input" name="wa_phone" dir="ltr" inputmode="tel" value="${esc(el.dataset.phone || '')}" placeholder="20xxxxxxxxxx"></div>
              <div class="field"><label>${esc(t('whatsapp.message'))}</label>
                <textarea class="input" name="wa_text" rows="4">${esc(t('whatsapp.template', { name: el.dataset.name || t('whatsapp.guardian'), swimmer }))}</textarea></div>
            </div>`,
            onConfirm: async (root) => {
              const phone = String((root.querySelector('[name=wa_phone]') || {}).value || '').replace(/\D/g, '');
              const text = String((root.querySelector('[name=wa_text]') || {}).value || '').trim();
              if (phone.length < 8) { UI.toast(t('whatsapp.noPhone'), 'error'); return; }
              UI.closeModal();
              window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
            },
          });
        } else if (action === 'assess-score') {
          const row = el.closest('.skill-row');
          if (row) {
            row.dataset.score = el.dataset.score;
            row.querySelectorAll('.star').forEach((b) => b.classList.toggle('sel', Number(b.dataset.score) <= Number(el.dataset.score)));
          }
        } else if (action === 'map-levels') {
          try {
            const res = await API.mapLegacyLevels();
            UI.toast(t('assess.mapDone', { n: res.moved || 0 }));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'assign-level') {
          const view = document.getElementById('view');
          const text = el.dataset.text || '';
          // the value is read from the row itself at the moment of the click, and kept,
          // so a second name applied right after the first one keeps its own rung
          const sel = [...view.querySelectorAll('[data-role=lvl-for]')].find((x) => x.dataset.text === text);
          const levelId = (sel && sel.value) || levelPicks[text] || null;
          if (!levelId) { UI.toast(t('assess.pickLevel'), 'error'); return; }
          levelPicks[text] = levelId;
          try {
            const n = await API.assignLevelName(text, levelId);
            UI.toast(t('assess.assigned', { n }));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'save-assessment') {
          const view = document.getElementById('view');
          const rows = [...view.querySelectorAll('.skill-row')]
            .map((r) => ({ skill: r.dataset.skill, score: Number(r.dataset.score || 0) }))
            .filter((x) => x.score > 0);
          const decision = (view.querySelector('input[name=assess-decision]:checked') || {}).value || 'stay';
          const note = (view.querySelector('input[name=assess-note]') || {}).value || '';
          const swimmerId = (view.querySelector('[data-role=assess-swimmer]') || {}).value;
          if (!rows.length) { UI.toast(t('assess.scoresNeeded'), 'error'); return; }
          try {
            await API.saveAssessment({ swimmerId, scores: rows, decision, note });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'log-hours') {
          const view = document.getElementById('view');
          const coachId = (view.querySelector('[name=hours-coach]') || {}).value || null;
          const date = (view.querySelector('[name=hours-date]') || {}).value || '';
          const hours = Number((view.querySelector('[name=hours-count]') || {}).value || 0);
          const note = (view.querySelector('[name=hours-note]') || {}).value || '';
          if (!date) { UI.toast(t('hours.needDate'), 'error'); return; }
          if (!(hours > 0)) { UI.toast(t('hours.needHours'), 'error'); return; }
          try {
            await API.saveCoachHours({ coachId, date, hours, note });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'close-period') {
          // closing freezes every payment, hour and payroll row for the month, so it asks
          // first like every other action that cannot be undone in one click
          const month = S._closeMonth || UI.localISO().slice(0, 7);
          UI.openModal({
            title: t('close.confirmTitle'),
            danger: true,
            body: `<p class="small muted" style="margin:0">${esc(t('close.confirmHint', { month: UI.monthYear(`${month}-01`) }))}</p>`,
            confirmLabel: t('close.closeBtn'),
            onConfirm: async () => {
              await API.closePeriod(month);
              UI.closeModal();
              UI.toast(t('close.closedDone'));
              route();
            },
          });
        } else if (action === 'reopen-period') {
          const month = S._closeMonth || UI.localISO().slice(0, 7);
          const box = document.querySelector('[name=reopen-reason]');
          const reason = ((box && box.value) || '').trim();
          if (reason.length < 5) { UI.toast(t('close.reasonShort'), 'error'); return; }
          try {
            await API.reopenPeriod(month, reason);
            UI.toast(t('close.reopenedDone'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'log-absence') {
          const val = (n) => { const el2 = document.querySelector(`[name=${n}]`); return el2 ? el2.value : ''; };
          const date = val('abs-date');
          const absentId = val('abs-absent');
          const hours = Number(val('abs-hours') || 0);
          const reason = String(val('abs-reason') || '').trim();
          if (!date || !absentId) { UI.toast(t('hours.needCoachDate'), 'error'); return; }
          if (!(hours > 0)) { UI.toast(t('hours.needHours'), 'error'); return; }
          if (reason.length < 3) { UI.toast(t('hours.needReason'), 'error'); return; }
          try {
            await API.logCoachAbsence({ groupId: val('abs-group') || null, date, absentId,
              substituteId: val('abs-sub') || null, hours, reason });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'del-absence') {
          try {
            await API.deleteCoachAbsence(el.dataset.id);
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'audit-by-actor') {
          const st = auditState();
          st.actor = el.dataset.actor || '';
          st.page = 0;
          route();
        } else if (action === 'assess-use-evidence') {
          // the coach's daily ratings become the starting scores, not a replacement for the decision
          const ev = {};
          view.querySelectorAll('[data-evidence]').forEach((r) => { ev[r.dataset.evidence] = Number(r.dataset.avg) || 0; });
          let used = 0;
          view.querySelectorAll('.skill-row[data-skill]').forEach((row) => {
            const avg = ev[row.dataset.skill];
            if (!avg) return;
            const score = Math.max(1, Math.min(5, Math.round(avg)));
            row.dataset.score = String(score);
            row.querySelectorAll('.star').forEach((b) => b.classList.toggle('sel', Number(b.dataset.score) <= score));
            used += 1;
          });
          UI.toast(t('assess.evidenceUsed', { n: used }));
        } else if (action === 'approve-hours') {
          const approve = el.dataset.ok === '1';
          const view = document.getElementById('view');
          const reasonInput = view.querySelector(`[name="reason-${el.dataset.id}"]`);
          const reason = reasonInput ? String(reasonInput.value || '').trim() : '';
          if (!approve && reason.length < 5) { UI.toast(t('hours.reasonShort'), 'error'); return; }
          try {
            await API.approveCoachHours(el.dataset.id, approve, reason || null);
            UI.toast(approve ? t('hours.approved') : t('hours.rejected'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'set-rate') {
          const view = document.getElementById('view');
          const input = view.querySelector(`[name="rate-${el.dataset.id}"]`);
          const rate = Number(input ? input.value : NaN);
          if (!input || !(rate >= 0)) { UI.toast(t('payroll.rateInvalid'), 'error'); return; }
          try {
            await API.setCoachRate(el.dataset.id, rate, null);
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'setup-step') {
          const step = Number(el.dataset.step || 1);
          if (!step) { S._setupStep = 1; location.hash = '#/overview'; return; }
          S._setupStep = step;
          route();
        } else if (action === 'setup-branch') {
          const view = document.getElementById('view');
          const name = String((view.querySelector('[name=branch-name]') || {}).value || '').trim();
          const phone = String((view.querySelector('[name=branch-phone]') || {}).value || '').trim();
          if (name.length < 2) { UI.toast(t('setup.needName'), 'error'); return; }
          try {
            await API.addBranch({ name, phone: phone || null });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'setup-package') {
          const view = document.getElementById('view');
          const name = String((view.querySelector('[name=pkg-name]') || {}).value || '').trim();
          const sessions = Number((view.querySelector('[name=pkg-sessions]') || {}).value || 0);
          const price = Number((view.querySelector('[name=pkg-price]') || {}).value || 0);
          if (name.length < 2) { UI.toast(t('setup.needName'), 'error'); return; }
          if (!(sessions > 0)) { UI.toast(t('setup.needSessions'), 'error'); return; }
          try {
            await API.addPackage({ name, sessions_count: sessions, price, validity_days: 30, is_active: true });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'setup-group') {
          const view = document.getElementById('view');
          const name = String((view.querySelector('[name=grp-name]') || {}).value || '').trim();
          const branchId = (view.querySelector('[name=grp-branch]') || {}).value || null;
          const cap = Number((view.querySelector('[name=grp-cap]') || {}).value || 0);
          const day = Number((view.querySelector('[name=grp-day]') || {}).value || 0);
          const start = String((view.querySelector('[name=grp-start]') || {}).value || '');
          const end = String((view.querySelector('[name=grp-end]') || {}).value || '');
          if (name.length < 2) { UI.toast(t('setup.needName'), 'error'); return; }
          if (!start || !end || end <= start) { UI.toast(t('setup.needTime'), 'error'); return; }
          try {
            await API.addGroupWithSlot({ name, branch_id: branchId, capacity: cap || null, day, start, end });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'setup-invite') {
          const view = document.getElementById('view');
          const email = String((view.querySelector('[name=invite-email]') || {}).value || '').trim();
          const role = (view.querySelector('[name=invite-role]') || {}).value || 'coach';
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { UI.toast(t('setup.needEmail'), 'error'); return; }
          try {
            await API.inviteMember(email, role);
            UI.toast(t('setup.invited'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'import-preview') {
          const view = document.getElementById('view');
          const text = ((view.querySelector('[name=import-text]') || {}).value || '');
          currentImportText = text;
          const parsed = parseImportCsv(text);
          if (!parsed.length) { UI.toast(t('import.noRows'), 'error'); return; }
          try {
            currentImportRows = parsed;
            currentImportPreview = await API.importPreview(parsed);
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'import-clear') {
          currentImportPreview = null; currentImportText = ''; currentImportRows = [];
          route();
        } else if (action === 'import-commit') {
          if (!currentImportPreview || !currentImportPreview.ok) { UI.toast(t('import.blocked'), 'error'); return; }
          try {
            const res = await API.importFamilies(currentImportRows);
            currentImportPreview = null; currentImportText = ''; currentImportRows = [];
            UI.toast(t('import.done', { n: res.swimmers || 0 }));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'export-csv') {
          const view = document.getElementById('view');
          const from = ((view.querySelector('[name=export-from]') || {}).value || '') || null;
          const to = ((view.querySelector('[name=export-to]') || {}).value || '') || null;
          try {
            const rows = await API.exportRows(el.dataset.what, from, to);
            if (!rows.length) { UI.toast(t('export.empty'), 'error'); return; }
            downloadFile(`aquanex-${el.dataset.what}-${UI.localISO()}.csv`, csvText(el.dataset.what, rows), 'text/csv;charset=utf-8');
            UI.toast(t('export.done'));
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'export-backup') {
          try {
            const data = await API.backupOrganization();
            const org = data.organization || {};
            downloadFile(`aquanex-backup-${org.slug || 'club'}-${UI.localISO()}.json`, JSON.stringify(data, null, 2), 'application/json');
            UI.toast(t('export.done'));
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'add-adjustment') {
          const view = document.getElementById('view');
          const coachId = (view.querySelector('[name=adj-coach]') || {}).value;
          const kind = (view.querySelector('[name=adj-kind]') || {}).value;
          const amount = Number((view.querySelector('[name=adj-amount]') || {}).value || 0);
          const reason = String((view.querySelector('[name=adj-reason]') || {}).value || '').trim();
          if (!(amount > 0)) { UI.toast(t('payroll.amountInvalid'), 'error'); return; }
          if (reason.length < 3) { UI.toast(t('payroll.reasonRule'), 'error'); return; }
          try {
            await API.addPayrollAdjustment({ coachId, month: S._payMonth || '', kind, amount, reason });
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        } else if (action === 'save-settings') {
          await saveSettings(el);
        } else if (action === 'go-passport') {
          location.hash = `#/passport/${el.dataset.id}`;
        } else if (action === 'pp-design') {
          const id = currentSwimmer ? currentSwimmer.id : '';
          location.hash = `#/passport/${id}?design=${el.dataset.design}`;
        } else if (action === 'pp-share') {
          // a text summary on WhatsApp: the app cannot draw an image without a library
          const d = currentPassport;
          if (!d) return;
          const sw = d.swimmer || {};
          const att = (d.attendance || []);
          const present = att.filter((a) => a.status === 'present').length;
          const rate = att.length ? Math.round((present / att.length) * 100) : 0;
          const best = (d.marks || []).filter((m) => m.stroke === 'free' && Number(m.distance_m) === 100)
            .reduce((a, b) => (!a || Number(b.seconds) < Number(a.seconds) ? b : a), null);
          const lines = [
            `${sw.full_name} — ${S.org?.name || 'AQUANEX'}`,
            best ? `${t('passport.best100')}: ${Views3.clock(best.seconds)}` : null,
            `${t('passport.sessions')}: ${present} · ${t('attendance.rate')}: ${rate}%`,
            `${location.origin}${location.pathname}#/passport/${sw.id}`,
          ].filter(Boolean);
          window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener');
        } else if (action === 'pp-mypayments') {
          // the swimmer's own tab if they are the swimmer, the payments screen for the office
          location.hash = API.isStaff() ? '#/payments' : '#/me';
        } else if (action === 'print-passport') {
          window.print();
        } else if (action === 'record-mark') {
          openRecordMark(el.dataset.id || (currentSwimmer && currentSwimmer.id));
        } else if (action === 'rate-skill') {
          openRateSkill(el.dataset.id || (currentSwimmer && currentSwimmer.id));
        } else if (action === 'mark-all') {
          view.querySelectorAll('tbody tr').forEach((tr) => {
            const btn = tr.querySelector('[data-status="present"]');
            if (btn) btn.click();
          });
        } else if (action === 'mark-range') {
          openMarkRange(data);
        } else if (action === 'mark-all-absent') {
          // marking a whole group absent is one tap away from a saved wrong sheet:
          // say how many and that nothing is stored until save
          const st = attendanceState();
          const group = (data.groups || []).find((g) => g.id === st.group);
          const rows = [...view.querySelectorAll('tbody tr')].filter((tr) => tr.querySelector('[data-status="absent"]'));
          if (!rows.length) return;
          UI.openModal({
            title: t('attendance.markAllAbsent'),
            confirmLabel: t('attendance.markAllAbsent'),
            body: `<p>${esc(t('attendance.absentConfirm', { n: UI.num(rows.length), group: group ? group.name : '', date: UI.date(st.date) }))}</p>`,
            onConfirm: () => {
              rows.forEach((tr) => {
                const btn = tr.querySelector('[data-status="absent"]');
                if (btn) btn.click();
              });
            },
          });
        } else if (action === 'export-att-history') {
          const st = attendanceState();
          const group = (data.groups || []).find((g) => g.id === st.group);
          const roster = (data.swimmers || []).filter((sw) => (sw.groups || []).some((g) => g.id === st.group));
          if (!group || !roster.length) { UI.toast(t('attendance.noRoster'), 'error'); return; }
          const days = [...new Set((data.attendance || []).filter((a) => a.group_id === st.group).map((a) => a.session_date))].sort().reverse().slice(0, 30);
          if (!days.length) { UI.toast(t('attendance.noHistory'), 'error'); return; }
          const cell = new Map((data.attendance || []).filter((a) => a.group_id === st.group).map((a) => [`${a.swimmer_id}|${a.session_date}`, a.status]));
          const head = [t('swimmers.fullName'), ...days];
          const body = roster.map((sw) => [sw.full_name, ...days.map((d) => (cell.get(`${sw.id}|${d}`) ? t('attendance.' + cell.get(`${sw.id}|${d}`)) : ''))]);
          UI.downloadCSV(`attendance-${group.name}-last30.csv`, [head, ...body]);
          UI.toast(t('common.saved'));
        } else if (action === 'clear-day') {
          // a wrong sheet needs a way back: one group, one day, owner/manager, and the
          // function itself says how many rows went
          const st = attendanceState();
          const group = (data.groups || []).find((g) => g.id === st.group);
          if (!group) return;
          // clearing a day returns its sessions to the subscription, so the sheet says how
          // many go back before anyone presses the button
          const dayRows = (data.attendance || []).filter((a) => a.group_id === group.id && a.session_date === st.date);
          const back = dayRows.filter((a) => a.status === 'present').length;
          UI.openModal({
            title: t('attendance.clearDay'),
            confirmLabel: t('attendance.clearDay'),
            danger: true,
            body: `<p>${esc(t('attendance.clearConfirm', { group: group.name, date: UI.dmy(st.date), n: UI.count(back, 'sessionUnits') }))}</p>
              <p class="small muted">${esc(t('attendance.clearRows', { rows: UI.count(dayRows.length, 'rows') }))}</p>
              ${pendingAttendance.size ? `<p class="small">${esc(t('attendance.clearPending'))}</p>` : ''}`,
            onConfirm: async () => {
              try {
                const n = await API.clearAttendanceDay(group.id, st.date);
                pendingAttendance.clear();
                UI.closeModal();
                UI.toast(n ? t('attendance.cleared', { n: UI.count(n, 'rows') }) : t('attendance.clearedNone'));
                route();
              } catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
        } else if (action === 'invoice-pdf') {
          // one payment, one document: straight to the browser's own print sheet, where
          // "save as PDF" is the download. No library ships Arabic shaping better than it.
          const p = (currentInvoices || []).find((x) => x.id === el.dataset.id);
          if (p) UI.doPrint(invoiceHtml(p));
        } else if (action === 'settle-owed') {
          openSettleOwed(el.dataset.swimmer, data);
        } else if (action === 'add-substitute') {
          openAddSubstitute(data);
        } else if (action === 'save-attendance') {
          await saveAttendance();
        } else if (action === 'bulk-add') {
          openBulkAdd(data);
        } else if (action === 'new-swimmer') { openNewSwimmer(data); }
        else if (action === 'new-group') { openNewGroup(data); }
        else if (action === 'new-branch') { openNewBranch(); }
        else if (action === 'edit-branch') { openBranchForm((data.branches || []).find((b) => b.id === el.dataset.id) || null); }
        else if (action === 'delete-branch') { openDeleteBranch(el.dataset.id, el.dataset.name || ''); }
        else if (action === 'export-org') {
          try {
            const data = await API.exportOrganization();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const org = data.organization || {};
            const a = document.createElement('a');
            a.href = url;
            a.download = `aquanex-${org.slug || 'export'}-${UI.localISO()}.json`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
            UI.toast(t('settings.exportDone'));
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        }
        else if (action === 'delete-org') {
          const org = (S.org || {});
          const back = UI.openModal({
            title: t('settings.deleteOrgTitle'),
            danger: true,
            body: `<div class="stack">
              <p class="small muted">${esc(t('settings.deleteOrgHint'))}</p>
              <div class="field"><label>${esc(org.name || '')}</label>
                <input class="input" name="delete_confirm" dir="auto" autocomplete="off"></div>
            </div>`,
            confirmLabel: t('settings.deleteOrg'),
            onConfirm: async (root) => {
              const typed = (root.querySelector('[name=delete_confirm]') || {}).value || '';
              if (typed.trim() !== String(org.name || '')) { UI.toast(t('settings.deleteOrgHint'), 'error'); return; }
              try {
                await API.deleteOrganization(typed.trim());
                UI.closeModal();
                UI.toast(t('settings.deleteOrgDone'));
                setTimeout(() => window.location.reload(), 900);
              } catch (err) { UI.toast(UI.errorText(err), 'error'); }
            },
          });
          void back;
        }
        else if (action === 'change-password') {
          const a = (view.querySelector('[name=new_password]') || {}).value || '';
          const b = (view.querySelector('[name=new_password2]') || {}).value || '';
          if (a.length < 8) { UI.toast(t('settings.passwordShort'), 'error'); return; }
          if (a !== b) { UI.toast(t('settings.passwordMismatch'), 'error'); return; }
          try {
            await API.changePassword(a);
            view.querySelectorAll('[name=new_password],[name=new_password2]').forEach((x) => { x.value = ''; });
            UI.toast(t('settings.passwordChanged'));
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        }
        else if (action === 'invoice-field-move') {
          const list = (S._invoiceFields && S._invoiceFields.slice()) || ((S.org && S.org.invoice_fields) || []).slice();
          const i = list.indexOf(el.dataset.field);
          const j = i + Number(el.dataset.dir);
          if (i >= 0 && j >= 0 && j < list.length) { const tmp = list[i]; list[i] = list[j]; list[j] = tmp; }
          S._invoiceFields = list;
          S.org = { ...(S.org || {}), invoice_fields: list };
          route();
        }
        else if (action === 'save-invoice-fields') {
          const boxes = Array.from(view.querySelectorAll('[data-invoice-field]'));
          const order = (S.org && S.org.invoice_fields) || boxes.map((b) => b.dataset.invoiceField);
          const picked = order.filter((f) => { const b = boxes.find((x) => x.dataset.invoiceField === f); return !!(b && b.checked); });
          if (!picked.length) { UI.toast(t('settings.invoiceFieldsEmpty'), 'error'); return; }
          try {
            await API.saveInvoiceFields(picked);
            S.org = { ...(S.org || {}), invoice_fields: picked };
            UI.toast(t('common.saved'));
            route();
          } catch (err) { UI.toast(UI.errorText(err), 'error'); }
        }
        else if (action === 'edit-group') { openEditGroup(data, el.dataset.id); }
        else if (action === 'new-package') { openPackageForm(null); }
        else if (action === 'edit-package') {
          const pkg = (currentPackages || []).find((x) => x.id === el.dataset.id);
          if (pkg) openPackageForm(pkg);
        }
        else if (action === 'new-payment') { openNewPayment(data); }
        else if (action === 'invite-member') { openInvite(); }
        else if (action === 'link-guardian') { openLinkGuardian(data); }
        else if (action === 'edit-swimmer') { openEditSwimmer(data); }
        else if (action === 'delete-swimmer') { openDeleteSwimmer(data); }
        else if (action === 'assign-package') { openAssignPackage(el.dataset.id, Number(el.dataset.sessions), data); }
        else if (action === 'toggle-attendance') { API.state.showAllAtt = !API.state.showAllAtt; route(); }
        else if (action === 'manage-groups') { openManageGroups(data); }
        else if (action === 'group-add-swimmer') { openAddToGroup(el.dataset.id, data); }
        else if (action === 'group-remove-swimmer') { removeFromGroup(el.dataset.group, el.dataset.swimmer, data); }
      } catch (err) {
        UI.toast(UI.errorText(err), 'error');
      }
    };
    view.addEventListener('click', view._clickHandler);
  }

  // an owed session closes only on the office's word, only as far as there is balance,
  // and never beyond what is owed. What is left stays owed and stays on the sheet.
  function openSettleOwed(swimmerId, data) {
    const day = (data && data.day) || null;
    const owedRow = ((day && day.owed) || []).find((o) => o.swimmer_id === swimmerId);
    const swimmer = ((data && data.swimmers) || []).find((s) => s.id === swimmerId);
    if (!owedRow || !swimmer) return;
    const sub = (swimmer.subscriptions || []).find((x) => x.status === 'active') || swimmer.subscription || null;
    const left = sub ? Math.max(0, Number(sub.sessions_total) - Number(sub.sessions_used)) : 0;
    const willSettle = Math.min(Number(owedRow.owed), left);
    const stays = Number(owedRow.owed) - willSettle;
    if (!left) {
      UI.toast(t('attendance.settleNoBalance', { name: swimmer.full_name }), 'error');
      return;
    }
    UI.openModal({
      title: t('attendance.settleTitle'),
      confirmLabel: t('attendance.settleConfirm'),
      body: `<div class="stack">
        <p style="margin:0"><b>${esc(swimmer.full_name)}</b> — ${esc(t('attendance.settleOwedLine', { n: UI.num(owedRow.owed) }))}</p>
        <div class="card" style="padding:10px;margin:0">
          <div class="between small"><span>${esc(t('attendance.settleBalance'))}</span><b>${esc(UI.num(left))}</b></div>
          <div class="between small"><span>${esc(t('attendance.settleNow'))}</span><b>${esc(UI.num(willSettle))}</b></div>
          <div class="between small"><span>${esc(t('attendance.settleAfter'))}</span><b>${esc(UI.num(left - willSettle))}</b></div>
          ${stays ? `<div class="between small"><span style="color:var(--danger)">${esc(t('attendance.settleStays'))}</span><b style="color:var(--danger)">${esc(UI.num(stays))}</b></div>` : ''}
        </div>
        <p class="small muted" style="margin:0">${esc(t('attendance.settleHint'))}</p>
      </div>`,
      onConfirm: async (root) => {
        root.querySelectorAll('[data-confirm]').forEach((b) => { b.disabled = true; });
        try {
          const res = await API.settleOwed(swimmerId);
          UI.closeModal();
          UI.toast(res && res.remaining_owed
            ? t('attendance.settlePartial', { n: UI.num(res.settled || 0), left: UI.num(res.remaining_owed) })
            : t('attendance.settleDone', { n: UI.num((res && res.settled) || 0) }), 'ok');
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  // a seat freed by today's absence can be taken by a substitute the same day. He is
  // charged from his own subscription like any swimmer; with nothing left the session
  // stands as owed, because there is no free session.
  function openAddSubstitute(data) {
    const st = attendanceState();
    const group = (data.groups || []).find((g) => g.id === st.group);
    if (!group) return;
    const date = st.date;
    const out = (data.attendance || []).filter((a) => a.group_id === group.id && a.session_date === date && a.status !== 'present');
    const members = new Set((data.swimmers || []).filter((s) => (s.groups || []).some((g) => g.id === group.id)).map((s) => s.id));
    const here = new Set((data.attendance || []).filter((a) => a.group_id === group.id && a.session_date === date).map((a) => a.swimmer_id));
    const pickable = (data.swimmers || []).filter((s) => s.is_active !== false && !members.has(s.id) && !here.has(s.id));
    const nameOf = (id) => ((data.swimmers || []).find((s) => s.id === id) || {}).full_name || '—';
    if (!pickable.length) { UI.toast(t('attendance.subNone'), 'error'); return; }
    UI.openModal({
      title: t('attendance.subTitle'),
      confirmLabel: t('attendance.subAdd'),
      body: `<div class="stack">
        <p class="small muted" style="margin:0">${esc(t('attendance.subHint', { group: group.name, date: UI.date(date) }))}</p>
        <div class="field"><label for="sub-for">${esc(t('attendance.subFor'))}</label>
          <select class="select" id="sub-for" data-sub-for>
            <option value="">${esc(t('attendance.subForNone'))}</option>
            ${out.map((a) => `<option value="${esc(a.id)}">${esc(nameOf(a.swimmer_id))} · ${esc(t('attendance.' + a.status))}</option>`).join('')}
          </select></div>
        <div class="field"><label for="sub-who">${esc(t('attendance.subWho'))}</label>
          <select class="select" id="sub-who" data-sub-swimmer>
            ${pickable.map((s) => `<option value="${esc(s.id)}">${esc(s.full_name)}</option>`).join('')}
          </select></div>
      </div>`,
      onConfirm: async (root) => {
        const swimmer = root.querySelector('[data-sub-swimmer]').value;
        const makeup = root.querySelector('[data-sub-for]').value || null;
        if (!swimmer) return;
        try {
          const res = await API.addSubstitute({ groupId: group.id, swimmerId: swimmer, date, makeupFor: makeup });
          UI.closeModal();
          UI.toast(res && res.owed ? t('attendance.subOwed') : t('attendance.subAdded'), res && res.owed ? 'error' : 'ok');
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  async function saveAttendance() {
    const st = attendanceState();
    if (!st.group) return;
    // never write marks for a day that is not the one loaded on screen: the field could have
    // been typed into while an older sheet was still showing
    const view = document.getElementById('view');
    const shownDate = (view.querySelector('[data-role="att-date"]') || {}).value || '';
    if (UI.parseDmy(shownDate) !== st.date) {
      UI.toast(t('attendance.reloadFirst'), 'error');
      route();
      return;
    }
    const rows = [...pendingAttendance.entries()].map(([swimmerId, status]) => ({
      org_id: S.org.id, group_id: st.group, swimmer_id: swimmerId,
      session_date: st.date, status,
    }));
    if (!rows.length) { UI.toast(t('common.empty')); return; }
    try {
      await API.saveAttendance(rows);
      pendingAttendance.clear();
      UI.toast(t('common.saved'));
      route();
    } catch (err) {
      UI.toast(UI.errorText(err), 'error');
    }
  }

  function openNewSwimmer(data) {
    const groups = data.groups || [];
    UI.openModal({
      title: t('swimmers.newSwimmer'),
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('swimmers.fullName'))}</label><input class="input" name="full_name" required></div>
          <div class="field"><label>${esc(t('swimmers.birthDate'))} (${esc(t('common.optional'))})</label>${UI.dateInput({ name: 'birth_date' })}<p class="field-help">${esc(t('help.birthDate'))}</p></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('swimmers.gender'))}</label>
            <select class="select" name="gender"><option value="">—</option>
              <option value="male">${esc(t('swimmers.male'))}</option>
              <option value="female">${esc(t('swimmers.female'))}</option></select></div>
          <div class="field"><label>${esc(t('swimmers.level'))}</label><input class="input" name="level" placeholder="Level 2"><p class="field-help">${esc(t('help.level'))}</p></div>
        </div>
        <div class="field"><label>${esc(t('swimmers.group'))}</label>
          <select class="select" name="group_id"><option value="">—</option>
            ${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
          <p class="field-help">${esc(t('help.swimmerGroup'))}</p></div>`,
      onConfirm: async (modal) => {
        const get = (n) => modal.querySelector(`[name="${n}"]`).value.trim();
        const name = get('full_name');
        if (name.length < 2) { UI.toast(t('errors.org_name_invalid'), 'error'); return; }
        const birth = readDate(modal, 'birth_date', { required: false });
        if (!birth.ok) return;
        const swimmer = await API.addSwimmer({
          full_name: name, birth_date: birth.ok ? birth.iso : null,
          gender: get('gender') || null, level: get('level') || null,
        });
        const groupId = get('group_id');
        if (groupId) await API.joinGroup({ groupId, swimmerId: swimmer.id });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }

  function groupList(data) {
    return (data.groups || []).filter((g) => g.is_active !== false);
  }

  function openManageGroups(data) {
    const swimmer = data.swimmer;
    const mine = (swimmer.groups || []).map((g) => g.id);
    const available = groupList(data).filter((g) => !mine.includes(g.id));
    const box = UI.openModal({
      title: `${t('groups.manage')} · ${swimmer.full_name}`,
      confirmLabel: available.length ? t('common.add') : '',
      body: `
        <div class="stack">
          ${mine.length ? mine.map((id) => {
            const g = groupList(data).find((x) => x.id === id);
            return `<div class="between"><span>${esc(g ? g.name : id)}</span>
              <button class="btn btn-sm btn-danger" data-drop="${esc(id)}">${esc(t('groups.removeFromGroup'))}</button></div>`;
          }).join('') : `<span class="muted small">${esc(t('groups.noMembers'))}</span>`}
        </div>
        ${available.length ? `<div class="field"><label>${esc(t('groups.addSwimmer'))}</label>
          <select class="select" name="group_id">${available.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></div>` : ''}`,
      onConfirm: async (modal) => {
        const sel = modal.querySelector('[name="group_id"]');
        if (!sel || !sel.value) { UI.closeModal(); return; }
        try {
          await API.addToGroup({ groupId: sel.value, swimmerId: swimmer.id });
          UI.closeModal(); UI.toast(t('common.saved')); route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
    if (!box) return;
    box.addEventListener('click', (e) => {
      const drop = e.target.closest('[data-drop]');
      if (!drop) return;
      UI.closeModal();
      removeFromGroup(drop.dataset.drop, swimmer.id, data, () => openManageGroups(data));
    });
  }

  async function removeFromGroup(groupId, swimmerId, data, after) {
    const group = groupList(data).find((g) => g.id === groupId);
    const swimmer = (data.swimmers || []).find((s) => s.id === swimmerId) || data.swimmer;
    let saved = 0;
    try { saved = await API.groupAttendanceCount({ groupId, swimmerId }); } catch { saved = 0; }
    UI.openModal({
      title: t('groups.removeFromGroup'),
      confirmLabel: t('groups.remove'),
      danger: true,
      body: `<p>${esc(t('groups.removeConfirm', { name: swimmer?.full_name || '', group: group?.name || '' }))}</p>
        ${saved ? `<p class="small">${esc(t('groups.removeKeepsAttendance', { n: UI.num(saved) }))}</p>` : ''}`,
      onConfirm: async () => {
        try {
          await API.removeFromGroup({ groupId, swimmerId });
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
          if (after) setTimeout(after, 300);
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function openAddToGroup(groupId, data) {
    const group = groupList(data).find((g) => g.id === groupId);
    const inGroup = new Set((data.swimmers || []).filter((s) => (s.groups || []).some((g) => g.id === groupId)).map((s) => s.id));
    const candidates = (data.swimmers || []).filter((s) => !inGroup.has(s.id));
    UI.openModal({
      title: `${t('groups.addSwimmer')} · ${group ? group.name : ''}`,
      confirmLabel: t('common.add'),
      body: candidates.length
        ? `<div class="field"><label>${esc(t('swimmers.title'))}</label>
            <select class="select" name="swimmer_id">${candidates.map((s) => `<option value="${esc(s.id)}">${esc(s.full_name)}${s.level ? ' · ' + esc(s.level) : ''}</option>`).join('')}</select></div>`
        : `<p class="muted">${esc(t('groups.allEnrolled'))}</p>`,
      onConfirm: async (modal) => {
        const sel = modal.querySelector('[name="swimmer_id"]');
        if (!sel || !sel.value) { UI.closeModal(); return; }
        try {
          await API.addToGroup({ groupId, swimmerId: sel.value });
          UI.closeModal(); UI.toast(t('common.saved')); route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  // a branch that was typed wrong used to be stuck: archive and start over.
  // one form now covers both, so fixing an address is an edit, not a new branch.
  // freeze / extend / resume: each carries a reason and goes through the one RPC that writes
  // the pause row, the adjustment row and the audit line together.
  function openSubscriptionMove(kind, id) {
    const titles = { freeze: 'sub.freeze', extend: 'sub.extend', resume: 'sub.resume' };
    const body = kind === 'resume'
      ? `<p class="muted">${esc(t('sub.resumeHint'))}</p>
         <div class="field"><label>${esc(t('sub.reason'))}</label><textarea class="input" name="reason" rows="2"></textarea>
           <p class="field-help">${esc(t('sub.reasonHint'))}</p></div>`
      : `<div class="field"><label>${esc(t(kind === 'freeze' ? 'sub.freezeDays' : 'sub.extendDays'))}</label>
           <input class="input num" name="days" inputmode="numeric" value="7"></div>
         <div class="field"><label>${esc(t('sub.reason'))}</label><textarea class="input" name="reason" rows="2"></textarea>
           <p class="field-help">${esc(t('sub.reasonHint'))}</p></div>`;
    UI.openModal({
      title: t(titles[kind]),
      confirmLabel: t('common.save'),
      body,
      onConfirm: async (modal) => {
        const reason = (modal.querySelector('[name="reason"]').value || '').trim();
        const daysEl = modal.querySelector('[name="days"]');
        const days = daysEl ? Number(daysEl.value) : null;
        if (reason.length < 3) { UI.toast(t('sub.reasonRequired'), 'error'); return; }
        if (daysEl && (!Number.isFinite(days) || days <= 0)) { UI.toast(t('sub.daysRequired'), 'error'); return; }
        try {
          await API.subscriptionAction(id, kind, { days: daysEl ? days : null, reason });
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function openBranchForm(branch) {
    const b = branch || null;
    UI.openModal({
      title: t(b ? 'settings.editBranch' : 'groups.newBranch'),
      confirmLabel: t('common.save'),
      body: `
        <div class="field"><label>${esc(t('common.name'))}</label><input class="input" name="name" value="${esc(b?.name || '')}"></div>
        <div class="field"><label>${esc(t('groups.branchAddress'))} (${esc(t('common.optional'))})</label><input class="input" name="address" value="${esc(b?.address || '')}"></div>
        <div class="field"><label>${esc(t('common.phone'))} (${esc(t('common.optional'))})</label><input class="input" name="phone" inputmode="tel" value="${esc(b?.phone || '')}"></div>`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`).value || '').trim();
        const name = val('name');
        if (name.length < 1) { UI.toast(t('errors.org_name_invalid'), 'error'); return; }
        const patch = { name, address: val('address') || null, phone: val('phone') || null };
        try {
          if (b) await API.updateBranch(b.id, patch);
          else await API.addBranch(patch);
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function openNewBranch() { openBranchForm(null); }

  const HOURS12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const MINUTES = ['00', '15', '30', '45'];

  function timeSelects(prefix, h, m, p) {
    const hh = h || 4;
    const mm = m || '00';
    const pp = p || 'pm';
    return `<div class="row" style="gap:6px">
                <select class="select" name="${prefix}_h">${HOURS12.map((x) => `<option value="${x}" ${x === hh ? 'selected' : ''}>${esc(UI.num(x))}</option>`).join('')}</select>
                <select class="select" name="${prefix}_m">${MINUTES.map((x) => `<option value="${x}" ${x === mm ? 'selected' : ''}>${x}</option>`).join('')}</select>
                <select class="select" name="${prefix}_p"><option value="am" ${pp === 'am' ? 'selected' : ''}>${esc(t('help.am'))}</option><option value="pm" ${pp === 'pm' ? 'selected' : ''}>${esc(t('help.pm'))}</option></select>
              </div>`;
  }

  function readTime(modal, prefix) {
    const val = (n) => (modal.querySelector(`[name="${prefix}_${n}"]`) || {}).value || '';
    return { h: Number(val('h')), m: val('m'), p: val('p') };
  }

  function to24(h12, m, p) {
    let h = Number(h12) % 12;
    if (p === 'pm') h += 12;
    return `${String(h).padStart(2, '0')}:${m}`;
  }

  function from24(value) {
    const parts = String(value || '16:00').split(':');
    const H = Number(parts[0]) || 0;
    const M = Number(parts[1]) || 0;
    const p = H >= 12 ? 'pm' : 'am';
    const h = H % 12 === 0 ? 12 : H % 12;
    const m = MINUTES.reduce((best, cur) => (Math.abs(Number(cur) - M) < Math.abs(Number(best) - M) ? cur : best), '00');
    return { h, m, p };
  }

  function openNewGroup(data) {
    const branches = data.branches || [];
    const coaches = (data.members || []).filter((m) => ['coach', 'manager', 'owner'].includes(m.role));
    if (!branches.length) {
      UI.toast(t('common.empty'), 'error');
      return;
    }
    UI.openModal({
      title: t('groups.newGroup'),
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('groups.name'))}</label><input class="input" name="name"></div>
          <div class="field"><label>${esc(t('groups.level'))}</label><input class="input" name="level"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('groups.branch'))}</label>
            <select class="select" name="branch_id">${branches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
          <div class="field"><label>${esc(t('groups.capacity'))}</label><input class="input" type="number" min="1" max="500" name="capacity" value="12"><p class="field-help">${esc(t('help.capacity'))}</p></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('groups.coach'))}</label>
            <select class="select" name="coach_member_id"><option value="">—</option>
              ${coaches.map((m) => `<option value="${m.id}">${esc(m.full_name || m.role)}</option>`).join('')}</select></div>
          <div class="field"><label>${esc(t('groups.schedule'))} (${esc(t('common.optional'))})</label>
            <select class="select" name="slot_day">
              <option value="">—</option>
              ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<option value="${i}">${esc(t('groups.days')[i])}</option>`).join('')}
            </select>
            <p class="field-help">${esc(t('help.slotDay'))}</p></div>
          <div class="field"><label>${esc(t('help.startTime'))}</label>
              ${timeSelects('start', 4, '00', 'pm')}</div>
          <div class="field"><label>${esc(t('help.endTime'))}</label>
              ${timeSelects('end', 5, '00', 'pm')}</div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => modal.querySelector(`[name="${n}"]`).value.trim();
        const name = val('name');
        if (name.length < 1) { UI.toast(t('errors.group_name_required'), 'error'); return; }
        const cap = Number(val('capacity'));
        if (!cap || cap < 1) { UI.toast(t('help.capacity'), 'error'); return; }
        const day = val('slot_day');
        const st = readTime(modal, 'start');
        const en = readTime(modal, 'end');
        const start = to24(st.h, st.m, st.p);
        const end = to24(en.h, en.m, en.p);
        if (day !== '' && start >= end) { UI.toast(t('errors.slot_order'), 'error'); return; }
        await API.addGroup({
          branch_id: val('branch_id'), name, level: val('level') || null,
          capacity: cap,
          coach_member_id: val('coach_member_id') || null,
          day: day === '' ? null : Number(day),
          start: day === '' ? null : start,
          end: day === '' ? null : end,
        });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }

  function openEditGroup(data, groupId) {
    const group = (data.groups || []).find((x) => x.id === groupId);
    if (!group) return;
    const coaches = (data.members || []).filter((m) => ['coach', 'manager', 'owner'].includes(m.role));
    const days = t('groups.days');
    let slotList = (group.slots || []).map((x) => ({
      day: Number(x.day_of_week),
      start: String(x.starts_at).slice(0, 5),
      end: String(x.ends_at).slice(0, 5),
    }));
    const slotText = (x) => `${days[x.day] || ''} · ${UI.time(x.start)} – ${UI.time(x.end)}`;
    const back = UI.openModal({
      title: group.name,
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('groups.name'))}</label><input class="input" name="name" value="${esc(group.name)}"></div>
          <div class="field"><label>${esc(t('groups.level'))}</label><input class="input" name="level" value="${esc(group.level || '')}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('groups.capacity'))}</label><input class="input" type="number" min="1" max="500" name="capacity" value="${group.capacity}"><p class="field-help">${esc(t('help.capacity'))}</p></div>
          <div class="field"><label>${esc(t('groups.branch'))}</label>
            <select class="select" name="branch_id">
              ${(data.branches || []).map((b) => `<option value="${b.id}" ${b.id === group.branch_id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            </select></div>
          <div class="field"><label>${esc(t('groups.coach'))}</label>
            <select class="select" name="coach_member_id"><option value="">—</option>
              ${coaches.map((m) => `<option value="${m.id}" ${m.id === group.coach_member_id ? 'selected' : ''}>${esc(m.full_name || m.role)}</option>`).join('')}
            </select></div>
        </div>
        <div class="field"><label>${esc(t('groups.schedule'))}</label>
          <div class="slot-chips" data-chips></div>
          <p class="field-help">${esc(t('help.scheduleChange'))}</p></div>
        <div class="field">
          <div class="row" style="gap:6px">
            <select class="select" name="nslot_day" style="flex:1.3 1 110px">
              <option value="">—</option>
              ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<option value="${i}">${esc(days[i])}</option>`).join('')}
            </select>
            ${timeSelects('nstart', 4, '00', 'pm')}
            ${timeSelects('nend', 5, '00', 'pm')}
          </div>
          <div class="slot-add"><button class="btn btn-sm" data-action="add-slot" type="button">+ ${esc(t('groups.addSession'))}</button></div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => modal.querySelector(`[name="${n}"]`).value.trim();
        await API.updateGroup(group.id, {
          name: val('name'), level: val('level') || null,
          capacity: Number(val('capacity')) || group.capacity,
          branch_id: val('branch_id') || group.branch_id,
          coach_member_id: val('coach_member_id') || null,
        });
        // keep the rows that stayed (their ids stay too), touch only what changed
        await API.syncSlots(group.id, group.slots || [], slotList.map((x) => ({ day_of_week: x.day, starts_at: x.start, ends_at: x.end })));
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
    const chips = back.querySelector('[data-chips]');
    const paint = () => {
      chips.innerHTML = slotList.length
        ? slotList.map((x, i) => `<span class="slot-chip">${esc(slotText(x))}<button class="slot-x" type="button" data-remove="${i}" aria-label="${esc(t('common.remove'))}">✕</button></span>`).join('')
        : `<span class="slot-empty">${esc(t('groups.noSchedule'))}</span>`;
    };
    paint();
    chips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove]');
      if (!btn) return;
      slotList.splice(Number(btn.getAttribute('data-remove')), 1);
      paint();
    });
    back.querySelector('[data-action="add-slot"]').addEventListener('click', () => {
      const val = (n) => (back.querySelector(`[name="${n}"]`) || {}).value || '';
      if (val('nslot_day') === '') { UI.toast(t('help.slotDay'), 'error'); return; }
      const st = readTime(back, 'nstart');
      const en = readTime(back, 'nend');
      const start = to24(st.h, st.m, st.p);
      const end = to24(en.h, en.m, en.p);
      if (start >= end) { UI.toast(t('errors.slot_order'), 'error'); return; }
      const day = Number(val('nslot_day'));
      if (slotList.some((x) => x.day === day && x.start === start && x.end === end)) { UI.toast(t('common.saved'), 'info'); return; }
      slotList.push({ day, start, end });
      slotList.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
      paint();
    });
  }



  // a branch leaves only when nothing is attached to it; the server says so if it is not
  function openDeleteBranch(id, name) {
    UI.openModal({
      title: t('settings.branches'),
      confirmLabel: t('common.delete'),
      body: `<p>${esc(t('settings.deleteBranchAsk', { name }))}</p>`,
      onConfirm: async () => {
        try {
          await API.deleteBranch(id);
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) {
          UI.toast(UI.errorText(err), 'error');
        }
      },
    });
  }

  async function saveSettings() {
    const view = document.getElementById('view');
    const val = (n) => (view.querySelector(`[name="${n}"]`) || {}).value || '';
    const name = val('name').trim();
    if (name.length < 2) { UI.toast(t('errors.org_name_invalid'), 'error'); return; }
    try {
      // every field on this screen goes through the API layer now: one call,
      // one key, and the server keeps the whitelist (the slug is the owner's)
      const patch = { name, locale: val('locale'), timezone: val('timezone') };
      const slug = val('slug').trim();
      if (slug) patch.slug = slug;
      const fileInput = view.querySelector('[data-role="org-logo"]');
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (file) patch.logo_url = await API.uploadLogo(file);
      const saved = await API.updateSettings(patch);
      const org = (saved && saved.org) || patch;
      // no .catch here: a refusal is the answer, and "saved" would be a lie
      await API.saveOrgSettings({ session_minutes: (view.querySelector("[name=session_minutes]") ? Number(view.querySelector("[name=session_minutes]").value) : null) || null, invoice_note: (view.querySelector("[name=invoice_note]") || {}).value || null,
        invoice_note_en: (view.querySelector("[name=invoice_note_en]") || {}).value || null });
      const prefEl = view.querySelector('[name=invoice_prefix]');
      const nextEl = view.querySelector('[name=invoice_next_no]');
      if (prefEl && nextEl) await API.saveInvoiceNumbering(prefEl.value.trim(), Number(nextEl.value) || 1);
      const rateEl = view.querySelector('[name=tax_rate]');
      const labelEl = view.querySelector('[name=tax_label]');
      if (rateEl) await API.saveTax(Number(rateEl.value) || 0, labelEl ? labelEl.value : null);
      S.org = { ...(S.org || {}), ...org };
      if (org.locale && org.locale !== I18n.locale()) {
        localStorage.setItem('aquanex.locale', org.locale);
        await I18n.load(org.locale);
        I18n.apply();
      }
      renderShell();
      UI.toast(t('common.saved'));
      route();
    } catch (err) {
      UI.toast(UI.errorText(err), 'error');
    }
  }



  async function exportAuditCsv() {
    const f = auditState();
    try {
      const rows = [];
      for (let page = 0; page < 40; page += 1) {
        const res = await API.audit({ ...f, page, size: 200 });
        const batch = res.rows || res || [];
        rows.push(...batch);
        if (batch.length < 200 || rows.length >= (res.total || 0)) break;
      }
      const head = [t('audit.when'), t('audit.who'), t('audit.action'), t('audit.entity'), t('audit.what')];
      const body = rows.map((r) => {
        const d = r.detail || {};
        const parts = Object.entries(d.after || d.before || {}).slice(0, 6).map(([k, v]) => {
          const map = (currentAuditNames || {})[k];
          const empty = v === null || v === undefined || v === '';
          // an internal id is not information for whoever opens the file: keep a short tag
          const raw = String(v);
          const short = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(raw) ? `#${raw.slice(0, 8)}` : raw;
          const shown = empty ? '—' : (map && map[v] ? map[v] : (I18n.get('audit.val.' + v) || short));
          return `${I18n.get('audit.field.' + k) || k}: ${shown}`;
        });
        return [String(r.at).slice(0, 19).replace('T', ' '), (currentPeople || {})[r.actor] || t('audit.system'),
          t('audit.act.' + r.action) || r.action, I18n.get('audit.ent.' + r.entity) || r.entity, parts.join(' | ')];
      });
      UI.downloadCSV(`aquanex-audit-${UI.localISO()}.csv`, [head, ...body]);
      UI.toast(t('common.saved'));
    } catch (err) {
      UI.toast(UI.errorText(err), 'error');
    }
  }


  function exportReportsCsv() {
    const d = currentReports;
    if (!d) return;
    const att = d.attendance || [];
    const pays = d.payments || [];
    const groups = d.groups || [];
    const names = d.swimmerNames || {};
    const head = [t('reports.group'), t('reports.count'), t('reports.present'), t('reports.absent'), t('reports.excused'), `${t('reports.rateShort')} %`];
    const rows = groups.map((g) => {
      const mine = att.filter((x) => x.group_id === g.id);
      const p = mine.filter((x) => x.status === 'present').length;
      const ab = mine.filter((x) => x.status === 'absent').length;
      const ex = mine.filter((x) => x.status === 'excused').length;
      return [g.name, mine.length, p, ab, ex, mine.length ? Math.round((p / mine.length) * 100) : ''];
    }).filter((r) => r[1] > 0);
    const swimmerRows = [];
    const byId = new Map();
    for (const a of att) {
      const row = byId.get(a.swimmer_id) || { total: 0, present: 0, absent: 0, excused: 0 };
      row.total += 1;
      if (a.status === 'present') row.present += 1;
      else if (a.status === 'absent') row.absent += 1;
      else if (a.status === 'excused') row.excused += 1;
      byId.set(a.swimmer_id, row);
    }
    const meta2 = d.swimmerMeta || {};
    for (const [id, r] of byId) {
      const m = meta2[id] || {};
      swimmerRows.push([names[id] || '—', m.group || '', m.birth || '', m.age || '', r.total, r.present, r.absent, r.excused,
        r.total ? Math.round((r.present / r.total) * 100) : '']);
    }
    const revenue = pays.reduce((s, p) => s + Number(p.amount || 0), 0);
    const meta = [
      [t('reports.title'), `${d.from} → ${d.to}`],
      [t('reports.sessions'), att.length],
      [`${t('reports.revenue')} (${t('common.egp')})`, Number(revenue)],
      [],
    ];
    UI.downloadCSV(`aquanex-reports-${d.from}-${d.to}.csv`, [
      ...meta,
      head,
      ...rows,
      [],
      [t('payments.swimmer'), t('reports.group'), t('swimmers.birthDate'), t('swimmers.age'), t('reports.count'), t('reports.present'), t('reports.absent'), t('reports.excused'), `${t('reports.rateShort')} %`],
      ...swimmerRows,
    ]);
    UI.toast(t('common.saved'));
  }

  function exportReportPdf() {
    const d = currentReports;
    if (!d) return;
    const org = S.org?.name || 'AQUANEX';
    const att = d.attendance || [];
    const pays = d.payments || [];
    const groups = d.groups || [];
    const present = att.filter((x) => x.status === 'present').length;
    const rate = att.length ? Math.round((present / att.length) * 100) : 0;
    const revenue = pays.reduce((s, p) => s + Number(p.amount || 0), 0);
    const rows = groups.map((g) => {
      const mine = att.filter((x) => x.group_id === g.id);
      const p = mine.filter((x) => x.status === 'present').length;
      return { name: g.name, total: mine.length, present: p, rate: mine.length ? Math.round((p / mine.length) * 100) : null };
    }).filter((g) => g.total > 0);
    const methods = ['cash', 'transfer'].map((m) => {
      const mine = pays.filter((p) => p.method === m);
      return { m, count: mine.length, amount: mine.reduce((s, p) => s + Number(p.amount || 0), 0) };
    });
    UI.printHtml(`
      <div class="receipt report-sheet">
        <div class="receipt-head">
          <h1>${esc(org)}</h1>
          <div class="muted">${esc(t('reports.title'))} · ${esc(UI.date(d.from))} — ${esc(UI.date(d.to))}</div>
        </div>
        <table class="table">
          <tbody>
            <tr><th>${esc(t('reports.sessions'))}</th><td>${esc(UI.num(att.length))}</td></tr>
            <tr><th>${esc(t('reports.rate'))}</th><td>${esc(UI.num(rate))}%</td></tr>
            <tr><th>${esc(t('reports.revenue'))}</th><td>${esc(UI.money(revenue))} ${esc(t('common.egp'))}</td></tr>
            <tr><th>${esc(t('reports.paymentsCount'))}</th><td>${esc(UI.num(pays.length))}</td></tr>
          </tbody>
        </table>
        <h2 style="font-size:15px;margin:16px 0 6px">${esc(t('reports.byGroup'))}</h2>
        <table class="table">
          <thead><tr><th>${esc(t('reports.group'))}</th><th>${esc(t('reports.count'))}</th><th>${esc(t('reports.present'))}</th><th>${esc(t('reports.rateShort'))}</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(UI.num(r.total))}</td><td>${esc(UI.num(r.present))}</td><td>${r.rate === null ? '—' : esc(UI.num(r.rate)) + '%'}</td></tr>`).join('')}</tbody>
        </table>
        <h2 style="font-size:15px;margin:16px 0 6px">${esc(t('reports.byMethod'))}</h2>
        <table class="table">
          <thead><tr><th>${esc(t('reports.method'))}</th><th>${esc(t('reports.count'))}</th><th>${esc(t('reports.total'))}</th></tr></thead>
          <tbody>${methods.map((m) => `<tr><td>${esc(t('payments.' + m.m))}</td><td>${esc(UI.num(m.count))}</td><td>${esc(UI.money(m.amount))} ${esc(t('common.egp'))}</td></tr>`).join('')}</tbody>
        </table>
        <p class="muted small">${esc(t('payments.receiptIssued'))} ${esc(UI.date(UI.localISO()))}</p>
      </div>`, t('reports.exportPdf'));
  }

  // the invoice lines the academy chose, in its own order
  function invoiceRows(p, sub, period) {
    const chosen = Array.isArray(S.org && S.org.invoice_fields) && S.org.invoice_fields.length
      ? S.org.invoice_fields
      : ['no', 'date', 'swimmer', 'period', 'method', 'amount'];
    const R = (label, value, cls) => '<tr><th>' + esc(label) + '</th><td' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</td></tr>';
    const line = {
      no: () => R(t('portal.invoiceNo'), '<span class="mono">' + esc(p.invoice_no || '—') + '</span>'),
      date: () => R(t('common.date'), esc(UI.dmy(p.paid_on)), 'num'),
      swimmer: () => R(t('payments.swimmer'), esc(p.swimmers && p.swimmers.full_name ? p.swimmers.full_name : '')),
      period: () => R(t('portal.invoicePeriod'), period),
      method: () => R(t('payments.method'), esc(t('payments.' + p.method))),
      amount: () => R(t('payments.amount'), '<b>' + esc(UI.money(p.amount)) + ' ' + esc(t('common.egp')) + '</b>'),
      reference: () => R(t('payments.reference'), esc(p.reference || '—')),
      note: () => R(t('payments.note'), esc(p.note || '—')),
    };
    // the package price, what was taken off it, and what was actually paid
    const disc = Number((sub && sub.discount_amount) || 0);
    if (disc > 0) {
      const price = Number((sub.packages && sub.packages.price) || 0);
      if (price > 0) rows.push(R(t('discount.price'), esc(UI.money(price)) + ' ' + esc(t('common.egp'))));
      rows.push(R(t('discount.label'), '<b dir="ltr">-' + esc(UI.money(disc)) + '</b> ' + esc(t('common.egp'))
        + (sub.discount_reason ? ' <span class="small muted">' + esc(sub.discount_reason) + '</span>' : '')));
    }
    const rate = Number(S.org && S.org.tax_rate) || 0;
    const keep = rate > 0 ? chosen.filter((k) => k !== 'amount') : chosen;
    const rows = keep.filter((k) => line[k]).map((k) => line[k]());
    if (rate > 0) {
      const base = Number(p.amount) || 0;
      const tax = Math.round(base * rate) / 100;
      const label = (S.org && S.org.tax_label) || t('invoice.tax');
      rows.push(R(t('invoice.subtotal'), esc(UI.money(base)) + ' ' + esc(t('common.egp'))));
      rows.push(R(label + ' ' + UI.num(rate) + '%', esc(UI.money(tax)) + ' ' + esc(t('common.egp'))));
      rows.push(R(t('invoice.total'), '<b>' + esc(UI.money(base + tax)) + ' ' + esc(t('common.egp')) + '</b>'));
    }
    return rows;
  }

  // the foot of the sheet speaks the sheet's language: no Arabic sentence on an English
  // invoice, and no English one on an Arabic invoice
  function invoiceNoteLine() {
    const org = S.org || {};
    const note = I18n.locale() === 'en' ? org.invoice_note_en : org.invoice_note;
    return note ? `<p class="small"${I18n.locale() === 'en' ? ' dir="ltr"' : ''}>${esc(note)}</p>` : '';
  }

  function invoiceHtml(p) {
    const org = S.org?.name || 'AQUANEX';
    // the staff queries embed subscriptions, the swimmer card returns subscription: accept both
    const sub = p.subscriptions || p.subscription;
    const period = sub ? `${esc(t('portal.periodFrom'))} <span class="num">${esc(UI.dmy(sub.starts_on))}</span> · ${esc(UI.count(sub.sessions_total, 'sessions'))}` : '—';
    return `
      <div class="receipt">
        <div class="receipt-head">
          <h1>${esc(org)}</h1>
          <div class="muted">${esc(t('portal.invoice'))} · <span class="mono">${esc(p.invoice_no || '—')}</span></div>
        </div>
        <table class="table">
          <tbody>
            ${invoiceRows(p, sub, period).join('')}
            ${(() => {
              const rf = ((S.refundsByPayment || {})[p.id] || []);
              if (!rf.length) return '';
              const back = rf.reduce((sum, r) => sum + Number(r.amount || 0), 0);
              return rf.map((r) => `<tr><th>${esc(t('refund.row'))} · <span class="num">${esc(UI.dmy(r.refunded_on))}</span></th>
                <td><b dir="ltr">-${esc(UI.money(r.amount))} ${esc(t('common.egp'))}</b> <span class="small muted">${esc(r.reason || '')}</span></td></tr>`).join('')
                + `<tr><th>${esc(t('refund.netPaid'))}</th><td><b>${esc(UI.money(Number(p.amount || 0) - back))} ${esc(t('common.egp'))}</b></td></tr>`;
            })()}
          </tbody>
        </table>
        ${invoiceNoteLine()}
        <p class="muted small">${esc(t('portal.invoiceNote'))}</p>
        <p class="muted small">${esc(t('payments.receiptIssued'))} ${esc(UI.date(UI.localISO()))}</p>
      </div>`;
  }

  function openInvoice(id) {
    const p = (currentInvoices || []).find((x) => x.id === id);
    if (!p) return;
    UI.openModal({
      title: `${t('portal.invoice')} ${p.invoice_no || ''}`.trim(),
      confirmLabel: t('portal.printInvoice'),
      body: invoiceHtml(p),
      onConfirm: () => { UI.closeModal(); UI.printHtml(invoiceHtml(p), t('portal.invoice')); },
    });
  }

  function printReceipt(paymentId) {
    const p = (currentPayRows || []).find((x) => x.id === paymentId);
    if (!p) return;
    // one payment is one document: the staff receipt and the parent invoice are the same sheet
    UI.printHtml(invoiceHtml(p), t('portal.invoice'));
  }

  function legacyReceipt(paymentId) {
    const p = (currentPayRows || []).find((x) => x.id === paymentId);
    if (!p) return;
    const org = S.org?.name || 'AQUANEX';
    UI.printHtml(`
      <div class="receipt">
        <div class="receipt-head">
          <h1>${esc(org)}</h1>
          <div class="muted">${esc(t('payments.receiptTitle'))}</div>
        </div>
        <table class="table">
          <tbody>
            <tr><th>${esc(t('common.date'))}</th><td>${esc(UI.date(p.paid_on))}</td></tr>
            <tr><th>${esc(t('payments.swimmer'))}</th><td>${esc(p.swimmers?.full_name || '—')}</td></tr>
            <tr><th>${esc(t('payments.method'))}</th><td>${esc(t('payments.' + p.method))}</td></tr>
            <tr><th>${esc(t('payments.reference'))}</th><td>${esc(p.reference || '—')}</td></tr>
            <tr><th>${esc(t('payments.amount'))}</th><td><b>${esc(UI.money(p.amount))} ${esc(t('common.egp'))}</b></td></tr>
          </tbody>
        </table>
        <p class="muted small">${esc(t('payments.receiptNote'))}</p>
        <p class="muted small">${esc(t('payments.receiptIssued'))} ${esc(UI.date(UI.localISO()))}</p>
      </div>`, t('payments.receipt'));
  }

  function openNewMessage() {
    const kids = (S.children || []);
    UI.openModal({
      title: t('portal.newMessage'),
      confirmLabel: t('common.send'),
      body: `
        <div class="field"><label>${esc(t('complaint.kind'))}</label>
          <select class="select" name="kind">
            ${['question', 'complaint', 'suggestion'].map((k) => `<option value="${k}">${esc(t('complaint.' + k))}</option>`).join('')}
          </select></div>
        <div class="field"><label>${esc(t('portal.messageSubject'))}</label>
          <input class="input" name="subject" maxlength="160" required></div>
        <div class="field"><label>${esc(t('portal.messageBody'))}</label>
          <textarea class="input" name="body" rows="5" maxlength="4000" required></textarea></div>
        <div class="field"><label>${esc(t('portal.aboutChild'))}</label>
          <select class="select" name="swimmer_id">
            <option value="">${esc(t('portal.allChildren'))}</option>
            ${kids.map((s) => `<option value="${s.id}">${esc(UI.swimmerLabel(s))}</option>`).join('')}
          </select></div>`,
      onConfirm: async (box) => {
        const subject = (box.querySelector('[name="subject"]').value || '').trim();
        const body = (box.querySelector('[name="body"]').value || '').trim();
        if (!subject || !body) { UI.toast(t('portal.messageRequired'), 'error'); return; }
        try {
          const kindEl = box.querySelector('[name="kind"]');
          await API.sendMessage({ subject, body, kind: kindEl ? kindEl.value : 'question', swimmer_id: box.querySelector('[name="swimmer_id"]').value || null });
          UI.closeModal(); UI.toast(t('portal.messageSent')); route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function openReplyMessage(id) {
    const m = (currentMessages || []).find((x) => x.id === id);
    if (!m) return;
    UI.openModal({
      title: t('inbox.replyTitle'),
      confirmLabel: t('common.send'),
      body: `
        <p class="muted small">${esc(m.subject)}</p>
        <div class="row wrap" style="gap:6px;margin:2px 0 8px">
          ${['thanks', 'seen', 'renew', 'schedule'].map((k) => `<button class="btn btn-sm btn-ghost" type="button" data-template="${k}">${esc(t('inbox.tpl.' + k))}</button>`).join('')}
        </div>
        <div class="field"><label>${esc(t('inbox.replyBody'))}</label>
          <textarea class="input" name="reply" rows="5" maxlength="4000">${esc(m.reply_body || '')}</textarea></div>`,
      onConfirm: async (box) => {
        const reply = (box.querySelector('[name="reply"]').value || '').trim();
        if (!reply) { UI.toast(t('portal.messageRequired'), 'error'); return; }
        try {
          await API.replyMessage(id, reply);
          UI.closeModal(); UI.toast(t('inbox.replied')); route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
    // a template fills the box so the answer starts from a sentence, not from a blank page
    document.querySelectorAll('[data-template]').forEach((b) => {
      b.addEventListener('click', () => {
        const box = document.querySelector('.modal [name="reply"]');
        if (!box) return;
        const text = t('inbox.tplBody.' + b.dataset.template);
        box.value = box.value.trim() ? `${box.value.trim()}\n${text}` : text;
        box.focus();
      });
    });
  }

  function openRecordMark(swimmerId) {
    if (!swimmerId) return;
    const strokes = ['free', 'back', 'breast', 'fly'];
    UI.openModal({
      title: t('passport.recordMark'),
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('passport.strokeLabel'))}</label>
            <select class="select" name="stroke">${strokes.map((x) => `<option value="${x}">${esc(t('passport.stroke.' + x))}</option>`).join('')}</select></div>
          <div class="field"><label>${esc(t('passport.distance'))}</label>
            <select class="select" name="distance_m">${[25, 50, 100, 200, 400].map((d) => `<option value="${d}" ${d === 100 ? 'selected' : ''}>${d} ${esc(t('passport.m'))}</option>`).join('')}</select></div>
          <div class="field"><label>${esc(t('passport.poolLength'))}</label>
            <select class="select" name="pool_length">
              <option value="">${esc(t('passport.poolUnknown'))}</option>
              <option value="25">25 ${esc(t('passport.m'))}</option>
              <option value="50">50 ${esc(t('passport.m'))}</option>
            </select>
            <p class="field-help">${esc(t('passport.poolHelp'))}</p></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('passport.time'))}</label>
            <div class="row" style="gap:6px">
              <input class="input" type="number" min="0" max="59" name="mm" placeholder="${esc(t('passport.min'))}" value="0">
              <input class="input" type="number" min="0" max="59" name="ss" placeholder="${esc(t('passport.sec'))}" value="0">
              <input class="input" type="number" min="0" max="99" name="hh" placeholder="${esc(t('passport.hundredths'))}" value="0">
            </div>
            <p class="field-help">${esc(t('passport.timeHelp'))}</p></div>
          <div class="field"><label>${esc(t('common.date'))}</label>
            ${UI.dateInput({ name: 'recorded_on', value: UI.localISO() })}</div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('passport.kind'))}</label>
            <select class="select" name="kind">
              <option value="trial">${esc(t('passport.trial'))}</option>
              <option value="competition">${esc(t('passport.competition'))}</option>
            </select></div>
          <div class="field"><label>${esc(t('passport.meet'))} (${esc(t('common.optional'))})</label>
            <input class="input" name="meet_name"></div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`) || {}).value || '';
        const mm = Number(val('mm')) || 0;
        const ss = Number(val('ss')) || 0;
        const hh = Number(val('hh')) || 0;
        const seconds = mm * 60 + ss + hh / 100;
        if (seconds <= 0) { UI.toast(t('passport.timeInvalid'), 'error'); return; }
        const recDate = readDate(modal, 'recorded_on');
        if (!recDate.ok) return;
        await API.addMark({
          swimmer_id: swimmerId,
          stroke: val('stroke'),
          distance_m: Number(val('distance_m')),
          seconds: Math.round(seconds * 100) / 100,
          recorded_on: recDate.iso,
          kind: val('kind'),
          meet_name: val('kind') === 'competition' ? (val('meet_name').trim() || null) : null,
          pool_length: val('pool_length') ? Number(val('pool_length')) : null,
        });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }

  function openRateSkill(swimmerId) {
    if (!swimmerId) return;
    const strokes = ['free', 'back', 'breast', 'fly'];
    UI.openModal({
      title: t('passport.rateSkill'),
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('passport.skillLabel'))}</label>
            <select class="select" name="skill">${strokes.map((x) => `<option value="${x}">${esc(t('passport.stroke.' + x))}</option>`).join('')}</select></div>
          <div class="field"><label>${esc(t('passport.stars'))}</label>
            <select class="select" name="stars">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${UI.num(n)} / 5</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('common.date'))}</label>
            ${UI.dateInput({ name: 'assessed_on', value: UI.localISO() })}</div>
          <div class="field"><label>${esc(t('common.notes'))} (${esc(t('common.optional'))})</label>
            <input class="input" name="note"></div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`) || {}).value || '';
        const assessDate = readDate(modal, 'assessed_on');
        if (!assessDate.ok) return;
        await API.addSkillRating({
          swimmer_id: swimmerId, skill: val('skill'), stars: Number(val('stars')),
          assessed_on: assessDate.iso, note: val('note').trim() || null,
        });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }


  // dates read day/month/year in this product; the database keeps ISO
  function openEditSubscription(subId, swimmerId) {
    const swimmer = currentSwimmer;
    const sub = swimmer && swimmer.subscription && swimmer.subscription.id === subId ? swimmer.subscription : null;
    if (!sub) return;
    UI.openModal({
      title: t('swimmers.editSub'),
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('swimmers.total'))}</label><input class="input" type="number" min="0" name="sessions_total" value="${esc(sub.sessions_total)}"></div>
          <div class="field"><label>${esc(t('swimmers.used'))}</label><input class="input" type="number" min="0" name="sessions_used" value="${esc(sub.sessions_used)}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('common.status'))}</label><select class="select" name="status">
            ${['active', 'expired', 'cancelled'].map((s) => `<option value="${s}" ${sub.status === s ? 'selected' : ''}>${esc(t('sub.status.' + s))}</option>`).join('')}
          </select></div>
          <div class="field" style="grid-column:1/-1"><label>${esc(t('sub.reason'))}</label>
          <input class="input" name="reason" maxlength="200" placeholder="${esc(t('sub.reasonHint'))}"></div>
        <div class="field"><label>${esc(t('swimmers.validUntil'))}</label>
            <input class="input" name="ends_on" dir="ltr" inputmode="numeric" placeholder="${esc(t('common.dateHint'))}" value="${sub.ends_on ? UI.localISO(new Date(sub.ends_on)) === sub.ends_on ? dmy(sub.ends_on) : sub.ends_on : ''}">
            <p class="field-help" data-role="ends-help">${sub.ends_on ? esc(UI.date(sub.ends_on)) : ''}</p></div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`) || {}).value || '';
        const endsCheck = readDate(modal, 'ends_on', { required: false, fallback: null });
        if (!endsCheck.ok) return;
        const ends = endsCheck.iso;
        const nextUsed = Number(val('sessions_used'));
        const nextTotal = Number(val('sessions_total'));
        const nextStatus = val('status');
        const reason = val('reason').trim();
        // every field of a subscription carries money: no change goes through without a reason
        const changed = nextUsed !== Number(sub.sessions_used)
          || nextTotal !== Number(sub.sessions_total)
          || nextStatus !== sub.status
          || (ends || null) !== (sub.ends_on || null);
        if (changed && !reason) {
          UI.toast(t('sub.reasonRequired'), 'error');
          return;
        }
        try {
          await API.adjustSubscription({
            id: subId,
            sessions_total: nextTotal,
            sessions_used: nextUsed,
            status: nextStatus,
            ends_on: ends,
            reason,
          });
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) {
          UI.toast(UI.errorText(err), 'error');
        }
      },
    });
  }

  function openPackageForm(pkg) {
    const editing = !!pkg;
    const en = I18n.locale() === 'en';
    if (pkg && en) {
      pkg = { ...pkg, name: pkg.name_en || pkg.name, description: pkg.description_en || pkg.description,
        features: (pkg.features_en || []).length ? pkg.features_en : pkg.features };
    }
    UI.openModal({
      title: t(editing ? 'packages.editPackage' : 'packages.newPackage'),
      confirmLabel: t('common.save'),
      body: `
        <div class="field"><label>${esc(t('common.name'))}</label><input class="input" name="name" value="${esc(pkg?.name || '')}"></div>
        <div class="form-row">
          <div class="field"><label>${esc(t('packages.sessionsCount'))}</label><input class="input" type="number" min="1" name="sessions_count" value="${esc(pkg?.sessions_count ?? 8)}"></div>
          <div class="field"><label>${esc(t('packages.price'))} (${esc(t('common.egp'))})</label><input class="input" type="number" min="0" step="0.01" name="price" value="${esc(pkg?.price ?? 1200)}"></div>
        </div>
        <div class="field"><label>${esc(t('packages.validity'))}</label><input class="input" type="number" min="1" name="validity_days" value="${esc(pkg?.validity_days ?? 60)}"></div>
        <div class="field"><label>${esc(t('packages.description'))}</label><textarea class="input" name="description" rows="2" placeholder="${esc(t('packages.descriptionHint'))}">${esc(pkg?.description || '')}</textarea></div>
        <div class="field"><label>${esc(t('packages.features'))}</label><textarea class="input" name="features" rows="4" placeholder="${esc(t('packages.featuresHint'))}">${esc((pkg?.features || []).join('\n'))}</textarea></div>
        <label class="check-row"><input type="checkbox" name="is_featured" ${pkg?.is_featured ? 'checked' : ''}> ${esc(t('packages.featured'))}</label>
        ${editing && Number((S._pkgSubs || {})[pkg.id] || 0) ? `<p class="small muted">${esc(t('packages.liveSubsNote', { n: UI.num(Number((S._pkgSubs || {})[pkg.id] || 0)) }))}</p>` : ''}
        ${editing ? `<p class="small muted">${esc(t('packages.renameNote'))}</p>` : ''}`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`) || {}).value || '';
        const payload = {
          name: val('name').trim(),
          sessions_count: Number(val('sessions_count')),
          price: Number(val('price')),
          validity_days: Number(val('validity_days')) || null,
          description: val('description').trim() || null,
          features: val('features').split('\n').map((x) => x.trim()).filter(Boolean),
          is_featured: !!modal.querySelector('[name="is_featured"]').checked,
        };
        try {
          // write back into the column that matches the interface language
          const target = en
            ? { ...payload, name_en: payload.name, description_en: payload.description, features_en: payload.features }
            : payload;
          if (en) { delete target.name; delete target.description; delete target.features; }
          if (editing) await API.updatePackage(pkg.id, target);
          else await API.addPackage(en ? { ...target, name: pkg?.name || target.name_en } : payload);
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) {
          UI.toast(UI.errorText(err), 'error');
        }
      },
    });
  }


  // a date field is read exactly as typed: empty or impossible is refused, never invented
  function readDate(modal, name, { required = true, fallback = null } = {}) {
    const input = modal.querySelector(`[name="${name}"]`);
    const raw = ((input || {}).value || '').trim();
    const mark = (bad) => { if (input) input.classList.toggle('bad', bad); };
    if (!raw) {
      if (required) { mark(true); UI.toast(t('common.dateRequired'), 'error'); return { ok: false }; }
      mark(false);
      return { ok: true, iso: fallback };
    }
    const iso = UI.parseDmy(raw);
    if (!iso) { mark(true); UI.toast(t('common.badDate'), 'error'); return { ok: false }; }
    mark(false);
    return { ok: true, iso };
  }

  function openNewPayment(data) {
    const swimmers = data.swimmers || [];
    UI.openModal({
      title: t('payments.record'),
      confirmLabel: t('common.save'),
      body: `
        <div class="field"><label>${esc(t('payments.swimmer'))}</label>
          <select class="select" name="swimmer_id">${swimmers.map((s) => `<option value="${s.id}">${esc(UI.swimmerLabel(s))}</option>`).join('')}</select></div>
        <div class="form-row">
          <div class="field"><label>${esc(t('payments.amount'))} (${esc(t('common.egp'))})</label><input class="input" type="number" min="1" step="0.01" name="amount"></div>
          <div class="field"><label>${esc(t('payments.method'))}</label>
            <select class="select" name="method">
              <option value="cash">${esc(t('payments.cash'))}</option>
              <option value="transfer">${esc(t('payments.transfer'))}</option>
            </select></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('payments.paidOn'))}</label>${UI.dateInput({ name: 'paid_on', value: UI.localISO() })}</div>
          <div class="field"><label>${esc(t('payments.reference'))} (${esc(t('common.optional'))})</label><input class="input" name="reference"></div>
        </div>
        <p class="auth-note">${esc(t('payments.subtitle'))}</p>`,
      onConfirm: async (modal) => {
        const val = (n) => modal.querySelector(`[name="${n}"]`).value.trim();
        const amount = Number(val('amount'));
        if (!amount || amount <= 0) { UI.toast(t('payments.amountRequired'), 'error'); return; }
        const when = readDate(modal, 'paid_on');
        if (!when.ok) return;
        await API.recordPayment({
          swimmerId: val('swimmer_id'), amount, method: val('method'),
          paidOn: when.iso, reference: val('reference'),
        });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }

  // a role is a change, not a delete and re-add: the member keeps their session and history
  function askRoleChange(sel) {
    const role = sel.value;
    const prev = sel.dataset.prev || '';
    const who = sel.dataset.name || '';
    UI.openModal({
      title: t('team.changeRole'),
      confirmLabel: t('common.save'),
      body: `<p>${esc(t('team.changeRoleConfirm', { name: who, role: t('roles.' + role) }))}</p>`,
      onConfirm: async () => {
        try {
          await API.setMemberRole(sel.dataset.id, role);
          UI.closeModal();
          UI.toast(t('common.saved'));
          route();
        } catch (err) {
          sel.value = prev;
          UI.closeModal();
          UI.toast(UI.errorText(err), 'error');
        }
      },
    });
  }

  // add several swimmers to a group in one go: the same move as the group card, for a whole list
  // mark a whole stretch of sessions at once: the same status for every training day in the range
  function openMarkRange(data) {
    const st = attendanceState();
    const group = (data.groups || []).find((g) => g.id === st.group);
    if (!group) { UI.toast(t('attendance.pickGroup'), 'error'); return; }
    const roster = (data.swimmers || []).filter((sw) => (sw.groups || []).some((g) => g.id === group.id));
    if (!roster.length) { UI.toast(t('attendance.noRoster'), 'error'); return; }
    const days = (group.slots || []).map((x) => Number(x.day_of_week));
    const today = UI.localISO();
    const monthAgo = (() => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() - 27); return UI.localISO(d); })();
    UI.openModal({
      title: t('attendance.markRange'),
      confirmLabel: t('attendance.saveAll'),
      body: `
        <p class="small muted">${esc(t('attendance.markRangeHint', { group: group.name }))}</p>
        <div class="form-row">
          <div class="field"><label>${esc(t('attendance.from'))}</label>${UI.dateInput({ name: 'range_from', value: monthAgo })}</div>
          <div class="field"><label>${esc(t('attendance.to'))}</label>${UI.dateInput({ name: 'range_to', value: today })}</div>
        </div>
        <div class="field"><label>${esc(t('common.status'))}</label>
          <select class="select" name="range_status">
            <option value="present">${esc(t('attendance.present'))}</option>
            <option value="absent">${esc(t('attendance.absent'))}</option>
            <option value="excused">${esc(t('attendance.excused'))}</option>
          </select></div>
        <p class="small muted" data-role="range-count"></p>`,
      onConfirm: async (modal) => {
        const val = (n) => (modal.querySelector(`[name="${n}"]`) || {}).value || '';
        const from = UI.parseDmy(val('range_from'));
        const to = UI.parseDmy(val('range_to'));
        const status = val('range_status') || 'present';
        if (!from || !to) { UI.toast(t('common.badDate'), 'error'); return; }
        if (from > to) { UI.toast(t('attendance.rangeOrder'), 'error'); return; }
        const dates = [];
        const cur = new Date(`${from}T12:00:00`);
        const end = new Date(`${to}T12:00:00`);
        while (cur <= end) {
          if (days.includes(cur.getDay())) dates.push(UI.localISO(cur));
          cur.setDate(cur.getDate() + 1);
        }
        if (!dates.length) { UI.toast(t('attendance.rangeNone'), 'error'); return; }
        const rows = [];
        for (const d of dates) {
          // org_id is not optional: the row policy checks it, and a missing one is refused
          for (const sw of roster) rows.push({ org_id: S.org.id, group_id: group.id, swimmer_id: sw.id, session_date: d, status });
        }
        try {
          await API.saveAttendance(rows);
          UI.closeModal();
          UI.toast(t('attendance.rangeDone', { n: UI.count(dates.length, 'days'), s: UI.count(roster.length, 'swimmers') }));
          route();
        } catch (err) { UI.toast(UI.errorText(err), 'error'); }
      },
    });
  }

  function openBulkAdd(data) {
    const groups = (data.groups || []).filter((g) => g.is_active !== false);
    if (!groups.length) { UI.toast(t('schedule.noGroups'), 'error'); return; }
    const first = groups[0];
    const inGroup = (gid) => new Set((data.swimmers || []).filter((s) => (s.groups || []).some((x) => x.id === gid)).map((s) => s.id));
    const rowsFor = (gid) => (data.swimmers || []).filter((s) => s.is_active !== false && !inGroup(gid).has(s.id));
    UI.openModal({
      title: t('swimmers.bulkAdd'),
      confirmLabel: t('common.add'),
      body: `
        <div class="field"><label>${esc(t('nav.groups'))}</label>
          <select class="select" name="group_id">
            ${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}
          </select></div>
        <div class="field"><label>${esc(t('swimmers.bulkPick'))}</label>
          <div class="stack" data-role="bulk-list" style="max-height:280px;overflow:auto;gap:6px">
            ${rowsFor(first.id).map((s) => `<label class="check-row"><input type="checkbox" value="${s.id}"> ${esc(UI.swimmerLabel(s))}</label>`).join('') || `<p class="small muted">${esc(t('swimmers.bulkNone'))}</p>`}
          </div></div>`,
      onConfirm: async (modal) => {
        const gid = (modal.querySelector('[name=group_id]') || {}).value;
        const ids = [...modal.querySelectorAll('[data-role=bulk-list] input:checked')].map((x) => x.value);
        if (!gid || !ids.length) { UI.toast(t('swimmers.bulkPick'), 'error'); return; }
        let added = 0;
        for (const id of ids) {
          await API.addToGroup({ groupId: gid, swimmerId: id });
          added += 1;
        }
        UI.closeModal();
        UI.toast(t('swimmers.bulkDone', { n: UI.count(added, 'swimmers') }));
        route();
      },
    });
    // the list follows the chosen group
    const sel = document.querySelector('.modal-back [name=group_id]');
    const list = document.querySelector('.modal-back [data-role=bulk-list]');
    if (sel && list) {
      sel.addEventListener('change', () => {
        const rows = rowsFor(sel.value);
        list.innerHTML = rows.length
          ? rows.map((s) => `<label class="check-row"><input type="checkbox" value="${s.id}"> ${esc(UI.swimmerLabel(s))}</label>`).join('')
          : `<p class="small muted">${esc(t('swimmers.bulkNone'))}</p>`;
      });
    }
  }

  function openInvite() {
    UI.openModal({
      title: t('team.invite'),
      confirmLabel: t('common.add'),
      body: `
        <div class="field"><label>${esc(t('team.email'))}</label><input class="input" type="email" name="email"></div>
        <div class="field"><label>${esc(t('team.role'))}</label>
          <select class="select" name="role">
            <option value="manager">${esc(t('roles.manager'))}</option>
            <option value="coach">${esc(t('roles.coach'))}</option>
            <option value="parent">${esc(t('roles.parent'))}</option>
            <option value="owner">${esc(t('roles.owner'))}</option>
          </select>
          <p class="field-help">${esc(t('team.ownerHint'))}</p></div>`,
      onConfirm: async (modal) => {
        const email = modal.querySelector('[name="email"]').value.trim();
        const role = modal.querySelector('[name="role"]').value;
        if (!email.includes('@')) { UI.toast(t('errors.email_invalid'), 'error'); return; }
        const result = await API.inviteMember(email, role);
        UI.closeModal();
        UI.toast(t(result === 'added' ? 'team.added' : 'team.invited'));
        route();
      },
    });
  }

  function openEditSwimmer(data) {
    const s = data.swimmer;
    UI.openModal({
      title: t('swimmers.profile'),
      confirmLabel: t('common.save'),
      body: `
        <div class="form-row">
          <div class="field"><label>${esc(t('swimmers.fullName'))}</label><input class="input" name="full_name" value="${esc(s.full_name)}"></div>
          <div class="field"><label>${esc(t('swimmers.birthDate'))}</label>${UI.dateInput({ name: 'birth_date', value: s.birth_date || '' })}</div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('swimmers.level'))}</label><input class="input" name="level" value="${esc(s.level || '')}"></div>
          <div class="field"><label>${esc(t('swimmers.gender'))}</label>
            <select class="select" name="gender">
              <option value="">—</option>
              <option value="male" ${s.gender === 'male' ? 'selected' : ''}>${esc(t('swimmers.male'))}</option>
              <option value="female" ${s.gender === 'female' ? 'selected' : ''}>${esc(t('swimmers.female'))}</option>
            </select></div>
        </div>
        <div class="field"><label>${esc(t('swimmers.guardianPhone'))}</label>
          <input class="input" name="guardian_phone" dir="ltr" inputmode="tel" value="${esc(((s.guardianList || [])[0] || {}).phone || '')}" placeholder="20xxxxxxxxxx"></div>
        <div class="form-row">
          <div class="field"><label>${esc(t('medical.flag'))}</label>
            <select class="select" name="medical_flag">
              <option value="">—</option>
              ${['injury', 'allergy', 'chronic', 'other'].map((f) => `<option value="${f}" ${s.medical_flag === f ? 'selected' : ''}>${esc(t('medical.' + f))}</option>`).join('')}
            </select></div>
          <div class="field"><label>${esc(t('swimmers.medical'))} (${esc(t('common.optional'))})</label>
            <textarea class="input" name="medical_notes" rows="2">${esc(s.medical_notes || '')}</textarea></div>
        </div>`,
      onConfirm: async (modal) => {
        const val = (n) => modal.querySelector(`[name="${n}"]`).value.trim();
        const birth = readDate(modal, 'birth_date', { required: false });
        if (!birth.ok) return;
        const gphone = String((modal.querySelector('[name="guardian_phone"]') || {}).value || '').trim();
        const guardian = (s.guardianList || [])[0];
        if (guardian && gphone !== String(guardian.phone || '')) {
          await API.updateMemberPhone(guardian.id, gphone || null);
        }
        await API.updateSwimmer(s.id, {
          full_name: val('full_name'), birth_date: birth.ok ? birth.iso : null,
          level: val('level') || null, gender: val('gender') || null,
          medical_notes: val('medical_notes') || null,
          medical_flag: val('medical_flag') || null,
        });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }

  function openDeleteSwimmer(data) {
    UI.openModal({
      title: t('swimmers.delete'),
      body: `<p>${esc(t('swimmers.deleteConfirm'))}</p><p class="small muted">${esc(data.swimmer.full_name)}</p>`,
      confirmLabel: t('swimmers.delete'),
      danger: true,
      onConfirm: async () => {
        try {
          await API.deleteSwimmer(data.swimmer.id);
          UI.closeModal();
          UI.toast(t('common.saved'));
          location.hash = '#/swimmers';
        } catch (err) {
          UI.toast(UI.errorText(err), 'error');
        }
      },
    });
  }

  function openLinkGuardian(data) {
    const parents = (data.members || []).filter((m) => m.role === 'parent');
    if (!parents.length) { UI.toast(t('swimmers.noGuardian'), 'error'); return; }
    UI.openModal({
      title: t('swimmers.linkGuardian'),
      confirmLabel: t('common.save'),
      body: `
        <div class="field"><label>${esc(t('swimmers.guardian'))}</label>
          <select class="select" name="member_id">${parents.map((p) => `<option value="${p.id}">${esc(p.full_name || '—')}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(t('team.role'))}</label>
          <select class="select" name="relation">
            <option value="father">${esc(t('swimmers.relationFather'))}</option>
            <option value="mother">${esc(t('swimmers.relationMother'))}</option>
            <option value="guardian">${esc(t('swimmers.relationGuardian'))}</option>
          </select></div>`,
      onConfirm: async (modal) => {
        await API.linkGuardian({
          swimmerId: data.swimmer.id,
          memberId: modal.querySelector('[name="member_id"]').value,
          relation: modal.querySelector('[name="relation"]').value,
        });
        UI.closeModal();
        UI.toast(t('common.saved'));
        route();
      },
    });
  }

  function openAssignPackage(packageId, sessions, data) {
    const swimmers = data.swimmers || [];
    const pkg = (currentPackages || []).find((p) => p.id === packageId) || {};
    const price = Number(pkg.price || 0);
    // a discount is money off the price, not a quiet edit of it: the price stays on the
    // invoice and the discount is its own line with a written reason
    UI.openModal({
      title: t('packages.assign'),
      confirmLabel: t('common.save'),
      body: `
        <div class="field"><label>${esc(t('packages.assignTo'))}</label>
          <select class="select" name="swimmer_id">${swimmers.map((s) => `<option value="${s.id}">${esc(UI.swimmerLabel(s))}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(t('packages.sessionsCount'))}</label><input class="input" type="number" name="sessions_total" value="${sessions}" min="1"></div>
        <div class="field"><label>${esc(t('discount.price'))}</label>
          <input class="input" dir="ltr" value="${esc(UI.money(price))} ${esc(t('common.egp'))}" readonly></div>
        <div class="field"><label>${esc(t('discount.amount'))} (${esc(t('common.optional'))})</label>
          <input class="input" type="number" min="0" step="0.01" dir="ltr" name="discount_amount" value="0"></div>
        <div class="field"><label>${esc(t('discount.reason'))}</label>
          <input class="input" name="discount_reason" maxlength="200" placeholder="${esc(t('discount.reasonHint'))}"></div>
        <p class="small muted" style="margin:0">${esc(t('discount.hint'))}</p>`,
      onConfirm: async (modal) => {
        const amount = Number(modal.querySelector('[name="discount_amount"]').value || 0);
        const reason = String(modal.querySelector('[name="discount_reason"]').value || '').trim();
        if (amount > 0 && amount > price) { UI.toast(t('discount.exceeds'), 'error'); return; }
        if (amount > 0 && reason.length < 3) { UI.toast(t('discount.needReason'), 'error'); return; }
        await API.startSubscription({
          swimmerId: modal.querySelector('[name="swimmer_id"]').value,
          packageId,
          sessionsTotal: Number(modal.querySelector('[name="sessions_total"]').value),
          discountAmount: amount,
          discountReason: reason || null,
        });
        UI.closeModal();
        UI.toast(t('packages.started'));
        route();
      },
    });
  }

  function guardUnsavedOnExit() {
    window.addEventListener('beforeunload', (e) => {
      if (!pendingAttendance.size) return undefined;
      e.preventDefault();
      e.returnValue = t('attendance.unsavedLeave');   // browsers show their own wording
      return e.returnValue;
    });
  }

  async function boot() {
    S.locale = localStorage.getItem('aquanex.locale') || 'ar';
    await I18n.load(S.locale);
    I18n.apply();

    guardUnsavedOnExit();

    // the app remembers that this device had a session: coming back without one means the
    // session ended, not that someone signed out, and the sign-in page should say which.
    // a token still lying in storage counts the same way, even if the client already dropped it.
    const hadToken = Object.keys(localStorage).concat(Object.keys(sessionStorage))
      .some((k) => /-auth-token$/.test(k) && !!(localStorage.getItem(k) || sessionStorage.getItem(k)));
    const session = await API.session() || await sleep(700).then(() => API.session());
    if (!session) {
      const ended = hadToken || localStorage.getItem('aquanex.hadSession') === '1';
      localStorage.removeItem('aquanex.hadSession');
      location.replace(ended ? 'index.html?expired=1' : 'index.html?signedout=1');
      return;
    }
    localStorage.setItem('aquanex.hadSession', '1');

    try { await API.claimInvitations(); } catch (err) { if (isAuthErr(err)) { goSignIn(); return; } }
    let memberships;
    try { memberships = await withRetry(() => API.loadMemberships()); }
    catch (err) { if (isAuthErr(err)) { goSignIn(); return; } throw err; }
    sessionStorage.removeItem('aquanex.bounced');
    const selfSwimmer = await API.mySwimmer().catch(() => null);
    // the invoice settings are merged after selectOrg, which replaces the org row
    S.hasSwimmer = !!selfSwimmer;

    if (!memberships.length && !selfSwimmer) {
      // a parent who signed up has no academy yet: the academy arrives with the approval.
      // Show the link screens, not «أنشئ مؤسستك» — that question is not theirs to answer.
      const link = await API.myLinkState().catch(() => ({ state: 'none', requests: [] }));
      if (typeof ParentSignup !== 'undefined' && (link.state === 'pending' || link.state === 'none')) {
        const onb = document.getElementById('onboard');
        if (onb) onb.classList.add('hidden');
        // #view lives inside the shell: keep the shell, hide its chrome (pa-mode does that)
        document.getElementById('shell').classList.remove('hidden');
        document.body.classList.add('pa-mode');
        const view = document.getElementById('view');
        const state = link.state === 'pending' ? 'pending' : 'none';
        view.innerHTML = ParentSignup.render(state, { requests: link.requests || [] });
        ParentSignup.mount(view, state, {
          link: async (code) => { await API.requestGuardianLink(code); location.reload(); },
          refresh: () => location.reload(),
          signOut: () => API.signOut().then(() => location.replace('index.html')),
        });
        return;
      }
      const onb = document.getElementById('onboard');
      if (!onb) { bootFailed(new Error(t('boot.noMembership'))); return; }
      onb.classList.remove('hidden');
      document.getElementById('shell').classList.add('hidden');
      bindOnboard();
      return;
    }

    const savedOrg = localStorage.getItem('aquanex.org');
    const orgId = memberships.find((m) => m.org_id === savedOrg)?.org_id
      || memberships[0]?.org_id
      || selfSwimmer.org_id;
    await withRetry(() => API.selectOrg(orgId, selfSwimmer?.org_name || ''));
    // selectOrg replaces the org with the organizations row, which a swimmer cannot
    // read at all: merge the invoice settings after it, so a swimmer's invoice keeps
    // the academy's note and field order instead of falling back to the defaults
    const invSettings = await API.orgInvoiceSettings().catch(() => null);
    if (invSettings) S.org = { ...(S.org || {}), ...invSettings };
    localStorage.setItem('aquanex.org', orgId);
    document.getElementById('shell').classList.remove('hidden');
    document.getElementById('onboard').classList.add('hidden');
    renderShell();

    // a package whose end passed, or a freeze that is over, moves on its own.
    // it writes nothing when nothing crossed, and two tabs opening together just agree.
    API.sweepSubscriptions().catch(() => {});

    authReady = true;                           // from here a route knows the role and may refuse it
    const first = homeRoute();                  // a parent lands on the swimmer card, not the store
    if (!location.hash) location.hash = `#/${first}`;
    await route();
  }

  function bindOnboard() {
    const form = document.getElementById('onboard-form');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = form.querySelector('[name="org_name"]').value.trim();
      const slug = form.querySelector('[name="org_slug"]').value.trim().toLowerCase();
      const locale = form.querySelector('[name="org_locale"]').value;
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const id = await API.createOrganization(name, slug, locale);
        localStorage.setItem('aquanex.org', id);
        location.reload();
      } catch (err) {
        UI.toast(UI.errorText(err), 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  function bindChrome() {
    document.querySelectorAll('.lang-toggle button').forEach((b) => {
      b.addEventListener('click', async () => {
        S.locale = b.dataset.lang;
        localStorage.setItem('aquanex.locale', S.locale);
        await I18n.load(S.locale);
        I18n.apply();
        renderShell();
        route();
      });
    });
    bindMoreSheet();
    const out = document.getElementById('sign-out');
    if (out) out.addEventListener('click', async () => {
      // a session the server already dropped must still leave this browser: the sign-out call
      // throws in that case, and it used to take the cleanup and the redirect down with it
      try {
        await API.signOut();
      } catch (e) {
        Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k));
      } finally {
        localStorage.removeItem('aquanex.hadSession');
        location.replace('index.html?signedout=1');
      }
    });
    const view0 = document.getElementById('view');
    if (view0 && !view0.dataset.nfBound) {
      view0.dataset.nfBound = '1';
      view0.addEventListener('input', (e) => {
        const box = e.target.closest('[data-role="nf-search"]');
        if (!box) return;
        const q = box.value.trim().toLowerCase();
        const chips = [...view0.querySelectorAll('[data-role="nf-results"] a')];
        let shown = 0;
        chips.forEach((a) => {
          const hit = !q || String(a.dataset.routeLabel || '').toLowerCase().includes(q);
          a.style.display = hit ? '' : 'none';
          if (hit) shown += 1;
        });
        const note = view0.querySelector('[data-role="nf-none"]');
        if (note) note.hidden = shown > 0 || !q;
        if (!shown && !q) chips.forEach((a) => { a.style.display = ''; });
      });
    }
    const burger = document.getElementById('burger');
    if (burger) burger.addEventListener('click', () => document.getElementById('rail').classList.toggle('open'));

    // the drawer owns the page while it is open: a dimmed floor, no scrolling behind it, and one
    // place that keeps them in step with the rail's own class however it changed (tap, Escape,
    // a route, the browser's back button). Nothing here can leave the lock behind.
    const rail = document.getElementById('rail');
    const backdrop = document.getElementById('rail-backdrop');
    if (rail && backdrop && !rail.dataset.backdropBound) {
      rail.dataset.backdropBound = '1';
      const sync = () => {
        const open = rail.classList.contains('open');
        document.body.classList.toggle('rail-open', open);
        document.documentElement.classList.toggle('rail-open', open);
        if (open) {
          backdrop.hidden = false;
          requestAnimationFrame(() => backdrop.classList.add('on'));
        } else {
          backdrop.classList.remove('on');
          setTimeout(() => { if (!rail.classList.contains('open')) backdrop.hidden = true; }, 180);
        }
      };
      new MutationObserver(sync).observe(rail, { attributes: true, attributeFilter: ['class'] });
      backdrop.addEventListener('click', () => rail.classList.remove('open'));
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && rail.classList.contains('open')) rail.classList.remove('open'); });
      window.addEventListener('hashchange', () => rail.classList.remove('open'));
      sync();
    }
    window.addEventListener('hashchange', route);

    // the layout is chosen at render time, so a window that crosses the breakpoint has to
    // redraw. Never mid-typing and never under an open modal: the cursor and the half-filled
    // form stay where they are, and the next route paints the right layout anyway.
    const mq = window.matchMedia('(max-width:620px)');
    let wasNarrow = mq.matches;
    const onBreakpoint = (e) => {
      if (e.matches === wasNarrow) return;
      wasNarrow = e.matches;
      const active = document.activeElement;
      const typing = active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
      if (typing || document.querySelector('.modal, dialog[open]')) return;
      const current = (location.hash.replace(/^#\/?/, '') || 'overview').split('/')[0];
      if (lastRender && lastRender.name === current) {
        // repaint what is already on screen from the data we hold: no skeleton, no refetch
        try {
          paint(lastRender.name, lastRender.data);
          bindView(lastRender.name, lastRender.data);
          setActive(lastRender.name);
          return;
        } catch (err) { if (window.console) console.warn('repaint failed', err && err.message); }
      }
      route();
    };
    if (mq.addEventListener) mq.addEventListener('change', onBreakpoint);
    else if (mq.addListener) mq.addListener(onBreakpoint);
  }

  return { boot, start, route, bindChrome };
})();

window.App = App;
