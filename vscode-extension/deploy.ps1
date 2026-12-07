param(
    [string]$Profile = ""
)

$ErrorActionPreference = "Stop"

$srcDir = $PSScriptRoot
$pkg = Get-Content (Join-Path $srcDir "package.json") -Raw | ConvertFrom-Json
$publisher = $pkg.publisher
$name = $pkg.name
$version = $pkg.version
$displayName = $pkg.displayName
$description = $pkg.description
$engine = $pkg.engines.vscode

if (-not (Test-Path (Join-Path $srcDir "dist\extension.js"))) {
    throw "找不到 dist\extension.js。"
}

$stageDir = Join-Path $env:TEMP "vsix_stage_$name"
if (Test-Path $stageDir) {
    Remove-Item -Path $stageDir -Recurse -Force
}
$extStage = Join-Path $stageDir "extension"
New-Item -ItemType Directory -Path $extStage -Force | Out-Null

# 1. Copy extension files
Copy-Item (Join-Path $srcDir "package.json") $extStage
Copy-Item (Join-Path $srcDir "dist") $extStage -Recurse
Copy-Item (Join-Path $srcDir "media") $extStage -Recurse

# 2. Create [Content_Types].xml
$contentTypes = @"
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
"@
[System.IO.File]::WriteAllText((Join-Path $stageDir "[Content_Types].xml"), $contentTypes, [System.Text.UTF8Encoding]::new($false))

# 3. Create extension.vsixmanifest
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$name" Version="$version" Publisher="$publisher"/>
    <DisplayName>$displayName</DisplayName>
    <Description xml:space="preserve">$description</Description>
    <Tags></Tags>
    <Categories>Other</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Icon>extension/media/icon.png</Icon>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$engine"/>
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>
"@
[System.IO.File]::WriteAllText((Join-Path $stageDir "extension.vsixmanifest"), $manifest, [System.Text.UTF8Encoding]::new($false))

# 4. Pack into .vsix using standard forward-slash ZIP entries
$vsixPath = Join-Path $srcDir "$name-$version.vsix"
if (Test-Path $vsixPath) {
    Remove-Item -Path $vsixPath -Force
}

$stageRoot = (Resolve-Path $stageDir).Path
$packScript = Join-Path $srcDir "pack_vsix.py"
python $packScript $stageRoot $vsixPath
if ($LASTEXITCODE -ne 0) {
    throw "打包 VSIX 失敗"
}

# Clean up temp staging dir
Remove-Item -Path $stageDir -Recurse -Force

Write-Host "已打包 VSIX: $vsixPath" -ForegroundColor Green
if ($Profile) {
    Write-Host "正在安裝至 VSCode (Profile: $Profile)..." -ForegroundColor Cyan
    & code --profile $Profile --install-extension $vsixPath --force
} else {
    Write-Host "正在安裝至 VSCode (預設 Profile)..." -ForegroundColor Cyan
    & code --install-extension $vsixPath --force
}
if ($LASTEXITCODE -ne 0) {
    throw "VSCode 安裝 VSIX 失敗 (exit code: $LASTEXITCODE)"
}
Write-Host "完成！請在 VSCode 按 Ctrl+Shift+P -> Developer: Reload Window。" -ForegroundColor Green
