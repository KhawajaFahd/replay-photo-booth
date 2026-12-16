# Prints one sheet with the printer's saved settings on the chosen paper size, then watches the Windows queue.
# Exit 0 = the job left the queue without an error. Exit 1 = the last line says what went wrong.
param(
  [Parameter(Mandatory = $true)][string]$Image,
  [Parameter(Mandatory = $true)][string]$Printer,
  [Parameter(Mandatory = $true)][string]$JobName,
  [int]$TimeoutSec = 180,
  [int]$PaperWidth = 0,
  [int]$PaperHeight = 0
)
$ErrorActionPreference = 'Stop'
function Fail($message) { Write-Output $message; exit 1 }
function Find-Job { Get-PrintJob -PrinterName $Printer | Where-Object { $_.DocumentName -eq $JobName } }
function Remove-Job { Find-Job | ForEach-Object { Remove-PrintJob -InputObject $_ -ErrorAction SilentlyContinue } }

try {
  Add-Type -AssemblyName System.Drawing
  $status = "$((Get-Printer -Name $Printer).PrinterStatus)"
  if ($status -match 'Offline|Error|PaperOut|PaperJam|DoorOpen|NoToner') { Fail "Printer says: $status" }

  $picture = [System.Drawing.Image]::FromFile($Image)
  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.PrinterSettings.PrinterName = $Printer
  if (-not $doc.PrinterSettings.IsValid) { Fail "Printer not found: $Printer" }
  $doc.DocumentName = $JobName
  $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  $doc.OriginAtMargins = $false
  # The paper size saved in the printer's preferences wins if it is the booth's size in either
  # direction (paper can be fed sideways, and borderless settings belong to that saved size).
  function Same-Size($p) {
    $short = [Math]::Min($p.Width, $p.Height); $long = [Math]::Max($p.Width, $p.Height)
    return ([Math]::Abs($short - $PaperWidth) -le 8) -and ([Math]::Abs($long - $PaperHeight) -le 8)
  }
  if ($PaperWidth -and -not (Same-Size $doc.DefaultPageSettings.PaperSize)) {
    $sizes = @($doc.PrinterSettings.PaperSizes | Where-Object { Same-Size $_ })
    $pick = @($sizes | Where-Object { $_.PaperName -match 'orderless' }) + $sizes | Select-Object -First 1
    # Sizes the driver does not list are asked for as a custom size.
    if (-not $pick) { $pick = New-Object System.Drawing.Printing.PaperSize('Booth', $PaperWidth, $PaperHeight) }
    $doc.DefaultPageSettings.PaperSize = $pick
  }
  $doc.add_PrintPage({
      param($source, $e)
      $page = $e.PageBounds
      $size = $e.PageSettings.PaperSize
      $area = $e.PageSettings.PrintableArea
      # Reported back so a wrong print can be explained. Sizes are in hundredths of an inch.
      $script:used = "paper '$($size.PaperName)' $($size.Width)x$($size.Height), page $($page.Width)x$($page.Height), printable $([int]$area.Width)x$([int]$area.Height) from $([int]$area.X),$([int]$area.Y)"
      if (($picture.Width -gt $picture.Height) -ne ($page.Width -gt $page.Height)) {
        $picture.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone)
      }
      # Fit the whole sheet inside what the printer can actually print, so the logo is never cut off.
      # (0,0) is the corner of that printable area. Windows reports it unturned on landscape pages.
      $pw = $area.Width; $ph = $area.Height
      if ($e.PageSettings.Landscape) { $pw = $area.Height; $ph = $area.Width }
      $scale = [Math]::Min($pw / $picture.Width, $ph / $picture.Height)
      $w = $picture.Width * $scale
      $h = $picture.Height * $scale
      $x = ($pw - $w) / 2
      $y = ($ph - $h) / 2
      $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $e.Graphics.DrawImage($picture, [single]$x, [single]$y, [single]$w, [single]$h)
    })
  $doc.Print()
  $picture.Dispose()

  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 1
    $job = Find-Job
    if (-not $job) { Write-Output "OK $script:used"; exit 0 }
    $state = "$($job.JobStatus)"
    if ($state -match 'Error|Offline|PaperOut|Blocked|UserIntervention') { Remove-Job; Fail "Printer problem: $state" }
    if ($state -match 'Printed|Completed') { Write-Output "OK $script:used"; exit 0 }
  }
  Remove-Job
  Fail 'Print did not finish in time'
} catch {
  Fail $_.Exception.Message
}
