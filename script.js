const TOTAL_SESSIONS = PROGRAM_ITEMS.filter(i => i.kind === 'session').length;
const MEET_LINK = 'https://meet.google.com/kzh-xtzm-fsa';

const state = {
  query: '',
  day: 'ALL',
  track: 'ALL',
  format: 'ALL',
  tz: 'LOCAL',
  savedOnly: false,
  allExpanded: false,
  activeId: null,
  copiedId: null,
  copiedDetailsId: null,
  openCalMenuId: null,
  expandedIds: new Set(),
  savedIds: new Set()
};
let copyResetTimer = null;
let copyDetailsResetTimer = null;

// Persist saved bookmarks cleanly inside iframe if localStorage is permitted
try {
  const raw = localStorage.getItem('devfest_aiforscience_2026_saved_v3');
  if (raw) {
    // Ignore bookmarks for sessions that are no longer in the program
    const validIds = new Set(PROGRAM_ITEMS.filter(i => i.kind === 'session').map(i => i.id));
    JSON.parse(raw).forEach(id => {
      if (validIds.has(id)) state.savedIds.add(id);
    });
  }
} catch (e) { }

function saveBookmarks() {
  try {
    localStorage.setItem('devfest_aiforscience_2026_saved_v3', JSON.stringify([...state.savedIds]));
  } catch (e) { }
  document.getElementById('savedCountBadge').textContent = `(${state.savedIds.size})`;
}

function populateFormatOptions() {
  const formatSelect = document.getElementById('formatSelect');
  if (!formatSelect) return;

  const sessions = PROGRAM_ITEMS.filter(i => i.kind === 'session');
  const labelMap = {
    'Talk': 'Talks',
    'Workshop': 'Workshops',
    'Lightning / Demo': 'Lightning & Demos',
    'Interactive Session': 'Interactive Sessions'
  };
  const preferredOrder = ['Talk', 'Workshop', 'Lightning / Demo', 'Interactive Session'];
  const presentFormats = [...new Set(sessions.map(s => s.format).filter(Boolean))];
  presentFormats.sort((a, b) => {
    const ia = preferredOrder.indexOf(a);
    const ib = preferredOrder.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  let optsHtml = `<option value="ALL">All Formats (${sessions.length})</option>`;
  presentFormats.forEach(fmt => {
    const matching = sessions.filter(s => s.format === fmt);
    const minsList = [...new Set(matching.map(s => s.mins).filter(m => typeof m === 'number' && m > 0))].sort((a, b) => a - b);
    let durStr = '';
    if (minsList.length === 1) {
      durStr = ` — ${minsList[0]}m`;
    } else if (minsList.length > 1) {
      durStr = ` — ${minsList[0]}–${minsList[minsList.length - 1]}m`;
    }
    const baseLabel = labelMap[fmt] || fmt;
    optsHtml += `<option value="${escapeHtml(fmt)}">${escapeHtml(baseLabel)}${durStr} (${matching.length})</option>`;
  });

  formatSelect.innerHTML = optsHtml;
  formatSelect.value = state.format;
}

function getResolvedTimeZone() {
  if (state.tz === 'LOCAL') {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Australia/Sydney';
    } catch (e) {
      return 'Australia/Sydney';
    }
  }
  return state.tz;
}

function formatTimeRange(startIso, endIso) {
  const tz = getResolvedTimeZone();
  const s = new Date(startIso);
  const e = new Date(endIso);
  try {
    const timeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
    const dateFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
    const tzShortFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short'
    });
    const parts = tzShortFmt.formatToParts(s);
    const tzAbbr = (parts.find(p => p.type === 'timeZoneName') || {}).value || '';
    return {
      range: s.getTime() === e.getTime() ? timeFmt.format(s) : `${timeFmt.format(s)} – ${timeFmt.format(e)}`,
      sub: `${dateFmt.format(s)}${tzAbbr ? ' · ' + tzAbbr : ''}`
    };
  } catch (err) {
    return { range: '', sub: '' };
  }
}

function toCalendarUtc(iso) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function getSessionUrl(item) {
  return `${window.location.href.split('#')[0]}#${item.slug}`;
}

function formatSessionDateTimeForCopy(startIso, endIso) {
  const tz = getResolvedTimeZone();
  const s = new Date(startIso);
  const e = new Date(endIso);
  try {
    const dateFmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    const timeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
    const tzShortFmt = new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      timeZoneName: 'short'
    });
    const parts = tzShortFmt.formatToParts(s);
    const tzAbbr = (parts.find(p => p.type === 'timeZoneName') || {}).value || '';
    const tzPretty = tz.replace(/_/g, ' ');
    const tzLabel = tzAbbr && tzAbbr !== tzPretty
      ? `${tzAbbr} (${tzPretty})`
      : (tzAbbr || tzPretty);
    const range = s.getTime() === e.getTime()
      ? timeFmt.format(s)
      : `${timeFmt.format(s)} – ${timeFmt.format(e)}`;
    return {
      date: dateFmt.format(s),
      time: tzLabel ? `${range} ${tzLabel}` : range
    };
  } catch (err) {
    return {
      date: startIso.slice(0, 10),
      time: `${startIso} – ${endIso}`
    };
  }
}

function buildSessionCopyText(item) {
  const { date, time } = formatSessionDateTimeForCopy(item.startUtc, item.endUtc);
  return [
    'GDG AI for Science DEVFEST',
    date,
    time,
    item.title,
    `Google Meet joining link: ${MEET_LINK}`
  ].join('\n');
}

function buildGoogleCalendarUrl(item) {
  const sessionUrl = getSessionUrl(item);
  const speakerLine = item.affiliation
    ? `${item.speaker} (${item.affiliation})`
    : item.speaker;
  const plainAbs = (item.abstract || '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const shortAbs = plainAbs.length > 500 ? `${plainAbs.slice(0, 497).trimEnd()}...` : plainAbs;

  const detailsLines = [
    'GDG AI for Science DEVFEST',
    `Google Meet joining link: ${MEET_LINK}`,
    '',
    `Speaker: ${speakerLine}`,
    `Format: ${item.format} (${item.mins} mins)`
  ];
  if (shortAbs) {
    detailsLines.push('', shortAbs);
  }
  detailsLines.push('', `Session details: ${sessionUrl}`);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `GDG AI for Science DEVFEST — ${item.title}`,
    dates: `${toCalendarUtc(item.startUtc)}/${toCalendarUtc(item.endUtc)}`,
    details: detailsLines.join('\n'),
    location: MEET_LINK,
    ctz: getResolvedTimeZone()
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line) {
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  if (!encoder) return line;
  const maxBytes = 75;
  const parts = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    const limit = parts.length === 0 ? maxBytes : maxBytes - 1;
    if (currentBytes + chBytes > limit && current.length > 0) {
      parts.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0 || parts.length === 0) {
    parts.push(current);
  }
  return parts.join('\r\n ');
}

function buildSessionIcs(item) {
  const sessionUrl = getSessionUrl(item);
  const speakerLine = item.affiliation
    ? `${item.speaker} (${item.affiliation})`
    : item.speaker;
  const descLines = [
    'GDG AI for Science DEVFEST',
    `Google Meet joining link: ${MEET_LINK}`,
    '',
    `Speaker: ${speakerLine}`,
    `Format: ${item.format} (${item.mins} mins)`
  ];
  if (item.abstract) {
    descLines.push('', item.abstract.trim());
  }
  descLines.push('', `Session details: ${sessionUrl}`);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GDG AI for Science//APAC AI for Science DevFest 2026//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${item.id}-devfest2026@gdgaiforscience`,
    `DTSTAMP:${toCalendarUtc(new Date().toISOString())}`,
    `DTSTART:${toCalendarUtc(item.startUtc)}`,
    `DTEND:${toCalendarUtc(item.endUtc)}`,
    `SUMMARY:${escapeIcsText(`GDG AI for Science DEVFEST — ${item.title}`)}`,
    `DESCRIPTION:${escapeIcsText(descLines.join('\n'))}`,
    `LOCATION:${escapeIcsText(MEET_LINK)}`,
    `URL:${sessionUrl}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMarkdown(str) {
  return escapeHtml(str)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:var(--google-blue)">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
}

function highlightText(htmlStr, query) {
  if (!query) return htmlStr;
  const terms = query.trim().split(/\s+/).filter(t => t.length >= 2);
  if (!terms.length) return htmlStr;
  const pattern = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const regex = new RegExp(`(${pattern})`, 'gi');
  return htmlStr.replace(/(<[^>]+>|&(?:amp|lt|gt|quot);)|([\s\S]+?(?=<|&(?:amp|lt|gt|quot);|$))/g, (m, skip, txt) =>
    skip ? skip : txt.replace(regex, '<mark>$1</mark>')
  );
}

function formatRichAbstract(text, query) {
  const bulletRe = /^(\s*(?:[-•]\s+|\*\s+|-\s*(?=[A-Z])|\d+[.)]\s+))/;
  const paragraphs = String(text || '').split(/\n\s*\n/);
  return paragraphs.map(block => {
    const lines = block.trim().split('\n');
    const isBulletBlock = lines.length > 1 && lines.every(l => bulletRe.test(l));
    if (isBulletBlock) {
      const lis = lines.map(l => {
        const cleanLine = l.replace(bulletRe, '');
        return `<li>${highlightText(formatInlineMarkdown(cleanLine), query)}</li>`;
      }).join('');
      return `<ul>${lis}</ul>`;
    }
    const isHeaderThenBullets = lines.length > 2 && !bulletRe.test(lines[0]) && lines.slice(1).every(l => bulletRe.test(l));
    if (isHeaderThenBullets) {
      const hdr = `<p>${highlightText(formatInlineMarkdown(lines[0].trim()), query)}</p>`;
      const lis = lines.slice(1).map(l => {
        const cleanLine = l.replace(bulletRe, '');
        return `<li>${highlightText(formatInlineMarkdown(cleanLine), query)}</li>`;
      }).join('');
      return `${hdr}<ul>${lis}</ul>`;
    }
    const html = formatInlineMarkdown(block.trim()).replace(/\n/g, '<br>');
    return `<p>${highlightText(html, query)}</p>`;
  }).join('');
}

function getFormatClass(fmt) {
  if (fmt === 'Workshop') return 'fmt-workshop';
  if (fmt === 'Talk') return 'fmt-talk';
  if (fmt === 'Interactive Session') return 'fmt-custom';
  return 'fmt-lightning';
}

function getItemProgressState(item, nowMs = Date.now()) {
  const startMs = Date.parse(item.startUtc);
  const endMs = Date.parse(item.endUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 'upcoming';
  if (nowMs >= endMs) return 'completed';
  if (nowMs >= startMs) return 'active';
  return 'upcoming';
}

function buildSessionStatusBadgeHtml(progressState) {
  if (progressState === 'active') {
    return `<span class="session-status-badge status-live"><span class="live-dot" aria-hidden="true"></span>Live now</span>`;
  }
  if (progressState === 'completed') {
    return `<span class="session-status-badge status-completed">Completed</span>`;
  }
  return '';
}

function buildMarkerStatusBadgeHtml(progressState) {
  if (progressState === 'active') {
    return `<span class="session-status-badge status-live marker-status-badge"><span class="live-dot" aria-hidden="true"></span>Now</span>`;
  }
  if (progressState === 'completed') {
    return `<span class="session-status-badge status-completed marker-status-badge">Completed</span>`;
  }
  return '';
}

function buildJoinButtonHtml(item, progressState) {
  if (progressState !== 'active') return '';
  return `<a
    href="${escapeHtml(MEET_LINK)}"
    target="_blank"
    rel="noopener noreferrer"
    class="join-session-btn"
    onclick="event.stopPropagation()"
    title="Join the active session on Google Meet"
    aria-label="Join active session: ${escapeHtml(item.title)}"
  >
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="5 3 19 12 5 21 5 3"></polygon>
    </svg>
    <span>Join</span>
    <span aria-hidden="true">↗</span>
  </a>`;
}

function syncSessionProgressStates() {
  const nowMs = Date.now();

  document.querySelectorAll('.session-card[data-session-id]').forEach(card => {
    const id = card.dataset.sessionId;
    const item = PROGRAM_ITEMS.find(i => i.kind === 'session' && i.id === id);
    if (!item) return;

    const nextState = getItemProgressState(item, nowMs);
    if (card.dataset.progressState === nextState) return;

    card.dataset.progressState = nextState;
    card.classList.toggle('is-completed', nextState === 'completed');
    card.classList.toggle('is-active-session', nextState === 'active');

    const statusSlot = card.querySelector('.session-status-slot');
    if (statusSlot) {
      statusSlot.innerHTML = buildSessionStatusBadgeHtml(nextState);
    }
    const joinSlot = card.querySelector('.join-session-slot');
    if (joinSlot) {
      joinSlot.innerHTML = buildJoinButtonHtml(item, nextState);
    }
  });

  document.querySelectorAll('.marker-row[data-start-utc]').forEach(row => {
    const nextState = getItemProgressState({
      startUtc: row.dataset.startUtc,
      endUtc: row.dataset.endUtc
    }, nowMs);
    if (row.dataset.progressState === nextState) return;

    row.dataset.progressState = nextState;
    row.classList.toggle('is-completed', nextState === 'completed');
    row.classList.toggle('is-active-session', nextState === 'active');

    const statusSlot = row.querySelector('.marker-status-slot');
    if (statusSlot) {
      statusSlot.innerHTML = buildMarkerStatusBadgeHtml(nextState);
    }
  });
}

function matchesFilters(item) {
  if (item.kind !== 'session') {
    // Show schedule breaks only when browsing full unfiltered schedule
    if (state.query || state.format !== 'ALL' || state.savedOnly) {
      return false;
    }
    if (state.day !== 'ALL' && String(item.day) !== state.day) {
      return false;
    }
    return true;
  }

  if (state.day !== 'ALL' && String(item.day) !== state.day) return false;
  if (state.savedOnly && !state.savedIds.has(item.id)) return false;
  if (state.format !== 'ALL' && item.format !== state.format) return false;

  if (state.query) {
    const terms = state.query.toLowerCase().trim().split(/\s+/);
    const haystack = [
      item.title,
      item.speaker,
      item.affiliation,
      item.designation,
      item.abstract,
      item.bio,
      item.format,
      (item.tracks || []).join(' ')
    ].join(' ').toLowerCase();
    return terms.every(t => haystack.includes(t));
  }

  return true;
}

function render() {
  state.openCalMenuId = null;
  const container = document.getElementById('programContainer');
  const filtered = PROGRAM_ITEMS.filter(matchesFilters);
  const sessionCount = filtered.filter(i => i.kind === 'session').length;

  // Update summary & reset button visibility
  const hasActiveFilters = state.query || state.day !== 'ALL' || state.format !== 'ALL' || state.savedOnly;
  document.getElementById('resetFiltersBtn').style.display = hasActiveFilters ? 'inline-block' : 'none';
  document.getElementById('resultsSummary').innerHTML =
    sessionCount === TOTAL_SESSIONS && !hasActiveFilters
      ? `Showing all <strong>${TOTAL_SESSIONS}</strong> sessions`
      : `Showing <strong>${sessionCount}</strong> of ${TOTAL_SESSIONS} sessions`;

  if (sessionCount === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No matching sessions found</h3>
        <p>Try broadening your search terms or clearing active format filters.</p>
        <button class="btn-text" onclick="resetAllFilters()">Reset all filters</button>
      </div>
    `;
    return;
  }

  let html = '';
  let currentDay = null;
  const nowMs = Date.now();

  filtered.forEach(item => {
    if (item.day !== currentDay) {
      if (currentDay !== null) html += `</section>`;
      currentDay = item.day;
      const dayTitle = item.day === 1
        ? 'Day 1 — Friday, 27 November 2026'
        : 'Day 2 — Saturday, 28 November 2026';
      const daySub = `${PROGRAM_ITEMS.filter(i => i.kind === 'session' && i.day === item.day).length} Confirmed Sessions`;
      html += `
        <section class="day-section">
          <div class="day-banner">
            <h2>${dayTitle}</h2>
            <span>${daySub}</span>
          </div>
      `;
    }

    const tInfo = formatTimeRange(item.startUtc, item.endUtc);
    const progressState = getItemProgressState(item, nowMs);

    if (item.kind !== 'session') {
      const icon = item.kind === 'break' ? '☕' : (item.kind === 'open' ? '🎬' : '🏁');
      html += `
        <div class="marker-row ${progressState === 'completed' ? 'is-completed' : ''} ${progressState === 'active' ? 'is-active-session' : ''}" data-start-utc="${escapeHtml(item.startUtc)}" data-end-utc="${escapeHtml(item.endUtc)}" data-progress-state="${progressState}">
          <span class="marker-time">${escapeHtml(tInfo.range || item.aedt)}</span>
          <span>${icon} ${escapeHtml(item.title)}</span>
          <span class="marker-status-slot">${buildMarkerStatusBadgeHtml(progressState)}</span>
        </div>
      `;
      return;
    }

    const isExpanded = state.allExpanded || state.expandedIds.has(item.id);
    const isSaved = state.savedIds.has(item.id);
    const isTargeted = state.activeId === item.id;
    const isCopied = state.copiedId === item.id;
    const isDetailsCopied = state.copiedDetailsId === item.id;

    const titleHtml = highlightText(escapeHtml(item.title), state.query);
    const speakerHtml = highlightText(escapeHtml(item.speaker), state.query);
    const affText = item.affiliation
      ? (item.designation && !item.affiliation.toLowerCase().includes(item.designation.toLowerCase())
        ? `${item.designation}, ${item.affiliation}`
        : item.affiliation)
      : item.designation;
    const affHtml = affText ? highlightText(escapeHtml(affText), state.query) : '';

    const plainAbstract = (item.abstract || '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
      .replace(/\*\*/g, '')
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
      .replace(/\s+/g, ' ')
      .trim();
    const previewPlain = escapeHtml(plainAbstract);
    const previewHtml = highlightText(previewPlain, state.query);
    const fullAbstractHtml = item.abstract ? formatRichAbstract(item.abstract, state.query) : '';

    const allLinks = [
      ...(item.resourceLinks || []).map(l => ({ ...l, prefix: '📄 ' })),
      ...(item.speakerLinks || []).map(l => ({ ...l, prefix: '🔗 ' }))
    ];
    const linksHtml = allLinks.length
      ? `<div class="links-row">${allLinks.map(l =>
        `<a class="ext-link" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${l.prefix}${escapeHtml(l.label)} ↗</a>`
      ).join('')}</div>`
      : '';

    const bioHtml = item.bio
      ? `<div class="bio-box">
           <div class="bio-label">About the Speaker</div>
           <div>${highlightText(formatInlineMarkdown(item.bio), state.query).replace(/\n\n+/g, '<br><br>')}</div>
         </div>`
      : '';

    const hasExpandableDetails = Boolean(fullAbstractHtml || linksHtml || bioHtml);
    const googleCalUrl = buildGoogleCalendarUrl(item);
    const abstractSectionHtml = (previewHtml || hasExpandableDetails)
      ? `
            <div class="abstract-wrap">
              ${previewHtml ? `<div class="abstract-preview">${previewHtml}</div>` : ''}
              ${hasExpandableDetails ? `
              <div class="details-panel">
                ${fullAbstractHtml ? `<div class="abstract-full">${fullAbstractHtml}</div>` : ''}
                ${linksHtml}
                ${bioHtml}
              </div>` : ''}
            </div>
      `
      : '';

    const footerActionsHtml = `
            <div class="card-footer-actions">
              ${hasExpandableDetails ? `
              <button type="button" class="toggle-btn" onclick="toggleCard('${item.id}')">
                ${isExpanded ? 'Hide full abstract ▲' : (item.bio && fullAbstractHtml ? 'Read full abstract & speaker bio ▼' : (item.bio ? 'Read speaker bio ▼' : 'Read full abstract ▼'))}
              </button>` : '<span></span>'}
              <div class="session-utility-actions">
                <div class="cal-dropdown" data-cal-menu="${item.id}">
                  <button
                    type="button"
                    class="action-pill-btn cal-trigger-btn"
                    onclick="toggleCalMenu('${item.id}', event)"
                    aria-haspopup="menu"
                    aria-expanded="false"
                    aria-label="Add session to calendar"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                      <line x1="16" y1="2" x2="16" y2="6"></line>
                      <line x1="8" y1="2" x2="8" y2="6"></line>
                      <line x1="3" y1="10" x2="21" y2="10"></line>
                      <line x1="12" y1="14" x2="12" y2="18"></line>
                      <line x1="10" y1="16" x2="14" y2="16"></line>
                    </svg>
                    <span>Add to calendar</span>
                    <svg class="cal-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                  </button>
                  <div class="cal-menu" role="menu" onclick="event.stopPropagation()">
                    <a
                      href="${escapeHtml(googleCalUrl)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="cal-menu-item"
                      role="menuitem"
                      onclick="closeCalMenus()"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                        <line x1="16" y1="2" x2="16" y2="6"></line>
                        <line x1="8" y1="2" x2="8" y2="6"></line>
                        <line x1="3" y1="10" x2="21" y2="10"></line>
                      </svg>
                      <span>Google Calendar</span>
                      <span class="cal-menu-ext" aria-hidden="true">↗</span>
                    </a>
                    <button
                      type="button"
                      class="cal-menu-item"
                      role="menuitem"
                      onclick="downloadSessionIcs('${item.id}', event)"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                      </svg>
                      <span>Download .ics</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  class="action-pill-btn copy-details-btn ${isDetailsCopied ? 'copied' : ''}"
                  onclick="copySessionDetails('${item.id}', event)"
                  title="Copy session date, time, title, and Google Meet link"
                  aria-label="Copy session details"
                >
                  ${isDetailsCopied
                    ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg><span>Copied!</span>`
                    : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Copy details</span>`
                  }
                </button>
              </div>
            </div>
    `;

    html += `
      <article class="session-card ${isExpanded ? 'expanded' : ''} ${isTargeted ? 'targeted' : ''} ${isSaved ? 'bookmarked' : ''} ${progressState === 'completed' ? 'is-completed' : ''} ${progressState === 'active' ? 'is-active-session' : ''}" id="${escapeHtml(item.slug)}" data-session-id="${item.id}" data-progress-state="${progressState}">
        <div class="card-grid">
          <div class="time-col">
            <div>
              <div class="time-primary">${escapeHtml(tInfo.range || item.aedt)}</div>
              <div class="time-date-sub">${escapeHtml(tInfo.sub)}</div>
            </div>
            <span class="format-badge ${getFormatClass(item.format)}">${escapeHtml(item.format)} · ${item.mins}m</span>
            <div class="session-status-slot">${buildSessionStatusBadgeHtml(progressState)}</div>
          </div>

          <div class="content-col">
            <div class="card-top-row">
              <h3 class="session-title" ${hasExpandableDetails ? `onclick="toggleCard('${item.id}')"` : ''}>${titleHtml}</h3>
              <div class="card-top-actions">
                <span class="join-session-slot">${buildJoinButtonHtml(item, progressState)}</span>
                <a
                  href="#${escapeHtml(item.slug)}"
                  class="link-btn ${isTargeted ? 'active' : ''} ${isCopied ? 'copied' : ''}"
                  onclick="shareSession('${item.id}', event)"
                  title="Copy direct link to this session"
                  aria-label="Copy direct link to this session"
                >
                  ${isCopied
        ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg><span>Copied</span>`
        : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`
      }
                </a>
                <button
                  class="bookmark-btn ${isSaved ? 'active' : ''}"
                  onclick="toggleBookmark('${item.id}', event)"
                  title="${isSaved ? 'Remove from saved sessions' : 'Save session'}"
                  aria-label="Bookmark session"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                  </svg>
                </button>
              </div>
            </div>

            <div class="speaker-line">
              <span class="speaker-name">${speakerHtml}</span>
              ${affHtml ? `<span>·</span><span class="speaker-aff">${affHtml}</span>` : ''}
            </div>
            ${abstractSectionHtml}
            ${footerActionsHtml}
          </div>
        </div>
      </article>
    `;
  });

  if (currentDay !== null) html += `</section>`;
  container.innerHTML = html;
}

function findSessionByTarget(rawTarget) {
  if (!rawTarget) return null;
  let decoded = rawTarget;
  try {
    decoded = decodeURIComponent(rawTarget);
  } catch (e) { }
  const cleaned = decoded.replace(/^#/, '').split(':~:')[0].trim().toLowerCase();
  if (!cleaned) return null;
  return PROGRAM_ITEMS.find(i =>
    i.kind === 'session' && (
      i.slug === cleaned ||
      i.id.toLowerCase() === cleaned ||
      `card-${i.id.toLowerCase()}` === cleaned
    )
  ) || null;
}

function scrollToSessionCard(slug, smooth) {
  requestAnimationFrame(() => {
    const el = document.getElementById(slug);
    if (!el) return;
    const sticky = document.querySelector('.controls-wrapper');
    const offset = (sticky ? sticky.offsetHeight : 96) + 16;
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset);
    window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  });
}

function clearFilterControls() {
  state.query = '';
  state.day = 'ALL';
  state.format = 'ALL';
  state.savedOnly = false;

  document.getElementById('searchInput').value = '';
  document.getElementById('clearSearchBtn').classList.remove('visible');
  document.getElementById('formatSelect').value = 'ALL';
  document.getElementById('savedFilterBtn').classList.remove('active');

  document.querySelectorAll('.day-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.day === 'ALL');
  });
}

function applyDeepLinkFromUrl(smooth) {
  let target = window.location.hash ? window.location.hash.slice(1) : '';
  if (!target) {
    try {
      target = new URLSearchParams(window.location.search).get('session') || '';
    } catch (e) { }
  }
  const item = findSessionByTarget(target);
  if (!item) return null;

  if (!matchesFilters(item)) {
    clearFilterControls();
  }
  state.activeId = item.id;
  state.expandedIds.add(item.id);
  render();
  scrollToSessionCard(item.slug, smooth);
  return item;
}

function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  }
  fallbackCopy(text);
  return Promise.resolve();
}

function fallbackCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch (e) { }
}

window.shareSession = function (id, ev) {
  if (ev) {
    ev.preventDefault();
    ev.stopPropagation();
  }
  const item = PROGRAM_ITEMS.find(i => i.kind === 'session' && i.id === id);
  if (!item) return;

  state.activeId = item.id;
  state.expandedIds.add(item.id);
  state.copiedId = item.id;

  const baseUrl = window.location.href.split('#')[0];
  const shareUrl = `${baseUrl}#${item.slug}`;
  try {
    history.replaceState(null, '', `#${item.slug}`);
  } catch (e) {
    window.location.hash = item.slug;
  }

  copyTextToClipboard(shareUrl);
  render();

  if (copyResetTimer) clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    if (state.copiedId === item.id) {
      state.copiedId = null;
      render();
    }
  }, 2000);
};

window.closeCalMenus = function () {
  document.querySelectorAll('.cal-dropdown.open').forEach(dd => {
    dd.classList.remove('open');
    const trigger = dd.querySelector('.cal-trigger-btn');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  });
  document.querySelectorAll('.session-card.cal-menu-open').forEach(card => {
    card.classList.remove('cal-menu-open');
  });
  state.openCalMenuId = null;
};

window.toggleCalMenu = function (id, ev) {
  if (ev) ev.stopPropagation();
  const wasOpen = state.openCalMenuId === id;
  closeCalMenus();
  if (wasOpen) return;

  const dd = document.querySelector(`.cal-dropdown[data-cal-menu="${id}"]`);
  if (!dd) return;
  dd.classList.add('open');
  const trigger = dd.querySelector('.cal-trigger-btn');
  if (trigger) trigger.setAttribute('aria-expanded', 'true');
  const card = dd.closest('.session-card');
  if (card) card.classList.add('cal-menu-open');
  state.openCalMenuId = id;
};

window.downloadSessionIcs = function (id, ev) {
  if (ev) ev.stopPropagation();
  closeCalMenus();
  const item = PROGRAM_ITEMS.find(i => i.kind === 'session' && i.id === id);
  if (!item) return;

  const icsContent = buildSessionIcs(item);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `devfest-2026-${item.slug}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

window.copySessionDetails = function (id, ev) {
  if (ev) ev.stopPropagation();
  closeCalMenus();
  const item = PROGRAM_ITEMS.find(i => i.kind === 'session' && i.id === id);
  if (!item) return;

  const text = buildSessionCopyText(item);
  copyTextToClipboard(text);
  state.copiedDetailsId = item.id;
  render();

  if (copyDetailsResetTimer) clearTimeout(copyDetailsResetTimer);
  copyDetailsResetTimer = setTimeout(() => {
    if (state.copiedDetailsId === item.id) {
      state.copiedDetailsId = null;
      render();
    }
  }, 2000);
};

window.toggleCard = function (id) {
  if (state.allExpanded) {
    state.allExpanded = false;
    PROGRAM_ITEMS.forEach(i => {
      if (i.kind === 'session' && i.id !== id) state.expandedIds.add(i.id);
    });
    state.expandedIds.delete(id);
    document.getElementById('expandAllBtn').textContent = 'Expand all abstracts';
  } else if (state.expandedIds.has(id)) {
    state.expandedIds.delete(id);
  } else {
    state.expandedIds.add(id);
  }
  render();
};

window.toggleBookmark = function (id, ev) {
  ev.stopPropagation();
  if (state.savedIds.has(id)) {
    state.savedIds.delete(id);
  } else {
    state.savedIds.add(id);
  }
  saveBookmarks();
  render();
};

window.resetAllFilters = function () {
  clearFilterControls();
  state.activeId = null;
  render();
};

function formatCountdownDuration(diffMs) {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = n => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  if (hours > 0) return `${hours}h ${pad(mins)}m ${pad(secs)}s`;
  return `${mins}m ${pad(secs)}s`;
}

let refreshLivestreamCountdown = null;

function initLivestreamCountdown() {
  const btn = document.getElementById('livestreamBtn');
  const label = document.getElementById('livestreamLabel');
  const badge = document.getElementById('livestreamCountdown');
  if (!btn || !label || !badge) return;

  const timedItems = PROGRAM_ITEMS.filter(i => i.startUtc && i.endUtc);
  const startTimes = timedItems.map(i => Date.parse(i.startUtc)).filter(Number.isFinite);
  const endTimes = timedItems.map(i => Date.parse(i.endUtc)).filter(Number.isFinite);
  const startMs = startTimes.length ? Math.min(...startTimes) : Date.parse('2026-11-27T01:00:00Z');
  const endMs = endTimes.length ? Math.max(...endTimes) : Date.parse('2026-11-28T13:20:00Z');
  const startIso = new Date(startMs).toISOString();

  let timerId = null;

  function update() {
    syncSessionProgressStates();
    const isTbd = btn.getAttribute('href') === 'TBD';
    if (isTbd) {
      btn.setAttribute('aria-disabled', 'true');
    } else {
      btn.removeAttribute('aria-disabled');
    }

    const now = Date.now();
    const startInfo = formatSessionDateTimeForCopy(startIso, startIso);

    if (now < startMs) {
      label.textContent = isTbd ? 'Live Stream' : 'Join the Live Stream';
      badge.textContent = `Starts in ${formatCountdownDuration(startMs - now)}`;
      badge.classList.remove('is-hidden');
      btn.title = isTbd
        ? `Starts ${startInfo.date} at ${startInfo.time} — live stream link coming soon`
        : `Join the live stream — starts ${startInfo.date} at ${startInfo.time}`;
    } else if (now <= endMs) {
      label.textContent = isTbd ? 'Live Stream' : 'Join the Live Stream';
      badge.textContent = isTbd ? 'In progress · Link TBD' : 'LIVE';
      badge.classList.remove('is-hidden');
      btn.title = isTbd
        ? 'DevFest is in progress — live stream link coming soon'
        : 'Join the Live Stream now';
    } else {
      label.textContent = isTbd ? 'Live Stream' : 'Join the Live Stream';
      if (isTbd) {
        badge.textContent = 'Event ended';
        badge.classList.remove('is-hidden');
      } else {
        badge.classList.add('is-hidden');
      }
      btn.title = isTbd
        ? 'APAC AI for Science DevFest 2026 has concluded'
        : 'Open the live stream page';
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
    }
  }

  refreshLivestreamCountdown = update;
  update();
  if (Date.now() <= endMs) {
    timerId = setInterval(update, 1000);
  }
}

// Wire up interactive controls
document.addEventListener('DOMContentLoaded', () => {
  // Update local timezone label with detected city/code
  try {
    const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (userTz) {
      const localOpt = document.querySelector('#tzSelect option[value="LOCAL"]');
      localOpt.textContent = `Local Time (${userTz.replace(/_/g, ' ')})`;
    }
  } catch (e) { }

  populateFormatOptions();
  saveBookmarks();
  initLivestreamCountdown();

  const searchInput = document.getElementById('searchInput');
  const clearBtn = document.getElementById('clearSearchBtn');

  searchInput.addEventListener('input', e => {
    state.query = e.target.value;
    clearBtn.classList.toggle('visible', state.query.length > 0);
    render();
  });

  clearBtn.addEventListener('click', () => {
    state.query = '';
    searchInput.value = '';
    clearBtn.classList.remove('visible');
    searchInput.focus();
    render();
  });

  document.getElementById('formatSelect').addEventListener('change', e => {
    state.format = e.target.value;
    render();
  });

  document.getElementById('tzSelect').addEventListener('change', e => {
    state.tz = e.target.value;
    render();
    if (refreshLivestreamCountdown) refreshLivestreamCountdown();
  });

  document.querySelectorAll('.day-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.day = btn.dataset.day;
      document.querySelectorAll('.day-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      render();
    });
  });

  const savedBtn = document.getElementById('savedFilterBtn');
  savedBtn.addEventListener('click', () => {
    state.savedOnly = !state.savedOnly;
    savedBtn.classList.toggle('active', state.savedOnly);
    render();
  });

  const expandAllBtn = document.getElementById('expandAllBtn');
  expandAllBtn.addEventListener('click', () => {
    state.allExpanded = !state.allExpanded;
    state.expandedIds.clear();
    expandAllBtn.textContent = state.allExpanded ? 'Collapse all abstracts' : 'Expand all abstracts';
    render();
  });

  document.getElementById('resetFiltersBtn').addEventListener('click', window.resetAllFilters);
  window.addEventListener('hashchange', () => applyDeepLinkFromUrl(true));
  document.addEventListener('click', () => {
    if (state.openCalMenuId) closeCalMenus();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.openCalMenuId) closeCalMenus();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncSessionProgressStates();
  });

  render();
  const initialTarget = applyDeepLinkFromUrl(false);
  if (initialTarget) {
    window.addEventListener('load', () => {
      if (state.activeId === initialTarget.id) {
        scrollToSessionCard(initialTarget.slug, false);
      }
    }, { once: true });
  }
});
