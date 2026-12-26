; Builds Vaaluate-Setup.exe. Needs Inno Setup 7.1.1, and passes Version, Files (the unpacked app folder) and Out (the folder for the installer).
#define ID "app.vaaluate"
#define Uninstall "Software\Microsoft\Windows\CurrentVersion\Uninstall\app.vaaluate"
#define Startup "Software\Microsoft\Windows\CurrentVersion\Run"
#define WebView "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

[Setup]
AppId={#ID}
AppName=Vaaluate
AppVersion={#Version}
AppVerName=Vaaluate {#Version}
AppPublisher=Vyfloo
AppPublisherURL=https://github.com/Vaaluate/Vaaluate
AppCopyright=Copyright (c) 2026 Vyfloo. MIT licence.
VersionInfoVersion={#Version}.0
VersionInfoDescription=Vaaluate Setup
SetupArchitecture=x64
MinVersion=10.0
PrivilegesRequired=lowest
DefaultDirName={code:Folder}
DisableProgramGroupPage=yes
DisableDirPage=no
DisableReadyPage=yes
DisableWelcomePage=no
UsePreviousAppDir=yes
UninstallDisplayIcon={app}\Vaaluate.exe
UninstallDisplayName=Vaaluate
CloseApplications=no
RestartApplications=no
Compression=lzma2
SolidCompression=no
WizardStyle=modern dark
WizardImageFile=side.bmp
WizardSmallImageFile=small.png
DirExistsWarning=no
WizardSizePercent=100
SetupIconFile=..\..\src-tauri\icons\icon.ico
OutputDir={#Out}
OutputBaseFilename=Vaaluate-Setup

[Messages]
WelcomeLabel1=Install Vaaluate
WelcomeLabel2=Price checks for Path of Exile 2, without leaving the game.%n%nVaaluate installs just for you and doesn't need administrator rights.%n%nThis product isn't affiliated with or endorsed by Grinding Gear Games in any way.
FinishedHeadingLabel=Vaaluate is ready
FinishedLabel=In the game, hover over an item and press Ctrl+D.%n%nVaaluate sits behind the little arrow by the clock. Right-click it for settings.
FinishedLabelNoIcons=In the game, hover over an item and press Ctrl+D.%n%nVaaluate sits behind the little arrow by the clock. Right-click it for settings.
ClickFinish=

[Files]
Source: "{#Files}\Vaaluate.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Files}\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Files}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Files}\THIRD_PARTY_NOTICES.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\Vaaluate"; Filename: "{app}\Vaaluate.exe"
Name: "{userdesktop}\Vaaluate"; Filename: "{app}\Vaaluate.exe"; Check: OnDesktop

[Run]
Filename: "{app}\Vaaluate.exe"; Parameters: "{code:Started}"; Description: "Start Vaaluate now"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Vaaluate.exe"; Parameters: "--updated"; Flags: nowait; Check: Updating

[InstallDelete]
; What the older installer left: its uninstaller goes, and its entry in Windows' list of apps goes further down.
Type: files; Name: "{app}\Uninstall.exe"
Type: files; Name: "{app}\vaaluate-link.exe"
Type: files; Name: "{app}\browser-link.json"
Type: filesandordirs; Name: "{app}\browser-extension"

[UninstallDelete]
Type: dirifempty; Name: "{app}"
Type: filesandordirs; Name: "{localappdata}\{#ID}"
Type: filesandordirs; Name: "{%TEMP}\vaaluate-update"
Type: files; Name: "{userappdata}\{#ID}\trade-log.txt"
Type: files; Name: "{userappdata}\{#ID}\trade-log-older.txt"
Type: files; Name: "{userappdata}\{#ID}\settings.new"

[Code]
var Desktop: TNewCheckBox;
{ A tick box on the folder page, so it doesn't need a page of its own. }
procedure InitializeWizard;
begin
  Desktop := TNewCheckBox.Create(WizardForm);
  Desktop.Parent := WizardForm.SelectDirPage;
  Desktop.Left := WizardForm.DirEdit.Left;
  Desktop.Top := WizardForm.DirEdit.Top + WizardForm.DirEdit.Height + ScaleY(16);
  Desktop.Width := WizardForm.SelectDirPage.Width - Desktop.Left;
  Desktop.Height := ScaleY(20);
  Desktop.Caption := 'Add a desktop shortcut';
end;
function OnDesktop: Boolean;
begin Result := Desktop.Checked; end;

function Has(const Name: String): Boolean;
var I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do if CompareText(ParamStr(I), Name) = 0 then Result := True;
end;
function Updating: Boolean;
begin Result := WizardSilent and Has('/UPDATE'); end; { The update button of 0.4.24 and older starts this without /VERYSILENT, so there the last page starts Vaaluate. }
function Started(Param: String): String;
begin if Has('/UPDATE') then Result := '--updated' else Result := ''; end;

function Folder(Param: String): String;
begin
  if not RegQueryStringValue(HKCU, '{#Uninstall}', 'InstallLocation', Result) or (Result = '') then Result := ExpandConstant('{localappdata}\Programs\Vaaluate');
end;

procedure Close(const Name: String);
var Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM ' + Name, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;
{ Up to 0.4.24, Vaaluate could search through the player's browser. What that left behind goes. }
procedure Forget(const Browser: String);
begin RegDeleteKeyIncludingSubkeys(HKCU, 'Software\' + Browser + '\NativeMessagingHosts\{#ID}'); end;
{ Windows won't replace a running program. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\Vaaluate.exe')) then begin
    Forget('Google\Chrome'); Forget('Microsoft\Edge'); Forget('BraveSoftware\Brave-Browser'); Forget('Vivaldi'); Forget('Chromium');
    Close('Vaaluate.exe');
    if FileExists(ExpandConstant('{app}\vaaluate-link.exe')) then Close('vaaluate-link.exe');
    Sleep(500);
  end;
end;

function Version(Root: Integer): Boolean;
var V: String;
begin Result := RegQueryStringValue(Root, 'SOFTWARE\{#WebView}', 'pv', V) and (V <> '') and (V <> '0.0.0.0'); end;

procedure CurStepChanged(Step: TSetupStep);
var Old: String; Code: Integer;
begin
  if Step <> ssPostInstall then exit;
  RegDeleteKeyIncludingSubkeys(HKCU, '{#Uninstall}');
  { "Open on startup" was on: point it at this folder. }
  if RegQueryStringValue(HKCU, '{#Startup}', '{#ID}', Old) then
    if Copy(Old, Length(Old) - 5, 6) = '--wait' then RegDeleteValue(HKCU, '{#Startup}', '{#ID}')
    else RegWriteStringValue(HKCU, '{#Startup}', '{#ID}', '"' + ExpandConstant('{app}') + '\Vaaluate.exe" --startup');
  if not Version(HKLM32) and not Version(HKCU) then
    if SuppressibleMsgBox('Vaaluate is installed, but it also needs Microsoft Edge WebView2, which this PC doesn''t have.' #13#10#13#10 'Open Microsoft''s download page now? Install the "Evergreen Bootstrapper" from there, then start Vaaluate.', mbInformation, MB_YESNO, IDNO) = IDYES then
      ShellExec('open', 'https://developer.microsoft.com/microsoft-edge/webview2/', '', '', SW_SHOWNORMAL, ewNoWait, Code);
end;

function InitializeUninstall: Boolean;
begin Result := True; Close('Vaaluate.exe'); Sleep(500); end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var Settings: String;
begin
  if Step <> usPostUninstall then exit;
  RegDeleteValue(HKCU, '{#Startup}', '{#ID}');
  DeleteFile(ExpandConstant('{userdesktop}\Vaaluate.lnk'));
  Settings := ExpandConstant('{userappdata}\{#ID}');
  if FileExists(Settings + '\settings.json') then
    if SuppressibleMsgBox('Delete your Vaaluate settings too?' #13#10#13#10 'Choose No to keep your keys and league for next time.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DeleteFile(Settings + '\settings.json');
  RemoveDir(Settings);
end;
