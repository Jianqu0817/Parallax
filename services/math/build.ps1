# Run from the Parallax root. Resolve SymPy from uv.lock, keeping PyInstaller out of .venv.
$ErrorActionPreference = 'Stop'
$build = Join-Path $PSScriptRoot 'build'
uv run --locked --isolated --with pyinstaller==6.19.0 python -m PyInstaller `
    --noconfirm --onedir --name math-worker --log-level WARN `
    --workpath $build --specpath $build --distpath dist `
    --paths (Resolve-Path reuse/classic_math) (Join-Path $PSScriptRoot 'worker.py')
exit $LASTEXITCODE
