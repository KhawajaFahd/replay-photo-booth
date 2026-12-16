<# :
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -Command "iex (Get-Content -Raw -LiteralPath '%~f0')"
echo.
echo Take a photo of this whole window.
pause
exit /b
#>
# Read-only camera check. Changes nothing on the tablet.
function ask($u) { try { $r = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 4 $u).Content; "$r".Trim() } catch { "FAILED: " + $_.Exception.Message } }
function show($title, $value) { Write-Host "`n== $title" -ForegroundColor Yellow; $value | Out-String | Write-Host }

show "1. digiCamControl running?" $(if (Get-Process CameraControl -ErrorAction SilentlyContinue) { "YES" } else { "NO - open digiCamControl" })
$ports = netstat -ano -p tcp | Select-String 'LISTENING' | Select-String ':5513\s'
show "2. Web server on port 5513?" $(if ($ports) { "YES" } else { "NO - turn on Use webserver, then restart digiCamControl" })
show "3. Cameras the web server reports" (ask "http://localhost:5513/?slc=list&param1=cameras")
show "4. Same, by 127.0.0.1" (ask "http://127.0.0.1:5513/?slc=list&param1=cameras")
show "5. What the booth says" (ask "http://localhost:4600/api/kiosk/health")
$log = "$env:APPDATA\Replay Photo Booth\booth.log", "$env:APPDATA\replay-photo-booth\booth.log" | Where-Object { Test-Path $_ } | Select-Object -First 1
show "6. Booth error log (last 8 lines)" $(if ($log) { Get-Content $log -Tail 8 } else { "No log file found" })
