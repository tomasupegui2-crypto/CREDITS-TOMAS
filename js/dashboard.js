/* ============================================================
   CREDIT'S TOMAS — Dashboard (js/dashboard.js)

   Conecta el diseño aprobado con los datos REALES de cada módulo.
   Lee (nunca escribe) el localStorage de GORDO y AMPA, replica sus
   cálculos de solo lectura e inyecta los valores en los anclajes
   (id / data-campo) del index, sin alterar el diseño.

   No crea base de datos, no copia ni sincroniza: cada módulo sigue
   siendo dueño de su información. El dashboard solo la consume.

   ES5 puro (sin const/let, arrows, template literals, spread,
   destructuring, async/await, Promise, ??, ?., closest, dataset)
   por compatibilidad con Safari iOS y GitHub Pages.
   Cada bloque de render está aislado con try/catch.
   ============================================================ */
(function () {
  "use strict";

  function reportar(ctx, err) {
    try { if (window.console && console.error) console.error("[CT dashboard] " + ctx, err); }
    catch (e) { /* sin canal */ }
  }
  function $(id) { return document.getElementById(id); }
  function q(sel, raiz) { return (raiz || document).querySelector(sel); }

  var MESES = ["enero","febrero","marzo","abril","mayo","junio",
               "julio","agosto","septiembre","octubre","noviembre","diciembre"];
  var MESES_C = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  var DIAS = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"];

  /* ---------- Formato de moneda (a prueba de WebKit) ---------- */
  function formatearManual(v) {
    var neg = v < 0;
    var s = String(Math.round(Math.abs(Number(v) || 0)));
    var out = "";
    while (s.length > 3) { out = "." + s.slice(-3) + out; s = s.slice(0, -3); }
    return (neg ? "-" : "") + "$ " + s + out;
  }
  function crearFormateador() {
    try {
      if (!window.Intl || !Intl.NumberFormat) throw new Error("Intl no disponible");
      var f = new Intl.NumberFormat("es-CO", {
        style: "currency", currency: "COP",
        minimumFractionDigits: 0, maximumFractionDigits: 0
      });
      var p = f.format(1234567);
      if (typeof p !== "string" || p.indexOf("1") === -1) throw new Error("Formato inesperado");
      return function (v) { return f.format(v); };
    } catch (e) { reportar("crearFormateador → manual", e); return formatearManual; }
  }
  var COP = crearFormateador();
  function pct1(v) { return Math.round(v * 10) / 10; }
  function pctTxt(v) { return String(pct1(v)).replace(".", ",") + "%"; }

  function leerJSON(clave) {
    try {
      var raw = window.localStorage.getItem(clave);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { reportar("leerJSON(" + clave + ")", e); return null; }
  }
  function fmtFechaHora(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = d.getMinutes();
    return {
      fecha: d.getDate() + " " + MESES[d.getMonth()] + " " + d.getFullYear(),
      hora: (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m
    };
  }

  /* ============================================================
     LECTOR · CREDIT · GORDO  (solo lectura de cg_credito_v1)
     capital 14.000.000 · 0,5% mensual · cuota fija 472.719 ·
     33 cuotas desde 15 abr 2026 (última ajustada).
     ============================================================ */
  function leerGordo() {
    var CAP = 14000000, TASA = 0.005, CUOTA = 472719, N = 33;
    var filas = [], saldo = CAP, anio = 2026, mes = 4, n;
    for (n = 1; n <= N; n++) {
      var interes = Math.round(saldo * TASA);
      var capital = (n === N) ? saldo : CUOTA - interes;
      var valor = (n === N) ? saldo + interes : CUOTA;
      filas.push({ capital: capital, valor: valor,
        fechaCorto: 15 + " " + MESES_C[mes - 1] + " " + String(anio).slice(2),
        fechaDate: new Date(anio, mes - 1, 15) });
      saldo -= capital; mes++; if (mes > 12) { mes = 1; anio++; }
    }
    var pagadas = 0, hist = [];
    try {
      var data = leerJSON("cg_credito_v1");
      if (data instanceof Array) {
        var i = 0;
        while (i < data.length && data[i] && Number(data[i].n) === i + 1) i++;
        pagadas = Math.min(i, N);
        for (var h = 0; h < pagadas; h++) {
          hist.push({ mod: "gordo", ts: Number(data[h] && data[h].ts) || 0,
                      valor: filas[h].valor, etiqueta: "Cuota " + (h + 1),
                      titulo: "Cuota pagada · GORDO" });
        }
      }
    } catch (e) { reportar("leerGordo", e); }
    var capPag = 0; for (var j = 0; j < pagadas; j++) capPag += filas[j].capital;
    var pend = CAP - capPag;
    var prox = pagadas < N ? filas[pagadas] : null;
    return {
      id: "gordo", total: CAP, saldo: pend, pagado: capPag,
      pct: CAP > 0 ? capPag / CAP * 100 : 0,
      estado: pend === 0 ? "Cancelado" : "Al día",
      proximaCorto: prox ? prox.fechaCorto : null,
      proximaValor: prox ? prox.valor : null,
      proximaDate: prox ? prox.fechaDate : null,
      etiquetaProx: "Próxima cuota",
      historial: hist
    };
  }

  /* ============================================================
     LECTOR · CREDIT · AMPA  (solo lectura de ca_prestamo_v1)
     total 3.968.020 · 0% · 12 cortes desde 30 jul 2026 (día 30 o
     último del mes) · mínimo = saldo ÷ cuotas restantes.
     ============================================================ */
  function leerAmpa() {
    var TOTAL = 3968020, CUOTAS = 12;
    function fechaPeriodo(i) {
      var t = 6 + i, a = 2026 + Math.floor(t / 12), m = t % 12;
      var ult = new Date(a, m + 1, 0).getDate();
      var d = ult < 30 ? ult : 30;
      return { corto: d + " " + MESES_C[m] + " " + String(a).slice(2), date: new Date(a, m, d) };
    }
    var pagado = 0, nPagos = 0, hist = [];
    try {
      var data = leerJSON("ca_prestamo_v1");
      if (data && data.pagos instanceof Array) {
        var s = TOTAL;
        for (var i = 0; i < data.pagos.length; i++) {
          var v = Math.round(Number(data.pagos[i] && data.pagos[i].valor));
          if (!isFinite(v) || v <= 0 || v > s) break;
          hist.push({ mod: "ampa", ts: Number(data.pagos[i].ts) || 0, valor: v,
                      etiqueta: "abonado", titulo: "Pago registrado · AMPA" });
          s -= v; pagado += v; nPagos++;
        }
      }
    } catch (e) { reportar("leerAmpa", e); }
    var saldo = TOTAL - pagado;
    var restantes = saldo > 0 ? Math.max(1, CUOTAS - nPagos) : 0;
    var minimo = saldo > 0 ? (restantes <= 1 ? saldo : Math.round(saldo / restantes)) : 0;
    var prox = saldo > 0 ? fechaPeriodo(nPagos) : null;
    return {
      id: "ampa", total: TOTAL, saldo: saldo, pagado: pagado,
      pct: TOTAL > 0 ? pagado / TOTAL * 100 : 0,
      estado: saldo === 0 ? "Cancelado" : "Al día",
      proximaCorto: prox ? prox.corto : null,
      proximaValor: saldo > 0 ? minimo : null,
      proximaDate: prox ? prox.date : null,
      etiquetaProx: "Próximo pago",
      historial: hist
    };
  }

  /* ---------- Inyección en una tarjeta de crédito ---------- */
  function pintarTarjeta(modulo, r) {
    var card = q('[data-modulo="' + modulo + '"]');
    if (!card) return;
    var elSaldo = q('[data-campo="saldo"]', card);
    var elProx = q('[data-campo="proxima"]', card);
    var elEstado = q('[data-campo="estado"]', card);
    var elFill = q('[data-campo="fill"]', card);
    var elPct = q('[data-campo="pct"]', card);
    if (elSaldo) elSaldo.innerHTML = COP(r.saldo);
    if (elProx) {
      elProx.innerHTML = r.proximaCorto
        ? (r.proximaCorto + (r.proximaValor !== null ? " · " + COP(r.proximaValor) : ""))
        : "&mdash;";
    }
    if (elEstado) {
      if (r.estado === "Cancelado") {
        elEstado.innerHTML = '<span class="dot"></span>Cancelado';
      } else {
        elEstado.innerHTML = '<span class="dot"></span>Al día';
      }
    }
    if (elFill) elFill.style.width = Math.min(100, r.pct) + "%";
    if (elPct) elPct.innerHTML = pctTxt(r.pct) + " pagado";
  }

  /* ---------- Render del hero global + KPIs ---------- */
  function pintarGlobal(g, a) {
    var total = g.total + a.total;
    var saldo = g.saldo + a.saldo;
    var pagado = g.pagado + a.pagado;
    var activos = (g.saldo > 0 ? 1 : 0) + (a.saldo > 0 ? 1 : 0);
    var pct = total > 0 ? pagado / total * 100 : 0;

    if ($("gSaldo")) $("gSaldo").innerHTML = COP(saldo);
    if ($("gPatrimonio")) $("gPatrimonio").innerHTML = COP(total);
    if ($("gTotal")) $("gTotal").innerHTML = COP(total);
    if ($("gTotGordo")) $("gTotGordo").innerHTML = COP(g.total);
    if ($("gTotAmpa")) $("gTotAmpa").innerHTML = COP(a.total);
    if ($("gPagadoTag")) $("gPagadoTag").innerHTML = "Capital pagado hasta hoy · " + COP(pagado);
    if ($("gFill")) $("gFill").style.width = Math.min(100, pct) + "%";
    if ($("gPct")) $("gPct").innerHTML = pctTxt(pct);
    if ($("gActivos")) $("gActivos").innerHTML =
      "Progreso global · " + activos + (activos === 1 ? " crédito activo" : " créditos activos");

    // Próximo pago global: el más cercano entre módulos con saldo
    var cand = [];
    if (g.proximaDate && g.saldo > 0) cand.push(g);
    if (a.proximaDate && a.saldo > 0) cand.push(a);
    var prox = null;
    for (var i = 0; i < cand.length; i++) {
      if (!prox || cand[i].proximaDate < prox.proximaDate) prox = cand[i];
    }
    if ($("gProxima")) {
      $("gProxima").innerHTML = prox ? prox.proximaCorto : "&mdash;";
    }
    if ($("gEstado")) {
      if (activos === 0) {
        $("gEstado").innerHTML = '<span class="dot"></span>Todo cancelado';
      } else {
        $("gEstado").innerHTML = '<span class="dot"></span>Al día';
      }
    }
  }

  /* ---------- Actividad reciente (consolidada, solo lectura) ---------- */
  function pintarActividad(g, a) {
    var cont = $("gActividad");
    if (!cont) return;
    var ev = [];
    var i;
    for (i = 0; i < g.historial.length; i++) ev.push(g.historial[i]);
    for (i = 0; i < a.historial.length; i++) ev.push(a.historial[i]);
    if (ev.length === 0) {
      cont.innerHTML = '<p class="hist-meta" style="padding:6px 0">Aún no hay pagos registrados en ningún crédito.</p>';
      return;
    }
    ev.sort(function (x, y) { return (y.ts || 0) - (x.ts || 0); });
    var tope = Math.min(ev.length, 6);
    var html = "";
    for (i = 0; i < tope; i++) {
      var e = ev[i];
      var mono = e.mod === "gordo" ? "CG" : "CA";
      var color = e.mod === "gordo" ? "verde" : "morado";
      var meta = e.ts ? (fmtFechaHora(e.ts).fecha + " · " + fmtFechaHora(e.ts).hora) : "pago registrado";
      html += '<div class="hist-item">' +
        '<div class="hist-ico ' + color + '">' + mono + '</div>' +
        '<div class="hist-body">' +
          '<div class="hist-title">' + e.titulo + '</div>' +
          '<div class="hist-meta">' + meta + '</div>' +
        '</div>' +
        '<div class="hist-amount"><b class="num">' + COP(e.valor) + '</b>' +
        '<small>' + e.etiqueta + '</small></div>' +
      '</div>';
    }
    cont.innerHTML = html;
  }

  /* ---------- Tema (clave propia ct_theme; no toca las de módulos) ---------- */
  var THEME_KEY = "ct_theme";
  function aplicarTema(t) {
    try {
      document.documentElement.setAttribute("data-theme", t);
      var tg = $("themeToggle"); if (tg) tg.checked = (t === "dark");
      try { window.localStorage.setItem(THEME_KEY, t); } catch (e) { reportar("guardarTema", e); }
    } catch (e) { reportar("aplicarTema", e); }
  }

  /* ---------- Orquestador ---------- */
  function render() {
    var g, a;
    try { g = leerGordo(); } catch (e) { reportar("leerGordo", e); return; }
    try { a = leerAmpa(); } catch (e) { reportar("leerAmpa", e); return; }
    try { pintarTarjeta("gordo", g); } catch (e1) { reportar("pintarTarjeta gordo", e1); }
    try { pintarTarjeta("ampa", a); } catch (e2) { reportar("pintarTarjeta ampa", e2); }
    try { pintarGlobal(g, a); } catch (e3) { reportar("pintarGlobal", e3); }
    try { pintarActividad(g, a); } catch (e4) { reportar("pintarActividad", e4); }
  }

  function iniciar() {
    // Tema: preferencia guardada o del sistema
    try {
      var guardado = null;
      try { guardado = window.localStorage.getItem(THEME_KEY); } catch (e) {}
      var oscuro = false;
      try { oscuro = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); }
      catch (eM) { reportar("matchMedia", eM); }
      aplicarTema(guardado === "dark" || guardado === "light" ? guardado : (oscuro ? "dark" : "light"));
      var tg = $("themeToggle");
      if (tg) tg.onchange = function () { aplicarTema(this.checked ? "dark" : "light"); };
    } catch (eT) { reportar("iniciar → tema", eT); }

    render();

    // Refrescar al volver de un módulo (atrás del navegador, bfcache iOS, foco)
    try {
      window.addEventListener("pageshow", function () { render(); });
      window.addEventListener("focus", function () { render(); });
    } catch (eR) { reportar("iniciar → refresco", eR); }

    window.__CT_BOOT_OK__ = true;
  }

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        try { iniciar(); } catch (e) { reportar("iniciar", e); }
      });
    } else { iniciar(); }
  } catch (e) { reportar("arranque", e); }
})();
