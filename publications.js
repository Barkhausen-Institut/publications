/**
 * Renders papers.json directly from gitlab
 */

const STRINGS = {
  en: {
    loading: 'Loading publications…',
    error: 'The publication list could not be loaded.',
    retrying: 'The publication list could not be loaded. Trying again…',
    empty: 'No publications match the current filter.',
    count: n => n + (n === 1 ? ' publication' : ' publications'),
    of: (n, total) => n + ' of ' + total + ' publications',
    all: 'all',
    search: 'Search',
    group: 'Group',
    year: 'Year',
    pdf: 'Link to PDF',
    doi: 'DOI',
    download: 'Download BibTex',
    copy: 'Show/copy BibTex'
  },
  de: {
    loading: 'Publikationen werden geladen…',
    error: 'Die Publikationsliste konnte nicht geladen werden.',
    retrying: 'Die Publikationsliste konnte nicht geladen werden. Neuer Versuch…',
    empty: 'Keine Publikationen entsprechen dem gewählten Filter.',
    count: n => n + (n === 1 ? ' Publikation' : ' Publikationen'),
    of: (n, total) => n + ' von ' + total + ' Publikationen',
    all: 'alle',
    search: 'Suche',
    group: 'Gruppe',
    year: 'Jahr',
    pdf: 'Link zum PDF',
    doi: 'DOI',
    download: 'BibTex herunterladen',
    copy: 'BibTex anzeigen/kopieren'
  }
}

// A missing code is shown as is
const GROUP_NAMES = {
  CoRoLa: 'Connected Robotics Lab',
  OS: 'Composable Operating Systems',
  RFDE: 'RF Design Enablement',
  SCoHa: 'Scalable Computing Hardware',
  SDS: 'Secure Digital Systems',
  TDP: 'Trustworthy Data Processing',
  VerSA: 'Verified System Design Automation',
  WiCon: 'Wireless Connectivity and Sensing'
}
function groupName (code) {
  return GROUP_NAMES[code] || String(code == null ? '' : code)
}

const SVG_NS = 'http://www.w3.org/2000/svg'

// Material Symbols outlines for the two icons
const ICONS = {
  download: 'M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z',
  copy: 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z'
}
/** One of ICONS as an inline svg, coloured by the button around it. */
function icon (name) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', ICONS[name])
  svg.appendChild(path)
  return svg
}

/**
 * Format a structured bib record as a BibTeX entry string.
 * Field order matches the JSON
 */
function formatBibtex (bib) {
  if (!bib) return ''
  const type = bib.type || 'misc'
  const key = bib.key || ''
  const skip = new Set(['type', 'key'])
  const fields = Object.keys(bib).filter(k => !skip.has(k))
  const lines = fields.map(f => '  ' + f + ' = {' + bib[f] + '}').join(',\n')
  return '@' + type + '{' + key + ',\n' + lines + '\n}'
}


// The stylesheet sits next to this script
const STYLESHEET = typeof document !== 'undefined'
  ? new URL('publications.css', import.meta.url).href : ''

function styles () {
  if (document.getElementById('publication-widget-css')) return
  const link = document.createElement('link')
  link.id = 'publication-widget-css'
  link.rel = 'stylesheet'
  link.href = STYLESHEET
  document.head.appendChild(link)
}

/** improve search matches */
function normalize (text) {
  return String(text == null ? '' : text).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
}

/** Create element; strings -> text nodes. */
function el (tag, attrs, children) {
  const node = document.createElement(tag)
  for (const name in attrs || {}) {
    if (attrs[name] !== undefined && attrs[name] !== null) node.setAttribute(name, attrs[name])
  }
  for (const child of (children || []).filter(Boolean)) {
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

/** The `.bib` file for the download link hands out. */
function bibFile (bibtex, key) {
  const blob = new Blob([bibtex + '\n'], { type: 'text/x-bibtex;charset=utf-8' })
  return { href: URL.createObjectURL(blob), name: (key || 'publication') + '.bib' }
}

/** Lowercase name particles that belong to the last name. */
const PARTICLES = new Set([
  'von', 'van', 'de', 'del', 'di', 'da', 'dos', 'den', 'der', 'el', 'al', 'le', 'la'
])

/**
 * Split a BibTeX-style name into its leading names and its family name.
 *
 * Comma format: "Last, First Middle" or "Last, Jr, First Middle".
 * Plain format: "First [Middle…] [particle…] Last".
 * Braces group tokens: "{f1 f2} l1" → first ["f1 f2"], last ["l1"].
 * Particles (von, de, …) attach to the family name.
 */
function nameParts (name) {
  const tokens = text => {
    const out = []
    const re = /\{([^}]*)\}|(\S+)/g
    let m
    while ((m = re.exec(text)) !== null) out.push(m[1] !== undefined ? m[1] : m[2])
    return out
  }
  const commas = String(name == null ? '' : name).trim().split(',').map(s => s.trim())
  if (commas.length >= 2) {
    return { first: tokens(commas[commas.length - 1]), last: tokens(commas[0]) }
  }
  const all = tokens(commas[0])
  let lastStart = Math.max(all.length - 1, 0)
  for (let i = 1; i < all.length - 1; i++) {
    if (PARTICLES.has(all[i].toLowerCase())) { lastStart = i; break }
  }
  return { first: all.slice(0, lastStart), last: all.slice(lastStart) }
}

/** A name as "First Last", for display: middle names and initials are dropped. */
function shortName (name) {
  const { first, last } = nameParts(name)
  return first.slice(0, 1).concat(last).join(' ')
}

/**
 * The spellings of one name that `data-author` is allowed to use: the full
 * name and the "First Last" short form, both accent- and case-insensitive and
 * with initials' dots ignored. So "Schmidt, Thomas C." in the export is found
 * by "Thomas C. Schmidt", "Schmidt, Thomas C" and plain "Thomas Schmidt"
 * alike, but not by a bare family name, which would be ambiguous.
 */
function nameKeys (name) {
  const { first, last } = nameParts(name)
  const key = parts => normalize(parts.join(' ')).replace(/\./g, ' ').replace(/\s+/g, ' ').trim()
  return [key(first.concat(last)), key(first.slice(0, 1).concat(last))].filter(Boolean)
}

/** Is `who` — a name in any of the forms `nameKeys` accepts — an author of `entry`? */
function byAuthor (entry, who) {
  const wanted = nameKeys(who)
  if (!wanted.length) return true
  return (entry.authors || []).some(author => nameKeys(author).some(k => wanted.includes(k)))
}

/**
 * render a single paper entry
 */
function renderEntry (entry, strings) {
  const bib = Object.assign({}, entry.bib)
  if (!bib.title && entry.title) bib.title = entry.title
  if (!bib.author && entry.authors && entry.authors.length) bib.author = entry.authors.join(' and ')
  const bibtex = formatBibtex(bib)
  const heading = el('h3')
  const parts = []
  const authorStr = bib.author
    ? bib.author.split(/\s+and\s+/).map(a => a === 'others' ? 'et al.' : shortName(a)).join(', ')
    : entry.authors ? entry.authors.map(shortName).join(', ') : null
  if (authorStr) parts.push(authorStr)
  parts.push(el('i', null, [entry.title]))
  if (entry.venue) parts.push(entry.venue)
  if (entry.year) parts.push(String(entry.year))
  parts.forEach((part, i) => {
    if (i) heading.appendChild(document.createTextNode(', '))
    heading.appendChild(typeof part === 'string' ? document.createTextNode(part) : part)
  })
  // An entry may carry a direct PDF link, a DOI, or both.
  const links = []
  if (entry.url) links.push([entry.url, strings.pdf])
  if (entry.doi) links.push(['https://doi.org/' + entry.doi, strings.doi])
  const linkPara = links.length
    ? el('p', null, links.flatMap(([href, label], i) => [
      i ? document.createTextNode(', ') : null,
      el('a', { href: href, target: '_blank', rel: 'noreferrer' }, [label])
    ]).filter(Boolean))
    : null

  const file = bibFile(bibtex, entry.bib && entry.bib.key)
  const toggle = el('button', { type: 'button', title: strings.copy, 'aria-expanded': 'false' },
    [icon('copy'), el('span', null, [strings.copy])])

  const groups = entry.groups || []
  const article = el('article', {
    class: 'publication',
    'data-group': groups.length ? groups.join(',') : undefined,
    'data-year': entry.year || undefined
  }, [
    heading,
    linkPara,
    el('pre', null, [bibtex]),
    el('div', { class: 'tools' }, [
      el('a', { href: file.href, download: file.name, title: strings.download },
        [icon('download'), el('span', null, [strings.download])]),
      toggle
    ])
  ])

  toggle.addEventListener('click', () => {
    const open = article.classList.toggle('open')
    toggle.setAttribute('aria-expanded', String(open))
  })

  article.searchText = normalize([entry.title, (entry.authors || []).join(' '),
    entry.venue, entry.year, ...groups, ...groups.map(groupName)].join(' '))
  return article
}

/** The distinct values of a filter field, for its dropdown. */
function facetValues (entries, field) {
  if (field === 'group') {
    const present = new Set(entries.flatMap(e => e.groups || []))
    return Object.keys(GROUP_NAMES).filter(code => present.has(code))
      .sort((a, b) => groupName(a).localeCompare(groupName(b)))
  }
  const values = [...new Set(entries.map(e => e[field]).filter(Boolean))]
  if (field === 'year') return values.sort((a, b) => b - a)
  return values.sort()
}

function renderFilters (facets, entries, strings, onChange) {
  const bar = el('div', { class: 'publication-filters' })
  const inputs = []

  if (facets.includes('search')) {
    const input = el('input', { type: 'search', name: 'search' })
    input.addEventListener('input', onChange)
    inputs.push(input)
    bar.appendChild(el('label', null, [strings.search, input]))
  }
  for (const field of ['group', 'year']) {
    if (!facets.includes(field)) continue
    const select = el('select', { name: field }, [el('option', { value: '' }, [strings.all])])
    for (const value of facetValues(entries, field)) {
      // The option keeps the code as its value — that is what data-group holds.
      select.appendChild(el('option', { value: String(value) },
        [field === 'group' ? groupName(value) : String(value)]))
    }
    select.addEventListener('change', onChange)
    inputs.push(select)
    bar.appendChild(el('label', null, [strings[field], select]))
  }

  const count = el('p', { class: 'publication-count' })
  bar.appendChild(count)
  return { bar, inputs, count }
}

/** Move the articles into `ordered` */
function reorder (container, ordered) {
  const current = [...container.children].filter(node => node.classList.contains('publication'))
  if (current.length === ordered.length && current.every((node, i) => node === ordered[i])) return
  ordered.forEach(article => container.appendChild(article))
}

/**
 * Hide filtered entries the filter bar excludes.
 */
function applyFilters (container, articles, inputs, count, strings) {
  const criteria = inputs.map(input => [input.name, normalize(input.value.trim())])
    .filter(([, value]) => value !== '')
  const search = criteria.find(([name]) => name === 'search')
  const words = search ? search[1].split(/\s+/).filter(Boolean) : []

  let shown = 0
  const hits = articles.map(article => {
    const matched = words.filter(word => article.searchText.includes(word)).length
    const visible = (!words.length || matched > 0) && criteria.every(([name, value]) =>
      name === 'search' || (name === 'group'
        ? (article.dataset[name] || '').split(',').some(g => normalize(g) === value)
        : normalize(article.dataset[name] || '') === value))
    article.classList.toggle('publication-hidden', !visible)
    if (visible) shown++
    return visible ? matched : -1
  })

  reorder(container, words.length > 1
    ? articles.map((article, i) => i).sort((a, b) => hits[b] - hits[a] || a - b).map(i => articles[i])
    : articles)

  count.textContent = shown === articles.length
    ? strings.count(shown)
    : strings.of(shown, articles.length)
  return shown
}

function render (container, entries) {
  const strings = STRINGS[container.dataset.lang || document.documentElement.lang] || STRINGS.en
  const facets = (container.dataset.filters || '').split(',').map(f => f.trim()).filter(Boolean)

  // A group page can embed its own publications, named by the group's code.
  // Several codes, separated by spaces, show what belongs to any of them.
  const only = (container.dataset.group || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (only.length) entries = entries.filter(e =>
    (e.groups || []).some(g => only.includes(g.toLowerCase())))
  // Likewise a person's page, named as the export spells the author.
  const who = (container.dataset.author || '').trim()
  if (who) entries = entries.filter(e => byAuthor(e, who))

  container.textContent = ''
  if (!entries.length) {
    container.appendChild(el('p', { class: 'publication-status' }, [strings.empty]))
    return
  }

  const articles = entries.map(entry => renderEntry(entry, strings))
  if (facets.length) {
    const { bar, inputs, count } = renderFilters(facets, entries, strings,
      () => applyFilters(container, articles, inputs, count, strings))
    container.appendChild(bar)
    articles.forEach(article => container.appendChild(article))
    applyFilters(container, articles, inputs, count, strings)
  } else {
    articles.forEach(article => container.appendChild(article))
  }
}

/** Wait before the nth retry: 3s, 6s, 12s, 24s */
const RETRIES = 8
function backoff (attempt) {
  return 3000 * Math.pow(2, attempt)
}

/**
 * Fetch the export and render it; a failed attempt is retried a few times
 * with a growing delay before the error is left standing.
 */
function load (container, attempt) {
  attempt = attempt || 0
  const strings = STRINGS[container.dataset.lang || document.documentElement.lang] || STRINGS.en
  const status = el('p', { class: 'publication-status' }, [strings.loading])
  container.textContent = ''
  container.appendChild(status)
  // A retry bypasses the cache, s.t. a second attempt does not receive a cached failure
  fetch(container.dataset.publications,
    attempt ? { credentials: 'omit', cache: 'reload' } : { credentials: 'omit' })
    .then(response => {
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return response.json()
    })
    .then(data => render(container, data.publications || []))
    .catch(error => {
      const again = attempt < RETRIES
      status.textContent = again ? strings.retrying : strings.error
      console.error('publications: ' + error.message, container.dataset.publications)
      if (again) setTimeout(() => load(container, attempt + 1), backoff(attempt))
    })
}

function init () {
  const containers = document.querySelectorAll('[data-publications]:not([data-loaded])')
  if (!containers.length) return
  styles()
  containers.forEach(container => {
    container.dataset.loaded = 'true'
    load(container)
  })
}

// Auto-init for standalone use on the website. When bundled into the
// publication-database preview the querySelector finds no containers and
// init() returns immediately; during SSR `document` does not exist.
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
}

export { renderEntry, formatBibtex, STRINGS }
