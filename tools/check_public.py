#!/usr/bin/env python3
"""Fail if files that would be committed contain personal data, secrets or calculation results.
检查将要公开的文件里有没有个人信息、密钥或计算结果。用法：python3 tools/check_public.py"""
import os, re, subprocess, sys
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); os.chdir(R)
try: files = subprocess.run(['git', 'ls-files', '-co', '--exclude-standard', '-z'], capture_output=True, text=True, check=True).stdout.split('\0')
except Exception: files = [os.path.join(d, f)[2:] for d, _, fs in os.walk('.') for f in fs if not re.search(r'/(\.git|node_modules|dist|site)(/|$)', d) and not d.startswith('./mac/web')]
VENDOR = ('web/lib/', 'THIRD_PARTY.txt')
RULES = {
    'email': r'[A-Za-z0-9._%+-]+@(?!example\.)[A-Za-z0-9-]+\.[A-Za-z]{2,}', 'home folder': r'/(?:Users|home)/(?!runner\b)[A-Za-z][\w.-]+',
    'private key': r'-----BEGIN [A-Z ]*PRIVATE KEY', 'token': r'\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,})',
    'private address': r'\b(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+\b', 'chat or session link': r'claude\.ai/|session_\w{10,}',
}
DATA = re.compile(r'\.(chk|gbw|fchk|fch|molden|cube|cub|log|out|gjf|com|tmp|rwf|hess|bin)$|(^|/)(control|mos|alpha|beta|coord|basis)$|\.molden\.input$', re.I)
bad = []
for f in filter(None, files):
    if not os.path.isfile(f): continue
    if DATA.search(f): bad.append((f, 'calculation file'))
    if os.path.getsize(f) > 2_000_000: bad.append((f, 'larger than 2 MB'))
    if f.startswith(VENDOR): continue
    raw = open(f, 'rb').read()
    if b'\0' in raw[:8192]: # pictures: look only for embedded metadata
        if re.search(rb'Exif\0\0|<x:xmpmeta', raw): bad.append((f, 'picture metadata'))
        continue
    t = raw.decode('utf-8', 'ignore')
    for name, rx in RULES.items():
        for m in re.finditer(rx, t): bad.append((f"{f}:{t.count(chr(10), 0, m.start()) + 1}", name))
for w, n in bad: print(f'FOUND {n}: {w}')
print('checked', len([f for f in files if f]), 'files,', len(bad), 'problems'); sys.exit(bool(bad))
