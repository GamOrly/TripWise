// Trip (screens 08 and 13): the itinerary by day. The owner also gets the Shared switch and, while the trip has not
// ended, "Replace activity" and "Replace whole day" (editor.js): one change at a time, which shows at once and goes
// into the trip only with "Save changes to trip". A visitor with the link only reads what was saved.
// Under the trip's name: flights, hotels and notes (logistics.js), which the owner may add and edit also after the trip.

import { getTripForViewing, setShared, tripName, canEdit, canEditDetails } from '../data.js';
import { formatRange } from '../dates.js';
import { icon } from '../icons.js';
import { openSheet, showToast, showLoadError } from '../ui.js';
import { routeEditor } from '../editor.js';
import { logistics } from '../logistics.js';

// Back to this page from the browser cache: load it again, so it never shows a route from before a change.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});

// false: the trip could not be loaded.
const found = await getTripForViewing(new URLSearchParams(location.search).get('id') || '').catch(() => false);

if (found === false) {
  showLoadError();
} else if (!found || !found.trip.plan) {
  document.getElementById('unavailable-icon').appendChild(icon('link-off'));
  document.getElementById('unavailable').hidden = false;
  document.title = 'Trip not available · Tripwise';
} else {
  let { trip } = found;
  const owner = found.mode === 'owner';

  document.title = `${tripName(trip)} · Tripwise`;
  document.getElementById('name').textContent = tripName(trip);
  document.getElementById('dates').textContent = formatRange(trip.start_date, trip.end_date);
  document.getElementById('estimate').append(icon('info'), document.createTextNode('Prices, hours and availability are estimates. Please check the official website.'));

  const back = document.getElementById('back');
  if (owner) back.appendChild(icon('back', { size: 'lg' }));
  else back.hidden = true;

  // Share (owner only): a sheet with the switch, and while it is on, the link to copy or send.
  const share = document.getElementById('share');
  const shareSwitch = document.getElementById('share-switch');
  const shareUrl = document.getElementById('share-url');
  const shareSend = document.getElementById('share-send');
  const link = `${location.origin}${location.pathname}?id=${encodeURIComponent(trip.id)}`;
  const paintShare = () => {
    share.replaceChildren(icon(trip.is_shared ? 'check' : 'link', { size: 'sm' }), document.createTextNode(trip.is_shared ? 'Shared' : 'Share'));
    shareSwitch.setAttribute('aria-checked', String(trip.is_shared));
    document.getElementById('share-on').hidden = !trip.is_shared;
    document.getElementById('share-off').hidden = trip.is_shared;
  };
  if (owner) {
    shareUrl.value = link;
    shareSend.hidden = typeof navigator.share !== 'function';
    document.getElementById('share-icon').appendChild(icon('link', { size: 'md' }));
    document.getElementById('share-close').appendChild(icon('close', { size: 'md' }));
    paintShare();
    share.addEventListener('click', () => openSheet(document.getElementById('share-sheet'), { returnFocus: share }));
    let sharing = false;
    shareSwitch.addEventListener('click', async () => {
      if (sharing) return;
      sharing = true;
      try {
        trip = { ...trip, is_shared: (await setShared(trip.id, !trip.is_shared)).is_shared };
        paintShare();
      } catch (err) {
        showToast(err.message);
      } finally {
        sharing = false;
      }
    });
    shareUrl.addEventListener('focus', () => shareUrl.select());
    document.getElementById('share-copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link);
        showToast('Link copied.');
      } catch {
        // No clipboard access (older browsers): copy the selected field, or leave it selected to copy by hand.
        shareUrl.focus();
        shareUrl.select();
        let copied = false;
        try {
          copied = document.execCommand('copy');
        } catch {
          // ignore
        }
        showToast(copied ? 'Link copied.' : 'Select the link and copy it.');
      }
    });
    shareSend.addEventListener('click', async () => {
      try {
        await navigator.share({ title: `${tripName(trip)} · Tripwise`, url: link });
      } catch {
        // Closed without sending: nothing to do.
      }
    });
  } else {
    share.hidden = true;
  }

  let details = null;
  routeEditor({
    trip,
    view: document.getElementById('trip'),
    editable: owner && canEdit(trip),
    saveLabel: 'Save changes to trip',
    savedText: 'Changes saved to trip.',
    back: owner ? back : null,
    inert: [document.getElementById('tabs'), document.getElementById('activities'), share],
    lock: [back],
    onChange: (next) => {
      trip = next;
      details?.setLocked(Boolean(next.pending));
    },
  });

  details = logistics({
    trip,
    editable: owner && canEditDetails(trip),
  });
  details.setLocked(Boolean(trip.pending));

  // Notes that are not saved: the browser warns before the page is closed or reloaded.
  window.addEventListener('beforeunload', (e) => {
    if (details.notesDirty()) e.preventDefault();
  });
  document.getElementById('trip').hidden = false;
}
