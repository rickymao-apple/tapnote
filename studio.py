"""Tapnote optional, local-only launcher. No third-party Python dependencies."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.client import HTTPException
from urllib import request, error, parse
import json, os, re, socket, ssl, sys, webbrowser
from threading import Timer
from build import build

HOST = '127.0.0.1'
VERSION = '2.0.1'
MAC_CA_FILE = '/etc/ssl/cert.pem'
MAX_REPLY = 2 * 1024 * 1024
PROVIDERS = {
    'OpenAI': 'https://api.openai.com/v1/chat/completions',
    'Claude': 'https://api.anthropic.com/v1/messages',
    'Gemini': 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    'DeepSeek': 'https://api.deepseek.com/chat/completions'
}

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Problem(Exception):
    """Only fixed diagnostic codes and safe, structured metadata reach the browser."""
    def __init__(self, status, source, kind, **details):
        super().__init__(kind)
        self.status = status
        self.info = dict(source=source, kind=kind, **details)


def tls_context():
    """Respect custom trust configuration. Never skip certificate or host checks."""
    context = ssl.create_default_context()
    paths = ssl.get_default_verify_paths()
    custom = any(k in os.environ for k in (paths.openssl_cafile_env, paths.openssl_capath_env))
    if (sys.platform == 'darwin' and not custom and not paths.capath
            and not context.cert_store_stats()['x509_ca']):
        try:
            context.load_verify_locations(cafile=MAC_CA_FILE)
        except OSError:
            raise Problem(502, 'network', 'ca_missing') from None
        if not context.cert_store_stats()['x509_ca']:
            raise Problem(502, 'network', 'ca_missing')
    return context


def provider_problem(status, data, headers, key):
    # Never pass through raw upstream messages. Some repeat the credential, prompt or URL.
    fields = {}
    problem = data.get('error') if isinstance(data, dict) else None
    if isinstance(problem, dict):
        for name in ('code', 'type', 'param'):
            val = problem.get(name)
            if (isinstance(val, str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9_.\[\]-]{0,63}', val)
                    and not val.lower().startswith(('sk-', 'bearer')) and not (key and key in val)):
                fields[name] = val
    rid = (headers or {}).get('x-request-id', '')
    if re.fullmatch(r'req_[a-zA-Z0-9_-]{6,96}', rid) and not (key and key in rid):
        fields['request_id'] = rid
    return Problem(502, 'provider', 'provider_http', status_code=status, **fields)


def network_problem(exc):
    reason = exc.reason if isinstance(exc, error.URLError) else exc
    if isinstance(reason, ssl.SSLCertVerificationError):
        code = getattr(reason, 'verify_code', None)
        return Problem(502, 'network', 'certificate', **({'verify_code':code} if isinstance(code,int) else {}))
    if isinstance(reason, ssl.SSLError):
        return Problem(502, 'network', 'tls')
    if isinstance(reason, (TimeoutError, socket.timeout)):
        return Problem(504, 'network', 'timeout')
    if isinstance(reason, socket.gaierror):
        return Problem(502, 'network', 'dns')
    return Problem(502, 'network', 'connection')


def compose(body):
    try:
        req = prepare(body)
    except (TypeError, KeyError, ValueError, AttributeError, RecursionError):
        raise Problem(400, 'local', 'invalid_request') from None
    try:
        handlers = [NoRedirect()]
        if req.type == 'https':
            handlers.append(request.HTTPSHandler(context=tls_context()))
        with request.build_opener(*handlers).open(req, timeout=90) as response:
            raw = response.read(MAX_REPLY + 1)
    except error.HTTPError as exc:
        with exc:
            try:
                details = json.loads(exc.read(65536))
            except (OSError, HTTPException, ValueError, RecursionError):
                details = {}
            raise provider_problem(exc.code, details, exc.headers, body.get('key','').strip()) from None
    except (OSError, HTTPException) as exc:
        raise network_problem(exc) from None
    if len(raw) > MAX_REPLY:
        raise Problem(502, 'response', 'too_large')
    try:
        data = json.loads(raw)
        if isinstance(data, dict) and data.get('error'):
            raise provider_problem(200, data, {}, body.get('key','').strip())
        text = extract(body['provider'], data)
        if not isinstance(text, str) or not text.strip():
            raise Problem(502, 'response', 'empty')
        return text
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, RecursionError):
        raise Problem(502, 'response', 'invalid_response') from None

def prepare(body):
    if (not isinstance(body, dict) or not isinstance(body.get('system'),str)
            or not isinstance(body.get('task'),dict)):
        raise Problem(400, 'local', 'invalid_request')
    vendor = body['provider']
    url = body['url'].strip()
    model = body['model'].strip()
    key = body.get('key', '').strip()
    if not model or any(ord(c)<32 for c in model):
        raise Problem(400, 'local', 'model')
    if key.lower().startswith('bearer '):
        key = key[7:].strip()
    if (vendor in PROVIDERS and not key) or (key and not re.fullmatch(r'[!-~]+', key)):
        raise Problem(400, 'local', 'key')
    try:
        addr = parse.urlsplit(url)
        if (not addr.hostname or not url.isascii() or any(c.isspace() for c in url)
                or addr.username or addr.password or addr.fragment or addr.query or addr.port == 0):
            raise ValueError()
    except ValueError:
        raise Problem(400, 'local', 'url') from None
    if vendor in PROVIDERS:
        if url.rstrip('/') != PROVIDERS[vendor]:
            raise Problem(400, 'local', 'url')
        url = PROVIDERS[vendor]
    elif vendor == 'Local':
        if addr.scheme not in ('http','https') or addr.hostname not in ('127.0.0.1','localhost','::1') or not addr.path.endswith('/chat/completions'):
            raise Problem(400, 'local', 'url')
    elif vendor != 'Compatible' or addr.scheme != 'https' or not addr.hostname:
        raise Problem(400, 'local', 'url')
    headers = {'Content-Type': 'application/json'}
    msg = body['system'] + '\n' + json.dumps(body['task'], ensure_ascii=False)
    payload = {'model': model, 'messages': [{'role':'user','content':msg}]}
    if vendor == 'Claude':
        headers.update({'x-api-key': key, 'anthropic-version':'2023-06-01'})
        payload['max_tokens'] = 8192
    elif vendor == 'Gemini':
        headers['x-goog-api-key'] = key
        url = url.replace('{model}',parse.quote(model, safe=''))
        payload = {'contents':[{'parts':[{'text':msg}]}], 'generationConfig':{'responseMimeType':'application/json'}}
    elif key:
        headers['Authorization'] = 'Bearer '+key
    return request.Request(url, data=json.dumps(payload).encode(), headers=headers)

def extract(vendor, result):
    if vendor == 'Claude':
        return ''.join(x['text'] for x in result['content'] if x.get('type')=='text')
    if vendor == 'Gemini':
        return ''.join(x.get('text','') for x in result['candidates'][0]['content']['parts'])
    return result['choices'][0]['message']['content']

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def reply(self, status, data=b'', mime='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Tapnote-Version', VERSION)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host')!= self.server.local or self.path not in ('/','/index.html'):
            return self.reply(404)
        self.reply(200, self.server.page, 'text/html; charset=utf-8')

    def read_compose(self):
        if (self.path!='/compose' or self.headers.get('Host')!=self.server.local or
                self.headers.get('Origin')!='http://'+self.server.local):
            raise Problem(403, 'local', 'origin')
        if self.headers.get('Content-Type','').split(';',1)[0].strip().lower()!='application/json':
            raise Problem(415, 'local', 'content_type')
        try:
            size=int(self.headers.get('Content-Length',0))
            if size>=512000:
                raise Problem(413, 'local', 'too_large')
            if size<=0:
                raise ValueError()
            return json.loads(self.rfile.read(size))
        except (ValueError, TypeError, RecursionError):
            raise Problem(400, 'local', 'invalid_json') from None

    def do_POST(self):
        try:
            status, payload = 200, {'text': compose(self.read_compose())}
        except Problem as exc:
            status, payload = exc.status, {'error': exc.info}
        except Exception:
            # Do not emit a traceback with header values or request content.
            status, payload = 500, {'error': {'source':'local', 'kind':'internal'}}
        try:
            self.reply(status, json.dumps(payload).encode())
        except (BrokenPipeError, ConnectionResetError):
            pass

if __name__=='__main__':
    page=build()
    srv=ThreadingHTTPServer((HOST,int(os.environ.get('TAPNOTE_PORT',8764))), Handler)
    srv.local=HOST+':'+str(srv.server_port)
    srv.page=page.encode()
    address='http://'+srv.local+'/'
    print('Tapnote '+VERSION+'   '+address+'   Ctrl+C to stop',flush=True)
    if '--no-browser' not in sys.argv:
        Timer(.4,webbrowser.open,args=(address,)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.server_close()
