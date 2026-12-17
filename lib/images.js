// A photo for every activity (spec/plans_backend/roadmap.md, Milestone 4):
// saved in place_images, else the place's Wikipedia article, else a Wikimedia Commons photo whose
// title or description names the city, else a default picture by activity type.
// Neither source needs a key. A missing photo never stops a trip from being created.
// Two different places in the same route never show the same photo.

import { placeKey } from './validate.js';
import { readImages, writeImages } from './store.js';

const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
// Wikimedia serves thumbnails only in set widths; this is one of them.
const WIDTH = 960;
const REQUEST_MS = 5_000;
// All the searching for one answer: whatever is not found by then gets the default and is looked for next time.
const TOTAL_MS = 8_000;
// Wikimedia asks for no more than 3 requests at a time.
const PARALLEL = 3;
// Commons sometimes answers "too busy" for a moment. One more try after this wait usually works.
const BUSY_CODE = 'cirrussearch-too-busy-error';
const BUSY_WAIT_MS = 1_200;
// Wikimedia allows 200 requests a minute to a client that says how to reach it, and 10 to one that does not.
const USER_AGENT = 'TripWiseImages/1.0 (https://tripwise-pi-tan.vercel.app)';
const NOT_A_PHOTO = /\b(map|maps|plan|logo|flag|coat of arms|diagram|poster|stamp|banknote|locator|seal)\b/i;

const keyOf = (activity, city) => `${placeKey(activity.name)}|${placeKey(city)}`.slice(0, 300);
const fallback = (type) => ({ image_url: `img/default-${type}.svg`, source: 'default', credit: null });

// The same file can arrive in different addresses (width, tracking text), so photos are compared by file name.
const fileOfUrl = (url) => String(url).split('?')[0].split('/').pop().replace(/^\d+px-/, '');

// Waits, and stops waiting when the search as a whole is cancelled.
const pause = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });

async function api(base, params, signal, retried = false) {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params });
  const res = await fetch(`${base}?${query}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
  });
  if (!res.ok) throw Object.assign(new Error(`image search failed: ${res.status}`), { status: res.status });
  const body = await res.json();
  if (body.error?.code === BUSY_CODE && !retried && !signal.aborted) {
    await pause(BUSY_WAIT_MS, signal);
    if (!signal.aborted) return api(base, params, signal, true);
  }
  if (body.error) throw new Error(`image search failed: ${body.error.code}`);
  return body.query ?? {};
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// Commons descriptions and author names arrive as HTML. Only their text is kept.
const plain = (html) =>
  String(html ?? '')
    .replace(/<(style|script)[^>]*>.*?<\/\1>/gis, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (m, n) => (n < 0x110000 ? String.fromCodePoint(Number(n)) : m))
    .replace(/&(\w+);/g, (m, n) => ENTITIES[n] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

// The photo of one file, with its credit line. Null when it is not a usable photo.
function photo(page, source) {
  const info = page?.imageinfo?.[0];
  if (!info || info.mime !== 'image/jpeg') return null;
  const url = info.thumburl || info.url;
  if (!url?.startsWith('https://') || url.length > 2000) return null;
  const meta = info.extmetadata ?? {};
  const licence = plain(meta.LicenseShortName?.value);
  // Without a stated licence there is nothing correct to write under the picture.
  if (!licence) return null;
  const author = plain(meta.Artist?.value).slice(0, 100);
  const site = source === 'wikipedia' ? 'Wikipedia' : 'Wikimedia Commons';
  return { image_url: url, source, credit: [author, licence, `via ${site}`].filter(Boolean).join(', ').slice(0, 500) };
}

const FILE_DETAILS = { prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: String(WIDTH) };

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

// Follows the renames the API reports (capitals, redirects) from the title asked for to the page returned.
function resolve(title, query) {
  let current = title;
  for (const list of [query.normalized, query.redirects]) {
    current = list?.find((r) => r.from === current)?.to ?? current;
  }
  return current;
}

// The lead photos of many articles in two requests. Returns Map: article title -> photo.
async function fromWikipedia(titles, signal) {
  const found = new Map();
  for (const batch of chunks(titles, 50)) {
    // pilicense=free leaves out pictures Wikipedia may show but others may not.
    const pages = await api(WIKIPEDIA, { titles: batch.join('|'), redirects: '1', prop: 'pageimages', piprop: 'name', pilicense: 'free', pilimit: '50' }, signal);
    const fileOf = new Map((pages.pages ?? []).filter((p) => p.pageimage).map((p) => [p.title, `File:${p.pageimage.replace(/_/g, ' ')}`]));
    if (!fileOf.size) continue;
    const files = await api(WIKIPEDIA, { titles: [...new Set(fileOf.values())].join('|'), ...FILE_DETAILS }, signal);
    const details = new Map((files.pages ?? []).map((p) => [p.title, p]));
    for (const title of batch) {
      const file = fileOf.get(resolve(title, pages));
      const picture = file && photo(details.get(resolve(file, files)), 'wikipedia');
      if (picture) found.set(title, picture);
    }
  }
  return found;
}

// A Commons photo that names the city and is not in `taken`. Null when the search finds none.
async function fromCommons(search, city, signal, taken = new Set()) {
  const query = await api(COMMONS, { generator: 'search', gsrsearch: `${search} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '10', ...FILE_DETAILS }, signal);
  const wanted = ` ${placeKey(city)} `;
  const pages = (query.pages ?? []).sort((a, b) => a.index - b.index);
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata ?? {};
    const about = `${page.title.replace(/^File:/, '')} ${plain(meta.ImageDescription?.value)} ${plain(meta.ObjectName?.value)}`;
    if (!` ${placeKey(about)} `.includes(wanted)) continue;
    // Cards crop to a landscape frame, so tall and tiny files are passed over.
    if (NOT_A_PHOTO.test(page.title) || info?.width < 600 || info?.height > info?.width * 1.2) continue;
    const picture = photo(page, 'commons');
    if (picture && !taken.has(fileOfUrl(picture.image_url))) return picture;
  }
  return null;
}

// Looks up the places that are not saved yet. Returns Map: key -> picture, only for searches that finished.
async function search(places, signal) {
  const results = new Map();
  let articles = new Map();
  const titled = places.filter((p) => p.wiki_title && !/[|#<>[\]{}]/.test(p.wiki_title));
  let wikipediaDown = false;
  try {
    articles = await fromWikipedia([...new Set(titled.map((p) => p.wiki_title))], signal);
  } catch (error) {
    wikipediaDown = true;
    console.warn('wikipedia:', error.message);
  }

  const rest = [];
  for (const p of places) {
    const picture = articles.get(p.wiki_title);
    if (picture) results.set(p.key, picture);
    else rest.push(p);
  }

  let next = 0;
  let failures = 0;
  const worker = async () => {
    while (next < rest.length && !signal.aborted && failures < PARALLEL) {
      const p = rest[next++];
      try {
        const picture = await fromCommons(p.image_query, p.city, signal);
        if (picture) results.set(p.key, picture);
        // "Nothing found" is remembered only when Wikipedia was really asked.
        else if (!wikipediaDown) results.set(p.key, fallback(p.type));
      } catch (error) {
        // "Too many requests" stops the search; the rest are looked for next time.
        failures += error.status === 429 ? PARALLEL : 1;
        console.warn('commons:', error.message);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return results;
}

// Gives another photo to every place whose photo already belongs to a place before it, or is in `used`.
// When no other photo is found, the place shows the default picture.
async function separate(places, pictures, used, signal) {
  const taken = new Set(used.map(fileOfUrl));
  const repeated = [];
  for (const p of places) {
    const picture = pictures.get(p.key);
    if (!picture || picture.source === 'default') continue;
    const file = fileOfUrl(picture.image_url);
    if (taken.has(file)) repeated.push(p);
    else taken.add(file);
  }
  const better = [];
  let stopped = false;
  for (const p of repeated) {
    let other = null;
    if (!stopped && !signal.aborted) {
      try {
        other = (await fromCommons(p.image_query, p.city, signal, taken))
          ?? (await fromCommons(`${p.name} ${p.city}`, p.city, signal, taken));
      } catch (error) {
        stopped = true;
        console.warn('commons:', error.message);
      }
    }
    if (other) {
      taken.add(fileOfUrl(other.image_url));
      better.push({ place_key: p.key, ...other });
    }
    pictures.set(p.key, other ?? fallback(p.type));
  }
  // Remembered, so next time this place has its own photo at once.
  await writeImages(better);
}

// Takes [{ activity, city, group? }] and returns a Map: activity -> { image, image_source, image_credit? }.
// `group` is the route: the search runs once for all of them, but photos are kept apart only within a group,
// because each route is shown on its own and may use the same photo of the same place as another route.
async function lookUp(items, used = []) {
  const wanted = new Map();
  const groups = new Map();
  for (const { activity, city, group = 0 } of items) {
    const key = keyOf(activity, city);
    if (!wanted.has(key)) {
      const { type = 'attraction', wiki_title, image_query } = activity;
      wanted.set(key, { key, city, name: activity.name, type, wiki_title, image_query: image_query || `${activity.name} ${city}` });
    }
    if (!groups.has(group)) groups.set(group, new Map());
    groups.get(group).set(key, wanted.get(key));
  }

  const pictures = await readImages([...wanted.keys()]);
  const missing = [...wanted.values()].filter((p) => !pictures.has(p.key));
  const signal = AbortSignal.timeout(TOTAL_MS);
  if (missing.length) {
    const found = await search(missing, signal);
    await writeImages([...found].map(([place_key, picture]) => ({ place_key, ...picture })));
    for (const [key, picture] of found) pictures.set(key, picture);
  }
  for (const places of groups.values()) await separate([...places.values()], pictures, used, signal);

  return new Map(
    items.map(({ activity, city }) => {
      const { image_url, source, credit } = pictures.get(keyOf(activity, city)) ?? fallback(activity.type || 'attraction');
      return [activity, { image: image_url, image_source: source, ...(credit ? { image_credit: credit } : {}) }];
    }),
  );
}

// Routes with a photo on every activity, and one for the route itself (the comparison screen).
export async function addRouteImages(routes) {
  const items = routes.flatMap((r, group) => r.days.flatMap((d) => d.activities.map((activity) => ({ activity, city: d.city, group }))));
  const pictures = await lookUp(items);
  const used = new Set();
  return routes.map((route) => {
    const days = route.days.map((d) => ({ ...d, activities: d.activities.map((a) => ({ ...a, ...pictures.get(a) })) }));
    const real = days.flatMap((d) => d.activities).filter((a) => a.image_source !== 'default');
    // The 3 routes are compared side by side, so each gets a different cover when it can.
    const cover = real.find((a) => !used.has(a.image)) ?? real[0] ?? days[0].activities[0];
    used.add(cover.image);
    return {
      ...route,
      days,
      image: cover.image,
      image_source: cover.image_source,
      ...(cover.image_credit ? { image_credit: cover.image_credit } : {}),
    };
  });
}

// `used`: the photos already in the trip, so a new activity does not repeat one of them.
export async function addActivityImages(activities, city, used = []) {
  const pictures = await lookUp(activities.map((activity) => ({ activity, city })), used);
  return activities.map((a) => ({ ...a, ...pictures.get(a) }));
}
