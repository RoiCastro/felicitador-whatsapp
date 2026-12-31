# Felicitador de WhatsApp

Servicio web para enviar un mensaje distinto a cada contacto de WhatsApp a una hora exacta de Madrid. Se ejecuta en Docker, en tu propio ordenador.

## Arrancar

Necesitas Docker con Docker Compose.

```
docker compose up -d --build
```

Después abre http://localhost:3000. Si el puerto 3000 está ocupado, crea un archivo `.env` con `PUERTO=3080` y entra por ese puerto.

## Usar

1. En el móvil, entra en **WhatsApp > Dispositivos vinculados > Vincular un dispositivo** y escanea el código QR de la página.
2. Pulsa **Enviarme una prueba** para comprobar que te llega un mensaje a tu propio chat.
3. Busca arriba y marca los contactos en la lista desplegable. Al cerrarla, cada marcado aparece en la rejilla con un hueco para su mensaje. Si falta alguno, usa **Añadir por teléfono**.
4. Elige la hora de Madrid y pulsa **Programar**. Sin este paso no se envía nada.
5. Deja el ordenador encendido, sin suspenderse y con internet hasta que ponga **Terminado**.

Para cambiar un mensaje ya programado, pulsa **Cancelar envío**, edítalo y vuelve a programar.

## Cómo funciona

- **Conexión:** se vincula a tu cuenta como un dispositivo más, igual que WhatsApp Web, con la librería [Baileys](https://github.com/WhiskeySockets/Baileys).
- **Hora:** se sincroniza cada 5 minutos con `hora.roa.es`, del Real Observatorio de la Armada. Si no responde, prueba otros servidores y, como último recurso, usa el reloj del ordenador.
- **Envío:** el primer mensaje sale a la hora fijada y los demás uno detrás de otro, con una pausa de 1 a 2,5 segundos.
- **Sin conexión a la hora fijada:** espera hasta 30 minutos a que vuelva. Pasado ese tiempo no envía nada por su cuenta.
- **Sin duplicados:** si el programa se cierra mientras envía un mensaje, lo marca como `dudoso` y no lo repite. Compruébalo en el chat.

| Estado | Significado |
| --- | --- |
| `pendiente` | Aún no ha salido |
| `enviando` | Está saliendo |
| `enviado` | WhatsApp lo ha recibido |
| `entregado` | Ha llegado al móvil del contacto |
| `error` | No se pudo enviar. Puedes pulsar **Reintentar los que faltan** |
| `dudoso` | No se sabe si salió |

## Privacidad

La sesión de WhatsApp, los contactos y los mensajes se guardan en el volumen `datos` de Docker, no en esta carpeta ni en GitHub. La página solo se abre desde el propio ordenador.

Para borrar todos esos datos, ejecuta `docker compose down -v`. Después quita el dispositivo en **WhatsApp > Dispositivos vinculados**.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `server.js` | Servidor web, programación y envío |
| `whatsapp.js` | Conexión con WhatsApp y modo de prueba |
| `reloj.js` | Hora oficial de Madrid |
| `public/index.html` | Página web |

## Probar sin enviar nada

Necesitas Node 20 o posterior. Este modo usa contactos inventados y no se conecta a WhatsApp.

```
npm ci
SIMULAR=1 PORT=3001 npm start
```

Abre http://localhost:3001.

## Riesgo

Baileys no es una vía oficial y WhatsApp puede bloquear la cuenta. Úsalo con pocos contactos y con gente con la que ya hablas.
