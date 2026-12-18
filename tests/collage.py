"""Validate the portable player with nine tagged audio files and real PNG downloads."""
import os, subprocess, tempfile, json, time, struct
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
 page=b.new_page(viewport=dict(width=1440,height=970))
 errors=[]
 page.on('pageerror',lambda err:errors.append(str(err)))
 page.set_default_timeout(5000)
 page.goto(Path('web/index.html').resolve().as_uri())
 def snap(name):
  if os.getenv('FM_SNAP'):
   page.wait_for_timeout(360)
   page.screenshot(path=os.environ['FM_SNAP']+'/'+name+'.png')
 def nav(n):page.locator('aside [aria-label="'+n+'"]').click()
 def click(n):page.get_by_role('button',name=n,exact=True).first.click()
 files=[]
 now=int(time.time()*1000)
 events=[]
 for i in range(9):
  name=tmp+'/track'+str(i)+'.mp3'
  files.append(name)
  subprocess.run(['ffmpeg','-loglevel','error','-i','src/audio/0.mp3','-i','src/sleeves/'+str(i%4)+'.jpg','-map','0:a','-map','1:v','-c','copy','-id3v2_version','3','-metadata','artist=Grupo','-metadata','album=Disco '+str(i),'-metadata','title=Canção '+str(i),'-disposition:v','attached_pic',name],check=True)
  for j in range(9-i):
   events.append(dict(id='phone-'+str(i)+'-'+str(j),title='Canção '+str(i),artist='Grupo',album='Disco '+str(i),device='iPhone',time=now-j%7*86400000-i*60000,seconds=90+i,duration=112))
 nav('Importar')
 page.locator('input[type=file]').first.set_input_files(files)
 expect(page.locator('[role=status]')).to_contain_text('9 faixas salvas')
 nav('Dispositivos')
 path=Path(tmp)/'phone.json'
 path.write_text(json.dumps(dict(fmStats=1,events=events)))
 page.locator('input[aria-label="Arquivo de escutas"]').set_input_files(path)
 page.wait_for_timeout(300)
 nav('Estatísticas')
 expect(page.locator('.figs strong').nth(1)).to_have_text('9')
 snap('overview')
 click('Gerar colagem')
 expect(page.locator('.save-png')).to_be_enabled()
 snap('maker')
 for n,side in [(3,1800),(4,2000),(5,2000),(10,2500)]:
  click(f'{n} × {n}')
  expect(page.locator('canvas')).to_have_attribute('width',str(side))
  with page.expect_download() as d:click('Salvar em PNG')
  f=d.value.path().read_bytes()
  assert f[:4]==b'\x89PNG' and struct.unpack('>II',f[16:24])==(side,side)
 click('Fechar')
 for t in ['Roxo','Rosa','Amarelo']:
  nav('Personalizar')
  page.locator('.themes button').filter(has_text=t).click()
  nav('Estatísticas')
  snap(t)
 for w in [1024,800,393,360,320]:
  page.set_viewport_size(dict(width=w,height=852))
  snap('width'+str(w))
  for name in ['Rankings','Hábitos','Descobertas','Visão geral']:
   click(name)
   assert page.locator('.scroll').evaluate('e=>e.scrollWidth<=e.clientWidth+1'),(w,name)
 assert not errors,errors
 print('OK')
 b.close()
