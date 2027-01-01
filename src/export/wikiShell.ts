import looksCss from '../looks.css?raw'
import { LOOKS, type Look } from '../looks'

/**
 * The look and the few moving parts of a world saved as one web page (src/export/oneFile.ts): its
 * stylesheet and its script, both written into the file itself, so it needs nothing else. The
 * script only shows the part the address names ("#p-cinderford"), searches, opens the menu on a
 * phone, switches light and dark, zooms a map or the timeline's line, and shows a map's pins for
 * the date and the layers picked. With scripts off, the file is one long page.
 *
 * Neither may hold "</style" or "</script" (they'd end the tag they sit in), and the script is
 * plain old JavaScript in ASCII, because the file's own security policy names it by its exact
 * bytes (a hash): change a character and the hash follows, since it is worked out when a file is made.
 */

/*
 * The looks the file can wear are the app's own, taken from the one place they are written
 * (src/looks.css) when a file is made: each block's variables, without its comments, and only those this
 * stylesheet uses. Which ones a file holds is worked out in wikiLooks.
 */
const STYLES = `
*{box-sizing:border-box}
html{scroll-padding-top:4.5rem}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 var(--ui)}
a{color:var(--link);text-decoration:underline;text-decoration-color:var(--link-line);text-underline-offset:.15em}
a:hover{text-decoration-color:currentColor}
h1,h2,h3{font-family:var(--display);color:var(--heading);font-weight:600;line-height:1.2;margin:1.4em 0 .5em}
h1{font-size:1.9rem;margin-top:.2em}h2{font-size:1.15rem;letter-spacing:.03em}h3{font-size:1.05rem}
small{color:var(--muted)}
.icon,.emoji-icon{vertical-align:-.18em;flex:none}
.bar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:.6rem;height:3.5rem;padding:0 .8rem;background:var(--panel);border-bottom:1px solid var(--border)}
.brand{font:600 1.1rem var(--display);color:var(--heading);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:0 1 auto;min-width:0}
.bar input{flex:1 1 8rem;min-width:0;max-width:26rem;margin-left:auto;height:2.5rem;padding:0 .8rem;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);font:inherit}
.bar button,.map-tools button{flex:none;min-width:2.75rem;height:2.75rem;border-radius:8px;border:1px solid var(--border);background:var(--panel-2);color:var(--text);font:inherit;cursor:pointer}
#menu{display:none}
#nav{position:fixed;top:3.5rem;bottom:0;left:0;width:15rem;overflow:auto;padding:.8rem .6rem 2rem;background:var(--panel);border-right:1px solid var(--border)}
#nav a{display:flex;align-items:center;gap:.5em;min-height:2.75rem;padding:.3em .7em;border-radius:8px;color:var(--text);text-decoration:none}
#nav a small{margin-left:auto}
#nav a:hover{background:var(--panel-2)}
#nav a.on{background:var(--panel-2);color:var(--heading);box-shadow:inset 3px 0 0 var(--accent)}
main{margin-left:15rem;padding:1.6rem 1.4rem 3rem}
.view{max-width:46rem;margin:0 auto 4rem}
.view.map-view,#maps{max-width:70rem}
.js .view{display:none}.js .view.on{display:block}
footer{margin-left:15rem;padding:1.2rem 1.4rem 2rem;border-top:1px solid var(--border);color:var(--muted);font-size:.85rem;text-align:center}
.crumbs,.sum,.facts{color:var(--muted);font-size:.92rem}
.crumbs{margin:0 0 .3rem}
.lead{font:italic 1.25rem/1.45 var(--book);color:var(--heading);margin:.3em 0 1em}
.prose{font:1.16rem/1.6 var(--book)}
.prose img{max-width:100%;height:auto;border-radius:8px}
.prose table{border-collapse:collapse;font-size:1rem}.prose td,.prose th{border:1px solid var(--border);padding:.3em .6em}
.prose blockquote{margin:1em 0;padding:.1em 1em;border-left:3px solid var(--accent);color:var(--heading);font-style:italic}
.prose code,.roll{font:.9em var(--mono);background:var(--panel-2);padding:.05em .35em;border-radius:4px}
.wikilink.missing{color:inherit}
.arms-badge{display:inline-block;vertical-align:middle;margin-right:.3rem}
.arms-lent{margin:-.3rem 0 .6rem;font-size:.85rem;color:var(--muted)}
.portrait{float:right;width:min(42%,17rem);height:auto;margin:.2rem 0 1rem 1.2rem;border-radius:10px;border:1px solid var(--border)}
.cover{display:block;width:100%;max-height:22rem;object-fit:cover;border-radius:12px;margin-bottom:1.2rem}
.world-name{font-size:2.4rem;text-align:center}
section{clear:both}
.chip{display:inline-block;padding:.1em .7em;margin:0 .35em .35em 0;border:1px solid var(--border);border-radius:999px;background:var(--panel);font-size:.85rem;color:var(--text)}
.chip.small{font-size:.75rem;margin-left:.5em;color:var(--muted)}
.private-mark,.chip.private{display:inline-block;padding:0 .6em;border:1px solid var(--secret-border);border-radius:999px;background:var(--secret-bg);color:var(--secret-ink);font:600 .75rem/1.7 var(--ui);letter-spacing:.08em;text-transform:uppercase;vertical-align:middle}
.secret{background:var(--secret-bg);border:1px solid var(--secret-border);border-left:3px solid var(--ward);border-radius:10px;padding:.7em 1em;margin:1em 0}
.secret-label{display:block;font:600 .75rem/1.4 var(--ui);letter-spacing:.12em;text-transform:uppercase;color:var(--secret-ink);margin-bottom:.35em}
.whole-note{max-width:46rem;margin:0 auto 1.4rem;padding:.7em 1em;border:1px solid var(--secret-border);border-left:3px solid var(--ward);border-radius:10px;background:var(--secret-bg);color:var(--secret-ink)}
.details{margin:0;display:grid;grid-template-columns:minmax(7rem,max-content) 1fr;gap:.25rem 1.2rem}
.details>div{display:contents}.details dt{color:var(--muted)}.details>.detail-heading dt{grid-column:1/-1;margin-top:.5rem;font:600 .78rem/1.4 var(--ui);letter-spacing:.08em;text-transform:uppercase;color:var(--text)}.details>.detail-heading dd{display:none}.details dd{margin:0;overflow-wrap:anywhere}
ul.rows{list-style:none;margin:0;padding:0}
ul.rows ul.rows{margin:.1rem 0 .1rem 1.1rem;padding-left:.8rem;border-left:1px solid var(--border)}
ul.rows li{padding:.28rem 0}
ul.rows.top>li{border-bottom:1px solid var(--border);padding:.5rem 0}
.sum{font-size:.92rem}
.cover-link{display:block}
.lede{font-size:1.1rem}
.start-here{display:flex;flex-direction:column;gap:.2rem;margin:1.4rem 0;padding:1rem 1.2rem;border:1px solid var(--accent);border-radius:12px;background:var(--panel);text-decoration:none;color:var(--text)}
.start-here b{font-size:1.2rem;overflow-wrap:anywhere}
ul.rows.top>li.with-cover{overflow:hidden}
.book-cover{float:left;width:4.5rem;aspect-ratio:2/3;object-fit:cover;margin:0 .9rem .3rem 0;border-radius:6px;border:1px solid var(--border)}
.tiles{list-style:none;margin:1.4rem 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(11rem,1fr));gap:.8rem}
.tiles a{display:flex;flex-direction:column;gap:.3rem;height:100%;padding:.9rem 1rem;border:1px solid var(--border);border-radius:12px;background:var(--panel);text-decoration:none;color:var(--text)}
.tiles a:hover{border-color:var(--accent)}
.tiles.kinds a{flex-direction:row;align-items:center;gap:.6rem}.tiles.kinds small{margin-left:auto}
.tiles img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px}
.events{list-style:none;margin:0;padding:0 0 0 1rem;border-left:2px solid var(--border)}
.events li{display:grid;grid-template-columns:11rem 1fr;gap:.2rem 1rem;padding:.45rem 0}
.events .when{color:var(--accent-text);font-size:.9rem}
h1 .sum,h2 .sum,h3 .sum{font:400 .9rem var(--ui);letter-spacing:0}
.bar button .icon{vertical-align:-.2em}
.ticks,.clocks,.highlights{list-style:none;padding:0}
.ticks li.done{color:var(--muted)}
.pips{color:var(--accent-text);letter-spacing:.1em}
.table-lines li{padding:.15rem 0}
.session{border-top:1px solid var(--border);padding-top:.4rem;margin-top:1.4rem}
.player-written{border-left:3px solid var(--accent);padding-left:1rem}
.map-tools{display:flex;gap:.4rem;margin:.6rem 0}
.map-tools button{padding:0 .9rem}.map-tools button[aria-pressed=false]{opacity:.6}
.map-frame{overflow:auto;max-height:82vh;border:1px solid var(--border);border-radius:10px;background:var(--map-bg)}
.map-canvas{position:relative;width:100%}
.map-canvas img{display:block;width:100%;height:auto}
.map-canvas .map-then{position:absolute;inset:0;height:100%}
.map-blank{display:grid;place-items:start center;width:100%;color:var(--muted);padding:.6rem;text-align:center;font-size:.85rem}
.map-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.pin{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;text-decoration:none;line-height:1.1}
.pin .dot{display:grid;place-items:center;min-width:1rem;height:1rem;padding:0 .2em;border-radius:999px;background:var(--c);border:2px solid #fff;box-shadow:0 1px 4px rgb(0 0 0/.6);color:#16141a;font:700 .75rem var(--ui)}
.pin .pin-name{position:absolute;top:100%;margin-top:2px;white-space:nowrap;padding:.05em .4em;border-radius:4px;background:rgb(22 20 26/.78);color:#f4eee2;font:500 .75rem var(--ui)}
.pin.crowded .pin-name{visibility:hidden}.pin.crowded:is(:hover,:focus-visible) .pin-name{visibility:visible}.pin:is(:hover,:focus-visible){z-index:2}
.pin.area .pin-name,.pin.realm .pin-name{position:static;margin:0}
.pin.realm .pin-name{background:none;color:var(--c);font:italic 600 1.05rem var(--book);letter-spacing:.08em;text-shadow:0 0 3px #000,0 0 6px #000}
.pin.hidden-pin .dot{border-style:dashed}.pin.hidden-pin{opacity:.8}
.no-names .pin-name{display:none}
.map-tools{flex-wrap:wrap}
.map-tools select{flex:0 1 30rem;min-width:0;max-width:100%;height:2.75rem;padding:0 .6rem;border-radius:8px;border:1px solid var(--border);background:var(--panel-2);color:var(--text);font:inherit}
.map-layers .private-mark{margin-left:.5em}
[hidden]{display:none!important}
#timeline{max-width:70rem}
.tl-frame{overflow:auto;margin:.6rem 0 1.6rem;border:1px solid var(--border);border-radius:10px;background:var(--panel)}
.tl-canvas{position:relative;width:100%;min-width:60rem}
.tl-band{position:absolute;top:0;bottom:0;padding:.5rem .7rem;border-left:1px solid var(--border);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.85rem}
.tl-band:first-child{border-left:0}
.tl-band.odd{background:var(--panel-2)}
.tl-band b{font:600 .95rem var(--display);color:var(--heading)}
.tl-tick{position:absolute;bottom:.3rem;height:1.4rem;padding-left:.3rem;border-left:1px solid var(--border);color:var(--muted);font-size:.75rem;line-height:1.4rem;white-space:nowrap}
.tl-today{position:absolute;top:2.3rem;bottom:1.9rem;padding-left:.25rem;border-left:2px solid var(--accent);color:var(--accent-text);font-size:.75rem;white-space:nowrap}
.tl-today{z-index:0;font-size:.75rem}
.tl-ev{z-index:1}
:is(.tl-ev:not(.bar),.tl-ev.name-after) span{padding:0 .25rem;border-radius:4px;background:var(--panel)}
.tl-tools button[aria-pressed=false]{opacity:1}
.tl-tools button[aria-pressed=true]{border-color:var(--accent);color:var(--accent-text)}
.tl-ev{position:absolute;display:flex;align-items:center;gap:.35rem;height:1.6rem;margin-left:-.45rem;white-space:nowrap;text-decoration:none;color:var(--text);font-size:.85rem}
.tl-ev i{flex:none;width:.9rem;height:.9rem;border-radius:999px;background:var(--accent);border:2px solid var(--panel)}
.tl-ev.guess i{background:var(--panel);border-color:var(--accent)}
.tl-ev.bar{margin-left:0;min-width:.9rem;padding:0 .5rem;border:1px solid var(--accent);border-radius:999px;background:color-mix(in srgb,var(--accent) 25%,transparent)}
.tl-ev.bar i{display:none}
.tl-ev.private i{background:var(--ward)}.tl-ev.private.bar{border-color:var(--ward);background:var(--secret-bg)}
.tl-ev span{max-width:14rem;overflow:hidden;text-overflow:ellipsis}
.tl-ev.bar:not(.name-after) span{overflow:visible}
.tl-ev.bar.name-after{padding:0;border:0;background:none}
.tl-ev.bar.name-after i{display:block;width:100%;height:100%;border:1px solid var(--accent);background:color-mix(in srgb,var(--accent) 25%,transparent)}
.tl-ev.bar.name-after.private i{border-color:var(--ward);background:var(--secret-bg)}
.tl-ev.bar.name-after span{flex:none}
.tl-ev:hover span{text-decoration:underline}
.js #timeline.show-list .tl-frame,.js #timeline.show-list [data-zoom],.js #timeline.show-line .tl-list{display:none}
.contents{font:1.1rem/1.5 var(--book);padding-left:1.6rem}.contents li{padding:.15rem 0}
.contents li.part{list-style:none;margin:.6em 0 .1em -1.6rem;font-weight:600}
.chapter.part h2{text-align:center;font-size:1.7rem}
.chapter h2{font-size:1.45rem;margin-top:2.4em}
.chapter-n{display:block;margin-bottom:.35em;font:600 .75rem var(--ui);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.story-view .prose{font-size:1.22rem}
.beside{margin-top:3rem;border-top:1px solid var(--border)}
.pin-list li{padding:.35rem 0}.pin-list .prose{font-size:1rem}
.pin-list li:target{background:var(--panel-2);border-radius:8px}
@media (max-width:800px){
#menu{display:block}
#nav{transform:translateX(-100%);transition:transform .15s;z-index:25;width:min(18rem,86vw)}
.menu-open #nav{transform:none;box-shadow:0 8px 24px rgb(0 0 0/.35)}
main,footer{margin-left:0}
main{padding:1.1rem .9rem 2.5rem}
h1{font-size:1.55rem}.world-name{font-size:1.9rem}
.portrait{float:none;display:block;width:min(100%,20rem);margin:0 auto 1rem}
.events li{grid-template-columns:1fr}
.details{grid-template-columns:1fr}.details dd{margin-bottom:.5rem}
.map-time{flex-wrap:nowrap}.map-time select{flex:1 1 0}
}
@media print{:root:root{color-scheme:light;--bg:#fff;--panel:#fff;--panel-2:#f3f3f3;--border:#bbb;--text:#000;--muted:#555;--heading:#000;--link:#000;--link-line:transparent;--accent:#7a5712;--accent-text:#5f430d;--secret-bg:#f4f4f4;--secret-border:#888;--secret-ink:#2d5a50;--ward:#2d5a50;--map-bg:#fff}.bar,#nav,footer,.map-tools,.tl-frame{display:none}.js #timeline .tl-list{display:block!important}main{margin:0}.js .view{display:block}.view{break-after:page}body{background:#fff;color:#000}}
`

/** One look's variables, as text to stand between { and }. */
function look(id: Look) {
  const block = new RegExp(`\\[data-theme='${id}'\\][^{]*\\{([^}]*)\\}`).exec(looksCss.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1]
  if (!block) throw new Error(`No look called ${id} in src/looks.css`)
  return block
    .split(';')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('color-scheme') || STYLES.includes(`var(${line.split(':')[0]})`))
    .join(';')
}

/**
 * A file's looks. One made from a world with a look of its own (World.look) opens in it, and its button
 * goes between that and the usual look on the other side of light and dark; any other is Candlelit or
 * Parchment, as the reader's device is. A device that asks for more contrast gets High contrast whatever the
 * world's look, as in the app (docs/notes/looks.md). `page` is what <html> carries for the script; the
 * script always writes the look's name there, so the media queries are only for a browser with scripts off.
 */
export function wikiLooks(world: Look | undefined) {
  const light = !!world && !!LOOKS.find((l) => l.id === world)?.light
  const dark: Look = world && !light ? world : 'candlelit'
  const pale: Look = world && light ? world : 'parchment'
  const more = '(prefers-contrast:more)'
  const css = `
:root{--display:'Cinzel',Georgia,'Times New Roman',serif;--book:'EB Garamond','Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif;--ui:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;--mono:ui-monospace,Menlo,Consolas,monospace;${look(light ? pale : dark)}}
${world ? '' : `@media (prefers-color-scheme:light){:root:not([data-theme]){${look(pale)}}}\n`}@media ${more}{:root:not([data-theme]){${look('contrast')}}}
@media ${more} and (prefers-color-scheme:light){:root:not([data-theme]){${look('contrast-light')}}}
${[...new Set<Look>([dark, pale, 'contrast', 'contrast-light'])].map((id) => `:root[data-theme=${id}]{${look(id)}}`).join('\n')}
${STYLES}`
  return { css, page: `data-dark="${dark}" data-light="${pale}"${world ? ` data-opens="${light ? 'light' : 'dark'}"` : ''}` }
}

export const WIKI_SCRIPT = `
(function () {
  var doc = document, root = doc.documentElement;
  root.classList.add('js');
  var views = [].slice.call(doc.querySelectorAll('.view'));
  var links = [].slice.call(doc.querySelectorAll('#nav a'));
  var base = doc.title;
  var q = doc.getElementById('q'), results = doc.getElementById('results'), note = doc.getElementById('search-note');
  var menu = doc.getElementById('menu'), theme = doc.getElementById('theme');
  var home = doc.getElementById('home');
  function closeMenu() { root.classList.remove('menu-open'); menu.setAttribute('aria-expanded', 'false'); }
  function target() {
    var id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    var el = id ? doc.getElementById(id) : null;
    var view = el && el.closest ? el.closest('.view') : null;
    return { el: view ? el : null, view: view || home };
  }
  function show(first) {
    var t = target();
    views.forEach(function (v) { v.classList.toggle('on', v === t.view); });
    var nav = t.view.getAttribute('data-nav');
    links.forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === nav); });
    var title = t.view.getAttribute('data-title');
    doc.title = title ? title + ' \\u00b7 ' + base : base;
    closeMenu();
    if (t.view.id !== 'search' && doc.activeElement !== q) q.value = '';
    thin(t.view);
    if (t.el && t.el !== t.view) t.el.scrollIntoView();
    else if (!first) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', function () { show(false); });
  show(true);
  menu.addEventListener('click', function () {
    var open = root.classList.toggle('menu-open');
    menu.setAttribute('aria-expanded', String(open));
  });
  doc.getElementById('nav').addEventListener('click', closeMenu);
  doc.getElementById('main').addEventListener('click', closeMenu);

  // The look: the side of light and dark the button was last left on, else the world's own (data-opens), else the device's.
  // (Kept as 'light' or 'dark', and older files' names for the two are read: the files of a folder can share this.)
  function asks(what) { return !!window.matchMedia && matchMedia(what).matches; }
  var side = '';
  try { side = localStorage.getItem('warded-wiki-theme') || ''; } catch (e) {}
  if (side === 'parchment') side = 'light';
  if (side === 'candlelit') side = 'dark';
  var clear = asks('(prefers-contrast: more)') || asks('(forced-colors: active)');
  if (side !== 'light' && side !== 'dark') side = (!clear && root.getAttribute('data-opens')) || (asks('(prefers-color-scheme: light)') ? 'light' : 'dark');
  function wear() { root.setAttribute('data-theme', clear ? (side === 'light' ? 'contrast-light' : 'contrast') : root.getAttribute('data-' + side)); }
  wear();
  theme.addEventListener('click', function () {
    side = side === 'light' ? 'dark' : 'light';
    wear();
    try { localStorage.setItem('warded-wiki-theme', side); } catch (e) {}
  });

  function fold(s) {
    s = String(s || '').toLowerCase();
    return s.normalize ? s.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '') : s;
  }
  var index = null;
  function build() {
    index = [].slice.call(doc.querySelectorAll('article.page, section.map-view, section.story-view')).map(function (a) {
      var lead = a.querySelector('.lead');
      var name = a.getAttribute('data-title') || '';
      return { id: a.id, name: name, key: fold(name), kind: a.getAttribute('data-kind') || 'Map', lead: lead ? lead.textContent : '', text: fold(a.textContent) };
    });
  }
  var hits = [];
  function search() {
    var asked = q.value.trim();
    var words = fold(asked).split(/\\s+/).filter(Boolean);
    while (results.firstChild) results.removeChild(results.firstChild);
    if (!words.length) { note.textContent = 'Type a name or a few words.'; hits = []; return; }
    if (!index) build();
    var all = words.join(' ');
    hits = index.filter(function (x) { return words.every(function (w) { return x.text.indexOf(w) >= 0; }); });
    function rank(x) { return x.key === all ? 0 : x.key.indexOf(all) === 0 ? 1 : x.key.indexOf(all) > 0 ? 2 : 3; }
    hits.sort(function (a, b) { return rank(a) - rank(b) || a.name.localeCompare(b.name); });
    note.textContent = hits.length ? (hits.length === 1 ? '1 result' : hits.length + ' results') + ' for \\u201c' + asked + '\\u201d' : 'Nothing found for \\u201c' + asked + '\\u201d.';
    hits.slice(0, 200).forEach(function (x) {
      var li = doc.createElement('li'), a = doc.createElement('a'), s = doc.createElement('span');
      a.href = '#' + x.id;
      a.textContent = x.name;
      s.className = 'sum';
      s.textContent = ' ' + x.kind + (x.lead ? ' \\u00b7 ' + x.lead : '');
      li.appendChild(a);
      li.appendChild(s);
      results.appendChild(li);
    });
  }
  q.addEventListener('input', function () {
    search();
    if (location.hash !== '#search') location.hash = 'search';
  });
  q.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && hits.length) location.hash = hits[0].id;
  });

  function each(list, fn) { [].forEach.call(list, fn); }
  function apply(view) {
    var sel = view.querySelector('select[data-when]');
    var t = sel ? parseFloat(sel.value) : null;
    var off = Object.create(null);
    each(view.querySelectorAll('.map-layers button'), function (b) {
      if (b.getAttribute('aria-pressed') === 'false') off[b.getAttribute('data-layer')] = 1;
    });
    each(view.querySelectorAll('[data-pin]'), function (el) {
      var a = el.getAttribute('data-a'), b = el.getAttribute('data-b');
      var on = !off[el.getAttribute('data-layer')];
      if (on && t !== null) on = (a === null || t >= parseFloat(a)) && (b === null || t < parseFloat(b));
      if (on) el.removeAttribute('hidden');
      else el.setAttribute('hidden', '');
    });
    thin(view);
  }
  // A name that would lie on one already written is left out until there is room (zoom in, or point at its pin). Areas' names go first.
  function thin(view) {
    var kept = [];
    var pins = [].slice.call(view.querySelectorAll('.map-canvas .pin:not([hidden])'));
    pins.sort(function (a, b) { return a.classList.contains('spot') - b.classList.contains('spot'); });
    pins.forEach(function (p) { p.classList.remove('crowded'); });
    var dots = pins.map(function (p) {
      var d = p.querySelector('.dot');
      return d && d.getBoundingClientRect();
    });
    pins.map(function (p) {
      var n = p.querySelector('.pin-name');
      return { p: p, r: n && n.getBoundingClientRect() };
    }).forEach(function (x) {
      var r = x.r;
      if (!r || !r.width) return;
      var own = dots[pins.indexOf(x.p)];
      if (kept.concat(dots).some(function (k) { return k && k !== own && r.left < k.right + 2 && r.right > k.left - 2 && r.top < k.bottom + 1 && r.bottom > k.top - 1; })) x.p.classList.add('crowded');
      else kept.push(r);
    });
  }
  each(doc.querySelectorAll('.map-view'), function (v) {
    if (v.querySelector('select[data-when]')) apply(v);
    var img = v.querySelector('.map-canvas img');
    if (img) img.addEventListener('load', function () { thin(v); });
  });
  thin(target().view);
  window.addEventListener('resize', function () { thin(target().view); });
  var tl = doc.getElementById('timeline');
  function mode(m) {
    tl.classList.toggle('show-line', m === 'line');
    tl.classList.toggle('show-list', m === 'list');
    each(tl.querySelectorAll('[data-show]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-show') === m)); });
  }
  if (tl && tl.querySelector('.tl-frame')) mode(window.matchMedia && matchMedia('(max-width: 800px)').matches ? 'list' : 'line');
  doc.addEventListener('change', function (ev) {
    var s = ev.target;
    if (s && s.hasAttribute && s.hasAttribute('data-when')) apply(s.closest('.view'));
  });
  doc.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest('.map-tools button') : null;
    if (!b) return;
    var view = b.closest('.view');
    if (b.hasAttribute('data-zoom')) {
      var canvas = view.querySelector('.zoomable');
      var min = parseFloat(canvas.getAttribute('data-min') || '0');
      var z = parseFloat(canvas.getAttribute('data-z') || '1');
      z = b.getAttribute('data-zoom') === 'in' ? Math.min(min ? 16 : 6, z * 1.5) : Math.max(1, z / 1.5);
      canvas.setAttribute('data-z', String(z));
      canvas.style.width = z * 100 + '%';
      if (min) canvas.style.minWidth = z * min + 'rem';
      thin(view);
    } else if (b.hasAttribute('data-names')) {
      var off = view.classList.toggle('no-names');
      b.setAttribute('aria-pressed', String(!off));
      thin(view);
    } else if (b.hasAttribute('data-step')) {
      var sel = view.querySelector('select[data-when]');
      var i = sel.selectedIndex + parseInt(b.getAttribute('data-step'), 10);
      if (i >= 0 && i < sel.options.length) { sel.selectedIndex = i; apply(view); }
    } else if (b.hasAttribute('data-layer')) {
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') === 'false'));
      apply(view);
    } else if (b.hasAttribute('data-show')) {
      mode(b.getAttribute('data-show'));
    }
  });
})();
`

/** The three fonts the file carries (the app's own, under the SIL Open Font License), as @font-face rules. */
export const fontFaces = (fonts: { cinzel?: string; garamond?: string; italic?: string }) =>
  [
    fonts.cinzel && `@font-face{font-family:'Cinzel';font-style:normal;font-weight:500 600;font-display:swap;src:url(${fonts.cinzel}) format('woff2')}`,
    fonts.garamond && `@font-face{font-family:'EB Garamond';font-style:normal;font-weight:400 700;font-display:swap;src:url(${fonts.garamond}) format('woff2')}`,
    fonts.italic && `@font-face{font-family:'EB Garamond';font-style:italic;font-weight:400 700;font-display:swap;src:url(${fonts.italic}) format('woff2')}`,
  ]
    .filter(Boolean)
    .join('\n')
