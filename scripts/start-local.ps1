$ErrorActionPreference = "Stop"

function Stop-PortListener {
    param([int]$Port)

    $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if (-not $connections) {
        return
    }

    $processIds = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($processId in $processIds) {
        try {
            Stop-Process -Id $processId -Force -ErrorAction Stop
            Write-Host "Stopped process $processId on port $Port"
        }
        catch {
            Write-Warning ("Could not stop process {0} on port {1}: {2}" -f $processId, $Port, $_.Exception.Message)
        }
    }
}

$root = Split-Path -Parent $PSScriptRoot
$clientDir = Join-Path $root "client"
$serverDir = Join-Path $root "server\\fastapi"
$python = Join-Path $serverDir "venv\\Scripts\\python.exe"

if (-not (Test-Path $python)) {
    throw "Python virtualenv not found at $python"
}

Stop-PortListener -Port 3000
Stop-PortListener -Port 8000
Stop-PortListener -Port 8001

$serverOut = Join-Path $root "server-fastapi.log"
$serverErr = Join-Path $root "server-fastapi.err.log"
$clientOut = Join-Path $root "client-vite.log"
$clientErr = Join-Path $root "client-vite.err.log"

$env:PYTHONUNBUFFERED = "1"
$server = Start-Process -FilePath $python `
    -ArgumentList "-m uvicorn main:app --host 127.0.0.1 --port 8000" `
    -WorkingDirectory $serverDir `
    -RedirectStandardOutput $serverOut `
    -RedirectStandardError $serverErr `
    -PassThru

$client = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run dev -- --host 0.0.0.0 --port 3000" `
    -WorkingDirectory $clientDir `
    -RedirectStandardOutput $clientOut `
    -RedirectStandardError $clientErr `
    -PassThru

Write-Host "Started FastAPI (PID $($server.Id)) on http://127.0.0.1:8000"
Write-Host "Started Vite (PID $($client.Id)) on http://localhost:3000"
Write-Host "Worker is not started because this checkout uses inline pipeline dispatch by default."
