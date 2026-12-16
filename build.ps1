# src -> index.html (one file + img). Run: powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$utf8 = New-Object Text.UTF8Encoding($false)
function Read-Src($p) { [IO.File]::ReadAllText([IO.Path]::Combine($root, 'src', $p), $utf8).Trim([char]0xFEFF) }
function Protect-Json($s) { $null = $s | ConvertFrom-Json; $s.Trim().Replace('</', '<\/') }
$places = @()
foreach ($f in 'food12', 'food3', 'food45', 'cafeshop', 'places') {
  $j = Protect-Json (Read-Src "data\$f.json")
  $places += $j.Substring(1, $j.Length - 2).Trim().Trim(',')
}
$data = '{"places":[' + ($places -join ",`n") + '],"matrix":' + (Protect-Json (Read-Src 'data\matrix.json')) + ',"tolls":' + (Protect-Json (Read-Src 'data\tolls.json')) + ',"photos":' + (Protect-Json (Read-Src 'data\photos.json')) + '}'
$html = (Read-Src 'template.html').Replace('/*CSS*/', (Read-Src 'app.css')).Replace('/*DATA*/', $data).Replace('/*CONFIG*/', (Protect-Json (Read-Src 'data\config.json'))).Replace('/*JS*/', (Read-Src 'app.js'))
[IO.File]::WriteAllText([IO.Path]::Combine($root, 'index.html'), $html, $utf8)
"built index.html $([math]::Round($html.Length / 1KB)) KB"
