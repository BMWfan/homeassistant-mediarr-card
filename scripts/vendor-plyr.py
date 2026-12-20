"""Rebuild via python3 scripts/vendor-plyr.py /path/to/plyr-3.8.5.tgz after npm pack --ignore-scripts plyr@3.8.5."""
import base64
import hashlib
import json
from pathlib import Path
import sys
import tarfile

archive = Path(sys.argv[1])
integrity = 'SqGU1s76fq4lI8ABYhi1uxwrcLGYqmyiMazFAUIOQKKwt6S7FfflEMljLaM3SV8HUUb1KdZ04FY/SNFRpPZHUw=='
if base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode() != integrity:
    sys.exit('Unexpected Plyr archive')
with tarfile.open(archive, 'r:gz') as package:
    def read(name):
        return package.extractfile('package/' + name).read().decode()
    license_text = read('LICENSE.md')
    script = read('dist/plyr.min.js').split('//# sourceMappingURL=')[0]
    css = read('dist/plyr.css')
    icons = read('dist/plyr.svg')
# about:srcdoc has no host. Never inspect a cross-origin ancestor to find icons.
if script.count('window.top.location.host') != 1:
    sys.exit('Review the upstream icon lookup')
script = script.replace('window.top.location.host', '""')
dest = Path(__file__).resolve().parents[1] / 'plyr-vendor.js'
with dest.open('w', encoding='utf-8', newline='\n') as output:
    output.write('/*! Plyr 3.8.5, local sprite host patch. See scripts/vendor-plyr.py.\n' + license_text + '\n*/\n')
    for key, text in [('plyrScript',script),('plyrCSS',css),('plyrIcons',icons[icons.index('<svg '):])]:
        output.write('export const ' + key + ' = ' + json.dumps(text).replace('<',r'\u003c') + ';\n')
