import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { CLOUD_LINK, SNAPSHOT_VIEWER, type WorkSnapshot } from '@shared/cloud-works'
import { hash, secret } from '../access'
import { check, Fault } from '../database'
import { verified, type StoredFile } from './storage'
import { matchesCode, pageOrigin, type Works } from './works'
import { readSnapshot } from './validation'

interface Page {
  owner: string
  revision: string
  generation: number
  access: 'private' | 'code' | 'public'
  viewer: number
}

const styles = `
:root {color-scheme:light dark; font: 1.05rem/1.75 system-ui, sans-serif}
body {max-width:42rem;margin:clamp(1.5rem,6vw,5rem) auto;padding:0 1.4rem 4rem;overflow-wrap:anywhere}
h1,h2 {line-height:1.3;text-wrap:balance}
p,blockquote,pre,figcaption {white-space:pre-wrap}
pre,blockquote,form {border-radius:.7rem;background:color-mix(in srgb, CanvasText 6%, Canvas);padding:1.2rem}
blockquote {margin-inline:0;border-inline-start:.2rem solid GrayText}
img {max-width:100%;height:auto;display:block;margin:auto;border-radius:.45rem}
figure {margin:1.75rem 0}
figcaption {text-align:center;font-size:.9em;color:GrayText}
hr {border:0;border-top:1px solid GrayText;margin:2rem 0}
input,button {font:inherit;border:1px solid GrayText;padding:.35rem .8rem;border-radius:.5rem;max-width:100%;box-sizing:border-box}
button {cursor:pointer;margin-top:1rem} label,input{display:block}
`
const exchange = `const ticket=location.hash.slice(1)
history.replaceState(null,'','/open')
if(ticket){document.querySelector('input').value=ticket;document.querySelector('form').submit()}`
function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
function html(res: ServerResponse, title: string, content: string, status = 200) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
  res.end(
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
      escape(title) +
      '</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>' +
      escape(title) +
      '</h1>' +
      content +
      '</main></body></html>',
  )
}
function render(page: WorkSnapshot, revision: string) {
  return page.blocks
    .map((block) => {
      const text = escape(block.text)
      switch (block.kind) {
        case 'image':
          return (
            '<figure><img loading="lazy" src="/v/' +
            revision +
            '/' +
            block.path +
            '" alt="' +
            text +
            '"><figcaption>' +
            text +
            '</figcaption></figure>'
          )
        case 'heading':
          return '<h2>' + text + '</h2>'
        case 'slide':
          return '<hr><h2>' + text + '</h2>'
        case 'code':
          return '<pre><code>' + text + '</code></pre>'
        case 'quote':
          return '<blockquote>' + text + '</blockquote>'
        case 'divider':
          return '<hr>'
        case 'item':
          return '<p>&bull; ' + text + '</p>'
        default:
          return '<p>' + text + '</p>'
      }
    })
    .join('')
}

async function form(req: IncomingMessage, origin: string) {
  check(
    req.headers.origin === origin &&
      req.headers['content-type']?.split(';')[0] === 'application/x-www-form-urlencoded',
    'forbidden',
    403,
  )
  let text = ''
  for await (const chunk of req) {
    text += chunk.toString()
    check(text.length <= 512)
  }
  return new URLSearchParams(text)
}
async function lookup(works: Works, host: string) {
  const { db } = works
  const privateHost = host.startsWith('w-')
  if (!privateHost) check(works.options.sharing && CLOUD_LINK.test(host), 'missing', 404)
  const page = await db.get<Page>(
    privateHost
      ? `SELECT w.owner,w.revision,0 AS generation,'private' AS access,v.viewer FROM cloud_works w
 JOIN cloud_versions v ON v.id=w.revision AND v.work=w.id JOIN members m ON m.id=w.owner
 WHERE w.id=? AND m.locked=0`
      : `SELECT w.owner,l.revision,l.generation,l.access,v.viewer FROM cloud_links l
 JOIN cloud_works w ON l.work=w.id JOIN cloud_versions v ON v.id=l.revision AND v.work=w.id
 JOIN members m ON m.id=w.owner WHERE l.id=? AND m.locked=0`,
    privateHost ? host.slice(2) : host,
  )
  check(works.enabled(page.owner) && (privateHost || works.allows(page.access)), 'missing', 404)
  check(page.viewer === SNAPSHOT_VIEWER, 'unavailable', 503)
  return page
}

async function issue(
  works: Works,
  page: Page,
  host: string,
  parent: string | null,
  res: ServerResponse,
  cookie: string,
) {
  const token = secret()
  await works.db.run(
    'INSERT INTO cloud_grants VALUES(?,?,?,?,?,0,?)',
    hash(token),
    host,
    page.revision,
    page.generation,
    parent,
    works.db.now() + 1800000,
  )
  res.writeHead(303, {
    'Set-Cookie':
      cookie +
      '=' +
      token +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800' +
      (cookie.startsWith('__Host-') ? '; Secure' : ''),
    Location: '/',
  })
  res.end()
}

async function serve(works: Works, req: IncomingMessage, res: ServerResponse) {
  const { db } = works
  if (
    req.method === 'GET' &&
    req.url === '/health' &&
    req.headers.host === '127.0.0.1:' + req.socket.localPort
  ) {
    await db.one('SELECT id FROM cloud_works LIMIT 1')
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    return res.end('ok')
  }
  const host = req.headers.host?.split('.')[0] ?? ''
  const origin = pageOrigin(works.options.origin, host)
  check(req.headers.host === new URL(origin).host, 'missing', 404)
  const cookie = origin.startsWith('https:') ? '__Host-kettu-work' : 'kettu-work'
  const path = req.url
  const get = req.method === 'GET'
  if (get && path === '/favicon.ico') {
    res.writeHead(204)
    return res.end()
  }
  if (get && path === '/style.css') {
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' })
    res.end(styles)
    return
  }
  if (get && path === '/exchange.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
    res.end(exchange)
    return
  }
  const page = await lookup(works, host)
  const zh = req.headers['accept-language']?.startsWith('zh')
  // Browsers send Origin: null on a form POST under no-referrer. Only same-origin forms
  // need a referrer, and the one-time ticket never leaves the URL fragment in a GET.
  if (path === '/open' || (page.access === 'code' && (path === '/' || path === '/unlock')))
    res.setHeader('Referrer-Policy', 'same-origin')
  if (get && path === '/open') {
    return html(
      res,
      zh ? '正在打开作品' : 'Opening work',
      '<form method="post" action="/open" hidden><input type="hidden" name="ticket"></form><script src="/exchange.js"></script>',
    )
  }
  if (req.method === 'POST' && path === '/open') {
    const code = (await form(req, origin)).get('ticket') ?? ''
    const args = [hash(code), host, page.revision, page.generation, db.now()] as const
    const row = await db.get<{ parent: string }>(
      'SELECT parent FROM cloud_grants WHERE token=? AND host=? AND revision=? AND generation=? AND ticket=1 AND expires>?',
      ...args,
    )
    const consumed = await db.run(
      'DELETE FROM cloud_grants WHERE token=? AND host=? AND revision=? AND generation=? AND ticket=1 AND expires>?',
      ...args,
    )
    check(consumed.changes === 1 && row.parent, 'missing', 404)
    return issue(works, page, host, row.parent, res, cookie)
  }
  const prompt = (status: number) =>
    html(
      res,
      zh ? '需要访问码' : 'Access code required',
      '<form method="post" action="/unlock"><label>' +
        (zh ? '访问码' : 'Access code') +
        '<input required name="code" type="password" autocomplete="off" maxlength="16" autofocus></label><button>' +
        (zh ? '打开作品' : 'Open work') +
        '</button></form>' +
        (status === 403 ? '<p>' + (zh ? '访问码有误。' : 'Incorrect code.') + '</p>' : ''),
      status,
    )
  if (page.access === 'code' && req.method === 'POST' && path === '/unlock') {
    const code = (await form(req, origin)).get('code')
    const now = db.now()
    const reserved = await db.run(
      `UPDATE cloud_links SET failures=CASE WHEN retry<=? THEN 1 ELSE failures+1 END,
 retry=CASE WHEN retry<=? THEN ? ELSE retry END WHERE id=? AND generation=? AND (retry<=? OR failures<6)`,
      now,
      now,
      now + 60000,
      host,
      page.generation,
      now,
    )
    check(reserved.changes === 1, 'rate_limited', 429)
    const { proof } = await db.get<{ proof: string }>(
      'SELECT proof FROM cloud_links WHERE id=? AND generation=? AND access=?',
      host,
      page.generation,
      'code',
    )
    if (!(await matchesCode(code, proof))) return prompt(403)
    await db.run(
      'UPDATE cloud_links SET failures=0,retry=0 WHERE id=? AND generation=?',
      host,
      page.generation,
    )
    return issue(works, page, host, null, res, cookie)
  }
  check(get, 'missing', 404)
  if (page.access !== 'public') {
    const token = req.headers.cookie
      ?.split(/;\s*/)
      .find((item) => item.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    const allowed =
      token &&
      (await db.one(
        `SELECT 1 FROM cloud_grants g LEFT JOIN sessions s ON s.id=g.parent
 WHERE g.token=? AND g.host=? AND g.revision=? AND g.generation=? AND g.ticket=0 AND g.expires>?
 AND (g.parent IS NULL OR (s."user"=? AND s.scope='member' AND s.expires>?))`,
        hash(token),
        host,
        page.revision,
        page.generation,
        db.now(),
        page.owner,
        db.now(),
      ))
    if (!allowed && page.access === 'code' && path === '/') return prompt(200)
    check(allowed, 'missing', 404)
  }
  const files = await db.all<StoredFile>(
    'SELECT id,path,bytes,digest FROM cloud_objects WHERE revision=? AND ready=1 AND garbage IS NULL ORDER BY position',
    page.revision,
  )
  check(files[0]?.path === 'snapshot.json', 'unavailable', 503)
  if (path === '/') {
    const snapshot = readSnapshot(await verified(works.options.store, files[0]), files)
    return html(res, snapshot.title, render(snapshot, page.revision))
  }
  const image = files.slice(1).find((file) => path === '/v/' + page.revision + '/' + file.path)
  check(image, 'missing', 404)
  const bytes = await verified(works.options.store, image)
  const type = image.path.split('.').pop()
  res.writeHead(200, {
    'Content-Type': 'image/' + (type === 'jpg' ? 'jpeg' : type),
    'Content-Length': bytes.length,
  })
  res.end(bytes)
}

export function readerServer(works: Works) {
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    serve(works, req, res).catch((error: unknown) => {
      if (res.headersSent) return res.destroy()
      const status = error instanceof Fault ? error.status : 503
      const zh = req.headers['accept-language']?.startsWith('zh')
      const message =
        status === 429
          ? zh
            ? '请稍后重试'
            : 'Please try again later'
          : zh
            ? '作品暂时无法访问'
            : 'Work unavailable'
      html(res, message, '', status)
    })
  })
}
