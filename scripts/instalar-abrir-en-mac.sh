#!/usr/bin/env bash
# «Abrir en el Mac» y «Mostrar en el Finder» desde Jarvis.
#
# Instala en ~/Applications una mini app invisible, «Jarvis Abrir», que atiende los
# enlaces jarvis://abrir/… y jarvis://finder/… que ponen los botones de Documentos.
# Abre el original con su app de siempre (Vista Previa, Pages, Excel…) o lo señala en
# el Finder. Solo actúa sobre archivos de tu vault y nunca ejecuta programas.
#
# Uso (una vez, en el Mac):  ./scripts/instalar-abrir-en-mac.sh
# Para quitarla:             rm -rf ~/Applications/"Jarvis Abrir.app"
set -euo pipefail
cd "$(dirname "$0")/.."

[[ "$(uname)" == "Darwin" ]] || { echo "Esto solo funciona en macOS."; exit 1; }

# La misma carpeta del vault que monta docker-compose.yml
vault=""
if [[ -f .env ]]; then
  vault=$(sed -n 's/^[[:space:]]*VAULT_PATH=//p' .env | tail -1 | sed -e 's/^["'\'']//' -e 's/["'\'']$//')
fi
vault=${vault:-$HOME/Documents/Segundo-Cerebro}
vault=${vault/#\~/$HOME}
[[ -d "$vault" ]] || { echo "No encuentro el vault en $vault (ajusta VAULT_PATH en .env)."; exit 1; }
vault=$(cd "$vault" && pwd -P)
# El vault va dentro de un texto de AppleScript: sin comillas ni barras invertidas.
[[ "$vault" != *'"'* && "$vault" != *'\'* ]] || { echo "La ruta del vault no puede llevar comillas."; exit 1; }

app="$HOME/Applications/Jarvis Abrir.app"
mkdir -p "$HOME/Applications"
rm -rf "$app"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
src="$tmp/jarvis-abrir.applescript"

cat > "$src" <<APPLESCRIPT
use AppleScript version "2.4"
use framework "Foundation"
use framework "AppKit"
use scripting additions

property vaultRoot : "$vault"
-- Solo documentos: nada que se pueda ejecutar (.app, .command, .sh, .pkg…).
property allowed : {"pdf", "png", "jpg", "jpeg", "heic", "gif", "webp", "tif", "tiff", "bmp", "txt", "md", "rtf", "csv", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "pages", "numbers", "key", "odt", "ods", "odp", "eml", "xml", "json", "html", "htm", "mp3", "m4a", "wav", "mp4", "mov", "zip"}

on run
	display dialog "Jarvis Abrir está instalado. Usa los botones «Abrir en el Mac» y «Mostrar en el Finder» de Jarvis." buttons {"Vale"} default button 1 with title "Jarvis"
end run

on open location theURL
	set u to current application's NSURL's URLWithString:theURL
	if u is missing value then return
	set action to (u's |host|()) as text
	set rel to u's |path|()
	if rel is missing value then return

	set root to ((current application's NSString's stringWithString:vaultRoot)'s stringByResolvingSymlinksInPath())
	set target to ((root's stringByAppendingPathComponent:rel)'s stringByStandardizingPath())'s stringByResolvingSymlinksInPath()
	-- Nada fuera del vault, ni con «..» ni con enlaces simbólicos.
	if not ((target's hasPrefix:(root's stringByAppendingString:"/")) as boolean) then return

	set fm to current application's NSFileManager's defaultManager()
	set {found, isDir} to fm's fileExistsAtPath:target isDirectory:(reference)
	if not (found as boolean) or (isDir as boolean) then
		display alert "No encuentro el documento" message ((target as text) & return & return & "¿Lo has movido fuera de la carpeta Adjuntos del vault?") as warning
		return
	end if

	set fileURL to current application's NSURL's fileURLWithPath:target
	set ws to current application's NSWorkspace's sharedWorkspace()
	set ext to ((target's pathExtension())'s lowercaseString()) as text
	if action is "abrir" and allowed contains ext then
		ws's openURL:fileURL
	else
		ws's activateFileViewerSelectingURLs:{fileURL}
	end if
end open location
APPLESCRIPT

osacompile -o "$app" "$src"

plist="$app/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string "local.jarvis.abrir" "$plist"
plutil -replace CFBundleName -string "Jarvis Abrir" "$plist"
plutil -replace LSUIElement -bool true "$plist"
plutil -replace CFBundleURLTypes -json '[{"CFBundleURLName":"Jarvis","CFBundleURLSchemes":["jarvis"]}]' "$plist"
# Al tocar Info.plist hay que volver a firmarla (firma local, sin cuenta de Apple).
codesign --force --deep --sign - "$app" >/dev/null 2>&1 || true

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app"

echo "Listo: $app"
echo "Vault: $vault"
echo
echo "La primera vez que pulses «Abrir en el Mac», el navegador te preguntará si quieres"
echo "abrir «Jarvis Abrir» (marca «Permitir siempre») y macOS puede pedir permiso para"
echo "la carpeta Documentos. Después abre directo."
