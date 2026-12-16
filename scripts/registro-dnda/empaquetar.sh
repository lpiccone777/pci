#!/usr/bin/env bash
# Arma el paquete de registro de VerbIA. Uso: empaquetar.sh <carpeta-destino> "<fecha en letras>"
# Requiere pnpm 10, npm, zip, pdftotext y Google Chrome. Se detiene ante el primer control que falle.
set -euo pipefail
DEST=${1:?Falta la carpeta de destino}; FECHA=${2:?Falta la fecha}
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); AQUI=$RAIZ/scripts/registro-dnda; DOC=$RAIZ/docs/registro-dnda
VERSION=1.0.0; PNPM=${PNPM:-npx -y pnpm@10}
cd "$RAIZ"
[ ! -e "$DEST" ] || { echo "Ya existe $DEST"; exit 1; }
[ -z "$(git status --porcelain -- apps package.json pnpm-lock.yaml)" ] || { echo "Hay cambios sin commitear en apps/"; exit 1; }
REVISION=$(git log -1 --format=%h -- apps package.json pnpm-lock.yaml)
DESCRIPCION=$(cat "$DOC/descripcion.txt")
[ "$(printf %s "$DESCRIPCION" | LC_ALL=en_US.UTF-8 wc -m)" -le 250 ] || { echo "La descripción supera los 250 caracteres"; exit 1; }

$PNPM install --frozen-lockfile
$PNPM --filter api run build
rm -rf apps/web/out
env -u NEXT_PUBLIC_API_URL NEXT_TELEMETRY_DISABLED=1 $PNPM --filter web run build

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
S=$TMP/verbia-servidor-$VERSION; W=$TMP/verbia-web-$VERSION
node "$AQUI/armar-servidor.mjs" "$S" "$VERSION"
(cd "$S" && npm install --package-lock-only --ignore-scripts --no-audit --no-fund)
cp -R apps/web/out "$W"

# Controles sobre lo que se entrega
MALOS=$(find "$S" "$W" \( -name '.env*' -o -name '*.map' -o -name '*.sql' -o -name '*.pem' -o -name '*.key' -o -name '*.log' -o -name '.DS_Store' -o -name node_modules -o -name 'seed*' \) -print)
[ -z "$MALOS" ] || { echo "Archivos que no deben ir: $MALOS"; exit 1; }
CLAVE=$(sed -nE "s/^const DEFAULT_ADMIN_PASSWORD = '(.*)';/\1/p" apps/api/prisma/seed.ts)
[ -n "$CLAVE" ] || { echo "No pude leer la clave inicial del seed para buscarla"; exit 1; }
! grep -rlF -- "$CLAVE" "$S" "$W" || { echo "La clave inicial quedó en el paquete"; exit 1; }
! grep -rlE -- 'sk-(ant|proj|or)-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|AC[0-9a-f]{32}|-----BEGIN [A-Z ]*PRIVATE KEY|(postgres(ql)?|amqps?)://[A-Za-z0-9_]+:[^ "@]+@' "$S" "$W" || { echo "Posibles credenciales"; exit 1; }

mkdir -p "$DEST/01-Codigo-compilado"
(cd "$TMP" && zip -qrX "$DEST/01-Codigo-compilado/VerbIA-servidor-$VERSION-compilado.zip" "$(basename "$S")" && zip -qrX "$DEST/01-Codigo-compilado/VerbIA-web-$VERSION-compilado.zip" "$(basename "$W")")
node "$AQUI/generar-pdf.cjs" "$DEST" "$REVISION" "$FECHA"
REVISION=$REVISION FECHA=$FECHA DESCRIPCION=$DESCRIPCION node -e '
const fs=require("fs");let t=fs.readFileSync(process.argv[1],"utf8");
for(const k of ["REVISION","FECHA","DESCRIPCION"])t=t.replace("@"+k+"@",()=>process.env[k]);
fs.writeFileSync(process.argv[2],t)' "$DOC/LEEME.txt" "$DEST/LEEME.txt"
(cd "$DEST" && find . -type f ! -name HASHES-SHA256.txt | LC_ALL=C sort | while read -r f; do shasum -a 256 "$f"; done > "$TMP/h" && mv "$TMP/h" HASHES-SHA256.txt && shasum -a 256 -c HASHES-SHA256.txt)
(cd "$(dirname "$DEST")" && zip -qrX "$(basename "$DEST").zip" "$(basename "$DEST")")
echo "Paquete listo: $DEST (revisión $REVISION)"
