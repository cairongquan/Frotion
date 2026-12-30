import json, os, sqlite3, gzip, hashlib, re, shutil, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from contextlib import closing

root = Path(__file__).parent
data = root / 'data'
data.mkdir(exist_ok=True)
attach_dir=data/'attachments'
attach_dir.mkdir(exist_ok=True)
db = data / 'folio.sqlite'
with closing(sqlite3.connect(db)) as c:
    c.execute('CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, mime TEXT, data BLOB)')
    c.execute('CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY, rev INTEGER, body TEXT)')
    c.execute('CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY, name TEXT, mime TEXT, size INTEGER)')
    c.execute("INSERT OR IGNORE INTO workspace VALUES(1,0,'null')")
    c.commit()

script = (root / 'public' / 'app.js').read_bytes()
compressed = gzip.compress(script, compresslevel=9)
# Precompressed + content-hashed static assets for immutable long caching
# (browser + Cloudflare edge), so repeat visits never hit the origin.
def _asset(rel):
    raw=(root/'public'/rel).read_bytes()
    return dict(raw=raw,gz=gzip.compress(raw,compresslevel=9),
                hash=hashlib.sha256(raw).hexdigest()[:12])
ASSETS={rel:_asset(rel) for rel in
        ('app.js','style.css','sw.js','manifest.webmanifest',
         'mapbox/mapbox-gl.js','mapbox/mapbox-gl.css','katex/katex.min.css')
        if (root/'public'/rel).is_file()}
_index=(root/'public'/'index.html').read_bytes()
for _rel in ('app.js','style.css'):
    if _rel in ASSETS:
        _index=_index.replace(('/'+_rel+'"').encode(),
                              ('/'+_rel+'?v='+ASSETS[_rel]['hash']+'"').encode())
INDEX=dict(raw=_index,gz=gzip.compress(_index,compresslevel=9))

import base64, http.client, ipaddress, queue, socket, ssl, threading, time
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, quote, parse_qs

slots = threading.BoundedSemaphore(4)

def fetch_public(address, deadline, limit):
    for _ in range(4):
        u = urlsplit(address)
        tls = u.scheme == 'https'
        port = 443 if tls else 80
        if u.scheme not in ('http','https') or not u.hostname or u.username is not None or u.port not in (None,port):
            raise ValueError()
        host = u.hostname.encode('idna').decode()
        if not re.fullmatch('[a-zA-Z0-9.-]+',host):
            raise ValueError()
        # Connect to the checked IPv4 address, not a second DNS resolution.
        records = socket.getaddrinfo(host,port,socket.AF_INET,socket.SOCK_STREAM)
        ips = [ipaddress.ip_address(r[4][0]) for r in records]
        if not ips or any(not ip.is_global or ip.is_multicast or ip.is_reserved for ip in ips):
            raise ValueError()
        remaining = deadline-time.monotonic()
        if remaining <= 0: raise TimeoutError()
        conn = http.client.HTTPConnection(host,port,timeout=min(3,remaining))
        with closing(conn):
            conn.sock = socket.create_connection((str(ips[0]),port),timeout=min(3,remaining))
            if tls:
                conn.sock = ssl.create_default_context().wrap_socket(conn.sock,server_hostname=host)
            path = quote(u.path or '/',safe='/%:@!$&()*+,;=-._~')
            if u.query: path += '?'+quote(u.query,safe='/%:@!$&()*+,;=-._~?')
            conn.request('GET',path,headers={'User-Agent':'Frotion/1.0 (bookmark preview)','Connection':'close'})
            with conn.getresponse() as res:
                if res.status in (301,302,303,307,308) and res.getheader('Location'):
                    address = urljoin(address,res.getheader('Location'))
                    continue
                if res.status!=200 or res.getheader('Content-Encoding','identity')!='identity': raise ValueError()
                data = bytearray()
                while len(data)<limit:
                    if time.monotonic()>deadline: raise TimeoutError()
                    chunk = res.read1(min(32768,limit-len(data)))
                    if not chunk: break
                    data.extend(chunk)
                return address,res.headers,bytes(data)
    raise ValueError()

class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags,self.title,self.in_title = {},'',False
    def handle_starttag(self,tag,attrs):
        d=dict(attrs)
        if tag=='title': self.in_title=True
        if tag=='link' and 'icon' in (d.get('rel') or '').lower().split() and d.get('href'):
            self.tags.setdefault('favicon',d['href'])
        if tag=='meta' and d.get('content'):
            self.tags[(d.get('property') or d.get('name') or '').lower()] = d['content'].strip()
    def handle_data(self,text):
        if self.in_title: self.title+=text
    def handle_endtag(self,tag):
        if tag=='title': self.in_title=False

def preview(address):
    deadline=time.monotonic()+8
    final,headers,body=fetch_public(address,deadline,384000)
    if headers.get_content_type() not in ('text/html','application/xhtml+xml'): return {}
    parser=Metadata()
    parser.feed(body.decode(headers.get_content_charset() or 'utf-8','replace'))
    tags=parser.tags
    out={'title':(tags.get('og:title') or tags.get('twitter:title') or parser.title).strip()[:200],
         'description':(tags.get('og:description') or tags.get('description') or '')[:420]}
    image=tags.get('og:image') or tags.get('twitter:image')
    if image:
        try:
            _,h,raw=fetch_public(urljoin(final,image),deadline,1500001)
            mime=h.get_content_type()
            if len(raw)<=1500000 and mime in ('image/jpeg','image/webp','image/png'):
                out['photo']='data:'+mime+';base64,'+base64.b64encode(raw).decode()
        except (OSError,ValueError,http.client.HTTPException): pass
    if tags.get('favicon') and time.monotonic()<deadline-1:
        try:
            _,h,raw=fetch_public(urljoin(final,tags['favicon']),deadline,96001)
            mime=h.get_content_type()
            if len(raw)<=96000 and mime in ('image/png','image/jpeg','image/webp','image/x-icon','image/vnd.microsoft.icon'):
                out['icon']='data:'+mime+';base64,'+base64.b64encode(raw).decode()
        except (OSError,ValueError,http.client.HTTPException): pass
    return out


# --- Server-side transcription (sherpa-onnx Paraformer, on demand) ---
import subprocess, wave, contextlib
asr_dir=root/'asr'
asr_bin=asr_dir/'sherpa-onnx-vad-with-offline-asr'
asr_jobs={}
asr_lock=threading.Lock()
asr_sem=threading.BoundedSemaphore(1)

def wav_duration(path):
    try:
        with contextlib.closing(wave.open(str(path))) as w:
            return w.getnframes()/max(1,w.getframerate())
    except Exception:
        return 0

def parse_asr_output(text,duration):
    segments=[]
    for line in text.splitlines():
        line=line.strip()
        if not line: continue
        # JSON result lines
        if line.startswith('{'):
            try:
                obj=json.loads(line)
            except ValueError:
                obj=None
            if isinstance(obj,dict) and obj.get('text'):
                segments.append({'start':round(float(obj.get('start',0)),2),
                                 'end':round(float(obj.get('end',duration)),2),
                                 'text':str(obj['text']).strip()})
                continue
        m=re.match(r'^(\d+(?:\.\d+)?)\s*(?:--|-|~|to)\s*(\d+(?:\.\d+)?)\s*[:：]\s*(.+)$',line)
        if m and m.group(3).strip():
            segments.append({'start':round(float(m.group(1)),2),'end':round(float(m.group(2)),2),'text':m.group(3).strip()})
    if segments:
        return [s for s in segments if s['text']]
    # Fallback: last non-config plain line as whole transcript
    plain=[l.strip() for l in text.splitlines() if l.strip() and not l.startswith(('/','Offline','Vad','--')) and '=' not in l.split(' ')[0]]
    if plain:
        body=max(plain,key=len)
        if len(body)>1:
            return [{'start':0,'end':round(duration,2),'text':body}]
    return []

def run_transcribe(aid):
    job=asr_jobs[aid]
    with asr_sem:
        job['state']='running'; job['started']=time.monotonic()
        path=attach_dir/aid
        duration=wav_duration(path)
        job['duration']=duration
        try:
            if not asr_bin.is_file():
                raise RuntimeError('转写模型未部署到服务器')
            cmd=[str(asr_bin),
                 '--silero-vad-model='+str(asr_dir/'silero_vad.onnx'),
                 '--paraformer='+str(asr_dir/'model.int8.onnx'),
                 '--tokens='+str(asr_dir/'tokens.txt'),
                 '--num-threads=2',str(path)]
            env=dict(os.environ,LD_LIBRARY_PATH=str(asr_dir/'lib'))
            proc=subprocess.run(cmd,capture_output=True,text=True,timeout=max(180,duration*15+60),env=env)
            out=(proc.stdout or '')+'\n'+(proc.stderr or '')
            segments=parse_asr_output(proc.stdout or '',duration)
            if proc.returncode!=0 and not segments:
                raise RuntimeError('识别进程失败（code %s）'%proc.returncode)
            job.update(state='done',progress=1,segments=segments)
        except subprocess.TimeoutExpired:
            job.update(state='error',error='转写超时')
        except Exception as e:
            job.update(state='error',error=str(e)[:200])

MAPBOX_POOL=queue.Queue(maxsize=8)
_prune_lock=threading.Lock(); _prune_last=[0]
def prune_mapbox_cache(cdir,cap=512*1024*1024):
    now=time.time()
    if now-_prune_last[0]<3600 or not _prune_lock.acquire(False): return
    _prune_last[0]=now
    try:
        files=sorted((f for f in cdir.iterdir() if not f.name.endswith('.json')),
                     key=lambda f:f.stat().st_mtime)
        total=sum(f.stat().st_size for f in files)
        for f in files:
            if total<=cap: break
            total-=f.stat().st_size
            f.unlink(missing_ok=True)
            (cdir/(f.name+'.json')).unlink(missing_ok=True)
    except OSError: pass
    finally: _prune_lock.release()

class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def send(self, status, value, mime='application/json', cache='no-store', encoding=None):
        raw = value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False).encode()
        if encoding is None and len(raw)>2048 and 'gzip' in self.headers.get('Accept-Encoding','') \
           and mime.split(';')[0] in ('application/json','text/html','text/javascript','text/css','application/manifest+json','image/svg+xml'):
            raw=gzip.compress(raw,compresslevel=6); encoding='gzip'
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control',cache)
        if encoding:
            self.send_header('Content-Encoding',encoding)
            self.send_header('Vary','Accept-Encoding')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; worker-src 'self' blob:; child-src blob:; connect-src 'self' https:; img-src 'self' data: blob: https:; media-src 'self' https: blob:; frame-src 'self' https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(raw)



    def upload_attachment(self):
        if self.headers.get('X-Folio-Format')!='2': return self.send(400,None)
        try:
            n=int(self.headers.get('Content-Length','-1'))
        except ValueError:
            return self.send(400,None)
        if n<0: return self.send(411,None)
        raw_name=parse_qs(urlsplit(self.path).query).get('name',['file'])[0]
        name=os.path.basename(raw_name.replace('\\','/')).strip() or 'file'
        name=''.join(ch for ch in name if ch not in '\x00\r\n')[:255] or 'file'
        mime=(self.headers.get('Content-Type') or 'application/octet-stream')[:200]
        aid=uuid.uuid4().hex
        tmp=attach_dir/(aid+'.tmp'); final=attach_dir/aid
        remaining=n
        try:
            with open(tmp,'wb') as out:
                while remaining>0:
                    chunk=self.rfile.read(min(262144,remaining))
                    if not chunk: raise IOError('short body')
                    out.write(chunk); remaining-=len(chunk)
            os.replace(tmp,final)
            with closing(sqlite3.connect(db)) as c:
                c.execute('INSERT INTO attachments VALUES(?,?,?,?)',(aid,name,mime,n)); c.commit()
        except (OSError,sqlite3.Error):
            tmp.unlink(missing_ok=True); final.unlink(missing_ok=True)
            return self.send(500,None)
        return self.send(200,dict(id=aid,name=name,mime=mime,size=n))

    def do_DELETE(self):
        m=re.fullmatch(r'/attachments/([a-f0-9]{32})',self.path)
        if not m or self.headers.get('X-Folio-Format')!='2': return self.send(404,None)
        with closing(sqlite3.connect(db)) as c:
            c.execute('DELETE FROM attachments WHERE id=?',(m.group(1),)); c.commit()
        (attach_dir/m.group(1)).unlink(missing_ok=True)
        return self.send(200,dict(ok=True))

    def do_POST(self):
        if self.path=='/preview':
            if self.headers.get('X-Folio-Format')!='2': return self.send(400,{})
            if not slots.acquire(False): return self.send(429,{})
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=8192: return self.send(400,{})
                result=preview(self.rfile.read(size).decode())
            except (OSError,ValueError,LookupError,http.client.HTTPException):
                result={}
            finally:
                slots.release()
            return self.send(200,result)
        if self.path=='/transcribe':
            if self.headers.get('X-Folio-Format')!='2': return self.send(400,dict(error='bad format'))
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=4096: raise ValueError
                aid=json.loads(self.rfile.read(size)).get('aid','')
                if not re.fullmatch(r'[a-f0-9]{32}',aid or ''): raise ValueError
            except (ValueError,TypeError,AttributeError):
                return self.send(400,dict(error='bad aid'))
            if not (attach_dir/aid).is_file(): return self.send(404,dict(error='录音文件不存在'))
            if not asr_bin.is_file(): return self.send(503,dict(error='转写模型未部署到服务器'))
            with asr_lock:
                job=asr_jobs.get(aid)
                if not job or job['state'] in ('done','error'):
                    if job and job['state']=='done':
                        return self.send(200,dict(state='done',progress=1,segments=job.get('segments',[])))
                    asr_jobs[aid]=dict(state='queued',progress=0,segments=[],queued=time.monotonic())
                    threading.Thread(target=run_transcribe,args=(aid,),daemon=True).start()
                    job=asr_jobs[aid]
            return self.send(202,dict(state=job['state'],progress=job.get('progress',0)))
        if self.path.startswith('/attachments'):
            return self.upload_attachment()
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


    def send_asset(self,rel,mime):
        a=ASSETS.get(rel)
        if not a: return self.send(404,None)
        q=parse_qs(urlsplit(self.path).query)
        cache=('public, max-age=31536000, immutable' if q.get('v',[''])[0]==a['hash']
               else 'public, max-age=300')
        if 'gzip' in self.headers.get('Accept-Encoding',''):
            return self.send(200,a['gz'],mime,cache,encoding='gzip')
        return self.send(200,a['raw'],mime,cache)

    def mapbox_proxy(self,rest):
        # 浏览器直连 api.mapbox.com 在部分网络下不通（瓦片加载失败），
        # 由服务端转发 Mapbox 样式/瓦片/字体/逆编码，浏览器只连本站。
        # 瓦片/字体/样式走磁盘缓存 + 上游连接池复用 + gzip 透传，
        # 响应带长缓存头让浏览器与 Cloudflare 边缘都缓存。
        if not re.fullmatch(r'(styles|v4|fonts|geocoding)/[A-Za-z0-9_.,/@%+=()-]+',rest):
            return self.send(404,None)
        query=urlsplit(self.path).query
        params=[p for p in query.split('&') if p and not p.startswith('access_token=')]
        kind=rest.split('/')[0]
        ttl={'v4':604800,'fonts':604800,'styles':86400}.get(kind,0)
        cache_hdr=('public, max-age=%d, s-maxage=%d, immutable'%(ttl,ttl) if ttl
                   else 'public, max-age=300')
        key=hashlib.sha256((rest+'?'+'&'.join(sorted(params))).encode()).hexdigest()
        cdir=data/'mapbox-cache'; cbody=cdir/key; cmeta=cdir/(key+'.json')
        accept_gzip='gzip' in self.headers.get('Accept-Encoding','')
        def serve_cached():
            try:
                meta=json.loads(cmeta.read_text()); raw=cbody.read_bytes()
            except (OSError,ValueError):
                return False
            enc=meta.get('encoding')
            if enc=='gzip' and not accept_gzip:
                raw=gzip.decompress(raw); enc=None
            self.send(200,raw,meta.get('mime','application/octet-stream'),cache_hdr,encoding=enc)
            return True
        if ttl and cbody.is_file() and cmeta.is_file() \
           and time.time()-cbody.stat().st_mtime<ttl:
            if serve_cached(): return
        token=os.environ.get('MAPBOX_TOKEN','').strip()
        if not token:
            f=data/'mapbox_token'
            token=f.read_text().strip() if f.is_file() else ''
        if not token: return self.send(503,dict(error='mapbox token not configured'))
        path='/'+rest+'?'+'&'.join(params+['access_token='+quote(token,safe='')])
        raw=mime=enc=None; status=502
        for attempt in range(2):
            conn=None
            try:
                try: conn=MAPBOX_POOL.get_nowait()
                except queue.Empty:
                    conn=http.client.HTTPSConnection('api.mapbox.com',443,timeout=20,
                        context=ssl.create_default_context())
                conn.request('GET',path,headers={'User-Agent':'Frotion/1.1 map proxy',
                    'Accept-Encoding':'gzip','Connection':'keep-alive'})
                with conn.getresponse() as res:
                    raw=res.read(16*1024*1024); status=res.status
                    mime=res.getheader('Content-Type','application/octet-stream').split(';')[0]
                    enc=res.getheader('Content-Encoding')
                    reusable=not res.will_close
                if reusable:
                    try: MAPBOX_POOL.put_nowait(conn)
                    except queue.Full: conn.close()
                else: conn.close()
                break
            except Exception:
                if conn:
                    try: conn.close()
                    except Exception: pass
                raw=None
        if raw is None:
            if ttl and serve_cached(): return  # stale-if-error
            return self.send(502,dict(error='mapbox upstream unreachable'))
        if ttl and status==200:
            try:
                cdir.mkdir(exist_ok=True)
                tmp=cdir/(key+'.tmp'+str(threading.get_ident()))
                tmp.write_bytes(raw); os.replace(tmp,cbody)
                cmeta.write_text(json.dumps(dict(mime=mime,encoding=enc)))
                prune_mapbox_cache(cdir)
            except OSError: pass
        if enc=='gzip' and not accept_gzip:
            raw=gzip.decompress(raw); enc=None
        return self.send(status,raw,mime,cache_hdr if status==200 else 'no-store',encoding=enc)

    def do_GET(self):
        if self.path.startswith('/mapbox-api/'):
            return self.mapbox_proxy(urlsplit(self.path).path[len('/mapbox-api/'):])
        tm=re.fullmatch(r'/transcribe/([a-f0-9]{32})',self.path)
        if tm:
            job=asr_jobs.get(tm.group(1))
            if not job: return self.send(200,dict(state='none',progress=0,segments=[]))
            progress=job.get('progress',0)
            if job['state']=='running':
                elapsed=time.monotonic()-job.get('started',time.monotonic())
                expected=max(6,(job.get('duration') or 10)*0.8)
                progress=min(0.95,0.05+elapsed/expected*0.9)
            return self.send(200,dict(state=job['state'],progress=round(progress,3),
                                      segments=job.get('segments',[]),error=job.get('error','')))
        m=re.fullmatch(r'/attachments/([a-f0-9]{32})(\?inline=1)?',self.path)
        if m:
            with closing(sqlite3.connect(db)) as c:
                row=c.execute('SELECT name,size,mime FROM attachments WHERE id=?',(m.group(1),)).fetchone()
            path=attach_dir/m.group(1)
            if not row or not path.is_file(): return self.send(404,None)
            name,size,mime=row
            inline=bool(m.group(2))
            safe={'video/mp4','video/webm','video/quicktime','video/x-m4v','audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/ogg','audio/flac','audio/aac','audio/webm','application/pdf','image/png','image/jpeg','image/gif','image/webp'}
            ext_mime={'.mp4':'video/mp4','.m4v':'video/x-m4v','.mov':'video/quicktime','.webm':'video/webm','.mp3':'audio/mpeg','.m4a':'audio/mp4','.wav':'audio/wav','.ogg':'audio/ogg','.flac':'audio/flac','.aac':'audio/aac','.pdf':'application/pdf'}
            if inline and mime not in safe:
                mime=ext_mime.get(os.path.splitext(name)[1].lower(),'application/octet-stream')
                if mime=='application/octet-stream': inline=False
            start,end=0,size-1
            rng=re.fullmatch(r'bytes=(\d*)-(\d*)',self.headers.get('Range',''))
            partial=bool(inline and rng and (rng.group(1) or rng.group(2)))
            if partial:
                if rng.group(1): start=int(rng.group(1))
                if rng.group(2): end=min(int(rng.group(2)),size-1)
                if not rng.group(1): start=max(0,size-int(rng.group(2)))
                if start>end or start>=size:
                    self.send_response(416)
                    self.send_header('Content-Range',f'bytes */{size}')
                    self.end_headers();return
            length=max(0,end-start+1) if size else 0
            self.send_response(206 if partial else 200)
            self.send_header('Content-Type',mime if inline else 'application/octet-stream')
            self.send_header('Content-Length',str(length))
            self.send_header('Content-Disposition',("inline" if inline else "attachment")+"; filename*=UTF-8''"+quote(name))
            self.send_header('Accept-Ranges','bytes')
            if partial: self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Security-Policy',"default-src 'none'; sandbox")
            self.end_headers()
            with open(path,'rb') as f:
                f.seek(start); remaining=length
                while remaining>0:
                    chunk=f.read(min(262144,remaining))
                    if not chunk: break
                    self.wfile.write(chunk); remaining-=len(chunk)
            return
        if urlsplit(self.path).path in ('/mapbox/mapbox-gl.js','/mapbox/mapbox-gl.css'):
            mime='text/javascript' if urlsplit(self.path).path.endswith('.js') else 'text/css'
            return self.send_asset(urlsplit(self.path).path[1:],mime)
        km=re.fullmatch(r'/katex/(katex\.min\.css|fonts/[A-Za-z0-9_.-]+\.(woff2|woff|ttf))',self.path)
        if km:
            target=root/'public'/'katex'/km.group(1)
            if not target.is_file(): return self.send(404,None)
            mime='text/css' if km.group(1).endswith('.css') else 'font/'+km.group(2)
            if km.group(1)=='katex.min.css': return self.send_asset('katex/katex.min.css',mime)
            return self.send(200,target.read_bytes(),mime,'public, max-age=31536000, immutable')
        if re.fullmatch('/media/[a-f0-9]{64}',self.path):
            with closing(sqlite3.connect(db)) as c:
                row=c.execute('SELECT data,mime FROM media WHERE id=?',(self.path[7:],)).fetchone()
            if not row: return self.send(404,None)
            return self.send(200,*row)
        if re.fullmatch(r'/covers/(cover|thumb)-(0[1-9]|[1-9][0-9]|100)\.jpg',self.path):
            return self.send(200,(root/'public'/self.path[1:]).read_bytes(),'image/jpeg','public, max-age=31536000, immutable')
        if self.path=='/favicon.ico':
            icon=root/'public'/'icons'/'icon-192.png'
            return self.send(200,icon.read_bytes(),'image/png','public, max-age=604800') if icon.is_file() else self.send(204,b'')
        if re.fullmatch(r'/icons/icon-(192|512)\.png',self.path):
            return self.send(200,(root/'public'/self.path[1:]).read_bytes(),'image/png','public, max-age=604800, immutable')
        _path=urlsplit(self.path).path
        if _path=='/':
            if 'gzip' in self.headers.get('Accept-Encoding',''):
                return self.send(200,INDEX['gz'],'text/html; charset=utf-8','no-cache',encoding='gzip')
            return self.send(200,INDEX['raw'],'text/html; charset=utf-8','no-cache')
        files={'/app.js':('app.js','text/javascript'),'/style.css':('style.css','text/css'),'/manifest.webmanifest':('manifest.webmanifest','application/manifest+json'),'/sw.js':('sw.js','text/javascript')}
        if _path in files:
            name,mime=files[_path]
            if name=='sw.js': return self.send_asset(name,mime) if False else self.send(200,ASSETS[name]['gz'] if 'gzip' in self.headers.get('Accept-Encoding','') else ASSETS[name]['raw'],mime,'no-cache',encoding='gzip' if 'gzip' in self.headers.get('Accept-Encoding','') else None)
            return self.send_asset(name,mime)
        if self.path=='/map-config':
            token=os.getenv('MAPBOX_TOKEN','').strip()
            if not token:
                f=data/'mapbox_token'
                token=f.read_text().strip() if f.is_file() else ''
            return self.send(200,dict(token=token))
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
