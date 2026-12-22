"""Движок «Голосов»: перекрашивает готовую речь моделью RVC. Запускается программой, отдельно не нужен."""
import argparse, collections, faulthandler, hmac, io, json, os, re, sys, threading, time, traceback, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=47900); ap.add_argument('--models', required=True); ap.add_argument('--base', required=True)
ap.add_argument('--lan', action='store_true'); ap.add_argument('--cpu', action='store_true'); ap.add_argument('--parent', type=int, default=0)
A = ap.parse_args()
CODE = os.environ.get('GOLOSA_CODE', '')
STATE = {'ready': False, 'device': '', 'message': 'Движок загружается', 'last_ms': 0}
LOCK, CACHE, loader = threading.Lock(), collections.OrderedDict(), None


def meta(mid):
    if not re.fullmatch(r'[a-z0-9]+', mid or ''): raise ValueError('Модель не найдена')
    d = os.path.join(A.models, mid)
    try:
        with open(os.path.join(d, 'meta.json'), encoding='utf-8') as f: return d, json.load(f)
    except OSError: raise ValueError('Модель не найдена')


def models():
    out = []
    for mid in sorted(os.listdir(A.models)):
        try: _, m = meta(mid)
        except ValueError: continue
        out.append({'id': mid, 'name': m.get('name', mid), 'semitones': m.get('semitones', 0), 'base': m.get('base', 'irina')})
    return out


def tell(message=None):
    if message is not None: STATE['message'] = message
    print(json.dumps({'event': 'state', **STATE}, ensure_ascii=False), flush=True)


def load_engine():
    global loader
    # Если запуск завис, в журнал попадёт место, где он стоит.
    faulthandler.dump_traceback_later(90, repeat=True)
    try:
        tell('Загружаю библиотеки, в первый раз это до пары минут')
        import torch
        from infer_rvc_python import BaseLoader
        from infer_rvc_python.main import load_hu_bert
        tell('Загружаю базовые модели')
        l = BaseLoader(only_cpu=A.cpu, hubert_path=A.base, rmvpe_path=os.path.join(A.base, 'rmvpe.pt'))
        if not str(l.config.device).startswith('cuda'): l.config.is_half = False  # вне NVIDIA половинная точность ненадёжна
        l.hu_bert_model = load_hu_bert(l.config, A.base); l._load_rmvpe()
        dev = str(l.config.device)
        STATE['device'] = torch.cuda.get_device_name(0) if dev.startswith('cuda') else 'Apple GPU' if dev == 'mps' else 'процессор'
        loader = l; tell('Прогреваю движок')
        # Первая обработка на видеокарте долгая, поэтому делаем её до первого сообщения.
        first = next((m['id'] for m in models()), None)
        if first:
            try:
                with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sample.wav'), 'rb') as f: convert(first, f.read(), 0)
            except Exception as e: print('warmup:', e, file=sys.stderr)
        STATE.update(ready=True, message='')
    except Exception as e:
        traceback.print_exc(); STATE['message'] = f'Движок не запустился: {e}'
    faulthandler.cancel_dump_traceback_later(); tell()


class NearestIndex:
    """Точный поиск ближайших векторов. Поиск самой faiss на Mac конфликтует с torch и роняет процесс."""
    def __init__(self, vectors):
        import numpy as np
        self.v = vectors; self.sq = np.einsum('ij,ij->i', vectors, vectors)
    def search(self, q, k):
        import numpy as np
        d = np.maximum((q * q).sum(1)[:, None] + self.sq[None] - 2 * (q @ self.v.T), 1e-6)
        ix = np.argpartition(d, k, axis=1)[:, :k] if k < d.shape[1] else np.argsort(d, axis=1)
        return np.take_along_axis(d, ix, 1), ix


def get_model(mid):
    """Держит в памяти восемь последних моделей, чтобы не читать их с диска на каждое сообщение."""
    from infer_rvc_python.main import load_trained_model
    import faiss
    faiss.omp_set_num_threads(1)
    d, m = meta(mid); path = os.path.join(d, 'model.pth'); stamp = os.path.getmtime(path)
    if mid in CACHE and CACHE[mid]['stamp'] == stamp:
        CACHE.move_to_end(mid); return CACHE[mid], m
    try: n_spk, sr, net, pipe, cpt, ver = load_trained_model(path, loader.config)
    except Exception as e: raise ValueError(f'Это не модель RVC или файл повреждён ({type(e).__name__})')
    pipe.model_rmvpe = loader.model_pitch_estimator
    index = big = None; ip = os.path.join(d, 'model.index')
    if os.path.isfile(ip):
        try:
            index = faiss.read_index(ip); big = index.reconstruct_n(0, index.ntotal) if index.ntotal else None
            index = NearestIndex(big) if big is not None else None
        except Exception as e: print('index:', e, file=sys.stderr); index = big = None
    CACHE[mid] = dict(stamp=stamp, n_spk=n_spk, sr=sr, net=net, pipe=pipe, cpt={'f0': cpt.get('f0', 1)}, ver=ver, index=index, big=big)
    while len(CACHE) > 8: CACHE.popitem(last=False)
    return CACHE[mid], m


def convert(mid, wav, semitones):
    import numpy as np
    with wave.open(io.BytesIO(wav)) as w:
        if w.getsampwidth() != 2 or w.getnframes() == 0: raise ValueError('Нужен WAV, 16 бит')
        rate, ch = w.getframerate(), w.getnchannels(); audio = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, ch).mean(1).astype(np.float32) / 32768
    if len(audio) > rate * 60: raise ValueError('Слишком длинная запись')
    pad = np.zeros(max(int(rate * .1), rate - len(audio)), np.float32); tail = len(pad); audio = np.concatenate([audio, pad])
    with LOCK:
        t = time.time(); c, m = get_model(mid)
        params = dict(pitch_algo='rmvpe', pitch_lvl=semitones, respiration_median_filtering=3, resample_sr=0, envelope_ratio=.25, consonant_breath_protection=.33)
        out, sr = loader.infer(mid, params, c['n_spk'], c['sr'], c['net'], c['pipe'], c['cpt'], c['ver'], c['cpt']['f0'],
                               float(m.get('index_rate', .5)) if c['index'] is not None else 0, c['index'], c['big'], None, (audio, rate), False, 'array')
        STATE['last_ms'] = int((time.time() - t) * 1000)
    cut = int(tail / rate * sr) - int(sr * .05); out = out[:-cut] if 0 < cut < len(out) else out
    b = io.BytesIO()
    with wave.open(b, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(int(sr)); w.writeframes(out.astype(np.int16).tobytes())
    return b.getvalue()


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def reply(self, body, status=200, kind='application/json; charset=utf-8'):
        if not isinstance(body, bytes): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status); self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(body)))
        if status >= 400: self.send_header('Connection', 'close'); self.close_connection = True
        self.end_headers(); self.wfile.write(body)
    def allowed(self):
        host = (self.headers.get('Host') or '').rsplit(':', 1)[0]
        # Сайты из браузера не допускаются; другие компьютеры — только с кодом.
        if self.headers.get('Origin') or not re.fullmatch(r'localhost|[\d.]+', host): return False
        if self.client_address[0] == '127.0.0.1': return True
        return bool(CODE) and hmac.compare_digest(unquote(self.headers.get('X-Code') or '').encode(), CODE.encode())
    def handle_any(self, method):
        try:
            if not self.allowed(): return self.reply('Неверный код доступа'.encode(), 403, 'text/plain; charset=utf-8')
            u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
            if method == 'GET' and u.path == '/status': return self.reply(STATE)
            if method == 'GET' and u.path == '/models': return self.reply(models())
            if method == 'POST' and u.path in ('/convert', '/check'):
                n = int(self.headers.get('Content-Length') or 0)
                if n > 20_000_000: raise ValueError('Слишком большой файл')
                body = self.rfile.read(n)
                if not STATE['ready']: raise ValueError(STATE['message'] or 'Движок загружается')
                if u.path == '/check':
                    with LOCK: c, _ = get_model(q.get('model'))
                    return self.reply({'version': c['ver'], 'rate': c['sr'], 'index': c['index'] is not None})
                return self.reply(convert(q.get('model'), body, max(-24, min(24, int(q.get('semitones', 0))))), kind='audio/wav')
            self.reply('Не найдено'.encode(), 404, 'text/plain; charset=utf-8')
        except (BrokenPipeError, ConnectionResetError): pass
        except ValueError as e: self.reply(str(e).encode(), 400, 'text/plain; charset=utf-8')
        except Exception as e:
            traceback.print_exc(); self.reply(f'Ошибка движка: {e}'.encode(), 500, 'text/plain; charset=utf-8')
    def do_GET(self): self.handle_any('GET')
    def do_POST(self): self.handle_any('POST')


def watch_parent():
    """Программа закрылась — движок тоже."""
    if sys.platform != 'win32': sys.stdin.read(); os._exit(0)
    # На Windows чтение stdin в потоке вешает загрузку библиотек, поэтому ждём сам процесс игры.
    import ctypes
    k = ctypes.WinDLL('kernel32', use_last_error=True); k.OpenProcess.restype = ctypes.c_void_p; k.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    p = k.OpenProcess(0x00100000, False, A.parent) if A.parent else None
    if p and k.WaitForSingleObject(p, 0xFFFFFFFF) == 0: os._exit(0)


class Server(ThreadingHTTPServer):
    allow_reuse_address = sys.platform != 'win32'  # на Windows иначе два движка сядут на один порт


def listen():
    # После перезапуска прошлый движок может ещё секунду держать порт.
    for i in range(12):
        try: return Server(('0.0.0.0' if A.lan else '127.0.0.1', A.port), H)
        except OSError: time.sleep(.5)
    tell('Порт 47900 занят. Возможно, «Голоса» уже запущены'); sys.exit(3)


if __name__ == '__main__':
    for s in (sys.stdout, sys.stderr): s.reconfigure(encoding='utf-8', errors='replace')
    faulthandler.enable()
    os.makedirs(A.models, exist_ok=True)
    srv = listen()
    threading.Thread(target=watch_parent, daemon=True).start(); threading.Thread(target=load_engine, daemon=True).start()
    srv.serve_forever()
