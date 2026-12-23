$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$cache = Join-Path $projectRoot '.waldorf-import'
$scento = Join-Path $cache 'scento'
New-Item -Path $scento -ItemType Directory -Force | Out-Null

function Save-VerifiedFile {
    param([string]$Url, [string]$Path, [string]$Algorithm, [string]$Fingerprint)

    if ((Test-Path -LiteralPath $Path) -and
        (Get-FileHash -LiteralPath $Path -Algorithm $Algorithm).Hash -eq $Fingerprint) {
        Write-Output "Verified cached $(Split-Path -Leaf $Path)"
        return
    }
    $pending = "$Path.part"
    curl.exe --fail --location --retry 1 --connect-timeout 25 --max-time 300 --silent --show-error --output $pending $Url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $pending -Algorithm $Algorithm).Hash -ne $Fingerprint) {
        throw "Download or fingerprint verification failed for $(Split-Path -Leaf $Path)."
    }
    Move-Item -LiteralPath $pending -Destination $Path -Force
    Write-Output "Verified $(Split-Path -Leaf $Path)"
}

$zenodoFile = '6_JSONL_component_normalized_public.jsonl'
$zenodoUrl = "https://zenodo.org/records/20006389/files/${zenodoFile}?download=1"
Save-VerifiedFile $zenodoUrl (Join-Path $cache $zenodoFile) 'MD5' '897e53b6c305065ee1f2ba2e13a2af95'
$mendeleyUrl = 'https://data.mendeley.com/public-api/zip/vs2vjzkw5h/download/1'
Save-VerifiedFile $mendeleyUrl (Join-Path $cache 'knitting-dataset.zip') 'SHA256' 'ef8a2b4a0fd650b10b815dafc2fd672b1e8028da7fbcce2afec6e008131fe2f4'
$zaraBase = 'https://zenodo.org/records/4261101/files'
Save-VerifiedFile "$zaraBase/fastFasionItemsDim.csv?download=1" (Join-Path $cache 'fastFasionItemsDim.csv') 'MD5' 'f684258d2dc30fa6fa8856e94d9c7745'
Save-VerifiedFile "$zaraBase/fastFashionCompDim.csv?download=1" (Join-Path $cache 'fastFashionCompDim.csv') 'MD5' 'ccb23f420fb1f78a39647e669c7b0251'
$aboUrl = 'https://amazon-berkeley-objects.s3.amazonaws.com/archives/abo-listings.tar'
Save-VerifiedFile $aboUrl (Join-Path $cache 'abo-listings.tar') 'SHA256' 'b7f7ceacb328fa5ab6e143b88e1f948443a877cfc95b67ff09c8ebabd50644e3'

$manifest = Get-Content -Raw (Join-Path $projectRoot 'docs/evidence/rev03/scento-source.json') | ConvertFrom-Json
foreach ($entry in $manifest.files.PSObject.Properties) {
    $url = "https://raw.githubusercontent.com/Scento-com/perfume-dataset/$($manifest.revision)/$($entry.Name)"
    Save-VerifiedFile $url (Join-Path $scento $entry.Name) 'SHA256' $entry.Value.sha256
}
