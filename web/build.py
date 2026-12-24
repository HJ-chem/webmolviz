#!/usr/bin/env python3
"""Assemble ../app and src/ into a static site. / 把 ../app 和 src/ 组装成可以直接部署的静态网站 site/。用法：python3 build.py [放 three.min.js 和 3Dmol.js 的目录]"""
import hashlib, json, os, re, shutil, sys
H = os.path.dirname(os.path.abspath(__file__)); APP = os.path.join(H, '..', 'app'); OUT = os.path.join(H, 'site')
LIB = sys.argv[1] if len(sys.argv) > 1 else os.path.join(H, 'lib')
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
h = open(f'{APP}/index.html').read()
h = re.sub(r'https://cdn[^"]*three@[^"]*', 'three.min.js', h); h = re.sub(r'https://cdn[^"]*3dmol@[^"]*', '3Dmol-min.js', h)
# 安全策略：页面只能访问自己的网址，打开的文件不可能被发到别处
csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'"
h = h.replace('<meta charset="utf-8">\n', f'''<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="{csp}">
<meta name="description" content="View molecular structures and orbitals in your browser. Files stay on your computer. 在浏览器里查看分子结构和轨道，文件不上传。">
<meta name="theme-color" content="#f5f5f5" media="(prefers-color-scheme:light)">
<meta name="theme-color" content="#232323" media="(prefers-color-scheme:dark)">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/192.png">
<link rel="apple-touch-icon" href="icons/180.png">
''')
h = h.replace('<script src="app.js"></script>', '<script src="web.js"></script>\n<script src="app.js"></script>')
assert 'https://' not in h and h.count('web.js') == 1 and h.count('manifest.webmanifest') == 1
open(f'{OUT}/index.html', 'w').write(h)
for f in re.findall(r'<script src="([^"]+)"', h) + ['style.css']:
    shutil.copy({'three.min.js': f'{LIB}/three.min.js', '3Dmol-min.js': f'{LIB}/3Dmol.js', 'web.js': f'{H}/src/web.js'}.get(f, f'{APP}/{f}'), f'{OUT}/{f}')
shutil.copytree(f'{H}/icons', f'{OUT}/icons')
ext = lambda *a: ['.' + x for x in a]
json.dump({'name': 'WebMolViz', 'short_name': 'WebMolViz', 'description': 'View molecules and orbitals, computed on your own computer. 查看分子结构和轨道，全部在本机计算', 'lang': 'zh-CN', 'id': './', 'start_url': './', 'scope': './', 'display': 'standalone', 'background_color': '#ffffff', 'theme_color': '#f5f5f5',
    'icons': [{'src': f'icons/{n}.png', 'sizes': f'{n}x{n}', 'type': 'image/png'} for n in (192, 512)] + [{'src': 'icons/maskable.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'}],
    'launch_handler': {'client_mode': 'focus-existing'},
    'file_handlers': [{'action': './', 'accept': {'chemical/x-xyz': ext('xyz'), 'chemical/x-gaussian-input': ext('gjf', 'com'), 'chemical/x-gaussian-checkpoint': ext('fchk', 'fch'), 'chemical/x-molden': ext('molden'), 'chemical/x-cube': ext('cube', 'cub'), 'chemical/x-cif': ext('cif'), 'chemical/x-pdb': ext('pdb'), 'chemical/x-mdl-molfile': ext('mol', 'sdf', 'mol2'), 'text/plain': ext('log', 'out', 'inp', 'input')}}]},
    open(f'{OUT}/manifest.webmanifest', 'w'), ensure_ascii=False, indent=1)
shutil.copy(f'{H}/../THIRD_PARTY.txt', OUT); open(f'{OUT}/.nojekyll', 'w').close()
files = sorted(os.path.relpath(os.path.join(d, f), OUT) for d, _, fs in os.walk(OUT) for f in fs if f not in ('.nojekyll', 'THIRD_PARTY.txt', 'index.html'))
sha = hashlib.sha256()
for f in ['index.html'] + files: sha.update(open(f'{OUT}/{f}', 'rb').read())
s = open(f'{H}/src/sw.js').read(); sha.update(s.encode())
open(f'{OUT}/sw.js', 'w').write(s.replace('__VERSION__', sha.hexdigest()[:12]).replace('__FILES__', json.dumps(['./'] + files)))
print('site/', sum(os.path.getsize(f'{OUT}/{f}') for f in files) // 1024, 'KB,', len(files) + 3, 'files')
