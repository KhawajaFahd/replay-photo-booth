# Run once on the tablet: right-click > Run with PowerShell as administrator.
#Requires -RunAsAdministrator
# Phones on the booth Wi-Fi may open the admin page; nothing else may reach the camera software.
New-NetFirewallRule -DisplayName 'Replay Booth admin' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4600 -RemoteAddress LocalSubnet -Profile Any | Out-Null
New-NetFirewallRule -DisplayName 'Block digiCamControl web server' -Direction Inbound -Action Block -Protocol TCP -LocalPort 5513 -Profile Any | Out-Null
# No sleeping while plugged in.
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
# Stop Windows putting the camera's USB port to sleep.
powercfg /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0
powercfg /setactive SCHEME_CURRENT
Write-Output 'Tablet is set up.'
Read-Host 'Press Enter to close'
