#!/usr/bin/env python3
"""Copy ../app and the libraries into web/ for the Mac app. / 把 ../app 和程序库复制成 Mac 应用用的 web/"""
import os, re, shutil
H = os.path.dirname(os.path.abspath(__file__)); APP = f'{H}/../app'; LIB = f'{H}/../web/lib'; OUT = f'{H}/web'
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
h = open(f'{APP}/index.html', encoding='utf-8').read()
h = re.sub(r'https://cdn[^"]*three@[^"]*', 'three.min.js', h); h = re.sub(r'https://cdn[^"]*3dmol@[^"]*', '3Dmol-min.js', h)
h = h.replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="native.css">').replace('<script src="app.js"></script>', '<script src="native.js"></script>\n<script src="app.js"></script>')
assert 'https://' not in h and h.count('native') == 2
open(f'{OUT}/index.html', 'w', encoding='utf-8').write(h)
for f in re.findall(r'<script src="([^"]+)"', h) + ['style.css', 'native.css']:
    shutil.copy({'three.min.js': f'{LIB}/three.min.js', '3Dmol-min.js': f'{LIB}/3Dmol.js'}.get(f, f'{H}/Sources/{f}' if f.startswith('native') else f'{APP}/{f}'), f'{OUT}/{f}')
