#!/usr/bin/env node
// Yinor Coffee - static site builder (Node version, runs on Netlify build)
// Usage: node build.js   (set BASE_PATH env for GitHub Pages project sites)
'use strict';
const fs = require('fs');
const path = require('path');

const root = __dirname;
const src = path.join(root, 'src');
const out = path.join(root, 'docs');
const domain = 'https://yinorcoffee.com';
const today = new Date().toISOString().slice(0, 10);

// ---------- clean output ----------
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// ---------- copy assets ----------
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });

const read = (p) => fs.readFileSync(p, 'utf8');
const write = (p, c) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c, 'utf8'); };

// ---------- template substitution ----------
// IMPORTANT: use split/join instead of String.prototype.replace(string, ...).
//  * replace() only substitutes the FIRST occurrence, which left {{CANONICAL}},
//    {{OG_TITLE}}, {{OG_DESC}} and {{OG_IMAGE}} unrendered in og:url and the
//    twitter: cards on every page.
//  * split/join also avoids "$&"/"$1" being interpreted inside page titles.
const sub = (s, token, value) => s.split(token).join(value);

// ---------- front matter helpers ----------
function parseFrontMatter(content) {
  const m = content.match(/^<!--\s*([\s\S]*?)\s*-->/);
  const fields = {};
  if (m) {
    for (const line of m[1].split('\n')) {
      const mm = line.match(/^\s*([A-Za-z0-9_]+)\s*:\s*(.*?)\s*$/);
      if (mm) fields[mm[1]] = mm[2].trim();
    }
  }
  return fields;
}
const stripFrontMatter = (c) => c.replace(/^<!--\s*[\s\S]*?\s*-->\s*/, '').trim();

// ---------- collect products ----------
const products = fs.readdirSync(path.join(src, 'products'))
  .filter(f => f.endsWith('.body.html'))
  .sort()
  .map(f => {
    const fm = parseFrontMatter(read(path.join(src, 'products', f)));
    return Object.assign({ slug: f.replace(/\.body\.html$/, '') }, fm);
  });

// ---------- product gallery map (old-site images) ----------
let galleryMap = {};
const galleryMapFile = path.join(root, 'assets', 'img', 'gallery', 'gallery-map.json');
if (fs.existsSync(galleryMapFile)) {
  try { galleryMap = JSON.parse(fs.readFileSync(galleryMapFile, 'utf8')); } catch (e) { galleryMap = {}; }
}

const catLabel = { regular: 'Regular Espresso Blend', premium: 'Premium Espresso Blend', soe: 'Single Origin Espresso' };

// Breadcrumb trails (for BreadcrumbList structured data).
// Every item URL uses the CANONICAL form (leading slash, trailing slash on
// sub-pages, exactly as <link rel="canonical"> renders it) so the breadcrumb
// never points at a URL that only exists as a 301 redirect.
//
// Product trails: category pages only - the product itself is appended by
// breadcrumbJsonLd(). Mirrors the main navigation labels in partials/header.html.
const crumbTrail = {
  regular: [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee'], ['/regular-espresso-blends-coffee-beans/', 'Regular Espresso Blends']],
  premium: [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee'], ['/premium-espresso-coffee-beans/', 'Premium Espresso Blends']],
  soe: [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee'], ['/single-origin-espresso-soe-coffee-beans/', 'Single Origin Espresso (SOE)']],
  pods: [['/', 'Home'], ['/coffee-pods-bags/', 'Coffee Pods & Bags']],
  makers: [['/', 'Home'], ['/coffee-makers/', 'Coffee Makers']],
  accessories: [['/', 'Home'], ['/coffee-accessories/', 'Coffee Accessories']]
};

// Non-product pages: the FULL trail including the page itself as the last item.
// The homepage is deliberately absent - a one-item breadcrumb carries no
// information and Google ignores it.
const pageTrail = {
  'premium-espresso-blends-coffee-beans': [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee']],
  'regular-espresso-blends-coffee-beans': [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee'], ['/regular-espresso-blends-coffee-beans/', 'Regular Espresso Blends']],
  'premium-espresso-coffee-beans': [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee'], ['/premium-espresso-coffee-beans/', 'Premium Espresso Blends']],
  'single-origin-espresso-soe-coffee-beans': [['/', 'Home'], ['/premium-espresso-blends-coffee-beans/', 'Whole Bean Coffee'], ['/single-origin-espresso-soe-coffee-beans/', 'Single Origin Espresso (SOE)']],
  'coffee-makers': [['/', 'Home'], ['/coffee-makers/', 'Coffee Makers']],
  'coffee-pods-bags': [['/', 'Home'], ['/coffee-pods-bags/', 'Coffee Pods & Bags']],
  'coffee-accessories': [['/', 'Home'], ['/coffee-accessories/', 'Coffee Accessories']],
  'about-us-coffee-beans': [['/', 'Home'], ['/about-us-coffee-beans/', 'About Us']],
  'blog': [['/', 'Home'], ['/blog/', 'Blog']],
  'catalog-download': [['/', 'Home'], ['/catalog-download/', 'E-Catalog Download']],
  'request-a-consultation-coffee-wholesale-inquiry': [['/', 'Home'], ['/request-a-consultation-coffee-wholesale-inquiry/', 'Request a Quote']],
  'privacy-policy': [['/', 'Home'], ['/privacy-policy/', 'Privacy Policy']],
  'terms-and-conditions': [['/', 'Home'], ['/terms-and-conditions/', 'Terms & Conditions']]
};

function breadcrumbJsonLdFromTrail(trail) {
  const items = trail.map((c, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: c[1],
    item: domain + c[0]
  }));
  return '<script type="application/ld+json">\n' + JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items
  }, null, 2) + '\n</script>';
}
function breadcrumbJsonLd(slug, pname, category) {
  const trail = (crumbTrail[category] || [['/', 'Home']]).concat([['/' + slug + '/', pname]]);
  return breadcrumbJsonLdFromTrail(trail);
}
const productCard = (p) => {
  const imgs = (galleryMap && galleryMap[p.slug]) || [];
  const img2 = imgs.length > 1 ? imgs[1] : null;
  const hoverImg = img2
    ? `\n  <img src="${img2}" alt="${p.pname} - alternate image" class="pc-img2" loading="lazy">`
    : '';
  return [
    `<a class="product-card" href="/${p.slug}">`,
    '  <div class="pc-images">',
    `    <img src="${p.ogimage}" alt="${p.pname} - wholesale coffee beans - Yinor Coffee" loading="lazy">`,
    hoverImg,
    '  </div>',
    '  <div class="body">',
    `    <h3>${p.pname}</h3>`,
    `    <p class="flavor">${p.flavor}</p>`,
    '    <span class="pc-btn">View Product</span>',
    '  </div>',
    '</a>'
  ].join('\n');
};
const productGrid = (which) => products.filter(p => which === 'all' || p.category === which).map(productCard).join('\n');

const featured = [
  'fruit-sugar-signature-espresso-medium-roast-sidama-and-yirgacheffe-blend-naturally-sweet-coffee-bean',
  'high-quality-espresso-blends-coffee-beans-dark-roastedmalt-creamy-chocolate-toast-hazelnut-flavor',
  'kenya-nyeri-aa-soe-espresso-coffeeberry-brown-sugar-medium-aciditymedium-roast-coffee-bean',
  'yirgacheffe-natural-soe-espresso-coffee-ethiopia-g1-2400m-heirloom-lemon-and-tropical-fruit-flavor-coffee-bean',
  'sunshine-orchard-whole-bean-coffee-454g-medium-dark-roast-espresso-blend',
  'wholesale-high-quality-yunnan-ethiopia-coffee-beans-grizzly-basque-10-series-espresso-coffee-beans-454gbag-oem-customizable'
];
const homeProducts = featured.map(slug => {
  const p = products.find(x => x.slug === slug);
  return p ? productCard(p) : '';
}).join('\n');

// ---------- collect posts ----------
const posts = fs.readdirSync(path.join(src, 'posts'))
  .filter(f => f.endsWith('.body.html'))
  .map(f => {
    const fm = parseFrontMatter(read(path.join(src, 'posts', f)));
    return Object.assign({ slug: f.replace(/\.body\.html$/, '') }, fm);
  })
  .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
const postList = posts.map(p => [
  `<a class="post-list-item" href="/${p.slug}">`,
  `  <div class="post-meta">${p.date} &middot; Yinor Coffee</div>`,
  `  <h3>${p.title}</h3>`,
  `  <p>${p.desc}</p>`,
  '</a>'
].join('\n')).join('\n');

// ---------- templates ----------
const headerTpl = read(path.join(src, 'partials', 'header.html'));
const footerTpl = read(path.join(src, 'partials', 'footer.html'));
const basePath = (process.env.BASE_PATH || '').replace(/\/+$/, '');

// ---------- sitemap ----------
const sitemap = [];

function galleryHtml(slug, pname) {
  const imgs = galleryMap[slug] || [];
  if (!imgs.length) {
    return '<img src="/assets/img/hero-products.jpg" alt="' + (pname || 'Yinor Coffee') + '" style="border-radius:var(--radius);box-shadow:var(--shadow);">';
  }
  const slides = imgs.map(function (src, i) {
    const alt = i === 0 ? (pname + ' - wholesale coffee beans - Yinor Coffee') : (pname + ' - product image ' + (i + 1));
    return '      <img src="' + src + '" alt="' + alt + '" class="gallery-slide' + (i === 0 ? ' active' : '') + '" data-i="' + i + '" loading="lazy">';
  }).join('\n');
  const thumbs = imgs.map(function (src, i) {
    return '      <img src="' + src + '" alt="Thumbnail ' + (i + 1) + '" class="gallery-thumb' + (i === 0 ? ' active' : '') + '" data-i="' + i + '" loading="lazy">';
  }).join('\n');
  return '<div class="gallery" data-gallery>\n    <div class="gallery-slides">\n' + slides + '\n    </div>\n    <button class="gallery-btn gallery-prev" type="button" aria-label="Previous image" onclick="galleryStep(this,-1)">&#10094;</button>\n    <button class="gallery-btn gallery-next" type="button" aria-label="Next image" onclick="galleryStep(this,1)">&#10095;</button>\n    <div class="gallery-thumbs">\n' + thumbs + '\n    </div>\n  </div>';
}

// ---------- strip authoring comments from production HTML ----------
// The templates carry long internal notes (why the Netlify scripts were removed,
// which social URLs are wrong, TODO lists). They are useful in src/ and useless in
// the served page: on the homepage they were 9 comments / 4 KB, i.e. 10% of the
// HTML. <script> bodies are left untouched so JSON-LD and inline JS stay intact.
function stripHtmlComments(html) {
  // Single left-to-right pass. Matching either a <script> block OR a comment at
  // each position means a comment whose TEXT mentions "<script>" (the header
  // notes do) is still consumed as a comment - splitting on script tags first
  // got confused by exactly that and left the head comments in place.
  return html.replace(/<script[\s\S]*?<\/script>|<!--(?!\[if)[\s\S]*?-->/gi,
    (m) => (/^<script/i.test(m) ? m : ''));
}

// ---------- image post-processing ----------
// assets/img/image-meta.json is produced by tools/optimize-images.js (needs sharp).
// Keeping it as a committed JSON means THIS build stays dependency-free: no sharp
// required to rebuild the site, only to re-run the optimisation.
//
// For every <img> the build now:
//   1. adds width/height from the real pixel size  -> reserves the aspect ratio,
//      which removes the layout shift (CLS) caused by "max-width:100%;height:auto";
//   2. adds decoding="async"                       -> off-main-thread decode;
//   3. wraps it in <picture> with a WebP source when a .webp sibling exists.
// The CSS rule `picture{display:contents}` keeps the wrapper out of the layout
// tree, so flex/absolute positioning of the images behaves exactly as before and
// browsers without WebP support fall back to the original <img>.
const imageMetaFile = path.join(root, 'assets', 'img', 'image-meta.json');
let imageMeta = {};
if (fs.existsSync(imageMetaFile)) {
  try { imageMeta = JSON.parse(read(imageMetaFile)); } catch (e) { imageMeta = {}; }
}
function enhanceImages(html) {
  return html.replace(/<img\b[^>]*>/g, (tag) => {
    const srcM = tag.match(/\bsrc="([^"]+)"/);
    if (!srcM) return tag;
    const src = srcM[1].split('?')[0];
    const meta = imageMeta[src];
    if (!meta) return tag;                 // external / unknown asset: leave alone
    let out = tag;
    const dims = (!/\bwidth=/.test(out) && !/\bheight=/.test(out))
      ? ` width="${meta.w}" height="${meta.h}"` : '';
    const dec = /\bdecoding=/.test(out) ? '' : ' decoding="async"';
    out = out.replace('<img', '<img' + dims + dec);
    if (meta.webp) {
      const webp = src.replace(/\.(jpe?g|png)$/i, '.webp');
      out = `<picture><source srcset="${webp}" type="image/webp">${out}</picture>`;
    }
    return out;
  });
}

function buildPage(bodyFile, slug, isIndex, priority, excludeFromSitemap) {
  const content = read(bodyFile);
  const fm = parseFrontMatter(content);
  const body = stripFrontMatter(content);
  const canonical = isIndex ? domain + '/' : domain + '/' + slug + '/';
  const ogImage = fm.ogimage || '/assets/img/hero-home.jpg';

  let html = [
    ['{{TITLE}}', fm.title || ''],
    ['{{DESC}}', fm.desc || ''],
    ['{{CANONICAL}}', canonical],
    ['{{OG_TITLE}}', fm.title || 'Yinor Coffee - Wholesale Specialty Coffee Beans'],
    ['{{OG_DESC}}', fm.desc || 'Wholesale specialty coffee beans from China. Custom roasting, private label & OEM for cafes and roasters.'],
    ['{{OG_IMAGE}}', ogImage],
    // Per-page robots directive: front matter `robots: noindex, follow` wins,
    // everything else stays indexable.
    ['{{ROBOTS}}', fm.robots || 'index, follow']
  ].reduce((acc, pair) => sub(acc, pair[0], pair[1]), headerTpl)
    + '\n' + body + '\n' + footerTpl;

  html = html.replace(/\{\{PRODUCT_GRID:all\}\}/g, productGrid('all'));
  html = html.replace(/\{\{PRODUCT_GRID:regular\}\}/g, productGrid('regular'));
  html = html.replace(/\{\{PRODUCT_GRID:premium\}\}/g, productGrid('premium'));
  html = html.replace(/\{\{PRODUCT_GRID:soe\}\}/g, productGrid('soe'));
  html = html.replace(/\{\{PRODUCT_GRID:pods\}\}/g, productGrid('pods'));
  html = html.replace(/\{\{PRODUCT_GRID:makers\}\}/g, productGrid('makers'));
  html = html.replace(/\{\{PRODUCT_GRID:accessories\}\}/g, productGrid('accessories'));
  html = html.replace(/\{\{HOME_PRODUCTS\}\}/g, homeProducts);
  html = html.replace(/\{\{POST_LIST\}\}/g, postList);
  if (html.indexOf('{{GALLERY}}') !== -1) {
    html = html.replace(/\{\{GALLERY\}\}/g, galleryHtml(slug, fm.pname || fm.title || 'Yinor Coffee'));
  }

  // Inject BreadcrumbList schema: products, blog posts and section pages.
  const prod = products.find(p => p.slug === slug);
  if (prod) {
    html = html.replace('</body>', '\n' + breadcrumbJsonLd(slug, prod.pname || fm.title || prod.slug, prod.category) + '\n</body>');
  } else {
    let trail = pageTrail[slug] || null;
    if (!trail && posts.some(p => p.slug === slug)) {
      // Blog post: Home > Blog > <post title>. fm.title carries the
      // " | Yinor Coffee" suffix for the <title> tag - strip it for the crumb.
      const clean = (fm.title || slug).replace(/\s*\|\s*Yinor Coffee[^|]*$/, '').trim();
      trail = [['/', 'Home'], ['/blog/', 'Blog'], ['/' + slug + '/', clean]];
    }
    if (trail) html = html.replace('</body>', '\n' + breadcrumbJsonLdFromTrail(trail) + '\n</body>');
  }

  html = stripHtmlComments(html);
  html = enhanceImages(html);

  if (basePath) html = html.replace(/(href|src)="\//g, `$1="${basePath}/`);

  const dir = isIndex ? out : path.join(out, slug);
  write(path.join(dir, 'index.html'), html);

  if (!excludeFromSitemap) {
    sitemap.push(`  <url><loc>${isIndex ? domain + '/' : domain + '/' + slug + '/'}</loc><lastmod>${today}</lastmod><priority>${priority}</priority></url>`);
  }
  console.log('built:', path.join(dir, 'index.html'));
}

// ---------- build pages ----------
const pages = [
  { f: 'index.body.html', s: 'index', i: true, p: '1.0' },
  { f: 'premium-espresso-blends-coffee-beans.body.html', s: 'premium-espresso-blends-coffee-beans', i: false, p: '0.9' },
  { f: 'regular-espresso-blends-coffee-beans.body.html', s: 'regular-espresso-blends-coffee-beans', i: false, p: '0.8' },
  { f: 'premium-espresso-coffee-beans.body.html', s: 'premium-espresso-coffee-beans', i: false, p: '0.8' },
  { f: 'single-origin-espresso-soe-coffee-beans.body.html', s: 'single-origin-espresso-soe-coffee-beans', i: false, p: '0.8' },
  { f: 'coffee-makers.body.html', s: 'coffee-makers', i: false, p: '0.7' },
  { f: 'coffee-pods-bags.body.html', s: 'coffee-pods-bags', i: false, p: '0.7' },
  { f: 'coffee-accessories.body.html', s: 'coffee-accessories', i: false, p: '0.7' },
  { f: 'about-us-coffee-beans.body.html', s: 'about-us-coffee-beans', i: false, p: '0.6' },
  { f: 'request-a-consultation-coffee-wholesale-inquiry.body.html', s: 'request-a-consultation-coffee-wholesale-inquiry', i: false, p: '0.6' },
  { f: 'blog.body.html', s: 'blog', i: false, p: '0.6' },
  { f: 'catalog-download.body.html', s: 'catalog-download', i: false, p: '0.6' },
  { f: 'privacy-policy.body.html', s: 'privacy-policy', i: false, p: '0.3' },
  { f: 'terms-and-conditions.body.html', s: 'terms-and-conditions', i: false, p: '0.3' },
  { f: 'product-catalog.body.html', s: 'product-catalog', i: false, p: '0.0', x: true },
  { f: 'stats.body.html', s: 'stats', i: false, p: '0.0', x: true }
];
for (const pg of pages) {
  buildPage(path.join(src, 'pages', pg.f), pg.s, pg.i, pg.p, pg.x);
}

// ---------- build products & posts ----------
for (const p of products) buildPage(path.join(src, 'products', p.slug + '.body.html'), p.slug, false, '0.7');
for (const p of posts) buildPage(path.join(src, 'posts', p.slug + '.body.html'), p.slug, false, '0.6');

// ---------- 404 ----------
{
  const c = read(path.join(src, 'pages', '404.body.html'));
  const fm = parseFrontMatter(c);
  const html = [
    ['{{TITLE}}', fm.title || ''],
    ['{{DESC}}', fm.desc || ''],
    ['{{CANONICAL}}', domain + '/404.html'],
    ['{{OG_TITLE}}', fm.title || ''],
    ['{{OG_DESC}}', fm.desc || ''],
    ['{{OG_IMAGE}}', '/assets/img/hero-home.jpg'],
    // The 404 page is rendered on its own code path, so it needs the same
    // per-page robots substitution the normal pages get. A 404 already answers
    // with HTTP 404, so keep it indexable-agnostic but never leave the raw token.
    ['{{ROBOTS}}', fm.robots || 'noindex, follow']
  ].reduce((acc, pair) => sub(acc, pair[0], pair[1]), headerTpl)
    + '\n' + stripFrontMatter(c) + '\n' + footerTpl;
  write(path.join(out, '404.html'), enhanceImages(stripHtmlComments(html)));
}

// ---------- robots.txt ----------
write(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /assets/download/\n\nSitemap: ${domain}/sitemap.xml\n`);

// ---------- sitemap.xml ----------
write(path.join(out, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemap.join('\n') + '\n</urlset>\n');

// ---------- _redirects (Netlify) ----------
write(path.join(out, '_redirects'),
  '/product-catalog  /premium-espresso-blends-coffee-beans  301\n/home  /  301\n/about-us  /about-us-coffee-beans/  301\n');

// ---------- legacy URL redirects for GitHub Pages (meta refresh + canonical) ----------
// GitHub Pages has no server-side redirects, so each legacy path gets a lightweight
// redirect page: canonical points at the real URL and the browser is forwarded there.
const legacyRedirects = [
  ['home', '/'],
  ['about-us', '/about-us-coffee-beans/'],
  ['about', '/about-us-coffee-beans/'],
  ['contact', '/request-a-consultation-coffee-wholesale-inquiry/'],
  ['products', '/premium-espresso-blends-coffee-beans/']
];
for (const [from, to] of legacyRedirects) {
  const target = domain + to;
  write(path.join(out, from, 'index.html'),
    '<!DOCTYPE html>\n<html lang="en">\n<head>\n' +
    '  <meta charset="UTF-8">\n' +
    `  <title>Redirecting | Yinor Coffee</title>\n` +
    `  <link rel="canonical" href="${target}">\n` +
    '  <meta name="robots" content="noindex, follow">\n' +
    `  <meta http-equiv="refresh" content="0; url=${target}">\n` +
    `  <script>window.location.replace(${JSON.stringify(target)});</script>\n` +
    '</head>\n<body>\n' +
    `  <p>Redirecting to <a href="${to}">${target}</a>...</p>\n` +
    '</body>\n</html>\n');
  console.log('built redirect:', from, '->', to);
}

// ---------- GitHub Pages helper ----------
write(path.join(out, '.nojekyll'), '');
write(path.join(out, 'CNAME'), 'yinorcoffee.com\n');

// ---------- Decap CMS admin ----------
// REMOVED 2026-10-04: the CMS is dead. Its backend was `git-gateway`, which needs
// Netlify Identity - and this site moved to GitHub Pages, so the login can never
// succeed. The page still answered HTTP 200 with no noindex, i.e. it was a
// crawlable dead end. The source stays in src/admin for reference; it is no
// longer published, so /admin/ now returns a clean 404 and Google will drop it.

// ---------- favicon.ico ----------
// Browsers request /favicon.ico automatically even when a PNG icon is declared.
// Without this file that request 404s on every first visit.
{
  const ico = path.join(root, 'assets', 'favicon.ico');
  if (fs.existsSync(ico)) {
    fs.copyFileSync(ico, path.join(out, 'favicon.ico'));
    console.log('built: docs/favicon.ico');
  }
}

// ---------- guard: fail loudly on unrendered template tokens ----------
{
  const leftovers = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.(html|xml|txt)$/.test(e.name)) continue;
      const hits = read(p).match(/\{\{[A-Za-z0-9_:]+\}\}/g);
      if (hits) leftovers.push(`${path.relative(out, p)} -> ${[...new Set(hits)].join(', ')}`);
    }
  };
  walk(out);
  if (leftovers.length) {
    console.error('\n!! UNRENDERED TEMPLATE TOKENS FOUND IN BUILD OUTPUT !!');
    leftovers.forEach(l => console.error('   ' + l));
    process.exit(1);
  }
}

console.log('\n=== Build complete ===');
console.log(`Pages: ${sitemap.length} URLs in sitemap, ${products.length} products, ${posts.length} posts`);
