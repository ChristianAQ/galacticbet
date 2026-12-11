# Quiniela: probabilidades, la IA, el favorito y tu perfil

Cuatro añadidos para seguir la jornada y la temporada. Todo es
información: no cambia los puntos oficiales del grupo.

## ¿Quién se lleva la jornada? (Quiniela › El grupo)

En cuanto sellas, en la vista del grupo, cada jugador que ha sellado
tiene su **probabilidad de ganar la jornada** (sola o compartida: empatar en
cabeza cuenta como ganarla, como en el bote).

El panel sale **plegado**: solo la gráfica de quién es más probable que
gane. Al tocar el título o la gráfica se despliega con una transición suave:
los puntos de la jornada (contra la IA), qué necesitas, cómo vas contra la
IA y cómo se calcula. Se queda abierto o cerrado mientras navegas.

- Se simula la jornada 20.000 veces en el propio móvil, sin lecturas
  nuevas. Cada partido por jugar recibe goles de un modelo de Poisson
  ajustado a las probabilidades 1X2 sin margen de las casas.
- Las probabilidades salen de las congeladas al cierre
  (`machinePicks`, ver abajo) o, si no las hay, de las cuotas del día
  (`odds/football`). Un partido sin cuotas usa una probabilidad típica, y la
  nota lo dice.
- Un partido en juego conserva su marcador y solo juega los minutos que
  faltan (el minuto del directo). Las cifras se recalculan cada minuto y
  con cada gol.
- La simulación usa siempre la misma semilla para los mismos datos: las
  cifras no bailan al volver a la pantalla.

**Qué necesitas:** para ti, los partidos que más mueven tu probabilidad
(como mucho 3, y solo si la cambian 3 puntos o más), con tu probabilidad si
gana el local, si empatan o si gana el visitante. Debajo, **tu camino más
probable**: los resultados que más se repiten en las simulaciones en las que
ganas.

## La IA y el favorito juegan en tu grupo

Dos rivales fijos, fuera de la tabla oficial:

- **IA:** su propia quiniela. Lee los datos de la temporada (clasificación,
  forma, goles, enfrentamientos) y los titulares de ESPN, **sin cuotas**, y
  da un marcador por partido. Claude puede hacer hasta 4 búsquedas web
  (bajas); Gemini, sin búsqueda.
- **Favorito:** siempre lo que las casas dan más probable. En exacto, el
  marcador más probable con ese signo (según el mismo modelo de Poisson).

Las dos se cierran **antes que la tuya**: el workflow **AI front page** (a
las 7:45, 13:45 y 18:45) congela las quinielas de las jornadas que cierran
en las próximas 24 horas y completa lo que falte (una cuota aún no
publicada, la IA caída) en las pasadas siguientes, siempre antes del primer
partido. Nada se reescribe después del cierre. Se guardan en
`machinePicks/{temporada}` (`PD-2026`), un documento público de solo
lectura, con las probabilidades del mercado de ese momento.

Dónde se ven:

- **En la quiniela, la IA**: en cuanto sellas tu boleto y, al cerrarse la
  jornada (su primer partido), para todos los del grupo, hayan sellado o no:
  - en cada partido, su pronóstico, el último y atenuado, con la marca «IA»
    y si acierta o falla;
  - en un grupo, una línea bajo «¿Quién se lleva la jornada?»: cómo vas
    contra ella y en cuántas simulaciones le ganas;
  - **si juegas solo** (nadie más ha sellado), el panel pasa a ser **Tú
    contra la IA**: arriba, el marcador de puntos de los dos (con los del
    directo) y la probabilidad de ganarle, empatar o perder o, al acabar la
    jornada, quién se la ha llevado. Así nadie juega una jornada sin rival.
    Sale plegado, como en un grupo. Al desplegarlo, **Partido a partido**
    resuelve cada partido jugado o en juego: el resultado, el pronóstico de
    cada uno con sus puntos (verde si acierta, rojo si falla) y para quién ha
    sido («Para ti», «Para la IA», «Mismo pronóstico», «Ninguno acierta»);
    los que están en juego van primero, con el marcador en rojo.
    **Qué necesitas para ganarle** solo lista los partidos en los que no
    coincidís (los únicos que pueden cambiar quién gana), con lo que ha puesto
    cada uno y, para cada resultado, una barra de quién acabaría por delante
    (tú, empate o la IA) y tu probabilidad; el resultado que te conviene va
    resaltado. Los partidos en los que habéis puesto lo mismo se nombran
    aparte: no cuentan.
  - **Ver todo el histórico** (al pie del panel, solo o en grupo): una hoja
    con todas las jornadas terminadas de la temporada entre tú y la IA en ese
    grupo (las que sellaste): cuántas ha ganado cada uno y cuántas empate,
    los puntos totales y, jornada a jornada de la más reciente a la más
    antigua, el marcador y quién la ganó; cada jornada se abre para ver su
    partido a partido. Tus boletos se leen una vez por jornada y quedan
    guardados en el dispositivo (`aiDuel.ts`, `AiDuel.tsx`).
  - en el tablero de cada partido, si la IA ha puesto lo mismo que tú, una
    sola fila lo dice («Tú y IA») en vez de dos filas iguales;
- En Clasificación › Temporada, **Contra la máquina**: tus puntos, los de la
  IA y los del favorito en las jornadas terminadas que habéis jugado los
  tres, en cuántas jornadas les has ganado y cuántos del grupo van por
  delante de la IA.

## Tu perfil de pronosticador (Clasificación › Temporada)

Con tus boletos sellados y los resultados oficiales:

- tus signos acertados y tus puntos sobre los posibles (y los exactos);
- qué porcentaje aciertas de tus 1, tus X y tus 2;
- cuántas veces fuiste contra el favorito y cuántas acertaste;
- si le ganas al mercado: tus signos frente a los del favorito en los mismos
  partidos (con al menos 5);
- tu equipo (con el que más sumas por partido) y tu bestia negra (el que más
  puntos te ha costado), con al menos 3 partidos.

Cada boleto se lee una vez (una lectura por jornada) y se guarda en el
móvil: los sellados no cambian. Se borra al cerrar sesión, como el resto de
datos privados.

**El perfil de la IA:** la misma tarjeta tiene arriba «Tú | IA». Con «IA»
se ve el perfil de su quiniela de toda la temporada (todas las jornadas que
ha jugado, no solo las tuyas), puntuada como juega el grupo (1X2 o
exacto): sus signos, sus 1, X y 2, cuándo fue contra el favorito, si le gana
al mercado, su equipo y su bestia negra. Si todavía no tienes boletos
terminados, la tarjeta enseña directamente el de la IA.
