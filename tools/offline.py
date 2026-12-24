#!/usr/bin/env python3
"""Build a single HTML file that works without a server: dist/webmolviz-offline.html / 生成单文件离线版"""
import os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); r = lambda p: open(f'{R}/{p}', encoding='utf-8').read()
js = lambda p: '<script>' + r(p).replace('</script', '<\\/script') + '\n</script>'
h = r('app/index.html').replace('<link rel="stylesheet" href="style.css">', '<style>' + r('app/style.css') + '</style>')
h = re.sub(r'<script src="([^"]+)"></script>', lambda m: js('web/lib/three.min.js' if 'three@' in m[1] else 'web/lib/3Dmol.js' if '3dmol@' in m[1] else 'app/' + m[1]), h)
os.makedirs(f'{R}/dist', exist_ok=True); open(f'{R}/dist/webmolviz-offline.html', 'w', encoding='utf-8').write(h); print(len(h) // 1024, 'KB')
