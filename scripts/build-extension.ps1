# Packages extension/ into unsigned Chrome and Firefox zips: outputs/spellspeed-chrome.zip, outputs/spellspeed-firefox.zip.
# The card cut-out masks (cut-*.bin, not part of this repository) go into the zips only with -WithCutouts.
param([switch]$WithCutouts)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'extension'
$outputs = Join-Path $root 'outputs'
New-Item -ItemType Directory -Path $outputs -Force | Out-Null
if ($WithCutouts -and -not (Get-ChildItem -LiteralPath $source -Filter 'cut-*.bin' -File | Select-Object -First 1)) {
    throw "-WithCutouts needs cut-*.bin masks in $source"
}
$manifest = Get-Content -LiteralPath (Join-Path $source 'manifest.json') -Raw | ConvertFrom-Json
foreach ($browser in @('chrome','firefox')) {
    $stage = Join-Path $outputs "spellspeed-$browser"
    # A fresh staging folder, so nothing from an earlier build is packed.
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    New-Item -ItemType Directory -Path $stage -Force | Out-Null
    Get-ChildItem -LiteralPath $source -File |
        Where-Object { $_.Name -notlike 'VALIDATION.*' -and $_.Name -notlike '.*' -and ($WithCutouts -or $_.Name -notlike 'cut-*.bin') } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stage $_.Name) -Force }
    if ($browser -eq 'firefox') {
        $firefox = Get-Content -LiteralPath (Join-Path $source 'manifest.json') -Raw | ConvertFrom-Json
        # Firefox runs the background as an event page: a script list, in the order the service worker imports them.
        $firefox.background = @{scripts=@('notes.js','rules.js','background.js')}
        $firefox | Add-Member -NotePropertyName browser_specific_settings -NotePropertyValue @{gecko=@{id='spellspeed@spellspeed.com';strict_min_version='128.0';data_collection_permissions=@{required=@('none')}};gecko_android=@{}} -Force
        [IO.File]::WriteAllText((Join-Path $stage 'manifest.json'), ($firefox | ConvertTo-Json -Depth 10) + "`n", [Text.UTF8Encoding]::new($false))
    }
    Get-ChildItem -LiteralPath $stage -File | Compress-Archive -DestinationPath (Join-Path $outputs "spellspeed-$browser.zip") -Force
}
Write-Output "Built Spellspeed $($manifest.version) ($($manifest.version_name)): outputs\spellspeed-chrome.zip, outputs\spellspeed-firefox.zip."
