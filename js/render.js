// Pieces shared by the screens that show a route by day: Trip (screens 08, 13) and Trip Details (screen 05).
// Everything from the data goes into the DOM with textContent / createElement.

import { formatDate } from './dates.js';
import { icon } from './icons.js';
import { openSheet } from './ui.js';

export const RISK_WORDS = { extreme_sport: 'Extreme sport', deep_water: 'Deep water', rough_terrain: 'Rough terrain', other: 'Other risk' };
const VISIBLE_TABS = 4;

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function riskChip(activity) {
  const word = RISK_WORDS[activity.risk_label];
  if (!word) return null;
  const chip = el('span', 'tw-chip tw-chip--sm tw-chip--risk');
  chip.append(icon('risk'), document.createTextNode(word));
  return chip;
}

// A photo from another site that no longer loads gives way to the default picture for the activity's type.
export function fallbackOnError(img, item) {
  img.addEventListener('error', () => {
    img.src = `img/default-${['food', 'nature'].includes(item.type) ? item.type : 'attraction'}.svg`;
    img.closest('.tw-activity, .tw-option, .tw-route, .tw-current, #activity-body')?.querySelector('.tw-credit')?.remove();
  }, { once: true });
}

// The credit line of a photo (an activity's or a route's), or null when it needs none. A photo that was found by a
// search, and may not show the exact place, is marked "Illustrative photo".
export function photoCredit(item) {
  if (!item.image_credit) return null;
  const illustrative = item.image_source === 'commons' ? 'Illustrative photo · ' : '';
  const line = el('span', 'tw-credit', `${illustrative}Photo: ${item.image_credit}`);
  line.title = line.textContent;
  return line;
}

// The activity's photo, or a sand tile with a location icon. `alt` is '' when the name is already next to it.
export function thumb(activity, alt = activity.name) {
  if (activity.image) {
    const img = el('img', 'tw-thumb');
    img.src = activity.image;
    img.alt = alt;
    fallbackOnError(img, activity);
    return img;
  }
  const tile = el('div', 'tw-thumb tw-thumb--placeholder');
  if (alt) {
    tile.setAttribute('role', 'img');
    tile.setAttribute('aria-label', alt);
  }
  tile.appendChild(icon('location', { size: 'lg' }));
  return tile;
}

export const timeRange = (a) => `${a.start_time} – ${a.end_time}`;
export const dayLabel = (day) => `Day ${day.day_number} – ${day.city}`;

// An activity card. The top part opens the details; with `onReplace` it also gets the "Replace activity" bar.
// `pending`: the card shows a replacement that is not saved yet. `locked`: the bar is there but not available.
export function activityCard(a, { onOpen, onReplace, pending = false, locked = false } = {}) {
  const card = el('article', `tw-activity${onReplace ? ' tw-activity--compact' : ''}${pending ? ' is-pending' : ''}`);
  const main = el('button', 'tw-activity__main');
  main.type = 'button';
  const text = el('div', 'tw-activity__text');
  const top = el('div', 'tw-activity__top');
  top.appendChild(el('span', 'tw-activity__time', timeRange(a)));
  const chips = el('span', 'tw-activity__chips');
  if (pending) chips.appendChild(el('span', 'tw-chip tw-chip--sm tw-chip--warning', 'Not saved'));
  const chip = riskChip(a);
  if (chip) chips.appendChild(chip);
  if (chips.children.length) top.appendChild(chips);
  text.append(top, el('span', 'tw-activity__name', a.name), el('span', 'tw-activity__why', a.reason));
  const credit = photoCredit(a);
  if (credit) text.appendChild(credit);
  // With "Replace activity", the card is compact: a small replace button takes the place of the ">" arrow.
  main.append(thumb(a), text);
  if (!onReplace) main.appendChild(icon('chevron-right'));
  const spoken = [a.name, timeRange(a), RISK_WORDS[a.risk_label], a.reason, pending && 'not saved', 'details'];
  main.setAttribute('aria-label', spoken.filter(Boolean).join(', '));
  main.addEventListener('click', () => onOpen?.(a));
  card.appendChild(main);
  if (onReplace) {
    const replace = el('button', 'tw-activity__replace');
    replace.type = 'button';
    replace.disabled = locked;
    replace.setAttribute('aria-label', `Replace ${a.name}`);
    replace.title = 'Replace activity';
    replace.appendChild(icon('replace'));
    replace.addEventListener('click', () => onReplace(a));
    card.appendChild(replace);
  }
  return card;
}

// The activity details sheet. Markup: #activity-sheet with #activity-sheet-title and #activity-body.
export function openActivitySheet(a, day) {
  const sheet = document.getElementById('activity-sheet');
  document.getElementById('activity-sheet-title').textContent = a.name;
  const body = document.getElementById('activity-body');
  body.replaceChildren();
  if (a.image) {
    const img = el('img', 'trip-sheet__img');
    img.src = a.image;
    img.alt = '';
    fallbackOnError(img, a);
    body.appendChild(img);
    const credit = photoCredit(a);
    if (credit) {
      credit.classList.add('tw-credit--full');
      body.appendChild(credit);
    }
  }
  body.appendChild(el('p', 'trip-sheet__meta', `${timeRange(a)} · ${dayLabel(day)}`));
  body.appendChild(el('p', 'trip-sheet__text', a.reason));
  const chip = riskChip(a);
  if (chip) body.appendChild(chip);
  if (a.min_age > 0) body.appendChild(el('p', 'trip-sheet__meta', `Suitable from age ${a.min_age}`));
  if (a.notes) body.appendChild(el('p', 'trip-sheet__text', a.notes));
  openSheet(sheet);
}

// Day tabs: the first four days (the selected one takes the last slot when it is further along), and "…" for the full list.
// Markup: #tabs, #day-title, #day-date, and #days-sheet with #days-list.
// `getDays()` returns the current days; `renderDay(day, index)` fills the activities.
export function dayTabs({ getDays, renderDay }) {
  const tabs = document.getElementById('tabs');
  const daysSheet = document.getElementById('days-sheet');
  let current = 0;

  function renderTabs(focusSelected = false) {
    const days = getDays();
    tabs.replaceChildren();
    // Only the tabs are inside the tablist; "More days" is a plain button next to it.
    const list = el('div', 'tw-daytabs__list');
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', 'Days');
    tabs.appendChild(list);
    const shown = days.slice(0, VISIBLE_TABS).map((_, i) => i);
    if (current >= VISIBLE_TABS) shown[VISIBLE_TABS - 1] = current;
    for (const i of shown) {
      const tab = el('button', 'tw-daytab', `Day ${days[i].day_number}`);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(i === current));
      tab.tabIndex = i === current ? 0 : -1;
      tab.addEventListener('click', () => select(i));
      tab.addEventListener('keydown', (e) => {
        const at = shown.indexOf(i);
        const next = e.key === 'ArrowRight' ? shown[at + 1] : e.key === 'ArrowLeft' ? shown[at - 1] : undefined;
        if (next !== undefined) {
          e.preventDefault();
          select(next, true);
        }
      });
      list.appendChild(tab);
    }
    if (days.length > VISIBLE_TABS) {
      const more = el('button', 'tw-iconbtn tw-daytabs__more');
      more.type = 'button';
      more.setAttribute('aria-label', 'More days');
      more.appendChild(icon('more'));
      more.addEventListener('click', openDays);
      tabs.appendChild(more);
    }
    if (focusSelected) tabs.querySelector('[aria-selected="true"]')?.focus();
  }

  function select(i, focusTab = false) {
    current = i;
    const day = getDays()[i];
    renderTabs(focusTab);
    document.getElementById('day-title').textContent = dayLabel(day);
    document.getElementById('day-date').textContent = formatDate(day.date);
    renderDay(day, i);
  }

  function openDays() {
    const list = document.getElementById('days-list');
    list.replaceChildren();
    getDays().forEach((d, i) => {
      const b = el('button', 'tw-daytab', `Day ${d.day_number} · ${d.city}`);
      b.type = 'button';
      if (i === current) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => {
        daysSheet.querySelector('[data-sheet-close]').click();
        select(i);
      });
      list.appendChild(b);
    });
    openSheet(daysSheet);
  }

  document.getElementById('days-close').appendChild(icon('close'));
  document.getElementById('activity-close').appendChild(icon('close'));
  return { select, current: () => current };
}
