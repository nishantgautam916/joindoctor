# Optional desktop check for the synthetic Chrome downloads in the temporary profile.
param([Parameter(Mandatory = $true)][string]$Profile)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Check-Xml([string]$Path) {
    $zip = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        foreach ($part in $zip.Entries) {
            if ($part.FullName -notmatch '\.(xml|rels)$') { continue }
            $reader = [Xml.XmlReader]::Create($part.Open())
            try {
                while ($reader.Read()) {
                    if ($reader.GetAttribute('TargetMode') -eq 'External') { throw 'External relationship' }
                }
            } finally { $reader.Dispose() }
        }
    } finally { $zip.Dispose() }
}

$excel = New-Object -ComObject Excel.Application
try {
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.EnableEvents = $false
    $excel.AutomationSecurity = 3
    $kinds = 'matched', 'allMain', 'audit', 'allLookup', 'full', 'lookup', 'totals', 'counts', 'formatted'
    $kinds += @(Get-ChildItem -LiteralPath $Profile -Filter 'extra-*.xlsx' | ForEach-Object { $_.BaseName })
    foreach ($kind in $kinds) {
        $path = Join-Path $Profile ($kind + '.xlsx')
        Check-Xml $path
        $book = $excel.Workbooks.Open($path, 0, $true)
        try {
            if ($book.RepairMode -or !$book.ReadOnly -or $book.ActiveSheet.Name -ne 'Summary') {
                throw 'Unexpected workbook state'
            }
            if ($book.ActiveSheet.Range('A1').Font.Size -ne 16) { throw 'Missing cover style' }
            $expected = if ($kind -eq 'audit') { 5 } elseif ($kind -in 'totals','counts','formatted') { 4 } else { 3 }
            if ($kind -like 'extra-*' -and $book.Worksheets.Item(2).Name -eq 'Matched') { $expected = 5 }
            if ($book.Worksheets.Count -ne $expected) { throw 'Unexpected tab count' }
            for ($i = 2; $i -le $expected; $i++) {
                $sheet = $book.Worksheets.Item($i)
                $sheet.Activate()
                $window = $excel.ActiveWindow
                $header = $sheet.Range('A1')
                if (!$window.FreezePanes -or $window.SplitRow -ne 1 -or !$header.Font.Bold -or
                    !$header.WrapText -or $header.Font.Size -ne 11 -or $header.Interior.Color -ne 5793792) {
                    throw 'Invalid data sheet styling or frozen row'
                }
                if ($sheet.UsedRange.Rows.Count -eq 1) {
                    if ($sheet.AutoFilterMode) { throw 'Unexpected filter on a header-only sheet' }
                } elseif (!$sheet.AutoFilterMode -or $sheet.AutoFilter.Range.Address() -ne $sheet.UsedRange.Address()) {
                    throw 'Filter range does not cover the table'
                }
                if ($kind -eq 'formatted' -and $i -eq 3) {
                    if ($sheet.Range('K3').Value2 -ne '' -or $sheet.Range('L3').Value2 -ne 6.75 -or
                        $sheet.Range('M3').Value2 -ne 1 -or $sheet.Range('K2').Value2 -ne 123400.6 -or
                        $sheet.Range('L3').Interior.Color -eq $sheet.Range('K2').Interior.Color) { throw 'Partial total failed' }
                }
                if ($kind -eq 'counts' -and $i -eq 3) {
                    if ($excel.WorksheetFunction.Sum($sheet.Range('F2:F26')) -ne 28) { throw 'Incorrect transaction count' }
                }
                if ($kind -eq 'totals' -and $i -eq 3) {
                    if ($excel.WorksheetFunction.Sum($sheet.Range('K2:K26')) -ne 440) { throw 'Incorrect group sum' }
                }
                if ($i -eq 2 -and $kind -in 'matched','allMain','audit') {
                    $count = if ($kind -eq 'allMain') { 40 } else { 25 }
                    if ($sheet.UsedRange.Rows.Count -ne ($count + 1)) { throw 'Incorrect pair sheet size' }
                    $sheet.AutoFilter.Range.AutoFilter(3, 'Exact match') | Out-Null
                    if (!$sheet.Rows.Item(22).Hidden -or $sheet.Rows.Item(2).Hidden) { throw 'Filter failed' }
                    $sheet.ShowAllData()
                }
            }
            Write-Output "Excel $($excel.Version) opened $kind read-only. XML, repair mode, styling, panes and filters passed."
        } finally { $book.Close($false) }
    }
} finally {
    $excel.Quit()
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel)
}
