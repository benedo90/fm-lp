"""Check the actual exported PWA under a project subpath and without a network."""
import os,threading,json,tempfile,shutil
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright,expect
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
    shutil.copytree('dist-pwa',Path(temp)/'fm-lp')
    http=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=temp))
    threading.Thread(target=http.serve_forever,daemon=True).start()
    origin='http://127.0.0.1:'+str(http.server_port)
    url=origin+'/fm-lp/'
    b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
    phone=pw.devices['iPhone 13']
    errors=[];unexpected=[]
    def open_app(ctx):
        page=ctx.new_page()
        page.set_default_timeout(7000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:unexpected.append(r.url) if r.url.startswith('http') and not r.url.startswith(url) else None)
        page.goto(url)
        expect(page.get_by_label('Offline pronto',exact=True)).to_be_visible(timeout=13000)
        return page
    a=b.new_context(**phone)
    f=open_app(a)
    def click(name):
        f.get_by_role('button',name=name,exact=True).first.click()
    def more(name):
        click('Mais');f.locator('.more-page [aria-label="'+name+'"]').click()
    assert f.locator('.pocket button').count()==3
    more('Importar')
    f.locator('input[type=file]').first.set_input_files('src/audio/1.mp3')
    expect(f.locator('[role=status]')).to_contain_text("1 faixa salva")
    click('Biblioteca')
    click('Faixas')
    expect(f.locator('.row')).to_have_count(1)
    f.locator('.rowmain').first.click()
    f.wait_for_function('document.querySelector("audio").currentTime>.8')
    click('Pausar')
    more('Dispositivos')
    with f.expect_download() as d:click('Exportar escutas')
    payload=json.loads(d.value.path().read_text())
    assert len(payload['events'])==1 and 'path' not in payload['events'][0]
    other=Path(temp)/'FM-LP-Escutas-PC.json'
    other.write_text(json.dumps(dict(fmStats=1,events=[dict(payload['events'][0],id='new-id',device='PC',seconds=60)])))
    for _ in range(2):
        f.get_by_label('Arquivo de escutas',exact=True).set_input_files([other,d.value.path()])
        expect(f.get_by_role('button',name='Combinar escutas',exact=True)).to_be_enabled()
    assert f.evaluate('JSON.parse(localStorage.getItem("fm-lp-listens")).length')==2
    click('Estatísticas')
    expect(f.locator('.make')).to_have_count(0)
    expect(f.locator('.figs strong').first).to_have_text('1')
    if os.getenv('FM_SNAP'): f.screenshot(path=os.environ['FM_SNAP']+'/mobile13.png')
    f.close()
    c=b.new_context(**phone)
    f=open_app(c)
    assert f.evaluate('JSON.parse(localStorage.getItem("fm-lp-listens")||"[]").length')==0
    expect(f.locator('.info h1')).to_have_text('Luz rasante')
    c.close()
    http.shutdown()
    http.server_close()
    a.set_offline(True)
    f=open_app(a)
    assert f.evaluate('async()=>{try{await fetch("./network-check",{cache:"no-store"});return false}catch{return true}}')
    assert f.evaluate('JSON.parse(localStorage.getItem("fm-lp-listens")).length')==2
    click('Reproduzir')
    f.wait_for_function('document.querySelector("audio").currentTime>1.2')
    click('Pausar')
    assert f.evaluate('document.querySelector("audio").src.startsWith("blob:")')
    status=f.evaluate("""async()=> {const c=await caches.open((await caches.keys())[0]);const req=(await c.keys()).find(k=>k.url.endsWith('.mp3'));const r=await fetch(req.url,{headers:{Range:'bytes=100-129'}});return [r.status,(await r.arrayBuffer()).byteLength]}""")
    assert status==[206,30],status
    a.close()
    assert not errors and not unexpected,(errors,unexpected)
    print('OK: offline start, music, range, two profiles, import, deduplication')
    b.close()
