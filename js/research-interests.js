/**
 * Auto-renders the 4 research-interest cards (and optional Current Projects
 * list) by scanning data/publications.json + data/current-projects.json and
 * picking the most recent matching item per category via keyword scoring.
 *
 * To make a new publication or project surface here, just add it to the
 * relevant JSON file — no code changes needed. Give it "area": "<category id>"
 * to pin its card; untagged items are placed by keyword. Categories (fixed to
 * four) and keywords are in data/research-areas.json.
 */
(function () {
  'use strict';

  // Categories + keywords live in data/research-areas.json, shared with
  // .claude/tools/build_publications.py (which warns when a recent publication
  // lands in no card). Filled in on load.
  let CATEGORIES = [];

  function explicitAreas(item) {
    if (!item.area) return null;
    return Array.isArray(item.area) ? item.area : [item.area];
  }

  // An explicit "area" on the item (string or array of category ids) decides
  // outright; keyword guessing is only the fallback for untagged items.
  function scoreItem(item, cat) {
    const areas = explicitAreas(item);
    if (areas) return areas.includes(cat.id) ? 1000 : 0;
    const text = [
      item.title || '', item.book || '', item.journal || '',
      item.note || '', (item.tags || []).join(' ')
    ].join(' ').toLowerCase();
    let s = 0;
    for (const kw of cat.keywords) {
      const k = kw.toLowerCase();
      if (k && text.includes(k)) s += k.length > 6 ? 2 : 1;
    }
    return s;
  }

  // EAI publishes Global NK 논평 in both English (commentary-en) and Korean
  // (commentary-kr, journal "동아시아연구원"). Counting both would double-surface
  // the same piece. Only the English version is scored. Standalone Korean
  // commentaries (e.g., 인천대 중국학술원 관행중국) are preserved.
  function isEAIKoreanTranslation(it) {
    return it.type === 'commentary-kr' && it.journal === '동아시아연구원';
  }

  // Card priority rule (per user 2026-05-06):
  //   Tier 1 — recent publication (within last 3 months from today)
  //   Tier 2 — ongoing project (only when no recent publication in this category)
  //   Tier 3 — older publication (fallback)
  // Within each tier: descending by year/month.
  // Items missing `month` are treated as year-end (month 12) for recency check —
  // so "Forthcoming" / no-month entries in the current year still classify as recent.
  function recentCutoffMonths() {
    const now = new Date();
    return now.getFullYear() * 12 + (now.getMonth() + 1) - 3;
  }
  function pubMonths(item) {
    const y = item.year || 0;
    const m = item.month || 12;
    return y * 12 + m;
  }
  function isRecentPub(item) {
    return !item._ongoing && pubMonths(item) >= recentCutoffMonths();
  }

  function pickLatest(items, cat) {
    const matched = items
      .map(it => ({ it, s: scoreItem(it, cat) }))
      .filter(x => x.s > 0 && !isEAIKoreanTranslation(x.it))
      .sort((a, b) => {
        const at = isRecentPub(a.it) ? 0 : (a.it._ongoing ? 1 : 2);
        const bt = isRecentPub(b.it) ? 0 : (b.it._ongoing ? 1 : 2);
        if (at !== bt) return at - bt;
        const ay = a.it.year || 0, by = b.it.year || 0;
        if (by !== ay) return by - ay;
        return (b.it.month || 0) - (a.it.month || 0);
      });
    return matched.length ? matched[0].it : null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function highlightHtml(item) {
    if (!item) return '';
    const titleHtml = item.url
      ? `<a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.title)}</a>`
      : esc(item.title);
    const venue = item.journal || item.book || item.publisher;
    const venueHtml = venue ? `, <em>${esc(venue)}</em>` : '';
    let yearStr = '';
    if (item._ongoing) {
      yearStr = '';
    } else if (item.note && /forthcoming/i.test(item.note)) {
      yearStr = item.year ? `${item.year}, forthcoming` : 'forthcoming';
    } else if (item.year) {
      yearStr = String(item.year);
    }
    const label = item._ongoing ? 'Current project' : 'Latest';
    const tail = yearStr ? ` (${esc(yearStr)})` : '';
    return `<div class="research-card-latest"><span class="research-card-latest-label">${label}</span> ${titleHtml}${venueHtml}${tail}.</div>`;
  }

  async function getJson(path) {
    try {
      const r = await fetch(path, { cache: 'no-cache' });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) {
      return null;
    }
  }

  function renderInterests(grid, items) {
    grid.innerHTML = CATEGORIES.map(cat => {
      const latest = pickLatest(items, cat);
      return `
        <div class="research-card" data-category="${cat.id}">
          <div class="research-card-title">${esc(cat.title)}</div>
          <p>${cat.description}</p>
          ${highlightHtml(latest)}
        </div>
      `;
    }).join('');
  }

  function renderProjects(container, projects) {
    container.innerHTML = projects.map(p => {
      const titleHtml = p.url
        ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>`
        : esc(p.title);
      return `
        <div class="course-item">
          <div class="course-title">${titleHtml}</div>
          <div class="course-meta">${p.meta || ''}</div>
          <div class="course-desc">${p.description || ''}</div>
        </div>
      `;
    }).join('');
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const grid = document.getElementById('research-grid');
    const projectsEl = document.getElementById('current-projects');
    if (!grid && !projectsEl) return;

    const [pubs, projects, areas] = await Promise.all([
      getJson('data/publications.json'),
      getJson('data/current-projects.json'),
      getJson('data/research-areas.json')
    ]);
    if (Array.isArray(areas)) CATEGORIES = areas;

    if (projectsEl && Array.isArray(projects) && projects.length) {
      renderProjects(projectsEl, projects);
    }

    if (grid) {
      const items = [];
      if (Array.isArray(projects)) {
        projects.forEach(p => items.push(Object.assign({ _ongoing: true }, p)));
      }
      if (Array.isArray(pubs)) items.push(...pubs);
      // Without the category file, keep the static fallback cards as they are.
      if (items.length && CATEGORIES.length) renderInterests(grid, items);
    }
  });
})();
