$ErrorActionPreference = 'Stop'
$report = Join-Path $PSScriptRoot 'english\Bao-Cao-SE-Sequence-EN-Dac-Ta-VI.docx'
$pdf = Join-Path $PSScriptRoot 'english\Bao-Cao-SE-Sequence-EN-Dac-Ta-VI.pdf'
$word = $null
$document = $null
try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $word.AutomationSecurity = 3
    $document = $word.Documents.Open($report, $false, $true, $false)
    $document.Repaginate()
    $pages = $document.ComputeStatistics(2)
    $document.ExportAsFixedFormat($pdf, 17)
    Write-Output "Word render completed: $pages pages."
    Write-Output $pdf
} finally {
    if ($document) { try { $document.Close(0) } catch { Write-Warning 'Word document was already closed.' } }
    if ($word) { try { $word.Quit() } catch { Write-Warning 'Word application was already disconnected after export.' } }
}
