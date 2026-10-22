$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
& .\.venv\Scripts\python.exe -m PyInstaller --noconfirm --onedir --name Recognize --distpath .studio/Components --workpath .studio/py-build --specpath .studio --collect-data homr --copy-metadata homr --collect-data rapidocr --collect-binaries onnxruntime --log-level WARN engine/recognize.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
