"""Explicit local build and pinned ABI loader; never installs or captures."""
import ctypes as C
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

LAB = Path(__file__).resolve().parents[2]
RUNTIME = Path(os.environ.get('MYOT_NDPI_RUNTIME', str(LAB/'outputs/app-bursts-mvp/ndpi-runtime')))
SOURCE = Path(__file__).with_name('ndpi_bridge.c')
SCHEMA = 'app-bursts-ndpi-v1'


def digest(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for data in iter(lambda:f.read(1024*1024),b''):h.update(data)
    return h.hexdigest()


def manifest(*, verify=False):
    data=json.loads((RUNTIME/'build.json').read_text())
    if data['schema']!=SCHEMA or data['version']!='6.0.0':raise ValueError('Unsupported nDPI build')
    if verify:
        for path,key in [(SOURCE,'source_sha256'),(RUNTIME/'bridge.dylib','bridge_sha256'),
                         (Path(data['library']),'library_sha256')]:
            if digest(path)!=data[key]:raise ValueError('nDPI build changed; rebuild before use')
    return data


def status():
    try:
        data=manifest()
        return dict(ready=True,schema=SCHEMA,version=data['version'],message='Ready for the next test')
    except (OSError,ValueError,KeyError):
        return dict(ready=False,schema=SCHEMA,message='Protocol reader is not prepared on this computer')


def build():
    # Match this Mac's existing Homebrew installation; no additional build
    # package or replacement library is installed as a side effect.
    prefix=next((p for p in (Path('/opt/homebrew/opt/ndpi'),Path('/usr/local/opt/ndpi')) if p.is_dir()),Path('/opt/homebrew/opt/ndpi'))
    directory=prefix/'lib';library=(directory/'libndpi.so').resolve(strict=True)
    native=C.CDLL(str(library));native.ndpi_revision.restype=C.c_char_p
    version=native.ndpi_revision().decode()
    if version!='6.0.0':raise ValueError('Validate this ABI before using a different nDPI version')
    include=prefix/'include/ndpi'
    RUNTIME.mkdir(parents=True,exist_ok=True)
    dest=RUNTIME/'bridge.dylib';temp=dest.with_suffix('.tmp.dylib')
    command=['clang','-Wall','-Wextra','-Werror','-O2','-dynamiclib','-I'+str(include),
             str(SOURCE),str(library),'-Wl,-rpath,'+str(directory),'-o',str(temp)]
    subprocess.run(command,check=True,timeout=60);temp.replace(dest)
    data=dict(schema=SCHEMA,version=version,library=str(library),source_sha256=digest(SOURCE),
              bridge_sha256=digest(dest),library_sha256=digest(library),command=command)
    (RUNTIME/'build.json').write_text(json.dumps(data,indent=2)+'\n')
    return data


class Result(C.Structure):
    _fields_=[('protocol',C.c_char*96),('confidence',C.c_char*64),('hostname',C.c_char*256),
              ('state',C.c_uint),('processed',C.c_uint),('guessed',C.c_uint)]


class Native:
    def __init__(self):
        self.build=manifest(verify=True)
        lib=self.lib=C.CDLL(str(RUNTIME/'bridge.dylib'))
        for name,args,result in [
            ('lab_init',[C.c_int],C.c_void_p),('lab_close',[C.c_void_p],None),
            ('lab_version',[],C.c_char_p),('lab_flow_new',[],C.c_void_p),
            ('lab_flow_close',[C.c_void_p],None),
            ('lab_packet',[C.c_void_p,C.c_void_p,C.c_char_p,C.c_uint,C.c_ulonglong,C.POINTER(Result)],C.c_int)]:
            f=getattr(lib,name);f.argtypes=args;f.restype=result
        if lib.lab_version()!=b'6.0.0':raise ValueError('nDPI ABI version differs')
        self.module=None;self.reset()

    def reset(self):
        if self.module:self.lib.lab_close(self.module)
        self.module=self.lib.lab_init(1)
        if not self.module:raise RuntimeError('nDPI configuration failed')

    def new(self):
        flow=self.lib.lab_flow_new()
        if not flow:raise MemoryError('nDPI flow allocation failed')
        return flow

    def drop(self,flow):self.lib.lab_flow_close(flow)

    def packet(self,flow,ip,stamp_ms):
        r=Result()
        if self.lib.lab_packet(self.module,flow,ip,len(ip),stamp_ms,C.byref(r)):
            raise ValueError('nDPI rejected packet')
        return dict(protocol=r.protocol.decode('utf8','replace'),confidence=r.confidence.decode(),
                    hostname=r.hostname.decode('utf8','replace'),state=r.state,
                    processed=r.processed,guessed=bool(r.guessed))

    def close(self):
        if self.module:self.lib.lab_close(self.module);self.module=None


if __name__=='__main__':
    if sys.argv[1:]!=['build']:raise SystemExit('Use: python -m wifi.mvp.ndpi_native build')
    print(json.dumps(build(),indent=2))
