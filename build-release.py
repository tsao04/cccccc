"""Run after editing index.html, icons, manifest or sw.js; uses Python standard library only."""
from pathlib import Path
import hashlib,json,re
root=Path(__file__).resolve().parent
entry=root/'index.html';html=entry.read_text(encoding='utf-8')
html,n=re.subn(r'(<meta name="safety-app-build" content=")[^"]*(">)',r'\g<1>__BUILD__\2',html,count=1)
assert n==1,'Missing safety-app-build marker'
build=hashlib.sha256(html.encode()).hexdigest()[:20]
html=html.replace('content="__BUILD__"','content="'+build+'"')
entry.write_text(html,encoding='utf-8')
for alias in ['cccccc.html','cccccc.thml']:
 (root/alias).write_text(html,encoding='utf-8')
files=['index.html','manifest.webmanifest','icons/apple-touch-icon.png','icons/icon-192.png','icons/icon-512.png']
assets=[]
for name in files:
 data=(root/name).read_bytes();assets.append({'path':'./'+name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
worker=root/'sw.js';template=worker.read_text(encoding='utf-8')
template,n=re.subn(r"const VERSION = '[^']*';","const VERSION = '__VERSION__';",template,count=1);assert n==1
template,n=re.subn(r"const APP_BUILD = '[^']*';","const APP_BUILD = '"+build+"';",template,count=1);assert n==1
template,n=re.subn(r'const ASSETS = .*?;\n','const ASSETS = __ASSETS__;\n',template,count=1);assert n==1
payload=json.dumps(assets,ensure_ascii=False,separators=(',',':'))
version=hashlib.sha256((template+payload).encode()).hexdigest()[:16]
worker.write_text(template.replace('__VERSION__',version).replace('__ASSETS__',payload),encoding='utf-8')
print('離線版本：'+version+'；網頁版本：'+build)
print('請一起上傳 index.html、cccccc.html、cccccc.thml、manifest.webmanifest、sw.js 及 icons 資料夾。')
