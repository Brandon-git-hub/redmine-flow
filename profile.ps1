# Redmine + jrnl workflow shortcuts (dot-source this file in your PowerShell $PROFILE)
$script:RmFlowScript = Join-Path $PSScriptRoot "rmflow.py"

function rmflow  { python $script:RmFlowScript @args }
function rmls    { python $script:RmFlowScript ls @args }
function rmnew   { python $script:RmFlowScript new @args }
function rmup    { python $script:RmFlowScript up @args }
function rmclose { python $script:RmFlowScript close @args }
function rmsync  { python $script:RmFlowScript sync @args }
function rmweek  { python $script:RmFlowScript weekly @args }
function rmmonth { python $script:RmFlowScript monthly @args }
function rmmeta  { python $script:RmFlowScript meta @args }
