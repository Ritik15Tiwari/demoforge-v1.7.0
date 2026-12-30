// Runs INSIDE the publisher page (via page.evaluate on a source string).
// It must stay fully self-contained: no references to anything outside this function.
export function processPage(args) {
  const { segments, alternatives, fallbacks, position, keepScripts, adHosts, cssMap, noindex, pick, noSizeCheck, removals } = args;
  const warnings = [];
  const doc = document;
  const BASE = doc.baseURI;   // read before any <base> is removed: relative links are resolved against this
  const textLen = (el) => ((el.innerText || el.textContent || '') + '').length;
  const h0 = doc.documentElement.scrollHeight;

  /* 0. Consent tools often draw themselves inside a shadow root, which the html serializer drops and the picker cannot reach.
        Copy those (and only those) into the normal page, so they can be seen, picked and removed. */
  (function flattenConsentShadows() {
    const CMP = /(consent|cookie|privacy|gdpr|cmp|onetrust|didomi|usercentrics|sp[_-]?message|osano|trustarc|cybot|quantcast|truste)/i;
    const hosts = [];
    const collect = (root) => root.querySelectorAll('*').forEach((el) => { if (el.shadowRoot) { hosts.push(el); collect(el.shadowRoot); } });
    try { collect(doc); } catch (e) { return; }
    hosts.reverse().forEach((h) => {
      const t = h.tagName + ' ' + (h.id || '') + ' ' + (typeof h.className === 'string' ? h.className : '');
      if (!CMP.test(t)) return;
      try { [...h.shadowRoot.childNodes].forEach((n) => h.appendChild(n.cloneNode(true))); h.setAttribute('data-pd-flat', ''); } catch (e) {}
    });
  })();


  /* 0a. PICK MODE: give every visible element a selector, computed on the ORIGINAL page (before cleaning),
         written in exactly the syntax the generator understands:  #id | tag.class | anchor tag.class[n] | tag.class[n] */
  function assignSelectors() {
    const okId = (v) => /^[A-Za-z][\w-]{0,40}$/.test(v) && !/\d{4,}/.test(v);
    const BAD = /^(active|hover|focus|open|opened|show|shown|visible|hidden|loaded|loading|lazy|lazyload|lazyloaded|sticky|selected|current|is-.+|has-.+)$/i;
    const okClass = (c) => /^[A-Za-z_-][\w-]{0,40}$/.test(c) && !/\d{3,}/.test(c) && !BAD.test(c);
    const SEMANTIC = /^(article|main|aside|header|footer|nav|section)$/;
    const simple = (el) => el.tagName.toLowerCase() + [...el.classList].filter(okClass).slice(0, 2).map((c) => '.' + c).join('');
    const cache = new Map();
    const rootIds = new WeakMap();
    let rootN = 0;
    const list = (root, css) => {
      let rid = 'd';
      if (root !== doc) { if (!rootIds.has(root)) rootIds.set(root, ++rootN); rid = rootIds.get(root); }
      const key = rid + '|' + css;
      let v = cache.get(key);
      if (!v) {
        let arr = [];
        try { arr = [...root.querySelectorAll(css)]; } catch (e) {}
        const map = new Map(); arr.forEach((e, i) => map.set(e, i));
        v = { arr, map }; cache.set(key, v);
      }
      return v;
    };
    const compute = (el) => {
      if (el.id && okId(el.id)) { const l = list(doc, '#' + el.id); if (l.arr.length === 1) return [['#' + el.id, 0, 1]]; }
      const own = simple(el);
      const L = list(doc, own);
      if (L.arr.length === 1) return [[own, 0, 1]];
      for (let a = el.parentElement; a && a !== doc.body && a !== doc.documentElement; a = a.parentElement) {
        let anchor = null;
        if (a.id && okId(a.id) && list(doc, '#' + a.id).arr.length === 1) anchor = '#' + a.id;
        else {
          const sa = simple(a);
          if ((sa !== a.tagName.toLowerCase() || SEMANTIC.test(sa)) && list(doc, sa).arr.length === 1) anchor = sa;
        }
        if (!anchor) continue;
        const Lr = list(a, own);
        const i = Lr.map.get(el);
        if (i !== undefined) return [[anchor, 0, 1], [own, Lr.arr.length === 1 ? 0 : i + 1, Lr.arr.length]];
      }
      const i = L.map.get(el);
      return [[own, i === undefined ? 0 : i + 1, L.arr.length]];
    };
    let n = 0;
    const SKIP = /^(script|style|link|meta|noscript|template|head|title|base|br|wbr)$/i;
    const all = doc.body ? doc.body.querySelectorAll('*') : [];
    for (const el of all) {
      if (n > 9000) break;
      if (SKIP.test(el.tagName) || el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      if (!noSizeCheck) { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue; }
      el.setAttribute('data-pd-s', JSON.stringify(compute(el)));
      n++;
    }
  }
  if (pick) assignSelectors();

  /* 0. Find where the embed goes FIRST: indexes then match what DevTools shows, and ad slots can be replaced by the embed */
  const sortDoc = (a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1);
  function resolve(segs, base0) {
    let ctxs = [doc], count = 0, picked = null, lastList = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      let found = [];
      for (const c of ctxs) {
        let list;
        try {
          list = s.combinator === 'child' && c !== doc ? [...c.children].filter((e) => e.matches(s.css)) : [...c.querySelectorAll(s.css)];
        } catch (e) { return { error: `Invalid selector part "${s.raw}"` }; }
        list.forEach((e) => { if (!found.includes(e)) found.push(e); });
      }
      found.sort(sortDoc);
      count = found.length;
      if (!found.length) return { el: null, count: 0, failedAt: s.raw };
      if (s.idx !== null) {
        const k = s.idx < 0 ? found.length + s.idx : s.idx;
        if (k < 0 || k >= found.length) return { el: null, count, failedAt: s.raw, outOfRange: true };
        picked = found[k]; ctxs = [picked]; lastList = [picked];
      } else { picked = found[0]; ctxs = found; lastList = found; }
    }
    return { el: picked, count, list: lastList };
  }

  /* 0b. Elements the user asked to remove. Resolved NOW, on the untouched page, so [n] indexes match DevTools and the
         picker (inserting the player below would shift them). They are removed right after the player slot exists. */
  const removeJobs = [];
  if (!pick) {
    for (const rm of removals || []) {
      let hit = null, why = null;
      for (const a of rm.alternatives || []) {
        const x = resolve(a, 0);
        if (x.error) { why = why || x.error; continue; }
        if (x.el) { hit = x; break; }
        why = why || (x.outOfRange ? `"${x.failedAt}" has only ${x.count} match${x.count === 1 ? '' : 'es'}` : `nothing matches "${x.failedAt}"`);
      }
      removeJobs.push({ rm, els: hit ? (rm.all ? hit.list.slice() : [hit.el]) : [], why });
    }
  }

  let used = null, detail = null, target = null;
  const slot = doc.createElement('div');
  slot.id = '__PLAYER_SLOT__';
  if (!pick) {
    // A comma in the selector = several alternatives: the first one that finds an element wins
    const alts = alternatives && alternatives.length ? alternatives : [segments];
    let r = null, firstFail = null, altNo = 0;
    for (let k = 0; k < alts.length; k++) {
      const x = resolve(alts[k], 0);
      if (x.el) { r = x; altNo = k; break; }
      if (!firstFail) firstFail = x;
    }
    if (!r) r = firstFail;
    if (r.error) detail = r.error;
    else if (r.el) { target = r.el; used = 'selector'; detail = `matched ${r.count} element${r.count === 1 ? '' : 's'} for the last part` + (alts.length > 1 ? `, alternative ${altNo + 1} of ${alts.length}` : ''); }
    else detail = r.outOfRange ? `"${r.failedAt}" has only ${r.count} match${r.count === 1 ? '' : 'es'}, so that index does not exist` : `nothing matches "${r.failedAt}"`;
    if (!target) {
      for (const f of fallbacks) {
        let e = null; try { e = doc.querySelector(f); } catch (x) {}
        if (e) { target = e; used = 'fallback:' + f; break; }
      }
    }
    let pos = position;
    if (target === doc.body || target === doc.documentElement) { target = doc.body; pos = pos === 'before' ? 'prepend' : pos === 'after' ? 'append' : pos; }
    if (pos === 'before') target.before(slot);
    else if (pos === 'after') target.after(slot);
    else if (pos === 'prepend') target.prepend(slot);
    else target.append(slot);
  }

  let removedCount = 0;
  for (const job of removeJobs) {
    if (!job.els.length) { warnings.push(`Could not remove "${job.rm.raw}": ${job.why || 'no match'}.`); continue; }
    let n = 0;
    for (const e of job.els) {
      if (!e.isConnected) { n++; continue; }                        // already gone with a removed parent
      if (e === doc.body || e === doc.documentElement || e === doc.head) { warnings.push(`Not removed: "${job.rm.raw}" is the whole page.`); continue; }
      if (e.contains(slot)) { warnings.push(`Not removed: "${job.rm.raw}" contains the place where your embed goes.`); continue; }
      e.remove(); n++;
    }
    removedCount += n;
  }

  // Never delete the page's real content by accident (e.g. <body class="has-ad">, a wrapper called "advert-article")
  const protectedEl = (el) =>
    el === doc.body || el === doc.documentElement || el === doc.head || el.contains(slot) ||
    !!el.querySelector('h1, article, main, [role="main"]') || textLen(el) > 1500;
  const safeRemove = (el) => { if (el && el.isConnected && !protectedEl(el)) el.remove(); };

  /* 1. Freeze styles so they survive without the publisher's scripts */
  doc.querySelectorAll('style').forEach((s) => {
    try { if (!s.textContent.trim() && s.sheet) s.textContent = [...s.sheet.cssRules].map((r) => r.cssText).join('\n'); } catch (e) {}
  });
  try {
    (doc.adoptedStyleSheets || []).forEach((sh) => {
      const st = doc.createElement('style');
      st.textContent = [...sh.cssRules].map((r) => r.cssText).join('\n');
      doc.head.appendChild(st);
    });
  } catch (e) {}

  /* 2. External stylesheets -> inline <style> (downloaded outside the page, so CORS / hotlink rules cannot break them) */
  doc.querySelectorAll('link[rel~="stylesheet"], link[rel="preload"][as="style"]').forEach((l) => {
    const i = l.getAttribute('data-pd-i');
    const css = i !== null && cssMap ? cssMap[i] : null;
    if (css) {
      const st = doc.createElement('style');
      st.setAttribute('data-pd', 'inlined');
      const media = l.getAttribute('media');
      if (media && media !== 'all' && media !== 'print' && !/^(only )?x/.test(media)) st.setAttribute('media', media);
      st.textContent = css;
      if (media === 'print') st.setAttribute('media', 'print');
      l.replaceWith(st);
    } else {
      try { l.setAttribute('href', l.href); } catch (e) {}
      l.setAttribute('rel', 'stylesheet'); l.removeAttribute('as'); l.removeAttribute('onload'); l.removeAttribute('media');
    }
  });
  doc.querySelectorAll('link[rel~="preload"], link[rel~="prefetch"], link[rel~="modulepreload"], link[rel~="preconnect"], link[rel~="dns-prefetch"]').forEach((e) => e.remove());

  /* 3. Scripts and inline handlers */
  const hostRe = new RegExp(adHosts, 'i');
  doc.querySelectorAll('script').forEach((s) => {
    if (!keepScripts) return s.remove();
    const code = (s.src || '') + ' ' + (s.textContent || '').slice(0, 3000);
    if (hostRe.test(code) || /googletag|adsbygoogle|pbjs\.|pbjs=|apstag/.test(code)) s.remove();
  });
  doc.querySelectorAll('noscript, meta[http-equiv="Content-Security-Policy"], meta[http-equiv="refresh"], base').forEach((e) => e.remove());
  if (!keepScripts) {
    doc.querySelectorAll('*').forEach((el) => {
      for (const a of [...el.attributes]) if (a.name.length > 2 && a.name.startsWith('on')) el.removeAttribute(a.name);
    });
  }

  /* 4. Ads (word-based matching so "download-badge" or "header" are not mistaken for ads) */
  doc.querySelectorAll(
    'ins.adsbygoogle, [id^="google_ads"], [id*="div-gpt-ad"], [data-ad-slot], [data-ad-unit], [data-google-query-id], ' +
    '[id*="taboola"], [class*="taboola"], [id*="outbrain"], [class*="outbrain"], [class*="OUTBRAIN"], amp-ad, amp-embed'
  ).forEach((e) => { if (e.isConnected && e !== doc.body && !e.contains(slot)) e.remove(); });
  const AD_TOKEN = /(^|[-_\s])(ad|ads|adv|advert|adverts|advertisement|advertising|adslot|adunit|adbox|adwrap|adwrapper|adbanner|dfp|gpt|sponsored|sponsor)([-_\s]|$)|(^|[-_\s])ad[-_]?(slot|unit|container|wrapper|wrap|banner|box|placeholder|holder|zone|block|label)([-_\s]|$)/i;
  const CONSENT_TOKEN = /(^|[-_\s])(cookie|cookies|consent|gdpr|onetrust|cmp|ccpa|privacy-banner|newsletter-popup|subscribe-popup|push-notification|notification-prompt)([-_\s]|$)/i;
  doc.querySelectorAll('body *').forEach((el) => {
    if (!el.isConnected) return;
    const tokens = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '');
    if (!tokens.trim()) return;
    if (AD_TOKEN.test(tokens)) return safeRemove(el);
    if (CONSENT_TOKEN.test(tokens)) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky' || textLen(el) < 900) safeRemove(el);
    }
  });
  // iframes: keep real video embeds, drop everything else (ad frames, trackers, empty frames)
  doc.querySelectorAll('iframe').forEach((f) => {
    const src = f.getAttribute('src') || f.getAttribute('data-src') || '';
    if (/youtube(-nocookie)?\.com|youtu\.be|player\.vimeo\.com|dailymotion\.com|facebook\.com\/plugins\/video|twitter\.com|platform\.twitter|instagram\.com|spotify\.com/i.test(src) && !hostRe.test(src)) return;
    f.remove();
  });

  /* 5. Full-screen overlays (paywalls, consent walls) and scroll locks */
  doc.querySelectorAll('body *').forEach((el) => {
    if (!el.isConnected) return;
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed') return;
    const r = el.getBoundingClientRect();
    if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) safeRemove(el);
  });
  [doc.documentElement, doc.body].forEach((e) => {
    if (getComputedStyle(e).overflowY === 'hidden') e.style.setProperty('overflow-y', 'auto', 'important');
  });
  if (getComputedStyle(doc.body).position === 'fixed') doc.body.style.setProperty('position', 'static', 'important');

  /* 6. Images: freeze exactly what the browser chose, un-lazy the rest */
  const LAZY = ['data-src', 'data-lazy-src', 'data-original', 'data-lazyload', 'data-echo', 'data-img', 'data-image', 'data-url', 'data-hi-res-src'];
  const bestFromSrcset = (ss) => {
    let best = null, bw = -1;
    (ss || '').split(',').forEach((part) => {
      const [u, d] = part.trim().split(/\s+/);
      if (!u) return;
      const w = d ? parseFloat(d) || 0 : 0;
      if (w >= bw) { bw = w; best = u; }
    });
    return best;
  };
  const isPlaceholder = (s) => !s || (s.startsWith('data:') && s.length < 3000) || /blank|placeholder|spacer|pixel|1x1|loader/i.test(s);
  doc.querySelectorAll('img').forEach((img) => {
    let chosen = img.currentSrc || img.getAttribute('src') || '';
    if (isPlaceholder(chosen)) {
      let alt = null;
      for (const a of LAZY) { const v = img.getAttribute(a); if (v && !v.startsWith('data:')) { alt = v; break; } }
      if (!alt) alt = bestFromSrcset(img.getAttribute('data-srcset') || img.getAttribute('data-lazy-srcset') || img.getAttribute('srcset'));
      if (alt) chosen = alt;
    }
    if (chosen && !chosen.startsWith('data:')) { try { chosen = new URL(chosen, BASE).href; } catch (e) {} }
    if (chosen) img.setAttribute('src', chosen);
    ['srcset', 'sizes', 'data-srcset', 'data-lazy-srcset'].forEach((a) => img.removeAttribute(a));
    img.setAttribute('loading', 'eager'); img.setAttribute('decoding', 'sync');
    if (img.parentElement && img.parentElement.tagName === 'PICTURE') img.parentElement.querySelectorAll('source').forEach((s) => s.remove());
    if (chosen && getComputedStyle(img).opacity === '0') img.style.setProperty('opacity', '1', 'important');
  });
  doc.querySelectorAll('[data-bg], [data-background], [data-bg-src], [data-background-image]').forEach((el) => {
    const v = el.getAttribute('data-bg') || el.getAttribute('data-background') || el.getAttribute('data-bg-src') || el.getAttribute('data-background-image');
    if (v && !/url\(/.test(el.getAttribute('style') || '') && getComputedStyle(el).backgroundImage === 'none') {
      try { el.style.backgroundImage = `url("${new URL(v, BASE).href}")`; } catch (e) {}
    }
  });

  /* 7. Head hygiene: base URL, charset, viewport, noindex, layout safety net */
  const head = doc.head;
  const mk = (tag, attrs) => { const e = doc.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  if (keepScripts) {
    head.prepend(mk('base', { href: BASE }));          // the page's own scripts still resolve relative urls against the publisher
  } else {
    // No <base>: every relative url is made absolute instead. That keeps demo files (assets/..., desktop.html) free to use their own relative paths.
    const KEEP = /^(#|data:|javascript:|mailto:|tel:|about:|blob:|[a-z][a-z0-9+.-]*:)/i;
    const abs = (v) => { const t = (v || '').trim(); if (!t || KEEP.test(t)) return v; try { return new URL(t, BASE).href; } catch (e) { return v; } };
    const absCss = (css) => css
      .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => `url("${abs(u)}")`)
      .replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, u) => `@import "${abs(u)}"`);
    doc.querySelectorAll('[href], [src], [poster], [action]').forEach((el) => {
      for (const a of ['href', 'src', 'poster', 'action']) {
        if (!el.hasAttribute(a)) continue;
        const v = el.getAttribute(a), n = abs(v);
        if (n !== v) el.setAttribute(a, n);
      }
    });
    doc.querySelectorAll('[style]').forEach((el) => { const st = el.getAttribute('style'); if (st && st.includes('url(')) el.setAttribute('style', absCss(st)); });
    doc.querySelectorAll('style:not([data-pd])').forEach((st) => { const t = st.textContent; if (t && (t.includes('url(') || t.includes('@import'))) st.textContent = absCss(t); });
  }
  if (!head.querySelector('meta[charset]')) head.prepend(mk('meta', { charset: 'utf-8' }));
  if (!head.querySelector('meta[name="viewport"]') && innerWidth <= 820) head.append(mk('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
  doc.querySelectorAll('meta[name="robots"], meta[name="googlebot"]').forEach((e) => e.remove());
  if (noindex) head.prepend(mk('meta', { name: 'robots', content: 'noindex,nofollow' }));
  const hygiene = doc.createElement('style');
  hygiene.id = 'pd-hygiene';
  hygiene.textContent = ':where(img,video,picture){max-width:100%}:where(img[width][height]){height:auto}';
  head.append(hygiene);

  /* 8. Repair what consent walls and paywalls leave behind: scroll locks, inert / blurred / hidden content */
  (function repair() {
    const LOCK = /(^|[-_\s])(no-?scroll|scroll-?lock(ed)?|modal-open|overflow-hidden|is-locked|lock-scroll|didomi-popup-open|sp-message-open|stop-scrolling|disable-scroll)([-_\s]|$)/i;
    [doc.documentElement, doc.body].forEach((e) => {
      if (typeof e.className === 'string' && LOCK.test(e.className)) e.className = e.className.split(/\s+/).filter((c) => !LOCK.test(c)).join(' ');
    });
    doc.querySelectorAll('[inert]').forEach((e) => e.removeAttribute('inert'));
    [...doc.body.children].forEach((e) => { if (e.getAttribute('aria-hidden') === 'true' && textLen(e) > 300) e.removeAttribute('aria-hidden'); });
    // the page itself, plus the chain of app wrappers (#root, #__next, #app ...)
    const chain = [doc.documentElement, doc.body];
    let node = doc.body;
    for (let i = 0; i < 3 && node; i++) {
      const kids = [...node.children].filter((c) => !/^(SCRIPT|STYLE|LINK|NOSCRIPT|TEMPLATE)$/.test(c.tagName));
      chain.push(...kids.filter((k) => (k.textContent || '').length > 300));
      node = kids.length === 1 ? kids[0] : null;
    }
    let fixed = 0;
    for (const e of chain) {
      const cs = getComputedStyle(e);
      const set = (k, v) => { e.style.setProperty(k, v, 'important'); };
      if (/hidden|clip/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 60 && (e === doc.documentElement || e === doc.body || e.clientHeight <= innerHeight + 2)) {
        set('overflow-y', 'visible'); set('height', 'auto'); set('max-height', 'none'); fixed++;
      }
      if (cs.position === 'fixed' && e !== doc.documentElement && e.getBoundingClientRect().height >= innerHeight * 0.8) { set('position', 'static'); fixed++; }
      if (cs.pointerEvents === 'none') { set('pointer-events', 'auto'); fixed++; }
      if (/blur/.test(cs.filter)) { set('filter', 'none'); fixed++; }
      if (/blur/.test(cs.backdropFilter || '')) { set('backdrop-filter', 'none'); }
      if (e !== doc.documentElement && e !== doc.body && (cs.visibility === 'hidden' || cs.opacity === '0') && (e.textContent || '').length > 300) {
        set('visibility', 'visible'); set('opacity', '1'); fixed++;
      }
    }
    if (fixed) warnings.push('Unlocked the page (scrolling / hidden content) after removing the consent or paywall layer.');
  })();

  /* 9. Health checks the user should hear about */
  const w = doc.documentElement.scrollWidth;
  if (w > innerWidth + 4) {
    doc.documentElement.style.setProperty('overflow-x', 'hidden', 'important');
    doc.body.style.setProperty('overflow-x', 'hidden', 'important');
    warnings.push('Page was wider than the screen (carousel or oversized element); sideways scrolling was switched off.');
  }
  const h1 = doc.documentElement.scrollHeight;
  if (h0 > 0 && Math.abs(h1 - h0) / h0 > 0.4)
    warnings.push(`Page height changed by ${Math.round(((h1 - h0) / h0) * 100)}% after cleaning. If it looks wrong, tick "Keep publisher scripts" and generate again.`);

  const words = ((doc.body.innerText ?? doc.body.textContent ?? '') + '').trim().split(/\s+/).filter(Boolean).length;
  if (words < 120)
    warnings.push(`The captured page has very little text (${words} words). The site may be showing a consent or paywall screen, or may need its own scripts to show the article. Try "Keep publisher scripts", another Browser option, or "Upload saved page".`);

  const dt = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : '';
  return { html: dt + doc.documentElement.outerHTML, used, detail, warnings, removed: removedCount };
}
