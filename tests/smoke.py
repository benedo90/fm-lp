"""Testa o pacote entregue. Necessita de Playwright, Chromium e FFmpeg."""
import json
import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

url = Path(os.getenv("FM_HTML", Path(__file__).resolve().parents[1] / "web/index.html")).resolve().as_uri()
errors = []
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    audios = []
    for i, title in enumerate(["Zênite", "Barco", "Aurora"], 1):
        file = str(Path(tmp) / f"{i}.mp3")
        subprocess.run(["ffmpeg","-loglevel","error","-f","lavfi","-i",f"sine=frequency={300+i*80}:duration=18","-metadata",f"title={title}","-metadata","album=Marés","-metadata",f"artist=Artista {i}","-metadata","album_artist=Grupo","-metadata",f"track={i}",file], check=True)
        audios.append(file)
    b = pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
    f = b.new_page(viewport={'width':1280,'height':780})
    f.set_default_timeout(3500)
    f.on('pageerror',lambda err:errors.append(str(err)))
    f.on('console',lambda msg:errors.append(msg.text[:150]) if msg.type=='error' else None)
    def click(name, scope=f):
        scope.get_by_role('button',name=name,exact=True).first.click()
    def nav(name):
        query=' [aria-label="'+name+'"]'
        if f.locator('aside').is_visible():
            f.locator('aside'+query).click()
        elif f.locator('.pocket'+query).count():
            f.locator('.pocket'+query).click()
        else:
            click('Mais',f.locator('.pocket'))
            f.locator('.more-page'+query).click()
    def snap(name):
        if os.getenv('FM_SNAP'):
            f.screenshot(path=str(Path(os.environ['FM_SNAP']) / (name+'.png')))
    def rows():
        return f.locator('.rowmain b').all_text_contents()
    def position():
        return f.locator('audio').evaluate('(a)=>a.currentTime')
    def show(name):
        print(name, f.locator('body').inner_text()[:280],errors,flush=True)
    try:
        f.goto(url)
        expect(f.locator('.info h1')).to_have_text('Luz rasante')
        click("Reproduzir")
        f.wait_for_function('document.querySelector("audio").currentTime>.55')
        click('Pausar')
        f.set_viewport_size({'width':390,'height':844})
        snap('mobile')
        f.set_viewport_size({'width':1280,'height':780})
        nav("Importar")
        f.locator('input[type=file]').first.set_input_files(audios)
        expect(f.locator('[role=status]')).to_contain_text("3 faixas salvas")
        f.locator('input[type=file]').first.set_input_files(audios)
        expect(f.locator('[role=status]')).to_contain_text("Ignoradas ou repetidas · 3")
        nav("Biblioteca")
        show('Importação')
        expect(f.locator('.card')).to_have_count(1)
        f.locator('.card-main').click()
        assert rows()==["Zênite","Barco","Aurora"],rows()
        click("Editar tags")
        f.locator('dialog input').fill("música, Verão, verão")
        click("Salvar tags")
        expect(f.locator('.tag')).to_have_count(2)
        click('Mais opções')
        click('Adicionar à playlist')
        click('Nova playlist', f.locator('dialog'))
        f.locator('dialog input').fill('Noite')
        click('Criar playlist')
        expect(f.locator('.record h1')).to_have_text('Noite')
        assert len(rows())==3
        f.locator('.row').nth(1).click(button='right')
        click('Remover desta playlist')
        assert rows()==['Zênite','Aurora']
        click('Mover para cima',f.locator('.row').last)
        assert rows()==['Aurora','Zênite']
        f.locator('.row').first.drag_to(f.locator('.row').last)
        assert rows()==['Zênite','Aurora'],rows()
        click('Favoritar',f.locator('.row').first)
        click('Reproduzir', f.locator('.record'))
        f.wait_for_function('document.querySelector("audio").currentTime>1')
        snap('lista')
        click('Próxima faixa')
        expect(f.locator('.mini-meta b')).to_have_text('Aurora')
        click('Faixa anterior')
        expect(f.locator('.mini-meta b')).to_have_text('Zênite')
        f.wait_for_function('document.querySelector("audio").currentTime>.8')
        click("Pausar")
        f.locator('.slider input').press('End')
        f.locator('.slider input').press('Home')
        f.locator('.slider input').press('PageUp')
        f.wait_for_timeout(200)
        assert position() > 1,position()
        nav("Fila")
        assert rows()==['Zênite','Aurora']
        click('Repetição desligada')
        click('Repetir fila')
        click('Repetir faixa')
        nav('Biblioteca')
        click('Favoritas')
        assert rows()==['Zênite']
        f.keyboard.press('Control+k')
        f.locator('#search').fill('zenite')
        assert rows()==['Zênite']
        f.locator('#search').fill('verao')
        expect(f.locator('.card b')).to_have_text('Marés')
        nav("Diário")
        f.locator('textarea').fill('Memória de teste')
        click('Registrar escuta')
        nav("Estatísticas")
        show('Estatísticas')
        snap('stats')
        nav("Personalizar")
        f.locator('.themes button').nth(1).click()
        nav('Dispositivos')
        with f.expect_download() as d:
            click('Exportar dados')
        path=d.value.path()
        data=json.loads(path.read_text())
        assert data["look"]["theme"]==1 and len(data["lists"][0]["trackPaths"])==2
        assert data["notes"][0]["text"]=="Memória de teste"
        assert data["log"][0]["title"]=="Zênite"
        assert len(data["fav"])==1 and len(data["index"])==3
        with f.expect_download() as private:
            click('Exportar escutas')
        cloud=json.loads(private.value.path().read_text())
        assert len(cloud['events'])==len(data['log'])
        assert all(set(e)=={'id','artist','album','title','time','seconds','device','duration','albumArtist'} for e in cloud['events'])
        cloud['events'].append(dict(cloud['events'][0], id='tablet-test',device='Tablet',seconds=63))
        bundle=Path(tmp)/'combinadas.json'
        bundle.write_text(json.dumps(cloud))
        for _ in range(2):
            f.locator('input[aria-label="Arquivo de escutas"]').set_input_files(bundle)
            f.wait_for_timeout(200)
        nav('Estatísticas')
        expect(f.locator('.figs strong').first).to_have_text('1')
        f.get_by_label('Aparelho',exact=True).select_option('Tablet')
        expect(f.locator('.figs strong').first).to_have_text('1')
        click('Rankings')
        click('Hábitos')
        click('Descobertas')
        expect(f.locator('.px .item')).to_have_count(1)
        f.reload()
        expect(f.locator('.info h1')).to_have_text('Zênite')
        f.wait_for_function('document.querySelector("audio").currentTime>1')
        click("Noite")
        assert rows()==["Zênite","Aurora"]
        click("Mais opções")
        click("Excluir playlist")
        click("Excluir playlist", f.locator('dialog'))
        expect(f.locator('.my-lists button')).to_have_count(0)
        nav('Dispositivos')
        f.locator('input[type=file][accept=".json"]').set_input_files(path)
        click('Restaurar', f.locator('dialog'))
        click("Noite")
        assert rows()==["Zênite","Aurora"]
        nav('Biblioteca')
        click('Faixas')
        assert len(rows())==3
        f.locator('.row').nth(1).click(button='right')
        click('Adicionar à playlist')
        click('Noite', f.locator('dialog'))
        click("Noite")
        assert len(rows())==3
        f.set_viewport_size({'width':375,'height':812})
        snap('mobile-list')
        expect(f.locator('.pocket button')).to_have_count(3)
        f.locator('.mini-meta button').first.click()
        expect(f.locator('.coming')).to_have_count(0)
        click('Exibir fila')
        for name in ['Biblioteca','Fila','Revisitar','Estatísticas','Dispositivos','Personalizar','Importar']:
            nav(name)
            assert f.locator('.scroll').evaluate('e=>e.scrollWidth <= e.clientWidth+1'),name
        assert not errors,errors
        print("OK")
    except Exception:
        show('Falha')
        snap('fail')
        raise
    finally:
        b.close()
