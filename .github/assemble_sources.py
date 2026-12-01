from pathlib import Path
import json,hashlib,shutil
root=Path.cwd()
manifest=json.loads((root/'deploy-parts/manifest.json').read_text())
allowed={f'sources/{name}.pdf' for name in ['d014','d015','d016','d017','d063','d064']}
for item in manifest['files']:
    assert item['path'] in allowed
    content=b''.join((root/path).read_bytes() for path in item['parts'])
    assert len(content)==item['size']
    assert hashlib.sha256(content).hexdigest()==item['sha256']
    target=root/item['path'];target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(content)
    print('Verified and assembled',item['path'],len(content))
shutil.rmtree(root/'deploy-parts')
