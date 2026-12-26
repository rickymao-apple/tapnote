"""Network-free contract tests for the optional local model gateway."""
import io
import json
import sys
import socket
import ssl
import os
from urllib.error import URLError, HTTPError
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import studio
from studio import Handler, prepare, extract, PROVIDERS, build, Problem

def configure(vendor, url=None):
    return dict(provider=vendor,url=url or PROVIDERS[vendor],model='model-1',key='example-test',system='notes',task={'prompt':'warm','context':[[60,0,1,90]]})

class Bridge(unittest.TestCase):
    def test_provider_messages(self):
        for vendor in ['Claude','OpenAI','DeepSeek','Gemini','Local','Compatible']:
            url={'Local':'http://127.0.0.1:11434/v1/chat/completions','Compatible':'https://models.example.test/v1/chat/completions'}.get(vendor)
            req=prepare(configure(vendor,url))
            headers={k.lower():v for k,v in req.header_items()}
            content=json.loads(req.data)
            self.assertNotIn('example-test',req.full_url)
            self.assertNotIn(b'example-test',req.data)
            if vendor=='Claude':
                self.assertEqual(headers['x-api-key'],'example-test')
                self.assertIn('max_tokens',content)
                res={'content':[{'type':'text','text':'reply'}]}
            elif vendor=='Gemini':
                self.assertIn('model-1:generateContent',req.full_url)
                self.assertEqual(headers['x-goog-api-key'],'example-test')
                res={'candidates':[{'content':{'parts':[{'text':'reply'}]}}]}
            else:
                self.assertEqual(headers['authorization'],'Bearer example-test')
                self.assertEqual(content['model'],'model-1')
                res={'choices':[{'message':{'content':'reply'}}]}
            self.assertEqual(extract(vendor,res),'reply')
    def test_unsupported_routes(self):
        for vendor,url in [('Local','https://invalid.example/v1/chat/completions'),('Compatible','http://models.example.test'),('OpenAI','https://models.example.test')]:
            with self.assertRaises(Problem) as caught:
                prepare(configure(vendor,url))
            self.assertEqual(caught.exception.info['kind'],'url')
    def test_loopback_request(self):
        body=json.dumps(configure('OpenAI')).encode()
        h=Handler.__new__(Handler)
        h.path='/compose'
        h.server=SimpleNamespace(local='127.0.0.1:8764')
        h.headers={'Host':h.server.local,'Content-Type':'application/json','Content-Length':str(len(body))}
        h.rfile=io.BytesIO(body)
        answers=[]
        h.reply=lambda status,data=None: answers.append((status,data))
        h.do_POST()
        self.assertEqual(answers[-1][0],403)
        h.headers['Origin']='http://'+h.server.local
        response={'choices':[{'message':{'content':'{"variants":[]}'}}]}
        with patch('studio.request.build_opener') as factory:
            factory.return_value.open.return_value=io.BytesIO(json.dumps(response).encode())
            h.do_POST()
        self.assertEqual(answers[-1][0],200)
        self.assertEqual(json.loads(answers[-1][1]),{'text':'{"variants":[]}'})
    def test_portable_page(self):
        page=build()
        self.assertNotIn('/*CODE*/',page)
        self.assertNotIn('/*THEME*/',page)
        self.assertNotIn('example-test',page)
        self.assertNotIn('<script src=',page)
        self.assertIn('const ICONS=',page)
        self.assertIn('Creative Commons Attribution',page)
        self.assertEqual(page.count('</script>'),1)
        root=Path(__file__).resolve().parents[1]
        self.assertEqual(len(list((root/'samples').glob('*.mp3'))),58)
        self.assertIn('"piano": {',page)


class Continuation(unittest.TestCase):
    def setUp(self):
        self.body = configure('OpenAI')
        self.body.update(model='gpt-4.1-mini', key='sk-fake-example-never-send')
        self.body['task'].update(prompt='忧伤一点', mode='extend', bpm=96, sound=0,
                                 style='Custom', replace=[], keepTiming=False,
                                 **{'from':31.93, 'to':47.93})

    def post(self, handler=None, raw=None):
        content = raw if raw is not None else json.dumps(self.body,ensure_ascii=False).encode()
        h=Handler.__new__(Handler)
        h.path='/compose'
        h.server=SimpleNamespace(local='127.0.0.1:8764')
        h.headers={'Host':h.server.local, 'Origin':'http://'+h.server.local,
                   'Content-Type':'application/json; charset=UTF-8', 'Content-Length':str(len(content))}
        h.rfile=io.BytesIO(content)
        answers=[]
        h.reply=lambda status, data: answers.append((status,json.loads(data)))
        with patch('studio.request.build_opener') as factory:
            if isinstance(handler, Exception):
                factory.return_value.open.side_effect = handler
            elif handler is not None:
                factory.return_value.open.return_value = io.BytesIO(handler)
            h.do_POST()
            self.outbound = factory.return_value.open.call_args
        status, response = answers[0]
        for value in ['sk-fake-example-never-send', '忧伤一点', 'Bearer ', 'traceback-secret']:
            self.assertNotIn(value, str(response))
        return status,response

    def test_exact_four_bar_request(self):
        self.body['key']='Bearer '+self.body['key']
        alt='{"variants":[{"tracks":[{"sound":0,"notes":[[60,32,1,90]]}]}]}'
        response=json.dumps({'choices':[{'message':{'content':alt}}]}).encode()
        self.assertEqual(self.post(response),(200,{'text':alt}))
        req=self.outbound.args[0]
        payload=json.loads(req.data)
        self.assertEqual(req.get_method(),'POST')
        self.assertEqual(req.full_url,PROVIDERS['OpenAI'])
        self.assertEqual(req.get_header('Authorization'),self.body['key'])
        self.assertEqual(payload['model'],'gpt-4.1-mini')
        task=json.loads(payload['messages'][0]['content'].split('\n',1)[1])
        self.assertEqual(task['prompt'],'忧伤一点')
        self.assertAlmostEqual(task['to']-task['from'],16)
        self.assertNotIn('key',task)

    def test_certificate_verification_stays_enabled(self):
        c=studio.tls_context()
        self.assertEqual(c.verify_mode,ssl.CERT_REQUIRED)
        self.assertTrue(c.check_hostname)
        if sys.platform=='darwin' and not ssl.get_default_verify_paths().capath and not os.getenv('SSL_CERT_FILE'):
            self.assertGreater(c.cert_store_stats()['x509_ca'],0)

    def test_empty_macos_store_uses_os_bundle_only_when_unconfigured(self):
        ctx=SimpleNamespace(cert_store_stats=lambda:{'x509_ca':int(bool(loaded))},
                            load_verify_locations=lambda cafile:loaded.append(cafile))
        paths=SimpleNamespace(capath=None,openssl_cafile_env='SSL_CERT_FILE',openssl_capath_env='SSL_CERT_DIR')
        with patch('studio.sys.platform','darwin'), patch('studio.ssl.create_default_context',return_value=ctx), \
             patch('studio.ssl.get_default_verify_paths',return_value=paths),patch.dict(os.environ,{},clear=True):
            loaded=[]
            studio.tls_context()
            studio.tls_context()
            self.assertEqual(loaded,['/etc/ssl/cert.pem'])
            loaded.clear()
            os.environ['SSL_CERT_FILE']='/configured.pem'
            studio.tls_context()
            self.assertEqual(loaded,[])

    def test_network_error_codes(self):
        for reason,kind,status in [(ssl.SSLCertVerificationError(1,'CERTIFICATE_VERIFY_FAILED'),'certificate',502),
                                    (socket.gaierror(-2,'traceback-secret'),'dns',502),
                                    (TimeoutError(),'timeout',504),
                                    (ssl.SSLError(1,'tls'),'tls',502),
                                    (ConnectionRefusedError(),'connection',502)]:
            result,body=self.post(URLError(reason))
            self.assertEqual((result,body['error']['source'],body['error']['kind']),(status,'network',kind))

    def test_upstream_retains_status_and_never_echoes_private_content(self):
        for status in [400,401,403,404,429,500,503]:
            details={'error':{'code':'invalid_request_error','param':'model',
                     'type':'sk-fake-example-never-send','message':'traceback-secret 忧伤一点 '+self.body['key']}}
            exc=HTTPError(PROVIDERS['OpenAI'],status,'Bad',{'x-request-id':'req_example123'},
                          io.BytesIO(json.dumps(details).encode()))
            result,body=self.post(exc)
            self.assertEqual(result,502)
            self.assertEqual(body['error'],{'source':'provider','kind':'provider_http','status_code':status,
                                          'request_id':'req_example123','code':'invalid_request_error','param':'model'})

    def test_malformed_local_request_never_calls_provider(self):
        self.assertEqual(self.post(raw=b'{')[1]['error']['kind'],'invalid_json')
        for field,bad,kind in [('url',PROVIDERS['OpenAI']+'，模型','url'),('model',' ','model'),
                               ('key','not a valid key','key'),('key','sk-测试','key')]:
            with patch.dict(self.body,{field:bad}):
                self.assertEqual(self.post(),(400,{'error':{'source':'local','kind':kind}}))
                self.assertIsNone(self.outbound)

    def test_upstream_invalid_or_empty_payload(self):
        for raw,kind in [(b'<html>traceback-secret</html>','invalid_response'),(b'{}','invalid_response'),
                         (b'{"choices":[]}', 'invalid_response'),
                         (b'{"choices":[{"message":{"content":null}}]}','empty'),
                         (b'a'*(studio.MAX_REPLY+1),'too_large')]:
            self.assertEqual(self.post(raw),(502,{'error':{'source':'response','kind':kind}}))
