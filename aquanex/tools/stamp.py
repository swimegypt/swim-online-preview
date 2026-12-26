#!/usr/bin/env python3
"""Cache-busting: rewrite ?v=<hash> on every local script/stylesheet in the entry pages.

Run before every build. The hash is the first 10 hex chars of the file's sha1, so a file
that did not change keeps its URL and the browser keeps its copy; a file that changed
gets a new URL and is fetched again.
"""
import hashlib, io, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = ['index.html', 'app.html']
PAT = re.compile(r'(?P<attr>(?:src|href))="(?P<path>(?!https?:|//|#|data:)[^"?]+\.(?:js|css))(?:\?v=[0-9a-f]+)?"')

def digest(rel):
    with open(os.path.join(ROOT, rel), 'rb') as f:
        return hashlib.sha1(f.read()).hexdigest()[:10]

stamped = {}
for page in PAGES:
    p = os.path.join(ROOT, page)
    if not os.path.exists(p):
        continue
    src = io.open(p, encoding='utf-8').read()
    def sub(m):
        rel = m.group('path')
        if not os.path.exists(os.path.join(ROOT, rel)):
            return m.group(0)
        h = digest(rel)
        stamped[rel] = h
        return '%s="%s?v=%s"' % (m.group('attr'), rel, h)
    out = PAT.sub(sub, src)
    io.open(p, 'w', encoding='utf-8').write(out)
    print(page, 'ok')
for k in sorted(stamped):
    print('  ', k, stamped[k])
