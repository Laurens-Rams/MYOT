"""Exercise the Unix bootstrap with a fake vendor download, never the network."""
import hashlib
import io
import os
from pathlib import Path
import platform
import subprocess
import sys
import tarfile
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]

@unittest.skipUnless(sys.platform in ('darwin','linux'),'Unix bootstrap')
class BootstrapChecks(unittest.TestCase):
    def exercise(self, corrupt=False):
        with tempfile.TemporaryDirectory(prefix='myot-bootstrap-check-') as temp:
            temp=Path(temp);fake=temp/'bin';fake.mkdir()
            (fake/'node').write_text('#!/bin/sh\nexit 1\n');(fake/'node').chmod(0o755)
            arch='arm64' if platform.machine() in ('arm64','aarch64') else 'x64'
            stem=f'node-v24.0.0-{sys.platform}-{arch}'
            content=b'#!/bin/sh\nif [ "$1" = "-e" ]; then exit 0; fi\nprintf "BOOTSTRAP_FIXTURE\\n"\n'
            archive=temp/'fixture.tar.gz'
            with tarfile.open(archive,'w:gz') as tar:
                info=tarfile.TarInfo(stem+'/bin/node');info.size=len(content);info.mode=0o755;tar.addfile(info,io.BytesIO(content))
            sha=hashlib.sha256(archive.read_bytes()).hexdigest() if not corrupt else '0'*64
            index=f'{sha}  {stem}.tar.gz\n'
            curl=f'''#!{sys.executable}
import sys,shutil
from pathlib import Path
args=sys.argv[1:]; target=Path(args[args.index('--output')+1]); urls=[a for a in args if a.startswith('https://')]
assert len(urls)==1
url=urls[0]
if url=='https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt':target.write_text({index!r})
elif url=={('https://nodejs.org/dist/v24.0.0/'+stem+'.tar.gz')!r}:shutil.copyfile({str(archive)!r},target)
else:raise SystemExit('Unexpected network destination')
'''
            (fake/'curl').write_text(curl);(fake/'curl').chmod(0o755)
            env={**os.environ,'PATH':str(fake)+os.pathsep+os.environ['PATH'],'XDG_CACHE_HOME':str(temp/'cache')}
            r=subprocess.run(['bash',str(ROOT/'start.sh'),'--version'],env=env,text=True,capture_output=True,timeout=15)
            cache=temp/f'cache/mind-your-own-traffic/node24-{sys.platform}-{arch}'
            if corrupt:
                self.assertNotEqual(r.returncode,0);self.assertFalse(cache.exists());self.assertNotIn('BOOTSTRAP_FIXTURE',r.stdout)
            else:
                self.assertEqual(r.returncode,0,r.stdout+r.stderr);self.assertTrue((cache/'bin/node').is_file());self.assertIn('BOOTSTRAP_FIXTURE',r.stdout)
                # A second launch uses the cached runtime without attempting a download.
                (fake/'curl').write_text('#!/bin/sh\nexit 19\n')
                again=subprocess.run(['bash',str(ROOT/'start.sh'),'--version'],env=env,text=True,capture_output=True,timeout=10)
                self.assertEqual(again.returncode,0,again.stderr);self.assertIn('BOOTSTRAP_FIXTURE',again.stdout)
    def test_verified_archive_and_cache(self):self.exercise()
    def test_bad_checksum_never_runs(self):self.exercise(corrupt=True)

if __name__=='__main__':unittest.main()
