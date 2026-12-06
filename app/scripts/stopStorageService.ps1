$ErrorActionPreference = 'Stop'
Set-Service StorSvc -StartupType Disabled
$service = Get-Service StorSvc
Write-Output "The Storage Service is $($service.Status)"
$deadline = (Get-Date).AddMinutes(2)
while ($service.Status -like '*Pending' -and (Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 200
  $service.Refresh()
}
Write-Output "The Storage Service is $($service.Status) before it is stopped"
if ($service.Status -ne 'Stopped') {
  Stop-Service StorSvc -Force
}
