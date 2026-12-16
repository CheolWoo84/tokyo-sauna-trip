# index.html + img -> one self-contained HTML file. Run build.ps1 first.
param([string]$Out)
$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $MyInvocation.MyCommand.Path; $u8 = New-Object Text.UTF8Encoding($false)
if (-not $Out) { $Out = [IO.Path]::Combine((Split-Path -Parent $root), 'JAPAN_SAUNA_TRIP_2027.html') }
$h = [IO.File]::ReadAllText("$root\index.html", $u8)
$enc = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | ? { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object Drawing.Imaging.EncoderParameters 1; $ep.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality, [long]76)
$names = [regex]::Matches($h, '"img":\s*"([\w.-]+\.jpg)"') | % { $_.Groups[1].Value } | select -Unique
$map = @()
foreach ($n in $names) {
  $im = [Drawing.Image]::FromFile("$root\img\$n"); $s = [math]::Min(1, 1000 / [math]::Max($im.Width, $im.Height)); $w = [int]($im.Width * $s); $t = [int]($im.Height * $s)
  $bm = New-Object Drawing.Bitmap $w, $t; $g = [Drawing.Graphics]::FromImage($bm); $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($im, 0, 0, $w, $t)
  $ms = New-Object IO.MemoryStream; $bm.Save($ms, $enc, $ep); $map += '"' + $n + '":"data:image/jpeg;base64,' + [Convert]::ToBase64String($ms.ToArray()) + '"'
  $g.Dispose(); $bm.Dispose(); $im.Dispose(); $ms.Dispose()
}
# photos come from the embedded map; shared links point to the public page, not to a local path
$c = ([regex]::Matches($h, "src=`"img/' \+ esc\(")).Count + ([regex]::Matches($h, "src=`"img/' \+ (?!esc\()")).Count
$h = [regex]::Replace($h, "src=`"img/' \+ esc\(([^)]+?\.img)\)", "src=`"' + (IMGS[`$1])")
$h = [regex]::Replace($h, "src=`"img/' \+ ((?:PH\[[^\]]+\]+|ph)\.img)", "src=`"' + (IMGS[`$1])")
$left = ([regex]::Matches($h, "img/'")).Count
$h = $h.Replace("location.href.split('#')[0]", "'https://cheolwoo84.github.io/tokyo-sauna-trip/'")
$i = $h.IndexOf('<script'); $h = $h.Substring(0, $i) + '<script>const IMGS={' + ($map -join ',') + '};</script>' + "`n" + $h.Substring($i)
[IO.File]::WriteAllText($Out, $h, $u8)
"$($names.Count) photos, $c image tags, $left left, $([math]::Round((Get-Item $Out).Length / 1MB, 1)) MB"
