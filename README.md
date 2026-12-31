# Felicitador de WhatsApp

Servicio web que envía un mensaje distinto a cada uno de tus contactos de WhatsApp a una hora exacta de Madrid. Funciona en tu propio ordenador, con Docker.

> **Aviso:** usa [Baileys](https://github.com/WhiskeySockets/Baileys), una vía no oficial de conectarse a WhatsApp. WhatsApp puede limitar o bloquear la cuenta. Úsalo con pocos contactos y con gente que te conozca.

## Ponerlo en marcha

Necesitas Docker con Docker Compose.

```bash
docker compose up -d --build
```

Después abre <http://localhost:3000>. Solo se puede entrar desde el mismo ordenador.

Si el puerto 3000 está ocupado, crea un archivo `.env` con otro y repite el comando:

```
PUERTO=3080
```

## Cómo se usa

1. **Vincula WhatsApp.** En el móvil: WhatsApp → Dispositivos vinculados → Vincular dispositivo, y escanea el código de la página.
2. **Marca los contactos.** Pueden tardar un par de minutos en aparecer. Si falta alguno, usa «Añadir por teléfono».
3. **Escribe el mensaje** en el cuadro que aparece debajo de cada contacto marcado. Se guarda solo.
4. **Prueba** (opcional). «Enviarme una prueba» manda un mensaje a tu propio chat.
5. **Elige la hora de Madrid y pulsa «Programar».** Hasta entonces no se envía nada a tus contactos.

Para cambiar un mensaje ya programado, pulsa «Cancelar envío», edítalo y vuelve a programar.

El ordenador tiene que seguir encendido, sin suspenderse y con internet hasta que termine el envío.

## Cómo funciona

- **Hora:** se ajusta cada 5 minutos con el Real Observatorio de la Armada (`hora.roa.es`) y, si no responde, con otros servidores de hora. La hora elegida siempre es la de Madrid.
- **Envío:** los mensajes salen de uno en uno, con una pausa de 1 a 2,5 segundos entre ellos. El primero sale a la hora elegida.
- **Sin conexión:** si a la hora no hay conexión, espera hasta 30 minutos. Pasado ese tiempo no envía lo que falte, y puedes usar «Reintentar los que faltan».
- **Sin duplicados:** si no se sabe si un mensaje llegó a salir, queda como `dudoso` y no se repite solo. Compruébalo en el chat.

| Estado | Significado |
| --- | --- |
| `pendiente` | Aún no ha salido |
| `enviando` | Está saliendo |
| `enviado` | WhatsApp lo ha recibido |
| `entregado` | Ha llegado al destinatario |
| `dudoso` | Puede que saliera; míralo en el chat |
| `error` | No se envió |

## Tus datos

La sesión de WhatsApp, los contactos y los mensajes se guardan en el volumen `datos` de Docker, no en esta carpeta, así que no se suben a GitHub.

```bash
docker compose down      # lo para y conserva los datos
docker compose down -v   # lo para y borra sesión, contactos y mensajes
```

Al terminar, puedes quitar el acceso desde el móvil, en Dispositivos vinculados.

## Probar sin enviar nada

Con Node 22, usa contactos inventados y no se conecta a WhatsApp:

```bash
npm ci
SIMULAR=1 npm start
```

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `server.js` | Servidor web, programación y envío |
| `whatsapp.js` | Conexión con WhatsApp y modo de prueba |
| `reloj.js` | Hora oficial y conversión a hora de Madrid |
| `public/index.html` | La página |
