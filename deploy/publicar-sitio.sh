#!/usr/bin/env bash
# Publica TODO el proyecto en https://appt1.deguel.site con el Caddy que ya sirve la API:
#   /control/   CONTROL · MONITOREO · ADMINISTRACIÓN (con las fuentes Palancas, Gestos y Teléfono)
#   /cv/        Práctica 5.1 · visión por gestos
#   /sensores/  Práctica 5.2 · sensores del teléfono
#   /3d/        Gemelo digital 3D (three.js)
#   (/voz/ y /voice/ de la práctica 5.3 se publican con ~/practica-5-3-ia-iot/deploy/publicar-voz.sh)
#   /           redirige a /control/  (la API, /docs, /health y /ws siguen igual)
#
#  - Descarga o actualiza los repositorios de GitHub en tu carpeta personal.
#  - Copia SOLO index.html y assets/ de cada uno a /var/www/<carpeta>.
#  - Respalda el Caddyfile y AGREGA solo los bloques que falten (no borra ni cambia tus líneas).
#  - Valida la configuración nueva ANTES de aplicarla; si no es válida, no cambia nada.
#
# Uso (en la EC2):   bash ~/excavadora-control-frontend/deploy/publicar-sitio.sh
# Para actualizar:   el mismo comando (descarga lo último y vuelve a copiar)
# Deshacer Caddy:    sudo cp /etc/caddy/Caddyfile.antes-sitio /etc/caddy/Caddyfile && sudo systemctl reload caddy

SITE="appt1.deguel.site"
GH="https://github.com/MarGT002"
CADDYFILE="/etc/caddy/Caddyfile"

paso() { printf '\n\033[1;35m==> %s\033[0m\n' "$1"; }
falla() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$1"; exit 1; }

# repositorio:carpeta-publica
APPS="excavadora-control-frontend:control practica-5-1-cv-iot:cv practica-5-2-sensores-iot:sensores practica-5-4-3d-iot:3d"

paso "1/5 Descargando o actualizando los repositorios"
for par in $APPS; do
  repo="${par%%:*}"
  if [ -d "$HOME/$repo/.git" ]; then
    git -C "$HOME/$repo" pull --ff-only || falla "No pude actualizar $repo (¿hay cambios locales en la EC2?)"
  else
    git clone "$GH/$repo.git" "$HOME/$repo" || falla "No pude descargar $repo"
  fi
done

paso "2/5 Copiando las páginas a /var/www"
for par in $APPS; do
  repo="${par%%:*}"; dest="/var/www/${par##*:}"
  [ -f "$HOME/$repo/index.html" ] && [ -d "$HOME/$repo/assets" ] || falla "No encuentro index.html y assets en ~/$repo"
  sudo mkdir -p "$dest" || falla "No pude crear $dest"
  sudo rm -rf "$dest/assets" "$dest/index.html"
  sudo cp -r "$HOME/$repo/index.html" "$HOME/$repo/assets" "$dest/" || falla "No pude copiar $repo"
  id caddy >/dev/null 2>&1 && sudo chown -R caddy:caddy "$dest"
  sudo chmod -R a+rX "$dest"
  echo "  $dest  <-  ~/$repo"
done

paso "3/5 Preparando el Caddyfile (solo se agregan los bloques que falten)"
[ -f "$CADDYFILE" ] || falla "No existe $CADDYFILE"
TMP_OLD="$(mktemp)"; TMP_NEW="$(mktemp)"
sudo cat "$CADDYFILE" > "$TMP_OLD" || falla "No pude leer $CADDYFILE"
python3 - "$TMP_OLD" "$TMP_NEW" "$SITE" <<'PY'
import re, sys
src, out, site = sys.argv[1:4]
s = open(src, encoding="utf-8").read()

CV = """
	# ---- Práctica 5.1: página de visión por computadora en /cv/ (agregado) ----
	redir /cv /cv/ 308
	handle_path /cv/* {
		root * /var/www/cv
		file_server
		header {
			Content-Security-Policy "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; style-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src https://cdn.jsdelivr.net https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src 'self' wss://appt1.deguel.site https://cdn.jsdelivr.net https://storage.googleapis.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
			Permissions-Policy "camera=(self), microphone=(), geolocation=()"
			Referrer-Policy "no-referrer"
			X-Content-Type-Options "nosniff"
			Cache-Control "no-cache"
		}
	}
	# ---- fin del bloque agregado ----
"""
SENSORES = """
	# ---- Práctica 5.2: sensores del teléfono en /sensores/ (agregado) ----
	redir /sensores /sensores/ 308
	handle_path /sensores/* {
		root * /var/www/sensores
		file_server
		header {
			Permissions-Policy "accelerometer=(self), gyroscope=(self), magnetometer=(self), camera=(), microphone=(), geolocation=()"
			Referrer-Policy "no-referrer"
			X-Content-Type-Options "nosniff"
			Cache-Control "no-cache"
		}
	}
	# ---- fin del bloque agregado ----
"""
TRES_D = """
	# ---- Gemelo digital 3D en /3d/ (agregado) ----
	redir /3d /3d/ 308
	handle_path /3d/* {
		root * /var/www/3d
		file_server
		header {
			Permissions-Policy "camera=(), microphone=(), geolocation=()"
			Referrer-Policy "no-referrer"
			X-Content-Type-Options "nosniff"
			Cache-Control "no-cache"
		}
	}
	# ---- fin del bloque agregado ----
"""
CONTROL = """
	# ---- Plataforma CONTROL · MONITOREO · ADMINISTRACIÓN en /control/ (agregado) ----
	redir / /control/ 302
	redir /control /control/ 308
	handle_path /control/* {
		root * /var/www/control
		file_server
		header {
			Permissions-Policy "camera=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), microphone=(self), geolocation=()"
			Referrer-Policy "strict-origin-when-cross-origin"
			X-Content-Type-Options "nosniff"
			Cache-Control "no-cache"
		}
	}
	# ---- fin del bloque agregado ----
"""
blocks = [("Práctica 5.1: página de visión", CV), ("Práctica 5.2: sensores del teléfono", SENSORES),
          ("Gemelo digital 3D en /3d/", TRES_D),
          ("Plataforma CONTROL · MONITOREO", CONTROL)]
# Corrección de un bloque ya publicado: CONTROL necesita el micrófono para la fuente «Voz (IA)»
OLD_CTRL = 'Permissions-Policy "camera=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), microphone=(), geolocation=()"'
fixed = s.count(OLD_CTRL)
s = s.replace(OLD_CTRL, OLD_CTRL.replace("microphone=()", "microphone=(self)"))
missing = [(k, b) for k, b in blocks if k not in s]
if not missing and not fixed:
    sys.exit(3)                                  # nada que agregar ni corregir
if missing:
    m = re.search(r"^[^\n#]*" + re.escape(site) + r"[^\n]*\{[ \t]*$", s, re.M)
    if not m:
        sys.exit(2)
    add = "".join(b for _, b in missing)
    s = s[:m.end()] + add + s[m.end():]
    print("Bloques que se agregan:", ", ".join(k for k, _ in missing))
if fixed:
    print("Se permite el micrófono en /control/ (fuente Voz)")
open(out, "w", encoding="utf-8").write(s)
PY
RC=$?
if [ $RC -eq 3 ]; then
  echo "El Caddyfile ya tenía todos los bloques: solo se actualizaron los archivos."
  sudo systemctl reload caddy
elif [ $RC -eq 0 ]; then
  paso "4/5 Validando la configuración nueva (todavía no se aplica)"
  sudo caddy validate --config "$TMP_NEW" --adapter caddyfile \
    || falla "La configuración nueva no es válida. NO se cambió nada. Mándale este mensaje a Claude."
  sudo cp "$CADDYFILE" "$CADDYFILE.antes-sitio" || falla "No pude respaldar el Caddyfile"
  echo "Respaldo: $CADDYFILE.antes-sitio"
  sudo cp "$TMP_NEW" "$CADDYFILE" && sudo systemctl reload caddy || {
    sudo cp "$CADDYFILE.antes-sitio" "$CADDYFILE"; sudo systemctl reload caddy
    falla "No se pudo recargar Caddy; se restauró el respaldo."
  }
elif [ $RC -eq 2 ]; then
  falla "No encontré el bloque de $SITE en el Caddyfile (no se cambió nada)"
else
  falla "No pude preparar el Caddyfile nuevo (no se cambió nada)"
fi
rm -f "$TMP_NEW" "$TMP_OLD"

paso "5/5 Comprobando"
sleep 2
for p in control/ cv/ sensores/ 3d/ control/assets/js/app.js 3d/assets/vendor/three-bundle.min.js; do
  printf '%-30s -> ' "/$p"; curl -s -o /dev/null -w '%{http_code}\n' "https://$SITE/$p"
done
printf '%-30s -> ' "/ (redirige)"; curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://$SITE/"
printf '%-30s -> ' "API /health"; curl -s "https://$SITE/health"; echo
echo
echo "Listo (esperado: 200 en todas, 302 hacia /control/ y {\"status\":\"ok\",...}):"
echo "  https://$SITE/control/    https://$SITE/cv/    https://$SITE/sensores/    https://$SITE/3d/"
