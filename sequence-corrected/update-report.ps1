$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.Drawing

$taskRoot = $PSScriptRoot
$outputRoot = Join-Path $taskRoot 'english'
$sourceFile = 'C:\Users\anvab\Downloads\Bao-Cao-SE(3).docx'
$workRoot = Join-Path $taskRoot 'docx-working-final'
if (Test-Path -LiteralPath $workRoot) {
    if (-not (Test-Path -LiteralPath (Join-Path $workRoot 'word\document.xml'))) {
        throw 'The Word staging directory does not contain the expected document.'
    }
} else {
    [System.IO.Compression.ZipFile]::ExtractToDirectory($sourceFile, $workRoot)
}
$documentFile = Join-Path $workRoot 'word\document.xml'
$relationshipsFile = Join-Path $workRoot 'word\_rels\document.xml.rels'
$doc = New-Object System.Xml.XmlDocument
$doc.PreserveWhitespace = $true
$doc.Load($documentFile)
$rels = New-Object System.Xml.XmlDocument
$rels.Load($relationshipsFile)
$ns = New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
$w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
$ns.AddNamespace('w', $w)
$ns.AddNamespace('a', 'http://schemas.openxmlformats.org/drawingml/2006/main')
$ns.AddNamespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
$ns.AddNamespace('wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing')
$specs = Get-Content -LiteralPath (Join-Path $outputRoot 'Dac-Ta-Use-Case-Tieng-Viet.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$tables = $doc.SelectNodes('//w:body/w:tbl', $ns)
if ($tables.Count -ne 15 -or $specs.Count -ne 11) { throw 'Unexpected document structure or specification count.' }

function Add-WordNode($parent, [string]$name) {
    $node = $doc.CreateElement('w', $name, $w)
    [void]$parent.AppendChild($node)
    return $node
}

function Set-WordAttribute($node, [string]$name, [string]$value) {
    $attribute = $doc.CreateAttribute('w', $name, $w)
    $attribute.Value = $value
    [void]$node.Attributes.SetNamedItem($attribute)
}

function Set-CellText($cell, [object[]]$paragraphs, [bool]$bold) {
    foreach ($child in @($cell.ChildNodes)) {
        if ($child.LocalName -ne 'tcPr') { [void]$cell.RemoveChild($child) }
    }
    foreach ($text in $paragraphs) {
        $p = Add-WordNode $cell 'p'
        $pPr = Add-WordNode $p 'pPr'
        $spacing = Add-WordNode $pPr 'spacing'
        Set-WordAttribute $spacing 'after' '60'
        Set-WordAttribute $spacing 'line' '230'
        Set-WordAttribute $spacing 'lineRule' 'auto'
        $run = Add-WordNode $p 'r'
        $rPr = Add-WordNode $run 'rPr'
        $fonts = Add-WordNode $rPr 'rFonts'
        Set-WordAttribute $fonts 'ascii' 'Times New Roman'
        Set-WordAttribute $fonts 'hAnsi' 'Times New Roman'
        $size = Add-WordNode $rPr 'sz'
        Set-WordAttribute $size 'val' '21'
        $language = Add-WordNode $rPr 'lang'
        Set-WordAttribute $language 'val' 'vi-VN'
        if ($bold) { [void](Add-WordNode $rPr 'b') }
        $t = Add-WordNode $run 't'
        $t.InnerText = [string]$text
    }
}

$labels = @('Mã chức năng', 'Tên chức năng', 'Tác nhân', 'Mô tả', 'Điều kiện trước', 'Điều kiện sau', 'Luồng xử lý chính', 'Luồng thay thế / ngoại lệ')
$imageCount = 0
for ($i = 0; $i -lt 11; $i++) {
    $spec = $specs[$i]
    $table = $tables[$i + 4]
    # Start each use case on a fresh page, rather than below the preceding figure.
    $caseHeading = $table.PreviousSibling
    while ($caseHeading -and $caseHeading.LocalName -eq 'p') {
        $caseHeadingText = ($caseHeading.SelectNodes('.//w:t', $ns) | ForEach-Object { $_.InnerText }) -join ''
        if ($caseHeadingText -match ('^3\.3\.\d+\.\s*' + $spec.id + '\b')) {
            $caseHeadingPr = $caseHeading.SelectSingleNode('w:pPr', $ns)
            if (-not $caseHeadingPr) { $caseHeadingPr = $doc.CreateElement('w', 'pPr', $w); [void]$caseHeading.PrependChild($caseHeadingPr) }
            if (-not $caseHeadingPr.SelectSingleNode('w:pageBreakBefore', $ns)) { [void](Add-WordNode $caseHeadingPr 'pageBreakBefore') }
            if (-not $caseHeadingPr.SelectSingleNode('w:keepNext', $ns)) { [void](Add-WordNode $caseHeadingPr 'keepNext') }
            break
        }
        $caseHeading = $caseHeading.PreviousSibling
    }
    $rows = $table.SelectNodes('w:tr', $ns)
    if ($rows.Count -ne 8) { throw "Unexpected row count for $($spec.id)" }
    $values = @($spec.id, $spec.name, $spec.actors, $spec.description, $spec.preconditions, $spec.postconditions, '', '')
    for ($j = 0; $j -lt 8; $j++) {
        $cells = $rows[$j].SelectNodes('w:tc', $ns)
        Set-CellText $cells[0] @($labels[$j]) $true
        if ($j -eq 6) {
            $steps = @(); $number = 1
            foreach ($step in $spec.main) { $steps += "${number}. $step"; $number++ }
            Set-CellText $cells[1] $steps $false
        } elseif ($j -eq 7) {
            Set-CellText $cells[1] @($spec.alternatives) $false
        } else {
            Set-CellText $cells[1] @($values[$j]) $false
        }
        # Long specification rows must be able to continue on another page.
        foreach ($node in @($rows[$j].SelectNodes('w:trPr/w:cantSplit | w:trPr/w:trHeight | w:trPr/w:tblHeader', $ns))) {
            [void]$node.ParentNode.RemoveChild($node)
        }
    }

    $relationshipId = 'rId' + (14 + $i)
    $relationship = @($rels.DocumentElement.ChildNodes | Where-Object { $_.GetAttribute('Id') -eq $relationshipId })
    if ($relationship.Count -ne 1) { throw "Missing image relationship: $relationshipId" }
    $imageFile = Join-Path $outputRoot ($spec.id + '.png')
    $targetFile = Join-Path (Join-Path $workRoot 'word') $relationship[0].GetAttribute('Target')
    Copy-Item -LiteralPath $imageFile -Destination $targetFile -Force
    $image = [System.Drawing.Image]::FromFile($imageFile)
    try {
        # Six-inch text width, up to eight inches high; preserve image aspect ratio.
        $factor = [math]::Min(5486400.0 / $image.Width, 7315200.0 / $image.Height)
        $cx = [string][long][math]::Round($image.Width * $factor)
        $cy = [string][long][math]::Round($image.Height * $factor)
    } finally { $image.Dispose() }

    $blip = $doc.SelectSingleNode("//w:body/w:p//a:blip[@r:embed='$relationshipId']", $ns)
    if ($null -eq $blip) { throw "Missing drawing for $($spec.id)" }
    $drawing = $blip.SelectSingleNode('ancestor::w:drawing', $ns)
    foreach ($extent in $drawing.SelectNodes('.//wp:extent | .//a:xfrm/a:ext', $ns)) {
        $extent.SetAttribute('cx', $cx)
        $extent.SetAttribute('cy', $cy)
    }
    foreach ($crop in @($drawing.SelectNodes('.//a:srcRect', $ns))) { [void]$crop.ParentNode.RemoveChild($crop) }
    $docPr = $drawing.SelectSingleNode('.//wp:docPr', $ns)
    if ($docPr) {
        $docPr.SetAttribute('name', $spec.id + ' English sequence diagram')
        $docPr.SetAttribute('descr', 'Corrected sequence diagram, English labels. See the Vietnamese specification above.')
    }
    $pictureParagraph = $drawing.SelectSingleNode('ancestor::w:p', $ns)
    $pPr = $pictureParagraph.SelectSingleNode('w:pPr', $ns)
    if ($null -eq $pPr) {
        $pPr = $doc.CreateElement('w', 'pPr', $w)
        [void]$pictureParagraph.PrependChild($pPr)
    }
    $jc = $pPr.SelectSingleNode('w:jc', $ns)
    if ($null -eq $jc) { $jc = Add-WordNode $pPr 'jc' }
    Set-WordAttribute $jc 'val' 'center'
    foreach ($spacingNode in @($pPr.SelectNodes('w:spacing', $ns))) { [void]$pPr.RemoveChild($spacingNode) }
    $spacing = Add-WordNode $pPr 'spacing'
    Set-WordAttribute $spacing 'before' '0'
    Set-WordAttribute $spacing 'after' '0'
    Set-WordAttribute $spacing 'line' '240'
    Set-WordAttribute $spacing 'lineRule' 'auto'
    # Keep the sequence heading with its image on a fresh page.
    $heading = $pictureParagraph.PreviousSibling
    while ($heading -and $heading.LocalName -eq 'p' -and -not $heading.SelectSingleNode('.//w:t', $ns)) { $heading = $heading.PreviousSibling }
    if ($heading -and $heading.LocalName -eq 'p') {
        $headingText = ($heading.SelectNodes('.//w:t', $ns) | ForEach-Object { $_.InnerText }) -join ''
        if ($headingText -match 'Sơ đồ tuần tự') {
            $headingPr = $heading.SelectSingleNode('w:pPr', $ns)
            if ($null -eq $headingPr) { $headingPr = $doc.CreateElement('w', 'pPr', $w); [void]$heading.PrependChild($headingPr) }
            if (-not $headingPr.SelectSingleNode('w:pageBreakBefore', $ns)) { [void](Add-WordNode $headingPr 'pageBreakBefore') }
            if (-not $headingPr.SelectSingleNode('w:keepNext', $ns)) { [void](Add-WordNode $headingPr 'keepNext') }
        }
    }
    $imageCount++
}

foreach ($paragraph in $doc.SelectNodes('//w:body/w:p', $ns)) {
    $paragraphText = ($paragraph.SelectNodes('.//w:t', $ns) | ForEach-Object { $_.InnerText }) -join ''
    if ($paragraphText -match '^CHƯƠNG 4\.') {
        $properties = $paragraph.SelectSingleNode('w:pPr', $ns)
        if (-not $properties) { $properties = $doc.CreateElement('w', 'pPr', $w); [void]$paragraph.PrependChild($properties) }
        if (-not $properties.SelectSingleNode('w:pageBreakBefore', $ns)) { [void](Add-WordNode $properties 'pageBreakBefore') }
        break
    }
}

# Ask Word to refresh generated fields when opened, if fields are present.
$settingsFile = Join-Path $workRoot 'word\settings.xml'
$settings = New-Object System.Xml.XmlDocument
$settings.Load($settingsFile)
$settingsNs = New-Object System.Xml.XmlNamespaceManager($settings.NameTable)
$settingsNs.AddNamespace('w', $w)
$updateFields = $settings.SelectSingleNode('//w:updateFields', $settingsNs)
if (-not $updateFields) { $updateFields = $settings.CreateElement('w', 'updateFields', $w); [void]$settings.DocumentElement.AppendChild($updateFields) }
$updateFields.SetAttribute('val', $w, 'true') | Out-Null
$settings.Save($settingsFile)
$doc.Save($documentFile)

$outputFile = Join-Path $outputRoot 'Bao-Cao-SE-Sequence-EN-Dac-Ta-VI.docx'
# Open XML package paths must use forward slashes, including on .NET Framework.
$stream = [System.IO.File]::Open($outputFile, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($partFile in Get-ChildItem -LiteralPath $workRoot -File -Recurse) {
        $partName = $partFile.FullName.Substring($workRoot.Length + 1).Replace('\', '/')
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $partFile.FullName, $partName, [System.IO.Compression.CompressionLevel]::Optimal)
    }
} finally {
    $archive.Dispose()
    $stream.Dispose()
}
Write-Output "Updated 11 Vietnamese specification tables and $imageCount English sequence images."
Write-Output $outputFile
