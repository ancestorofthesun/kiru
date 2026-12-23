; Kiru - Windows installer (Inno Setup 6.6 or newer)
; Installs for the current user only, into %LOCALAPPDATA%\Kiru: no administrator rights, no UAC prompt.
; Build:  python scripts\build_installer.py      (or: ISCC.exe scripts\installer.iss after dist\Kiru exists)
; © 2026 Aden. All rights reserved.

#ifndef AppVersion
  #define AppVersion "1.3.2"
#endif

[Setup]
AppId={{6E0F0D0A-4B1C-4E57-9C1B-4B49525501A7}
AppName=Kiru
AppVersion={#AppVersion}
AppVerName=Kiru {#AppVersion}
AppPublisher=Aden
AppCopyright=© 2026 Aden. All rights reserved.
VersionInfoCopyright=© 2026 Aden. All rights reserved.
VersionInfoVersion={#AppVersion}
DefaultDirName={localappdata}\Kiru
DefaultGroupName=Kiru
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
UsePreviousAppDir=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist\installer
OutputBaseFilename=KiruSetup
SetupIconFile=..\assets\kiru.ico
UninstallDisplayIcon={app}\Kiru.exe
UninstallDisplayName=Kiru
LicenseFile=..\LICENSE
Compression=lzma2/ultra64
SolidCompression=yes
; a bigger window lets the compressor find more repeats across the (large) libraries: a smaller download, same files
LZMAUseSeparateProcess=yes
LZMADictionarySize=262144
LZMANumFastBytes=273
; the look: modern wizard, dark, Kiru's colours
WizardStyle=modern dark
WizardImageFile=..\assets\installer-side.bmp
WizardSmallImageFile=..\assets\installer-small.bmp
WizardImageAlphaFormat=none
; the first window asks for the language (it starts on the language of this PC); Kiru then starts in it too
ShowLanguageDialog=yes
LanguageDetectionMethod=uilanguage
CloseApplications=yes
; tells Windows to refresh its icon cache after installing, so a new Kiru icon shows right away over an older install
ChangesAssociations=yes
RestartApplications=no

[Languages]
; the language picked here is also the language Kiru starts in (written to language.ini below; Settings > Language changes it any time)
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "sv"; MessagesFile: "Swedish.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Messages]
en.WelcomeLabel1=Welcome to Kiru
en.WelcomeLabel2=Beat-synced edits, a timeline editor and an image editor in one app.%n%nKiru installs just for you, into your own user folder. No administrator password is needed.
en.FinishedLabel=Kiru is installed. Everything runs on this PC: nothing you load is uploaded.
sv.WelcomeLabel1=Välkommen till Kiru
sv.WelcomeLabel2=Taktsynkade edits, en tidslinje och en bildredigerare i en app.%n%nKiru installeras bara för dig, i din egen användarmapp. Inget administratörslösenord behövs.
sv.FinishedLabel=Kiru är installerat. Allt körs på den här datorn: inget du läser in laddas upp.
fr.WelcomeLabel1=Bienvenue dans Kiru
fr.WelcomeLabel2=Montages calés sur le rythme, un éditeur timeline et un éditeur d'image dans une seule app.%n%nKiru s'installe juste pour vous, dans votre propre dossier utilisateur. Aucun mot de passe administrateur n'est nécessaire.
fr.FinishedLabel=Kiru est installé. Tout tourne sur ce PC : rien de ce que vous chargez n'est envoyé en ligne.
es.WelcomeLabel1=Te damos la bienvenida a Kiru
es.WelcomeLabel2=Ediciones al ritmo, un editor de línea de tiempo y un editor de imagen en una sola app.%n%nKiru se instala solo para ti, en tu propia carpeta de usuario. No hace falta contraseña de administrador.
es.FinishedLabel=Kiru está instalado. Todo funciona en este PC: nada de lo que cargas se sube.
ja.WelcomeLabel1=Kiruへようこそ
ja.WelcomeLabel2=拍に合わせた編集、タイムラインエディター、画像エディターを1つのアプリに。%n%nKiruはあなたのユーザーフォルダーにだけインストールされます。管理者パスワードは不要です。
ja.FinishedLabel=Kiruのインストールが完了しました。すべてこのPC上で動き、読み込んだものは何もアップロードされません。
pt.WelcomeLabel1=Boas-vindas ao Kiru
pt.WelcomeLabel2=Edições na batida, um editor de linha do tempo e um editor de imagem num só app.%n%nO Kiru é instalado só para você, na sua própria pasta de usuário. Não precisa de senha de administrador.
pt.FinishedLabel=O Kiru está instalado. Tudo roda neste PC: nada do que você carrega é enviado.

[CustomMessages]
en.KeepExports=The Kiru "Exports" folder still holds videos you exported.%n%nKeep them? They are moved to "Kiru Exports" in your Documents folder.%nChoose No to delete them together with everything else.
en.MoveFailed=The videos could not be moved, so they are left where they are:
sv.KeepExports=Kirus mapp "Exports" innehåller fortfarande videor du har exporterat.%n%nVill du behålla dem? De flyttas till "Kiru Exports" i mappen Dokument.%nVälj Nej för att radera dem tillsammans med allt annat.
sv.MoveFailed=Videorna kunde inte flyttas, så de ligger kvar där de är:
fr.KeepExports=Le dossier « Exports » de Kiru contient encore des vidéos que vous avez exportées.%n%nLes garder ? Elles seront déplacées dans « Kiru Exports » de votre dossier Documents.%nChoisissez Non pour les supprimer avec tout le reste.
fr.MoveFailed=Les vidéos n'ont pas pu être déplacées, elles restent à leur place :
es.KeepExports=La carpeta "Exports" de Kiru aún contiene vídeos que exportaste.%n%n¿Conservarlos? Se moverán a "Kiru Exports" en tu carpeta Documentos.%nElige No para borrarlos junto con todo lo demás.
es.MoveFailed=No se pudieron mover los vídeos, así que se quedan donde están:
ja.KeepExports=Kiruの「Exports」フォルダーには書き出した動画が残っています。%n%n残しますか？ドキュメントフォルダーの「Kiru Exports」に移動します。%n「いいえ」を選ぶと他のすべてと一緒に削除されます。
ja.MoveFailed=動画を移動できなかったため、元の場所に残しています：
pt.KeepExports=A pasta "Exports" do Kiru ainda tem vídeos que você exportou.%n%nManter? Eles serão movidos para "Kiru Exports" na sua pasta Documentos.%nEscolha Não para apagá-los junto com todo o resto.
pt.MoveFailed=Os vídeos não puderam ser movidos, então ficaram onde estão:

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[INI]
; Kiru starts in the language chosen above until another one is picked in Settings > Language
Filename: "{app}\language.ini"; Section: "Kiru"; Key: "language"; String: "{language}"; Flags: uninsdeletesection

[Files]
Source: "..\dist\Kiru\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Dirs]
Name: "{app}\templates"
Name: "{app}\fonts"
Name: "{app}\Exports"

[Icons]
Name: "{userprograms}\Kiru"; Filename: "{app}\Kiru.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Kiru"; Filename: "{app}\Kiru.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\Kiru.exe"; Description: "{cm:LaunchProgram,Kiru}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Uninstalling removes everything Kiru put on this PC: the whole %LOCALAPPDATA%\Kiru folder.
; (Exported videos are the one thing you are asked about first: see [Code] below.)
Type: filesandordirs; Name: "{app}\_temp"
Type: filesandordirs; Name: "{app}\_webview"
Type: filesandordirs; Name: "{app}\background_removal"
Type: filesandordirs; Name: "{app}\voices"
Type: filesandordirs; Name: "{app}\ai_models"
Type: filesandordirs; Name: "{app}\ai_model"
Type: filesandordirs; Name: "{app}\templates"
Type: filesandordirs; Name: "{app}\fonts"
Type: filesandordirs; Name: "{app}\locales"
Type: filesandordirs; Name: "{app}\ffmpeg"
Type: filesandordirs; Name: "{app}\_internal"
Type: files; Name: "{app}\settings.json"
Type: files; Name: "{app}\settings.json.tmp"
Type: files; Name: "{app}\voice_keys.json"
Type: files; Name: "{app}\language.ini"
Type: files; Name: "{app}\*.log"
Type: dirifempty; Name: "{app}"

; (build_installer.py compiles once more with /DNoCode if this section should ever fail to compile: the installer is then
;  made without the "keep my exported videos?" question, and uninstalling removes the listed folders only)
#ifndef NoCode
[Code]
var
  KeepExports: Boolean;

function FolderHasFiles(const Dir: string): Boolean;
var
  FR: TFindRec;
begin
  Result := False;
  if FindFirst(Dir + '\*', FR) then
  begin
    try
      repeat
        if (FR.Name <> '.') and (FR.Name <> '..') then
        begin
          Result := True;
          Break;
        end;
      until not FindNext(FR);
    finally
      FindClose(FR);
    end;
  end;
end;

function InitializeSetup(): Boolean;
var
  R: Integer;
begin
  { an earlier Kiru still running (also one without a window) would keep its files locked: end it before installing }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /t /im Kiru.exe', '', SW_HIDE, ewWaitUntilTerminated, R);
  Result := True;
end;

function InitializeUninstall(): Boolean;
var
  R: Integer;
begin
  { Kiru (and any FFmpeg it started) must not be running, or its files cannot be removed }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /t /im Kiru.exe', '', SW_HIDE, ewWaitUntilTerminated, R);
  KeepExports := False;
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Src, Dst: string;
  N: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    { the videos you exported are yours: ask before they go (a silent uninstall keeps them) }
    Src := ExpandConstant('{app}\Exports');
    if DirExists(Src) and FolderHasFiles(Src) then
    begin
      if UninstallSilent or (MsgBox(CustomMessage('KeepExports'), mbConfirmation, MB_YESNO) = IDYES) then
      begin
        Dst := ExpandConstant('{userdocs}\Kiru Exports');
        N := 1;
        while DirExists(Dst) do
        begin
          N := N + 1;
          Dst := ExpandConstant('{userdocs}\Kiru Exports ') + IntToStr(N);
        end;
        if not RenameFile(Src, Dst) then
        begin
          KeepExports := True;
          MsgBox(CustomMessage('MoveFailed') + #13#10 + Src, mbInformation, MB_OK);
        end;
      end;
    end;
  end;
  if CurUninstallStep = usPostUninstall then
  begin
    { whatever is left of %LOCALAPPDATA%\Kiru goes too - nothing stays behind on the drive }
    if not KeepExports then
      DelTree(ExpandConstant('{app}'), True, True, True);
  end;
end;
#endif
