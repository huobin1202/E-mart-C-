$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
function Await-Operation($operation, [Type]$resultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
    $task.Wait()
    return $task.Result
}
function Await-Action($operation) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and -not $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
    } | Select-Object -First 1
    $task = $method.Invoke($null, @($operation))
    $task.Wait()
}
$filePath = Join-Path $PSScriptRoot 'english\Bao-Cao-SE-Sequence-EN-Dac-Ta-VI.pdf'
$file = Await-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($filePath)) ([Windows.Storage.StorageFile])
$pdf = Await-Operation ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
Write-Output "PDF page count: $($pdf.PageCount)"
$previewRoot = Join-Path $PSScriptRoot 'pdf-preview'
[void][System.IO.Directory]::CreateDirectory($previewRoot)
for ($index = 0; $index -lt $pdf.PageCount; $index++) {
    $page = $pdf.GetPage($index)
    $memory = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    try {
        Await-Action ($page.RenderToStreamAsync($memory))
        $readStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($memory)
        $outputPath = Join-Path $previewRoot ('page-{0:D2}.png' -f ($index+1))
        $targetStream = [System.IO.File]::Create($outputPath)
        try { $readStream.CopyTo($targetStream) } finally { $targetStream.Dispose() }
    } finally { $memory.Dispose(); $page.Dispose() }
}
Write-Output "Rendered $($pdf.PageCount) preview pages."
