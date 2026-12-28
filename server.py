import json, os, sqlite3, gzip, hashlib, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from contextlib import closing

root = Path(__file__).parent
data = root / 'data'
data.mkdir(exist_ok=True)
db = data / 'folio.sqlite'
with closing(sqlite3.connect(db)) as c:
    c.execute('CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, mime TEXT, data BLOB)')
    c.execute('CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY, rev INTEGER, body TEXT)')
    c.execute("INSERT OR IGNORE INTO workspace VALUES(1,0,'null')")
    c.commit()

script = (root / 'public' / 'app.js').read_bytes()
compressed = gzip.compress(script, compresslevel=4)

class Handler(BaseHTTPRequestHandler):
    def send(self, status, value, mime='application/json'):
        raw = value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self' https:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        if raw is compressed: self.send_header('Content-Encoding','gzip')
        self.end_headers()
        self.wfile.write(raw)


    def do_POST(self):
        if self.path!='/media': return self.send(404,None)
        if self.headers.get('X-Folio-Format')!='2': return self.send(400,None)
        try:
            n=int(self.headers.get('Content-Length','0'))
        except ValueError:
            return self.send(400,None)
        if not 0<n<=6000000: return self.send(413,None)
        raw=self.rfile.read(n)
        if raw[:4]==b'RIFF' and raw[8:12]==b'WEBP': mime='image/webp'
        elif raw[:4]==bytes([137,80,78,71]): mime='image/png'
        elif raw[:3]==bytes([255,216,255]): mime='image/jpeg'
        else: return self.send(415,None)
        key=hashlib.sha256(raw).hexdigest()
        with closing(sqlite3.connect(db)) as c:
            c.execute('BEGIN IMMEDIATE')
            if not c.execute('SELECT 1 FROM media WHERE id=?',(key,)).fetchone():
                if c.execute('SELECT coalesce(sum(length(data)),0) FROM media').fetchone()[0]+n>90000000:
                    return self.send(413,None)
                c.execute('INSERT INTO media VALUES(?,?,?)',(key,mime,raw))
            c.commit()
        self.send(200,dict(id=key))

    def do_GET(self):
        if re.fullmatch('/media/[a-f0-9]{64}',self.path):
            with closing(sqlite3.connect(db)) as c:
                row=c.execute('SELECT data,mime FROM media WHERE id=?',(self.path[7:],)).fetchone()
            if not row: return self.send(404,None)
            return self.send(200,*row)
        if self.path=='/favicon.ico': return self.send(204,b'')
        files={'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript'),'/style.css':('style.css','text/css')}
        if self.path in files:
            name,mime=files[self.path]
            if name=='app.js' and 'gzip' in self.headers.get('Accept-Encoding',''):
                return self.send(200,compressed,mime)
            return self.send(200,(root/'public'/name).read_bytes(),mime)
        if self.path!='/api': return self.send(404,None)
        with closing(sqlite3.connect(db)) as c:
            rev,body=c.execute('SELECT rev,body FROM workspace WHERE id=1').fetchone()
        self.send(200,dict(rev=rev,body=json.loads(body)))

    def do_PUT(self):
        if self.path!='/api': return self.send(404,None)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=8000000: return self.send(413,None)
            x=json.loads(self.rfile.read(n))
            if self.headers.get('X-Folio-Format')!='2': return self.send(409,None)
            rev=x['rev']
            pages=x['body']['pages']
            if type(rev)!=int or not isinstance(pages,list) or not pages or not all(isinstance(p,dict) and isinstance(p.get('title'),str) and isinstance(p.get('doc'),dict) for p in pages):
                raise ValueError
            body=json.dumps(x['body'],ensure_ascii=False)
            body.encode()
        except (KeyError,ValueError,TypeError,RecursionError):
            return self.send(400,None)
        with closing(sqlite3.connect(db)) as c:
            changed=c.execute('UPDATE workspace SET rev=rev+1,body=? WHERE id=1 AND rev=?',(body,rev)).rowcount
            c.commit()
        self.send(200 if changed else 409,dict(rev=rev+1) if changed else None)

if __name__=='__main__':
    ThreadingHTTPServer((os.getenv('BIND','127.0.0.1'),int(os.getenv('PORT','8787'))),Handler).serve_forever()
