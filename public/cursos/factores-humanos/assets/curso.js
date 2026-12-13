/* ==========================================================================
   CURSO FACTORES HUMANOS - ENAE · Actividades interactivas
   Cada actividad es un <div class="interactivo" data-tipo="..."> con su
   configuración en un <script type="application/json"> interior.
   Tipos: quiz, clasificar, tarjetas, ordenar, escenario, explorar,
          deslizador, matriz, animacion.
   Nada se guarda ni se envía: son actividades de práctica.
   ========================================================================== */
(function () {
  'use strict';

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  /* Botón sin etiqueta <button>: la plataforma de ENAE intercepta los clics en
     <a>/<button> cuyo texto contenga «siguiente», «anterior», «next» o «prev»
     (p. ej. «Medidas preventivas») y desplaza la página al inicio. */
  function boton(text, cls, base) {
    var b = el('span', (base || 'int-btn') + (cls ? ' ' + cls : ''), text);
    var off = false;
    b.setAttribute('role', 'button');
    b.tabIndex = 0;
    Object.defineProperty(b, 'disabled', {
      get: function () { return off; },
      set: function (v) {
        off = !!v;
        if (off) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
        b.tabIndex = off ? -1 : 0;
      }
    });
    b.addEventListener('click', function (e) { if (off) e.stopImmediatePropagation(); });
    b.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); }
    });
    return b;
  }
  function barajar(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function vaciar(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  var TIPOS = {};
  var NOMBRES = {
    quiz: 'Compruebe lo aprendido', clasificar: 'Clasifique', tarjetas: 'Tarjetas',
    ordenar: 'Ordene', escenario: 'Usted decide', explorar: 'Explore',
    deslizador: 'Experimente', matriz: 'Experimente', animacion: 'Animación'
  };

  /* ---------- quiz ---------- */
  TIPOS.quiz = function (c, cuerpo) {
    var total = c.preguntas.length, aciertos = 0, respondidas = 0;
    var marcador = el('p', 'int-marcador');
    c.preguntas.forEach(function (q, i) {
      var caja = el('fieldset', 'int-pregunta');
      caja.appendChild(el('legend', null, (i + 1) + '. ' + q.p));
      var lista = el('div', 'int-opciones');
      var fb = el('p', 'int-feedback'); fb.setAttribute('aria-live', 'polite');
      q.opciones.forEach(function (o, k) {
        var b = boton(o, 'int-opcion');
        b.addEventListener('click', function () {
          if (caja.dataset.hecha) return;
          caja.dataset.hecha = '1';
          respondidas++;
          var ok = k === q.correcta;
          if (ok) aciertos++;
          Array.prototype.forEach.call(lista.children, function (x, n) {
            x.disabled = true;
            if (n === q.correcta) x.classList.add('es-correcta');
          });
          if (!ok) b.classList.add('es-incorrecta');
          fb.className = 'int-feedback ' + (ok ? 'ok' : 'mal');
          fb.textContent = (ok ? 'Correcto. ' : 'No es esa. ') + (q.porque || '');
          if (respondidas === total) {
            marcador.textContent = 'Resultado: ' + aciertos + ' de ' + total + '.';
            marcador.appendChild(reinicio);
          }
        });
        lista.appendChild(b);
      });
      caja.appendChild(lista); caja.appendChild(fb);
      cuerpo.appendChild(caja);
    });
    var reinicio = boton('Intentar de nuevo', 'int-secundario');
    reinicio.addEventListener('click', function () { vaciar(cuerpo); TIPOS.quiz(c, cuerpo); });
    cuerpo.appendChild(marcador);
  };

  /* ---------- clasificar ---------- */
  TIPOS.clasificar = function (c, cuerpo) {
    var items = barajar(c.items), pos = 0, aciertos = 0;
    var progreso = el('p', 'int-marcador');
    var tarjeta = el('div', 'int-item-actual'); tarjeta.setAttribute('aria-live', 'polite');
    var cats = el('div', 'int-categorias');
    var fb = el('p', 'int-feedback'); fb.setAttribute('aria-live', 'polite');
    var sig = boton('Continuar', 'int-secundario'); sig.hidden = true;
    var columnas = el('div', 'int-columnas');
    var listas = c.categorias.map(function (n) {
      var col = el('div', 'int-columna');
      col.appendChild(el('h5', null, n));
      var ul = el('ul'); col.appendChild(ul); columnas.appendChild(col);
      return ul;
    });
    var botones = c.categorias.map(function (n, k) {
      var b = boton(n, 'int-opcion');
      b.addEventListener('click', function () { responder(k, b); });
      cats.appendChild(b);
      return b;
    });
    function mostrar() {
      fb.textContent = ''; fb.className = 'int-feedback'; sig.hidden = true;
      botones.forEach(function (b) { b.disabled = false; b.className = 'int-btn int-opcion'; });
      if (pos >= items.length) {
        tarjeta.textContent = 'Clasificó ' + aciertos + ' de ' + items.length + ' a la primera.';
        cats.hidden = true;
        var r = boton('Repetir', 'int-secundario');
        r.addEventListener('click', function () { vaciar(cuerpo); TIPOS.clasificar(c, cuerpo); });
        fb.appendChild(r);
        progreso.textContent = '';
        return;
      }
      progreso.textContent = 'Elemento ' + (pos + 1) + ' de ' + items.length;
      tarjeta.textContent = items[pos].t;
    }
    function responder(k, b) {
      var it = items[pos], ok = k === it.c;
      botones.forEach(function (x) { x.disabled = true; });
      botones[it.c].classList.add('es-correcta');
      if (ok) aciertos++; else b.classList.add('es-incorrecta');
      fb.className = 'int-feedback ' + (ok ? 'ok' : 'mal');
      fb.textContent = (ok ? 'Correcto. ' : 'Va en «' + c.categorias[it.c] + '». ') + (it.porque || '');
      listas[it.c].appendChild(el('li', null, it.t));
      sig.hidden = false; sig.focus();
    }
    sig.addEventListener('click', function () { pos++; mostrar(); });
    cuerpo.appendChild(progreso); cuerpo.appendChild(tarjeta); cuerpo.appendChild(cats);
    cuerpo.appendChild(fb); cuerpo.appendChild(sig); cuerpo.appendChild(columnas);
    mostrar();
  };

  /* ---------- tarjetas ---------- */
  TIPOS.tarjetas = function (c, cuerpo) {
    var grid = el('div', 'int-tarjetas');
    c.tarjetas.forEach(function (t) {
      var b = boton(null, null, 'int-tarjeta');
      b.setAttribute('aria-pressed', 'false');
      var f = el('span', 'cara frente', t.frente);
      var d = el('span', 'cara dorso', t.dorso); d.hidden = true;
      b.appendChild(f); b.appendChild(d);
      b.addEventListener('click', function () {
        var v = d.hidden;
        d.hidden = !v; f.hidden = v;
        b.classList.toggle('vuelta', v);
        b.setAttribute('aria-pressed', v ? 'true' : 'false');
      });
      grid.appendChild(b);
    });
    cuerpo.appendChild(grid);
  };

  /* ---------- ordenar ---------- */
  TIPOS.ordenar = function (c, cuerpo) {
    var orden = barajar(c.pasos.map(function (_, i) { return i; }));
    if (orden.every(function (v, i) { return v === i; }) && orden.length > 1) orden.reverse();
    var lista = el('ol', 'int-orden');
    var fb = el('p', 'int-feedback'); fb.setAttribute('aria-live', 'polite');
    function pintar(foco) {
      vaciar(lista);
      orden.forEach(function (idx, i) {
        var li = el('li');
        li.appendChild(el('span', 'texto', c.pasos[idx]));
        var ctl = el('span', 'controles');
        var up = boton('↑'), down = boton('↓');
        up.setAttribute('aria-label', 'Subir'); down.setAttribute('aria-label', 'Bajar');
        up.disabled = i === 0; down.disabled = i === orden.length - 1;
        up.addEventListener('click', function () { mover(i, -1); });
        down.addEventListener('click', function () { mover(i, 1); });
        ctl.appendChild(up); ctl.appendChild(down); li.appendChild(ctl);
        lista.appendChild(li);
        if (foco && foco.i === i) (foco.d < 0 && !up.disabled ? up : down.disabled ? up : down).focus();
      });
    }
    function mover(i, d) {
      var t = orden[i]; orden[i] = orden[i + d]; orden[i + d] = t;
      fb.textContent = ''; fb.className = 'int-feedback';
      pintar({ i: i + d, d: d });
    }
    var comp = boton('Comprobar orden');
    comp.addEventListener('click', function () {
      var bien = 0;
      Array.prototype.forEach.call(lista.children, function (li, i) {
        var ok = orden[i] === i;
        li.className = ok ? 'bien' : 'mal';
        if (ok) bien++;
      });
      var todo = bien === orden.length;
      fb.className = 'int-feedback ' + (todo ? 'ok' : 'mal');
      fb.textContent = todo ? 'Orden correcto. ' + (c.cierre || '')
        : bien + ' de ' + orden.length + ' en su lugar. Mueva los marcados y vuelva a comprobar.';
    });
    cuerpo.appendChild(lista); cuerpo.appendChild(comp); cuerpo.appendChild(fb);
    pintar();
  };

  /* ---------- escenario ---------- */
  TIPOS.escenario = function (c, cuerpo) {
    var caja = el('div', 'int-escena'); caja.setAttribute('aria-live', 'polite');
    var pasos = 0;
    function ir(id, nota) {
      var n = c.nodos[id];
      vaciar(caja);
      if (!n) { caja.textContent = 'Escena no encontrada: ' + id; return; }
      if (nota) caja.appendChild(el('p', 'int-nota', nota));
      String(n.texto).split('\n').forEach(function (p) { if (p.trim()) caja.appendChild(el('p', null, p)); });
      if (n.final) {
        var tono = { bueno: 'ok', regular: 'aviso', malo: 'mal' }[n.final] || 'aviso';
        var r = el('p', 'int-feedback ' + tono,
          { bueno: 'Buen desenlace.', regular: 'Desenlace aceptable, con margen reducido.', malo: 'Desenlace no deseado.' }[n.final] || '');
        caja.appendChild(r);
        var re = boton('Volver a empezar', 'int-secundario');
        re.addEventListener('click', function () { pasos = 0; ir(c.inicio); });
        caja.appendChild(re);
        return;
      }
      pasos++;
      var ops = el('div', 'int-opciones');
      (n.opciones || []).forEach(function (o) {
        var b = boton(o.t, 'int-opcion');
        b.addEventListener('click', function () { ir(o.ir, o.nota); });
        ops.appendChild(b);
      });
      caja.appendChild(ops);
      var primero = ops.querySelector('[role=button]');
      if (pasos > 1 && primero) primero.focus();
    }
    cuerpo.appendChild(caja);
    ir(c.inicio);
  };

  /* ---------- explorar ---------- */
  TIPOS.explorar = function (c, cuerpo, raiz) {
    var svg = raiz.querySelector('svg');
    var cont = el('div', 'int-explorar' + (svg ? ' con-figura' : ''));
    if (svg) { var fig = el('div', 'int-figura'); fig.appendChild(svg); cont.appendChild(fig); }
    var lado = el('div', 'int-lado');
    var lista = el('div', 'int-puntos'); lista.setAttribute('role', 'tablist');
    var panel = el('div', 'int-panel'); panel.setAttribute('aria-live', 'polite');
    panel.appendChild(el('p', 'int-vacio', 'Elija un elemento para ver su detalle.'));
    var vistos = {}, botones = {};
    function activar(clave) {
      var p = null;
      c.puntos.forEach(function (x) { if (x.clave === clave) p = x; });
      if (!p) return;
      vistos[clave] = true;
      Object.keys(botones).forEach(function (k) {
        botones[k].classList.toggle('activo', k === clave);
        botones[k].classList.toggle('visto', !!vistos[k]);
        botones[k].setAttribute('aria-selected', k === clave ? 'true' : 'false');
      });
      if (svg) Array.prototype.forEach.call(svg.querySelectorAll('[data-clave]'), function (g) {
        g.classList.toggle('activo', g.getAttribute('data-clave') === clave);
      });
      vaciar(panel);
      panel.appendChild(el('h5', null, p.titulo));
      String(p.texto).split('\n').forEach(function (t) { if (t.trim()) panel.appendChild(el('p', null, t)); });
    }
    c.puntos.forEach(function (p) {
      var b = boton(p.titulo, 'int-punto'); b.setAttribute('role', 'tab');
      b.addEventListener('click', function () { activar(p.clave); });
      botones[p.clave] = b; lista.appendChild(b);
    });
    if (svg) Array.prototype.forEach.call(svg.querySelectorAll('[data-clave]'), function (g) {
      g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button');
      var k = g.getAttribute('data-clave');
      g.addEventListener('click', function () { activar(k); });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activar(k); }
      });
    });
    lado.appendChild(lista); lado.appendChild(panel); cont.appendChild(lado);
    cuerpo.appendChild(cont);
  };

  /* ---------- deslizador ---------- */
  TIPOS.deslizador = function (c, cuerpo) {
    var min = c.min == null ? 0 : c.min, max = c.max == null ? 100 : c.max;
    var NS = 'http://www.w3.org/2000/svg', punto = null;
    function y(v) { // curva en campana, 0..1
      var t = (v - min) / (max - min), pico = c.pico == null ? 0.5 : c.pico, ancho = 0.27;
      return Math.exp(-Math.pow(t - pico, 2) / (2 * ancho * ancho));
    }
    if (c.curva === 'campana') {
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 400 190'); svg.setAttribute('class', 'int-curva');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', 'Curva de ' + (c.ejeY || 'resultado') + ' según ' + (c.etiqueta || 'el nivel'));
      var d = '';
      for (var i = 0; i <= 60; i++) {
        var v = min + (max - min) * i / 60;
        d += (i ? 'L' : 'M') + (30 + 350 * i / 60).toFixed(1) + ' ' + (160 - 135 * y(v)).toFixed(1);
      }
      function nodo(tag, at, txt) {
        var n = document.createElementNS(NS, tag);
        Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); });
        if (txt) n.textContent = txt;
        svg.appendChild(n); return n;
      }
      nodo('path', { d: 'M30 15V160H385', 'class': 'eje' });
      nodo('path', { d: d, 'class': 'linea' });
      nodo('text', { x: 34, y: 14, 'class': 'rotulo' }, c.ejeY || '');
      nodo('text', { x: 385, y: 180, 'class': 'rotulo', 'text-anchor': 'end' }, c.etiqueta || '');
      punto = nodo('circle', { r: 8, 'class': 'punto' });
      cuerpo.appendChild(svg);
    }
    var id = 'des' + Math.random().toString(36).slice(2, 8);
    var fila = el('div', 'int-deslizador');
    var lab = el('label', null, c.etiqueta || 'Nivel'); lab.htmlFor = id;
    var r = el('input'); r.type = 'range'; r.id = id; r.min = min; r.max = max;
    r.step = c.paso || 1; r.value = c.inicial == null ? min : c.inicial;
    var ext = el('div', 'extremos');
    ext.appendChild(el('span', null, c.izquierda || '')); ext.appendChild(el('span', null, c.derecha || ''));
    fila.appendChild(lab); fila.appendChild(r); fila.appendChild(ext);
    var panel = el('div', 'int-panel'); panel.setAttribute('aria-live', 'polite');
    function pintar() {
      var v = Number(r.value), rg = c.rangos[c.rangos.length - 1];
      for (var i = 0; i < c.rangos.length; i++) if (v <= c.rangos[i].hasta) { rg = c.rangos[i]; break; }
      if (punto) {
        punto.setAttribute('cx', 30 + 350 * (v - min) / (max - min));
        punto.setAttribute('cy', 160 - 135 * y(v));
      }
      panel.className = 'int-panel tono-' + (rg.tono || 'neutro');
      vaciar(panel);
      panel.appendChild(el('h5', null, (c.unidad ? v + ' ' + c.unidad + ' · ' : '') + rg.titulo));
      panel.appendChild(el('p', null, rg.texto));
      r.setAttribute('aria-valuetext', rg.titulo);
    }
    r.addEventListener('input', pintar);
    cuerpo.appendChild(fila); cuerpo.appendChild(panel);
    pintar();
  };

  /* ---------- matriz ---------- */
  TIPOS.matriz = function (c, cuerpo) {
    var envoltura = el('div', 'int-matriz-scroll');
    var tabla = el('table', 'int-matriz');
    var thead = el('thead'), tr = el('tr');
    tr.appendChild(el('th', null, (c.ejeFilas || '') + ' \\ ' + (c.ejeColumnas || '')));
    c.columnas.forEach(function (n) { var th = el('th', null, n); th.scope = 'col'; tr.appendChild(th); });
    thead.appendChild(tr); tabla.appendChild(thead);
    var tbody = el('tbody');
    var panel = el('div', 'int-panel'); panel.setAttribute('aria-live', 'polite');
    panel.appendChild(el('p', 'int-vacio', 'Elija una casilla: cruce una fila con una columna.'));
    var activo = null;
    c.filas.forEach(function (f, i) {
      var row = el('tr');
      var th = el('th', null, f); th.scope = 'row'; row.appendChild(th);
      c.columnas.forEach(function (col, j) {
        var z = c.zonas[i][j], td = el('td');
        var b = boton(c.celdas ? c.celdas[i][j] : '', 'int-celda zona-' + z);
        b.setAttribute('aria-label', f + ' / ' + col + ': ' + c.niveles[z].nombre);
        b.addEventListener('click', function () {
          if (activo) activo.classList.remove('activo');
          activo = b; b.classList.add('activo');
          panel.className = 'int-panel tono-' + ['ok', 'aviso', 'alerta'][z];
          vaciar(panel);
          panel.appendChild(el('h5', null, (c.celdas ? c.celdas[i][j] + ' · ' : '') + c.niveles[z].nombre));
          panel.appendChild(el('p', null, f + ' · ' + col));
          panel.appendChild(el('p', null, c.niveles[z].texto));
        });
        td.appendChild(b); row.appendChild(td);
      });
      tbody.appendChild(row);
    });
    tabla.appendChild(tbody); envoltura.appendChild(tabla);
    cuerpo.appendChild(envoltura); cuerpo.appendChild(panel);
  };

  /* ---------- animacion ---------- */
  /* Reconstrucción animada sobre un SVG: los elementos con data-clave se mueven
     por puntos [t, x, y], aparecen o desaparecen y cambian de texto según el tiempo. */
  TIPOS.animacion = function (c, cuerpo, raiz) {
    var svg = raiz.querySelector('svg');
    if (!svg) return;
    var NS = 'http://www.w3.org/2000/svg';
    var dur = c.duracion, t = 0, activo = false, previo = null, escenaAct = -1, narrar = false;
    var els = {};
    Array.prototype.forEach.call(svg.querySelectorAll('[data-clave]'), function (g) { els[g.getAttribute('data-clave')] = g; });
    var pistas = (c.pistas || []).filter(function (p) { return els[p.clave]; });
    pistas.forEach(function (p) {
      p._ang = 0;
      if (p.estela) {
        p._linea = document.createElementNS(NS, 'polyline');
        p._linea.setAttribute('class', 'int-estela');
        if (typeof p.estela === 'string') p._linea.style.stroke = p.estela;
        els[p.clave].parentNode.insertBefore(p._linea, els[p.clave]);
      }
    });
    function visible(r) {
      if (!r) return true;
      for (var i = 0; i < r.length; i++) if (t >= r[i][0] && (t < r[i][1] || r[i][1] >= dur)) return true;
      return false;
    }
    function pintar() {
      pistas.forEach(function (p) {
        var pts = p.puntos, x = pts[0][1], y = pts[0][2], rastro = [], i;
        for (i = 0; i < pts.length; i++) {
          if (t >= pts[i][0]) { x = pts[i][1]; y = pts[i][2]; rastro.push(x + ',' + y); }
          else {
            var a = pts[i - 1] || pts[i], f = pts[i][0] === a[0] ? 0 : (t - a[0]) / (pts[i][0] - a[0]);
            if (i > 0) {
              x = a[1] + (pts[i][1] - a[1]) * f; y = a[2] + (pts[i][2] - a[2]) * f;
              if (pts[i][1] !== a[1] || pts[i][2] !== a[2]) p._ang = Math.atan2(pts[i][2] - a[2], pts[i][1] - a[1]) * 180 / Math.PI;
            }
            break;
          }
          if (i > 0 && (pts[i][1] !== pts[i - 1][1] || pts[i][2] !== pts[i - 1][2]))
            p._ang = Math.atan2(pts[i][2] - pts[i - 1][2], pts[i][1] - pts[i - 1][1]) * 180 / Math.PI;
        }
        rastro.push(x.toFixed(1) + ',' + y.toFixed(1));
        var g = els[p.clave], ver = visible(p.visible);
        g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')' + (p.rota ? ' rotate(' + p._ang.toFixed(1) + ')' : ''));
        g.style.display = ver ? '' : 'none';
        if (p._linea) { p._linea.setAttribute('points', rastro.join(' ')); p._linea.style.display = ver ? '' : 'none'; }
      });
      (c.capas || []).forEach(function (k) { if (els[k.clave]) els[k.clave].style.display = visible(k.visible) ? '' : 'none'; });
      (c.etiquetas || []).forEach(function (e) {
        var n = els[e.clave], v = null;
        if (!n) return;
        e.valores.forEach(function (par) { if (t >= par[0]) v = par[1]; });
        if (v != null && n.textContent !== v) n.textContent = v;
      });
      var idx = 0;
      c.escenas.forEach(function (e, i) { if (t >= e.desde) idx = i; });
      if (idx !== escenaAct) {
        escenaAct = idx;
        texto.textContent = c.escenas[idx].texto;
        paso.textContent = (idx + 1) + ' / ' + c.escenas.length;
        if (narrar && activo && window.speechSynthesis) {
          window.speechSynthesis.cancel();
          var u = new SpeechSynthesisUtterance(c.escenas[idx].texto);
          u.lang = 'es-CL';
          window.speechSynthesis.speak(u);
        }
      }
      barra.value = Math.round(t * 10);
      reloj.textContent = mmss(t) + ' / ' + mmss(dur);
    }
    function mmss(s) { s = Math.floor(s); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    function cuadro(ahora) {
      if (!activo) return;
      if (previo != null) t = Math.min(dur, t + (ahora - previo) / 1000);
      previo = ahora;
      pintar();
      if (t >= dur) { detener(); play.textContent = 'Ver de nuevo'; return; }
      window.requestAnimationFrame(cuadro);
    }
    function detener() {
      activo = false; previo = null; play.textContent = 'Reproducir';
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    }
    var marco = el('div', 'int-anim-marco'); marco.appendChild(svg);
    var pie = el('div', 'int-anim-pie');
    var paso = el('span', 'int-anim-paso');
    var texto = el('p', 'int-anim-texto'); texto.setAttribute('aria-live', 'polite');
    pie.appendChild(paso); pie.appendChild(texto);
    var ctl = el('div', 'int-anim-controles');
    var play = boton('Reproducir');
    play.addEventListener('click', function () {
      if (activo) { detener(); return; }
      if (t >= dur) { t = 0; escenaAct = -1; }
      activo = true; play.textContent = 'Pausa';
      escenaAct = -1; pintar();
      window.requestAnimationFrame(cuadro);
    });
    var barra = el('input'); barra.type = 'range'; barra.min = 0; barra.max = Math.round(dur * 10); barra.value = 0;
    barra.setAttribute('aria-label', 'Avance de la animación');
    barra.addEventListener('input', function () { t = Number(barra.value) / 10; previo = null; pintar(); });
    var reloj = el('span', 'int-anim-reloj');
    ctl.appendChild(play); ctl.appendChild(barra); ctl.appendChild(reloj);
    if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
      var lab = el('label', 'int-anim-voz'), chk = el('input'); chk.type = 'checkbox';
      chk.addEventListener('change', function () { narrar = chk.checked; if (!narrar) window.speechSynthesis.cancel(); });
      lab.appendChild(chk); lab.appendChild(document.createTextNode(' Leer en voz alta'));
      ctl.appendChild(lab);
    }
    cuerpo.appendChild(marco); cuerpo.appendChild(pie); cuerpo.appendChild(ctl);
    pintar();
  };

  /* ---------- montaje ---------- */
  function montar(raiz) {
    if (raiz.dataset.montado) return;
    var tipo = raiz.getAttribute('data-tipo');
    var datos = raiz.querySelector('script[type="application/json"]');
    if (!TIPOS[tipo] || !datos) return;
    var c;
    try { c = JSON.parse(datos.textContent); }
    catch (e) { if (window.console) console.error('Actividad interactiva con configuración inválida', raiz, e); return; }
    raiz.dataset.montado = '1';
    var cab = el('div', 'int-cabecera');
    cab.appendChild(el('span', 'int-etiqueta', NOMBRES[tipo]));
    if (c.titulo) cab.appendChild(el('h4', null, c.titulo));
    if (c.instruccion) cab.appendChild(el('p', 'int-instruccion', c.instruccion));
    var cuerpo = el('div', 'int-cuerpo');
    raiz.insertBefore(cab, raiz.firstChild);
    try { TIPOS[tipo](c, cuerpo, raiz); }
    catch (e) { if (window.console) console.error('No se pudo montar la actividad', raiz, e); }
    raiz.appendChild(cuerpo);
  }
  function iniciar() {
    Array.prototype.forEach.call(document.querySelectorAll('.interactivo[data-tipo]'), montar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
