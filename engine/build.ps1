$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
node scripts/check-licenses.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node scripts/prepare-fingering.mjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& .\.venv\Scripts\python.exe -B engine/check_components.py | Out-Null
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& .\.venv\Scripts\python.exe -m PyInstaller --noconfirm --onedir --name Recognize --distpath .studio/Components --workpath .studio/py-build --specpath .studio --collect-data homr --copy-metadata homr --collect-data rapidocr --collect-binaries onnxruntime --log-level WARN engine/recognize.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
