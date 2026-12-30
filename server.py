import json, os, sqlite3, gzip, hashlib, re, shutil, uuid, hmac, secrets, html
from datetime import datetime, timezone, timedelta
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
    c.execute('CREATE TABLE IF NOT EXISTS watch_uploads(hash TEXT PRIMARY KEY, aid TEXT, page TEXT, date TEXT, text TEXT, created INTEGER)')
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
         'katex/katex.min.css')
        if (root/'public'/rel).is_file()}
for _chunk in (root/'public').glob('chunk-*.js'):
    ASSETS[_chunk.name]=_asset(_chunk.name)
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

# --- Apple Watch 随时记 upload ---
workspace_lock=threading.Lock()
watch_lock=threading.Lock()
SHANGHAI=timezone(timedelta(hours=8))

def watch_key():
    key=os.environ.get('WATCH_KEY','').strip()
    if key: return key
    f=data/'watch_key'
    if f.is_file():
        key=f.read_text().strip()
        if key: return key
    key=secrets.token_urlsafe(24)
    f.write_text(key+'\n')
    try: os.chmod(f,0o600)
    except OSError: pass
    return key

def transcribe_path(path):
    """Synchronous sherpa-onnx transcription of a 16k mono wav. Returns segments."""
    if not asr_bin.is_file():
        raise RuntimeError('转写模型未部署到服务器')
    duration=wav_duration(path)
    cmd=[str(asr_bin),
         '--silero-vad-model='+str(asr_dir/'silero_vad.onnx'),
         '--paraformer='+str(asr_dir/'model.int8.onnx'),
         '--tokens='+str(asr_dir/'tokens.txt'),
         '--num-threads=2',str(path)]
    env=dict(os.environ,LD_LIBRARY_PATH=str(asr_dir/'lib'))
    with asr_sem:
        proc=subprocess.run(cmd,capture_output=True,text=True,
                            timeout=max(180,duration*15+60),env=env)
    segments=parse_asr_output(proc.stdout or '',duration)
    if proc.returncode!=0 and not segments:
        raise RuntimeError('识别进程失败（code %s）'%proc.returncode)
    return segments,duration

def wav_peaks(path,buckets=72):
    try:
        with contextlib.closing(wave.open(str(path))) as w:
            frames=w.readframes(w.getnframes())
            width=w.getsampwidth(); chans=w.getnchannels()
        if width!=2 or not frames: return [0.15]*buckets
        import array
        samples=array.array('h'); samples.frombytes(frames[:len(frames)//2*2])
        if chans>1: samples=samples[::chans]
        peaks=[]; step=max(1,len(samples)//buckets)
        for i in range(0,len(samples),step):
            chunk=samples[i:i+step]
            peaks.append(round(max(abs(s) for s in chunk)/32768,2) if chunk else 0.04)
        return (peaks+[0.04]*buckets)[:buckets]
    except Exception:
        return [0.15]*buckets

def convert_to_wav16k(src,dst):
    ffmpeg=shutil.which('ffmpeg') or ('/usr/bin/ffmpeg' if os.path.exists('/usr/bin/ffmpeg') else None)
    if not ffmpeg:
        raise RuntimeError('服务器未部署 ffmpeg，无法解码该音频格式')
    proc=subprocess.run([ffmpeg,'-v','error','-y','-i',str(src),
                         '-ac','1','-ar','16000','-af','dynaudnorm=f=150:g=15',
                         '-c:a','pcm_s16le','-f','wav',str(dst)],
                        capture_output=True,text=True,timeout=600)
    if proc.returncode!=0 or not dst.is_file() or dst.stat().st_size<100:
        raise RuntimeError('音频解码失败：'+(proc.stderr or '')[:160])

def _uid():
    return secrets.token_hex(12)

MAPBOX_POOL=queue.Queue(maxsize=8)
def mapbox_token():
    token=os.environ.get('MAPBOX_TOKEN','').strip()
    if token: return token
    f=data/'mapbox_token'
    return f.read_text().strip() if f.is_file() else ''

def _place_name(feats):
    if not feats: return ''
    f=feats[0]; ctx=f.get('context') or []
    city=next((c.get('text','') for c in ctx
               if str(c.get('id','')).startswith('place')), '') or \
         next((c.get('text','') for c in ctx
               if str(c.get('id','')).startswith('region')), '')
    district=(f.get('text','') if any(t in ('district','locality')
              for t in f.get('place_type') or []) else '') or \
             next((c.get('text','') for c in ctx
                   if str(c.get('id','')).startswith(('district','locality'))), '')
    return ' '.join(x for x in (city,district) if x) or f.get('text','') or ''

def reverse_place(lat,lng):
    """Mapbox 逆地理编码到市+区；失败返回空名，绝不阻塞上传。

    连接池里的 keep-alive 连接可能已被上游悄悄关闭，首次请求会直接
    抛错；旧实现不重试，于是地点名为空、前端回退显示经纬度。
    这里重试三次：先用池中连接，失败后一律换新连接。"""
    name=''
    token=mapbox_token()
    if token:
        path=('/geocoding/v5/mapbox.places/%s,%s.json'
              '?language=zh&limit=1&types=district,locality,place&access_token=%s'
              %(lng,lat,quote(token,safe='')))
        for attempt in range(3):
            conn=None
            try:
                if attempt==0:
                    try: conn=MAPBOX_POOL.get_nowait()
                    except queue.Empty: conn=None
                if conn is None:
                    conn=http.client.HTTPSConnection('api.mapbox.com',443,timeout=20,
                        context=ssl.create_default_context())
                conn.request('GET',path,headers={'User-Agent':'Frotion/1.1 geocoding',
                    'Accept-Encoding':'gzip','Connection':'keep-alive'})
                with conn.getresponse() as res:
                    raw=res.read(1024*1024); status=res.status
                    enc=res.getheader('Content-Encoding'); reusable=not res.will_close
                if reusable:
                    try: MAPBOX_POOL.put_nowait(conn)
                    except queue.Full: conn.close()
                else: conn.close()
                conn=None
                if status==200:
                    if enc=='gzip': raw=gzip.decompress(raw)
                    name=_place_name(json.loads(raw).get('features') or [])
                    if name: break
                else:
                    print('reverse_place: mapbox status',status,flush=True)
            except Exception as e:
                print('reverse_place: attempt',attempt,type(e).__name__,flush=True)
                if conn:
                    try: conn.close()
                    except Exception: pass
    return {'lat':round(lat,6),'lng':round(lng,6),'name':name,
            'city':name.split(' ')[0] if name else ''}

def _distance_m(a,b):
    import math
    r=6371000; rad=math.radians
    dlat=rad(b['lat']-a['lat']); dlng=rad(b['lng']-a['lng'])
    h=math.sin(dlat/2)**2+math.cos(rad(a['lat']))*math.cos(rad(b['lat']))*math.sin(dlng/2)**2
    return 2*r*math.asin(math.sqrt(h))

def _doc_text(node):
    if not isinstance(node,dict): return ''
    if node.get('type')=='text': return str(node.get('text') or '')
    return ''.join(_doc_text(c) for c in node.get('content') or [])

def backfill_places():
    """启动时修复存量地点：空地名重新逆编码，录音时间行补 📍市 区。

    只动 places 里 name 为空的条目和紧跟 recordBlock 的 HH:MM 时间段；
    逆编码在锁外做，写回时复核 rev，冲突就放弃（下次启动再补）。"""
    try:
        with closing(sqlite3.connect(db)) as c:
            rev,raw=c.execute('SELECT rev,body FROM workspace WHERE id=1').fetchone()
        body=json.loads(raw) if raw and raw!='null' else None
        if not isinstance(body,dict) or not isinstance(body.get('pages'),list): return
        coords={}
        for p in body['pages']:
            if not isinstance(p,dict): continue
            for pl in p.get('places') or []:
                if isinstance(pl,dict) and not pl.get('name') \
                   and isinstance(pl.get('lat'),(int,float)) \
                   and isinstance(pl.get('lng'),(int,float)):
                    coords[(round(pl['lat'],6),round(pl['lng'],6))]=None
        resolved={}
        for lat,lng in list(coords)[:50]:
            got=reverse_place(lat,lng)
            if got.get('name'): resolved[(lat,lng)]=got
        with workspace_lock, closing(sqlite3.connect(db)) as c:
            c.execute('BEGIN IMMEDIATE')
            cur_rev,raw=c.execute('SELECT rev,body FROM workspace WHERE id=1').fetchone()
            if cur_rev!=rev:
                c.rollback(); return
            body=json.loads(raw)
            changed=False
            for p in body.get('pages') or []:
                if not isinstance(p,dict): continue
                places=[pl for pl in p.get('places') or [] if isinstance(pl,dict)]
                for pl in places:
                    if not pl.get('name') and isinstance(pl.get('lat'),(int,float)) \
                       and isinstance(pl.get('lng'),(int,float)):
                        got=resolved.get((round(pl['lat'],6),round(pl['lng'],6)))
                        if got:
                            pl['name']=got['name']; pl['city']=got['city']; changed=True
                named=[pl for pl in places if pl.get('name')]
                doc=p.get('doc')
                if not named or not isinstance(doc,dict) \
                   or not isinstance(doc.get('content'),list): continue
                content=doc['content']
                for i,node in enumerate(content[:-1]):
                    if not isinstance(node,dict) or node.get('type')!='paragraph': continue
                    nxt=content[i+1]
                    if not isinstance(nxt,dict) or nxt.get('type')!='recordBlock': continue
                    text=_doc_text(node).strip()
                    m=re.fullmatch(r'(\d{2}:\d{2})(?:\s*📍\s*([-\d.,\s]+))?',text)
                    if not m: continue
                    def gap(pl):
                        t=pl.get('t')
                        if not isinstance(t,(int,float)): return 10**9
                        hm=datetime.fromtimestamp(t/1000,SHANGHAI).strftime('%H:%M')
                        a=int(m.group(1)[:2])*60+int(m.group(1)[3:])
                        b=int(hm[:2])*60+int(hm[3:])
                        return abs(a-b)
                    best=min(named,key=gap)
                    label='  📍'+best['name']
                    if text.endswith(best['name']): continue
                    head=[{'type':'text','text':m.group(1),'marks':[{'type':'bold'}]},
                          {'type':'text','text':label}]
                    node['content']=head; changed=True
            if changed:
                c.execute('UPDATE workspace SET rev=rev+1,body=? WHERE id=1 AND rev=?',
                          (json.dumps(body,ensure_ascii=False),rev))
                c.commit()
                print('backfill_places: fixed, rev',rev+1,flush=True)
            else:
                c.rollback()
    except Exception as e:
        print('backfill_places:',type(e).__name__,flush=True)


# 健康指标：(key, 中文名, 单位, 小数位, 别名, 换算)
# 换算把快捷指令可能传来的原始单位归一到展示单位。
HEALTH_METRICS=[
    ('steps','步数','步',0,('step_count','步数'),lambda v:v),
    ('distance_km','距离','km',2,('distance','distanceKm','步行跑步距离','距离'),
     lambda v:v/1000 if v>100 else v),
    ('floors','爬楼','层',0,('flights','flights_climbed','爬楼','已爬楼层'),lambda v:v),
    ('active_energy','活动能量','kcal',0,('activeEnergy','active_kcal','活动能量','活动卡路里'),lambda v:v),
    ('exercise_minutes','锻炼','分钟',0,('exercise','exerciseMinutes','锻炼','锻炼分钟'),lambda v:v),
    ('stand_hours','站立','小时',0,('stand','standHours','站立','站立小时'),lambda v:v),
    ('sleep_hours','睡眠','小时',1,('sleep','sleepHours','睡眠','睡眠小时'),
     lambda v:v/3600 if v>48 else v),
    ('sleep_minutes','睡眠','小时',1,('sleepMinutes','睡眠分钟'),lambda v:v/60),
    ('resting_hr','静息心率','bpm',0,('restingHeartRate','resting_hr_bpm','静息心率'),lambda v:v),
    ('hrv','HRV','ms',0,('heart_rate_variability','hrv_ms','心率变异性'),lambda v:v),
    ('spo2','血氧','%',0,('blood_oxygen','oxygen_saturation','血氧','血氧饱和度'),
     lambda v:v*100 if v<=1 else v),
    ('respiratory_rate','呼吸频率','次/分',0,('respiratoryRate','呼吸频率'),lambda v:v),
    ('weight','体重','kg',1,('weight_kg','体重'),lambda v:v),
    ('body_fat','体脂','%',1,('bodyFat','body_fat_percent','体脂','体脂率'),
     lambda v:v*100 if v<=1 else v),
    ('wrist_temp','手腕温度','°C',1,('wristTemperature','手腕温度'),lambda v:v),
    ('heart_rate','心率','bpm',0,('heartRate','心率'),lambda v:v),
]

def _health_number(value):
    if isinstance(value,bool) or value is None: return None
    if isinstance(value,(int,float)):
        return float(value) if value==value and abs(value)!=float('inf') else None
    if isinstance(value,dict):
        for k in ('value','amount','quantity','数值'):
            if k in value: return _health_number(value[k])
        return None
    m=re.search(r'-?\d+(?:\.\d+)?',str(value).replace(',',''))
    return float(m.group()) if m else None

def normalize_health(payload):
    """JSON -> [(中文名, 数值字符串, 单位)]，按固定顺序，只收已知指标。"""
    if not isinstance(payload,dict): return []
    src={}
    for k,v in payload.items(): src[str(k)]=v
    nested=payload.get('metrics') or payload.get('health') or payload.get('data')
    if isinstance(nested,dict):
        for k,v in nested.items(): src.setdefault(str(k),v)
    rows=[]; seen=set()
    for key,label,unit,digits,aliases,convert in HEALTH_METRICS:
        if label in seen: continue
        raw=next((src[k] for k in (key,)+aliases if k in src),None)
        num=_health_number(raw)
        if num is None: continue
        num=convert(num)
        if num<0: continue
        text=('%.*f'%(digits,num)).rstrip('0').rstrip('.') if digits else str(round(num))
        rows.append((label,text,unit)); seen.add(label)
    return rows

def _health_table(rows):
    def cell(kind,v):
        para={'type':'paragraph','content':[{'type':'text','text':v}]} if v \
            else {'type':'paragraph'}
        return {'type':kind,'content':[para]}
    return {'type':'table','content':[
        {'type':'tableRow','content':[cell('tableHeader','指标'),
                                       cell('tableHeader','数值'),
                                       cell('tableHeader','单位')]}]+[
        {'type':'tableRow','content':[cell('tableCell',a),cell('tableCell',b),
                                       cell('tableCell',c)]} for a,b,c in rows]}

def _is_health_table(node):
    if not isinstance(node,dict) or node.get('type')!='table': return False
    content=node.get('content') or []
    if not content: return False
    head=[_doc_text(c).strip() for c in content[0].get('content') or []]
    return head==['指标','数值','单位']

def _health_rows_of(node):
    rows=[]
    for row in (node.get('content') or [])[1:]:
        cells=[_doc_text(c).strip() for c in row.get('content') or []]
        if len(cells)>=3 and cells[0]: rows.append(tuple(cells[:3]))
    return rows

def _watch_day(pages,date_str,edited):
    top=next((p for p in pages if isinstance(p,dict) and p.get('title')=='随时记'
              and not p.get('parent') and not p.get('trash')),None)
    if top is None:
        top={'id':_uid(),'parent':None,'title':'随时记','icon':'⌚',
             'doc':{'type':'doc','content':[{'type':'paragraph','content':[
                 {'type':'text','text':'Apple Watch 随时记，录音自动转文字，按日期归档。'}]}]},
             'edited':edited}
        pages.append(top)
    day=next((p for p in pages if isinstance(p,dict) and p.get('title')==date_str
              and p.get('parent')==top.get('id') and not p.get('trash')),None)
    if day is None:
        day={'id':_uid(),'parent':top.get('id'),'title':date_str,'icon':'🎙️',
             'doc':{'type':'doc','content':[]},'edited':edited,'attachments':[]}
        pages.append(day)
    return top,day

def upsert_watch_health(rows,date_str,now):
    """健康表格固定在日期子页顶部；重复上传合并更新，录音块留在下方。
    Caller must hold workspace_lock. Returns rev."""
    edited=int(now.timestamp()*1000)
    with closing(sqlite3.connect(db)) as c:
        c.execute('BEGIN IMMEDIATE')
        rev,raw=c.execute('SELECT rev,body FROM workspace WHERE id=1').fetchone()
        body=json.loads(raw) if raw and raw!='null' else None
        if not isinstance(body,dict) or not isinstance(body.get('pages'),list):
            body={'pages':[]}
        top,day=_watch_day(body['pages'],date_str,edited)
        doc=day.get('doc')
        if not isinstance(doc,dict) or not isinstance(doc.get('content'),list):
            doc={'type':'doc','content':[]}; day['doc']=doc
        content=doc['content']
        old_idx=next((i for i,n in enumerate(content) if _is_health_table(n)),None)
        merged={}
        if old_idx is not None:
            for label,value,unit in _health_rows_of(content[old_idx]):
                merged[label]=(label,value,unit)
            content.pop(old_idx)
        for label,value,unit in rows: merged[label]=(label,value,unit)
        order={label:i for i,(_,label,_,_,_,_) in enumerate(HEALTH_METRICS)}
        final=sorted(merged.values(),key=lambda r:order.get(r[0],99))
        content.insert(0,_health_table(final))
        day['edited']=edited; top['edited']=edited
        changed=c.execute('UPDATE workspace SET rev=rev+1,body=? WHERE id=1 AND rev=?',
                          (json.dumps(body,ensure_ascii=False),rev)).rowcount
        if not changed:
            c.rollback(); raise RuntimeError('工作区并发冲突，请重试')
        c.commit()
    return rev+1

def append_watch_record(aid,name,size,duration,peaks,segments,now,place=None):
    """Create 随时记 / YYYY-MM-DD pages as needed and append a record block.
    Caller must hold workspace_lock. Returns (date_str, rev)."""
    date_str=now.strftime('%Y-%m-%d'); time_str=now.strftime('%H:%M')
    edited=int(now.timestamp()*1000)
    with closing(sqlite3.connect(db)) as c:
        c.execute('BEGIN IMMEDIATE')
        rev,raw=c.execute('SELECT rev,body FROM workspace WHERE id=1').fetchone()
        body=json.loads(raw) if raw and raw!='null' else None
        if not isinstance(body,dict) or not isinstance(body.get('pages'),list):
            body={'pages':[]}
        top,day=_watch_day(body['pages'],date_str,edited)
        if place:
            if not isinstance(day.get('places'),list): day['places']=[]
            entry=dict(place,t=edited)
            last=day['places'][-1] if day['places'] else None
            # 逆编码偶发失败时，借用同日 500m 内已有的地名，时间行不裸奔
            if not entry.get('name'):
                near=[pl for pl in day['places']
                      if isinstance(pl,dict) and pl.get('name')
                      and _distance_m(pl,entry)<=500]
                if near:
                    entry['name']=near[-1]['name']
                    entry['city']=near[-1].get('city','')
            if not last or (entry.get('city') and last.get('city')
                            and entry['city']!=last['city']) or _distance_m(last,entry)>500:
                day['places'].append(entry)
                day['places']=day['places'][-200:]
            elif entry.get('name') and not last.get('name'):
                last['name']=entry['name']; last['city']=entry.get('city','')
            place=entry
        if not isinstance(day.get('attachments'),list): day['attachments']=[]
        if not any(isinstance(a,dict) and a.get('id')==aid for a in day['attachments']):
            day['attachments'].append({'id':aid,'name':name,'size':size,
                                       'mime':'audio/wav','kind':'record'})
        attrs={'aid':aid,'name':name,'size':size,
               'duration':round(duration,1),'peaks':json.dumps(peaks),
               'segments':json.dumps(segments,ensure_ascii=False),
               'status':'done' if segments else '','collapsed':False}
        doc=day.get('doc')
        if isinstance(doc,dict) and isinstance(doc.get('content'),list):
            head=[{'type':'text','text':time_str,'marks':[{'type':'bold'}]}]
            if place and place.get('name'):
                head.append({'type':'text','text':'  📍'+place['name']})
            doc['content'].append({'type':'paragraph','content':head})
            doc['content'].append({'type':'recordBlock','attrs':attrs})
            doc['content'].append({'type':'paragraph'})
        elif isinstance(doc,str):
            esc=lambda v: html.escape(str(v),quote=True)
            label=('  📍'+html.escape(place['name'])) if place and place.get('name') else ''
            day['doc']=doc+('<p><strong>'+time_str+'</strong>'+label+'</p>'
                '<div data-record data-aid="'+esc(aid)+'" data-name="'+esc(name)
                +'" data-duration="'+esc(attrs['duration'])
                +'" data-segments="'+esc(attrs['segments'])+'"></div><p></p>')
        else:
            head=[{'type':'text','text':time_str,'marks':[{'type':'bold'}]}]
            if place and place.get('name'):
                head.append({'type':'text','text':'  📍'+place['name']})
            day['doc']={'type':'doc','content':[
                {'type':'paragraph','content':head},
                {'type':'recordBlock','attrs':attrs},{'type':'paragraph'}]}
        day['edited']=edited; top['edited']=edited
        changed=c.execute('UPDATE workspace SET rev=rev+1,body=? WHERE id=1 AND rev=?',
                          (json.dumps(body,ensure_ascii=False),rev)).rowcount
        if not changed:
            c.rollback(); raise RuntimeError('工作区并发冲突，请重试')
        c.commit()
    return date_str,rev+1

class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def send(self, status, value, mime='application/json', cache='no-store', encoding=None, headers=None):
        raw = value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False).encode()
        if encoding is None and len(raw)>2048 and 'gzip' in self.headers.get('Accept-Encoding','') \
           and mime.split(';')[0] in ('application/json','text/html','text/javascript','text/css','application/manifest+json','image/svg+xml'):
            raw=gzip.compress(raw,compresslevel=6); encoding='gzip'
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(raw)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control',cache)
        for _k,_v in (headers or {}).items(): self.send_header(_k,_v)
        if encoding:
            self.send_header('Content-Encoding',encoding)
            self.send_header('Vary','Accept-Encoding')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'sha256-A/z8ExZaawBMDyUc9zi2o6U146XMjOkruGuasTehf8Q='; worker-src 'self' blob:; child-src blob:; connect-src 'self' https:; img-src 'self' data: blob: https:; media-src 'self' https: blob:; frame-src 'self' https:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        if getattr(self,'_head',False): return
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

    def watch_authorized(self):
        provided=(self.headers.get('X-Watch-Key') or
                  (self.headers.get('Authorization') or '').removeprefix('Bearer ')).strip()
        return bool(provided) and hmac.compare_digest(provided,watch_key())

    def watch_health(self):
        if not self.watch_authorized():
            self.close_connection=True
            return self.send(401,dict(ok=False,error='密钥不正确'))
        try:
            n=int(self.headers.get('Content-Length','-1'))
        except ValueError:
            return self.send(400,dict(ok=False,error='bad length'))
        if n<=0: return self.send(400,dict(ok=False,error='没有收到健康数据'))
        if n>65536:
            self.close_connection=True
            return self.send(413,dict(ok=False,error='健康数据过大（上限 64KB）'))
        raw=self.rfile.read(n)
        if len(raw)!=n: return self.send(400,dict(ok=False,error='上传中断'))
        try:
            payload=json.loads(raw.decode('utf-8'))
        except (UnicodeDecodeError,ValueError):
            return self.send(400,dict(ok=False,error='请求正文不是 JSON'))
        rows=normalize_health(payload)
        if not rows:
            return self.send(400,dict(ok=False,error='没有可识别的健康指标'))
        now=datetime.now(SHANGHAI)
        date_str=str(payload.get('date') or now.strftime('%Y-%m-%d')).strip()
        try:
            datetime.strptime(date_str,'%Y-%m-%d')
        except ValueError:
            return self.send(400,dict(ok=False,error='date 格式应为 YYYY-MM-DD'))
        try:
            with workspace_lock:
                rev=upsert_watch_health(rows,date_str,now)
        except Exception as e:
            return self.send(500,dict(ok=False,error=str(e)[:200]))
        text='；'.join('%s %s%s'%r for r in rows)
        return self.send(200,dict(ok=True,page='随时记',date=date_str,
                                  metrics=len(rows),text=text,rev=rev))

    def watch_upload(self):
        if not self.watch_authorized():
            self.close_connection=True
            return self.send(401,dict(ok=False,error='密钥不正确'))
        try:
            n=int(self.headers.get('Content-Length','-1'))
        except ValueError:
            return self.send(400,dict(ok=False,error='bad length'))
        if n<=0: return self.send(400,dict(ok=False,error='没有收到音频文件'))
        if n>64*1024*1024:
            self.close_connection=True
            return self.send(413,dict(ok=False,error='录音文件过大（上限 64MB）'))
        raw=self.rfile.read(n)
        if len(raw)!=n: return self.send(400,dict(ok=False,error='上传中断'))
        query=parse_qs(urlsplit(self.path).query)
        name=query.get('name',[''])[0]
        def _coord(header,*keys):
            raw=self.headers.get(header) or next((query[k][0] for k in keys if query.get(k)),'')
            try: return float(str(raw).strip())
            except (TypeError,ValueError): return None
        lat=_coord('X-Lat','lat','latitude'); lng=_coord('X-Lon','lon','lng','longitude')
        if lat is None: lat=_coord('X-Latitude')
        if lng is None: lng=_coord('X-Lng')
        place=None
        if lat is not None and lng is not None and -90<=lat<=90 and -180<=lng<=180 \
           and not (lat==0 and lng==0):
            place=reverse_place(lat,lng)
        ctype=self.headers.get('Content-Type') or ''
        if ctype.lower().startswith('multipart/form-data'):
            m=re.search(r'boundary="?([^";]+)"?',ctype)
            if not m: return self.send(400,dict(ok=False,error='multipart 格式不正确'))
            boundary=('--'+m.group(1)).encode()
            found=None
            for part in raw.split(boundary):
                head,sep,payload=part.partition(b'\r\n\r\n')
                if not sep or b'filename=' not in head: continue
                fm=re.search(rb'filename="([^"]*)"',head)
                if fm and not name: name=fm.group(1).decode('utf-8','replace')
                found=payload[:-2] if payload.endswith(b'\r\n') else payload
                break
            if not found: return self.send(400,dict(ok=False,error='multipart 里没有文件'))
            raw=found
        digest=hashlib.sha256(raw).hexdigest()
        with closing(sqlite3.connect(db)) as c:
            row=c.execute('SELECT aid,date,text FROM watch_uploads WHERE hash=?',(digest,)).fetchone()
        if row:
            return self.send(200,dict(ok=True,duplicate=True,page='随时记',
                                      date=row[1],text=row[2] or ''))
        ext=os.path.splitext(name)[1].lower()
        if ext not in ('.m4a','.wav','.mp3','.aac','.ogg','.flac','.webm','.caf','.aiff'):
            ext='.m4a' if raw[4:8]==b'ftyp' else '.wav' if raw[:4]==b'RIFF' else '.m4a'
        now=datetime.now(SHANGHAI)
        stamp=now.strftime('%Y-%m-%d %H:%M')
        aid=uuid.uuid4().hex
        src=attach_dir/(aid+'.src'+ext); wav=attach_dir/aid
        segments=[]; duration=0; warn=''
        try:
            src.write_bytes(raw)
            try:
                convert_to_wav16k(src,wav)
            except Exception as e:
                if ext=='.wav':
                    shutil.copyfile(src,wav)
                else:
                    raise
            duration=wav_duration(wav)
            if duration<=0: raise RuntimeError('音频时长为 0')
            try:
                segments,duration=transcribe_path(wav)
            except Exception as e:
                warn='转写失败：'+str(e)[:160]
            peaks=wav_peaks(wav)
            rec_name='随时记 '+stamp+'.wav'; size=wav.stat().st_size
            text='\n'.join(s['text'] for s in segments)
            with watch_lock:
                with closing(sqlite3.connect(db)) as c:
                    row=c.execute('SELECT aid,date,text FROM watch_uploads WHERE hash=?',(digest,)).fetchone()
                if row:
                    wav.unlink(missing_ok=True)
                    return self.send(200,dict(ok=True,duplicate=True,page='随时记',
                                              date=row[1],text=row[2] or ''))
                with workspace_lock:
                    date_str,rev=append_watch_record(aid,rec_name,size,duration,peaks,segments,now,place)
                    with closing(sqlite3.connect(db)) as c:
                        c.execute('INSERT INTO attachments VALUES(?,?,?,?)',
                                  (aid,rec_name,'audio/wav',size))
                        c.execute('INSERT INTO watch_uploads VALUES(?,?,?,?,?,?)',
                                  (digest,aid,'随时记',date_str,text,int(now.timestamp())))
                        c.commit()
            return self.send(200,dict(ok=True,duplicate=False,page='随时记',date=date_str,
                                      time=now.strftime('%H:%M'),text=text,
                                      duration=round(duration,1),warning=warn,
                                      place=(place or {}).get('name',''),
                                      lat=(place or {}).get('lat'),
                                      lon=(place or {}).get('lng')))
        except Exception as e:
            wav.unlink(missing_ok=True)
            return self.send(422,dict(ok=False,error=str(e)[:200]))
        finally:
            src.unlink(missing_ok=True)

    def do_POST(self):
        if urlsplit(self.path).path=='/api/watch-upload':
            return self.watch_upload()
        if urlsplit(self.path).path=='/api/watch-health':
            return self.watch_health()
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
        cache=('public, max-age=31536000, immutable' if q.get('v',[''])[0]==a['hash'] or rel.startswith('chunk-')
               else 'public, max-age=300')
        if 'gzip' in self.headers.get('Accept-Encoding',''):
            return self.send(200,a['gz'],mime,cache,encoding='gzip')
        return self.send(200,a['raw'],mime,cache)

    def mapbox_proxy(self,rest):
        # 仅转发 Mapbox 逆地理编码（编辑地点记市/区名）；地图页/瓦片已移除。
        # token 只在服务端，浏览器只连本站。
        if not re.fullmatch(r'geocoding/[A-Za-z0-9_.,/@%+=()-]+',rest):
            return self.send(404,None)
        query=urlsplit(self.path).query
        params=[p for p in query.split('&') if p and not p.startswith('access_token=')]
        token=mapbox_token()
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
                conn.request('GET',path,headers={'User-Agent':'Frotion/1.1 geocoding proxy',
                    'Accept-Encoding':'gzip','Connection':'keep-alive'})
                with conn.getresponse() as res:
                    raw=res.read(4*1024*1024); status=res.status
                    mime=res.getheader('Content-Type','application/json').split(';')[0]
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
            return self.send(502,dict(error='mapbox upstream unreachable'))
        if enc=='gzip' and 'gzip' not in self.headers.get('Accept-Encoding',''):
            raw=gzip.decompress(raw); enc=None
        return self.send(status,raw,mime,'public, max-age=300' if status==200 else 'no-store',encoding=enc)

    def do_HEAD(self):
        self._head=True;self.do_GET()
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
            _link=', '.join(f'</{_r}?v={ASSETS[_r]["hash"]}>; rel=preload; as={"style" if _r=="style.css" else "script"}' for _r in ('style.css','app.js') if _r in ASSETS)
            _cache='public, max-age=0, s-maxage=60, stale-while-revalidate=300'
            if 'gzip' in self.headers.get('Accept-Encoding',''):
                return self.send(200,INDEX['gz'],'text/html; charset=utf-8',_cache,encoding='gzip',headers={'Link':_link})
            return self.send(200,INDEX['raw'],'text/html; charset=utf-8',_cache,headers={'Link':_link})
        files={'/app.js':('app.js','text/javascript'),'/style.css':('style.css','text/css'),'/manifest.webmanifest':('manifest.webmanifest','application/manifest+json'),'/sw.js':('sw.js','text/javascript')}
        if re.fullmatch(r'/chunk-[A-Za-z0-9_-]+\.js',_path) and _path[1:] in ASSETS:
            return self.send_asset(_path[1:],'text/javascript')
        if _path in files:
            name,mime=files[_path]
            if name=='sw.js': return self.send_asset(name,mime) if False else self.send(200,ASSETS[name]['gz'] if 'gzip' in self.headers.get('Accept-Encoding','') else ASSETS[name]['raw'],mime,'no-store',encoding='gzip' if 'gzip' in self.headers.get('Accept-Encoding','') else None)
            return self.send_asset(name,mime)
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
        with workspace_lock, closing(sqlite3.connect(db)) as c:
            changed=c.execute('UPDATE workspace SET rev=rev+1,body=? WHERE id=1 AND rev=?',(body,rev)).rowcount
            c.commit()
        self.send(200 if changed else 409,dict(rev=rev+1) if changed else None)

if __name__=='__main__':
    threading.Thread(target=backfill_places,daemon=True).start()
    ThreadingHTTPServer((os.getenv('BIND','127.0.0.1'),int(os.getenv('PORT','8787'))),Handler).serve_forever()
