param([string]$out, [string]$change = "")
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$state = @{ account = $(if ($change -eq "signed-in") { "Marlin 2" } else { "Kestrel" }); played = @(); asked = @(); passwords = @(); shared = @() }
$accounts = "Kestrel", "Marlin", "Marlin 2", "Osprey"
$games = "Comet Run", "Harbor Lights", "Star Harbor", "Star Harbor Demo"
if ($change -eq "order") { [array]::Reverse($accounts); [array]::Reverse($games) }
$playName = if ($change -eq "start") { "Start" } else { "Play" }
function Save { ConvertTo-Json -InputObject $state -Compress -Depth 5 | Set-Content -LiteralPath "$out.new" -Encoding utf8; Move-Item -Force -LiteralPath "$out.new" -Destination $out }
function Add-Button($to, $text, $x, $y, $width, $press) {
  $button = New-Object Windows.Forms.Button -Property @{ Text = $text; Left = $x; Top = $y; Width = $width; Height = 32 }
  $button.add_Click($press); $to.Controls.Add($button); $button
}
function Get-Drawing($color, $isRound) {
  $picture = New-Object Drawing.Bitmap 24, 24
  $paint = [Drawing.Graphics]::FromImage($picture); $brush = New-Object Drawing.SolidBrush $color
  if ($isRound) { $paint.FillEllipse($brush, 1, 1, 21, 21) } else { $paint.FillRectangle($brush, 3, 3, 17, 17) }
  $paint.Dispose(); $picture
}
function New-Question($title, $text, $names) {
  $form = New-Object Windows.Forms.Form -Property @{ Text = $title; Width = 340; Height = 330; StartPosition = "CenterParent" }
  $form.Controls.Add((New-Object Windows.Forms.Label -Property @{ Text = $text; Left = 16; Top = 12; Width = 290 }))
  $top = 80
  foreach ($name in $names) { [void](Add-Button $form $name 16 $top 200 { param($pressed) $form = $pressed.FindForm(); $form.Tag = $pressed.Text; $form.Close() }); $top += 38 }
  $form
}
function Start-Later($work) { if ($change -eq "blocks") { & $work } else { [void]$script:house.BeginInvoke([Action]$work) } }
$house = New-Object Windows.Forms.Form -Property @{ Text = "Game house"; Width = 740; Height = 460; StartPosition = "Manual"; Left = 60; Top = 60 }
$who = New-Object Windows.Forms.Label -Property @{ Text = "$($state.account)  Online"; Left = 500; Top = 20; Width = 130 }
$note = New-Object Windows.Forms.Label -Property @{ Text = "Ready"; Left = 16; Top = 380; Width = 500 }
$title = New-Object Windows.Forms.Label -Property @{ Text = "Pick a game"; Left = 240; Top = 90; Width = 300 }
$house.Controls.AddRange(@($who, $note, $title))
$face = Add-Button $house "" 640 14 40 { $script:switch.Visible = -not $script:switch.Visible }
$gear = Add-Button $house "" 440 14 40 { $script:note.Text = "Settings are managed by your team" }
if ($change -eq "swap") { $face.Left = 440; $gear.Left = 640 }
$face.Image = Get-Drawing ([Drawing.Color]::SlateBlue) $true
$gear.Image = Get-Drawing ([Drawing.Color]::Gray) $false
foreach ($nameless in $face, $gear) { $nameless.AccessibleName = " " }
$list = @()
$timer = New-Object Windows.Forms.Timer -Property @{ Interval = 700 }
$timer.add_Tick({ $script:timer.Stop(); $script:who.Text = "$($script:state.account)  Online"; $script:note.Text = "Signed in as $($script:state.account)"; foreach ($one in $script:list) { $one.Enabled = $true }; Save })
$switch = Add-Button $house "Switch account" 560 54 130 { Start-Later {
  $script:switch.Visible = $false
  $chosen = New-Question "Switch account" "Choose an account" $script:accounts
  [void]$chosen.ShowDialog($script:house)
  if (-not $chosen.Tag) { return }
  if ($script:change -eq "locked" -and $chosen.Tag -ne "Kestrel") {
    $script:state.asked += $chosen.Tag; Save
    $signIn = New-Question "Sign in" "$($chosen.Tag) is signed out. Type the password." @("Sign in", "Cancel")
    $field = New-Object Windows.Forms.TextBox -Property @{ Left = 16; Top = 44; Width = 200; UseSystemPasswordChar = $true; AccessibleName = "Password" }
    $signIn.Controls.Add($field); [void]$signIn.ShowDialog($script:house)
    if ($signIn.Tag -eq "Sign in") { $script:state.passwords += $field.Text; Save }
    return
  }
  $script:state.account = $chosen.Tag; $script:note.Text = "Signing in..."
  foreach ($one in $script:list) { $one.Enabled = $false }
  $script:timer.Start()
} }
$switch.Visible = $false
$play = Add-Button $house $playName 240 130 120 { $script:state.played += , @($script:title.Text, $script:state.account); $script:note.Text = "$($script:title.Text) is starting"; Save }
$trailer = Add-Button $house "$playName trailer" 240 170 120 { $script:note.Text = "Trailer" }
$play.Visible = $false; $trailer.Visible = $false
$top = 80
foreach ($game in $games) {
  $list += Add-Button $house $game 16 $top 180 {
    param($pressed)
    $script:title.Text = $pressed.Text; $script:play.Visible = $true; $script:trailer.Visible = $true
    if ($script:change -eq "question" -and -not $script:state.shared.Count) { Start-Later {
      $ask = New-Question "Tell your friends?" "Your friends will get a message whenever you play." @("Tell them", "Keep it private")
      [void]$ask.ShowDialog($script:house)
      $script:state.shared += $ask.Tag; Save
    } }
  }
  $top += 40
}
$house.add_Shown({ $script:house.Activate(); Save })
[void]$house.ShowDialog()
