"""Decode bundled sounds offline and check minimum Python syntax; no playback."""
import ast
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def main():
    files = list(ROOT.glob('*.py'))
    files += list((ROOT/'app/airfield').rglob('*.py')) + list((ROOT/'lab').rglob('*.py'))
    syntax_errors = []
    for path in files:
        try:
            ast.parse(path.read_text(), filename=str(path), feature_version=(3, 10))
        except (SyntaxError, UnicodeError) as error:
            syntax_errors.append([str(path.relative_to(ROOT)), str(error)])
    audio = sorted(p for p in (ROOT/'app/web/assets').rglob('*') if p.suffix in ('.wav', '.mp3', '.ogg'))
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        raise SystemExit('This optional audit requires ffmpeg; the installation itself does not.')
    def check(path):
        try:
            result = subprocess.run([ffmpeg, '-nostdin', '-v', 'error', '-threads', '1', '-i', str(path),
                                     '-f', 'null', '-'], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=30)
            return dict(file=str(path.relative_to(ROOT)), ok=result.returncode == 0,
                        error=result.stderr.decode(errors='replace')[:300])
        except subprocess.TimeoutExpired:
            return dict(file=str(path.relative_to(ROOT)), ok=False, error='Audio decode timed out')
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(check, audio))
    print(json.dumps(dict(python_310_syntax_files=len(files), syntax_errors=syntax_errors,
                         audio_files=len(results), failed=sum(not row['ok'] for row in results),
                         results=results), indent=2))
    if syntax_errors or any(not row['ok'] for row in results):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
