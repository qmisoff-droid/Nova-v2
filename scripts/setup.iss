[Setup]
AppId=NOVA.OS.Toolkit
AppName=NOVA
AppVersion=3.0.0-rc.1
VersionInfoVersion=3.0.0.1
DefaultDirName={localappdata}\Programs\NOVA
DefaultGroupName=NOVA
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
OutputDir=..\dist\release
OutputBaseFilename=NOVA-3.0.0-rc.1-Setup-x64
SetupIconFile=..\ui\assets\nova.ico
UninstallDisplayIcon={app}\NOVA.exe
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked
[Files]
Source: "..\dist\NOVA-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\NOVA"; Filename: "{app}\NOVA.exe"
Name: "{group}\NOVA Rescue"; Filename: "{app}\NOVA.exe"; Parameters: "--rescue"
Name: "{autodesktop}\NOVA"; Filename: "{app}\NOVA.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\NOVA.exe"; Description: "{cm:LaunchProgram,NOVA}"; Flags: postinstall nowait skipifsilent
