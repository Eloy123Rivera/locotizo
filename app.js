// LoCotizo PWA – versión web publicada (funciona 100 % en el navegador, sin servidor).
// Voz → texto con el reconocimiento de voz del navegador; el cálculo usa SOLO las tarifas del trabajador.
const $ = (s) => document.querySelector(s);
const GRATIS = 5, POR_RECARGA = 10;
const bs = (n) => "Bs " + Number(n).toLocaleString("es-BO", { maximumFractionDigits: 2 });
const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- Datos locales (en este celular/computadora) ----------
const KEY = "locotizo_web_v1";
let datos;
try { datos = JSON.parse(localStorage.getItem(KEY)) || null; } catch { datos = null; }
if (!datos) datos = { nombre: "", telefono: "", oficio: "Trabajador de oficio", tarifas: [], gratisUsadas: 0, recargas: 0, contador: 0, proformas: [] };
function guardar() { try { localStorage.setItem(KEY, JSON.stringify(datos)); } catch {} }
function saldo() { const g = Math.max(0, GRATIS - datos.gratisUsadas); return { gratis: g, recargas: datos.recargas, total: g + datos.recargas }; }

let tarifasEdit = [], borrador = null, ultimoPDF = null, ultimoNumero = "";
function ver(id) { document.querySelectorAll(".vista").forEach((v) => v.classList.remove("on")); $("#v-" + id).classList.add("on"); window.scrollTo(0, 0); }
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add("hidden"), 3500); }
function cargando(on, txt) { $("#cargando").classList.toggle("hidden", !on); if (txt) $("#cargandoTxt").textContent = txt; }
function pintarSaldo() { const s = saldo(); $("#btnSaldo").textContent = `${s.gratis} gratis · ${s.recargas} recarga`; }

// ---------- Números en palabras (lo que dice la voz) ----------
const NUM = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, mil: 1000 };
const STOP = new Set(["para", "por", "con", "del", "los", "las", "una", "unos", "unas", "que", "senora", "senor", "don", "dona", "cliente", "bolivianos", "cobro", "cuesta", "precio", "cada", "hacer", "favor", "quiero", "necesito", "tambien", "ademas", "trabajo", "servicio"]);
const raiz = (w) => norm(w).replace(/[^a-z0-9]/g, "").slice(0, 4);
const palabrasClave = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w) && !NUM[w]).map(raiz);
const titulo = (s) => s.trim().replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase());

// ---------- "IA" local: entender tarifas ----------
function extraerTarifas(texto) {
  const t = " " + texto.replace(/(\d)\s*[.,]\s*(\d{3})\b/g, "$1$2") + " ";
  const re = /([a-záéíóúñü][a-záéíóúñü\s]*?)\s*(?:a|en|por|cuesta|cobro|=|:|-)?\s*(?:bs\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:bs|bolivianos)?/gi;
  const out = []; let m;
  while ((m = re.exec(t))) {
    let serv = m[1].replace(/(?:^|\s)(y|e|el|la|los|las|un|una|mis|tarifas|son|es|de)\s*$/i, "").replace(/^\s*(y|e|el|la|los|las|mis tarifas son|tarifas|son)\b\s*/i, "").trim();
    let unidad = "unidad";
    const u = serv.match(/\s+(?:el|por)\s+(metro cuadrado|metro|m2|punto|servicio|hora|dia|día)$/i);
    if (u) { unidad = norm(u[1]).replace("metro cuadrado", "m2").replace("dia", "día"); serv = serv.slice(0, u.index).trim(); }
    if (serv.length < 3) continue;
    out.push({ servicio: titulo(serv), unidad, precio: Number(m[2].replace(",", ".")) });
  }
  return out;
}

// ---------- "IA" local: entender el trabajo ----------
function cantidadDe(seg) {
  const d = seg.match(/\b(\d+(?:[.,]\d+)?)\b(?!\s*(?:bs|bolivianos|%|dias|días))/i);
  if (d) return Number(d[1].replace(",", "."));
  for (const w of norm(seg).split(/[^a-z]+/)) if (NUM[w] && NUM[w] <= 100) return NUM[w];
  return 1;
}
function extraerCotizacion(texto, tarifas) {
  const res = { transcripcion: texto, cliente: "", items: [], faltantes: [], plazo: "", anticipo: "", garantia: "" };
  const cli = texto.match(/(?:[Pp]ara|[Cc]liente:?)\s+(?:([Ee]l [Ss]eñor|[Ll]a [Ss]eñora|[Ss]eñor|[Ss]eñora|[Dd]on|[Dd]oña|[Ss]ra?\.?)\s+)?([A-ZÁÉÍÓÚÑa-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/);
  if (cli && !NUM[norm(cli[2])]) {
    const trat = cli[1] ? norm(cli[1]) : "";
    const pre = /senora|dona|sra/.test(trat) ? "Sra. " : /senor|don|sr/.test(trat) ? "Sr. " : "";
    res.cliente = pre + cli[2].split(" ").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  }
  const pl = texto.match(/(?:en|plazo de)\s+(\d+|[a-z]+)\s+(d[ií]as|semanas?)/i); if (pl) res.plazo = `${NUM[norm(pl[1])] || pl[1]} ${pl[2]}`;
  const an = texto.match(/(\d+)\s*%\s*(?:de\s+)?anticipo/i); if (an) res.anticipo = `${an[1]}% de anticipo y el resto al terminar`;
  const ga = texto.match(/garant[ií]a\s+de\s+(\d+|[a-z]+)\s+(d[ií]as|mes(?:es)?|años?)/i); if (ga) res.garantia = `${NUM[norm(ga[1])] || ga[1]} ${ga[2]}`;
  const cuerpo = texto.replace(/^.*?:/, (x) => (/(para|cliente)/i.test(x) ? "" : x));
  const segs = cuerpo.split(/,|;|\.\s|\s+y\s+(?=\D)|\s+e\s+|\s+tambi[eé]n\s+|\s+adem[aá]s\s+|\n/i).map((s) => s.trim()).filter(Boolean);
  const claves = tarifas.map((t) => ({ t, k: palabrasClave(t.servicio) }));
  for (const seg of segs) {
    const ks = new Set(palabrasClave(seg));
    if (!ks.size) continue;
    let mejor = null, punt = 0;
    for (const c of claves) { const p = c.k.filter((k) => ks.has(k)).length; if (p > punt) { punt = p; mejor = c.t; } }
    const precioDicho = seg.match(/(?:por|a|cobro)\s+(\d+(?:[.,]\d+)?)\s*(?:bs|bolivianos)/i);
    if (mejor) {
      const ya = res.items.find((i) => i.t === mejor);
      const cant = cantidadDe(seg.replace(precioDicho ? precioDicho[0] : "", ""));
      if (ya) ya.cantidad += cant; else res.items.push({ t: mejor, cantidad: cant, precio: precioDicho ? Number(precioDicho[1].replace(",", ".")) : 0 });
    } else if (precioDicho) {
      res.items.push({ t: { servicio: titulo(seg.replace(precioDicho[0], "").replace(/^\s*(\d+|un|una|uno|dos|tres)\s+/i, "")), unidad: "servicio", precio: 0 }, cantidad: cantidadDe(seg.replace(precioDicho[0], "")), precio: Number(precioDicho[1].replace(",", ".")) });
    } else if (/(cambi|instal|destap|arregl|repar|pint|coloc|revis|limpi|conect|sold|mont|pon)/.test(norm(seg)) && !/^(para|cliente)/i.test(seg)) {
      res.faltantes.push(titulo(seg));
    }
  }
  return res;
}
function armarBorrador(c) {
  const lineas = c.items.map((i) => {
    const precio = i.precio > 0 ? i.precio : Number(i.t.precio);
    return { servicio: i.t.servicio, unidad: i.t.unidad || "unidad", cantidad: i.cantidad, precio, subtotal: +(i.cantidad * precio).toFixed(2) };
  });
  return { cliente: c.cliente, plazo: c.plazo, anticipo: c.anticipo, garantia: c.garantia, transcripcion: c.transcripcion, lineas, total: +lineas.reduce((s, l) => s + l.subtotal, 0).toFixed(2), faltantes: c.faltantes };
}

// ---------- Monto en letras ----------
const U = ["", "UNO", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE", "DIEZ", "ONCE", "DOCE", "TRECE", "CATORCE", "QUINCE", "DIECISÉIS", "DIECISIETE", "DIECIOCHO", "DIECINUEVE", "VEINTE", "VEINTIUNO", "VEINTIDÓS", "VEINTITRÉS", "VEINTICUATRO", "VEINTICINCO", "VEINTISÉIS", "VEINTISIETE", "VEINTIOCHO", "VEINTINUEVE"];
const DD = ["", "", "", "TREINTA", "CUARENTA", "CINCUENTA", "SESENTA", "SETENTA", "OCHENTA", "NOVENTA"];
const CC = ["", "CIENTO", "DOSCIENTOS", "TRESCIENTOS", "CUATROCIENTOS", "QUINIENTOS", "SEISCIENTOS", "SETECIENTOS", "OCHOCIENTOS", "NOVECIENTOS"];
function menorMil(n) { if (!n) return ""; if (n === 100) return "CIEN"; const c = Math.floor(n / 100), r = n % 100; const t = r < 30 ? U[r] : DD[Math.floor(r / 10)] + (r % 10 ? " Y " + U[r % 10] : ""); return [CC[c], t].filter(Boolean).join(" "); }
function enteroALetras(n) { if (!n) return "CERO"; const mi = Math.floor(n / 1e6), ml = Math.floor((n % 1e6) / 1000), r = n % 1000; const p = []; if (mi) p.push(mi === 1 ? "UN MILLÓN" : enteroALetras(mi) + " MILLONES"); if (ml) p.push(ml === 1 ? "MIL" : menorMil(ml).replace(/UNO$/, "UN") + " MIL"); if (r) p.push(menorMil(r)); return p.join(" "); }
const montoEnLetras = (m) => { const e = Math.floor(m), c = Math.round((m - e) * 100); return `${enteroALetras(e)} ${String(c).padStart(2, "0")}/100 BOLIVIANOS`; };

// ---------- PDF ----------
function generarPDF(b, numero, marca) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth() - 80, H = doc.internal.pageSize.getHeight();
  const fecha = new Date().toLocaleDateString("es-BO", { day: "2-digit", month: "2-digit", year: "numeric" });
  doc.setProperties({ title: `Proforma ${numero}`, author: "LoCotizo" });
  doc.setFillColor(20, 20, 20); doc.rect(40, 40, W, 70, "F");
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.text("PROFORMA", 56, 70);
  doc.setTextColor(242, 140, 40); doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.text(`N.º ${numero}  ·  Fecha: ${fecha}  ·  Válida por 7 días`, 56, 94);
  doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text(datos.nombre || "Trabajador independiente", 40 + W - 16, 66, { align: "right" });
  doc.setTextColor(221); doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.text(datos.oficio, 40 + W - 16, 82, { align: "right" });
  if (datos.telefono) doc.text(`Cel.: ${datos.telefono}`, 40 + W - 16, 96, { align: "right" });
  let y = 140; doc.setTextColor(20); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("Cliente:", 40, y);
  doc.setFont("helvetica", "normal"); doc.text(b.cliente || "______________________", 92, y);
  y += 20; const c = [46, 86, 410, 40 + W - 8];
  doc.setFillColor(242, 140, 40); doc.rect(40, y, W, 22, "F"); doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(20);
  doc.text("CANT.", c[0], y + 15); doc.text("SERVICIO (MANO DE OBRA)", c[1], y + 15); doc.text("P. UNIT.", c[2], y + 15, { align: "right" }); doc.text("SUBTOTAL", c[3], y + 15, { align: "right" });
  y += 22; doc.setFont("helvetica", "normal");
  b.lineas.forEach((l, i) => {
    const serv = doc.splitTextToSize(`${l.servicio}${l.unidad && !/^(servicio|unidad)$/.test(l.unidad) ? ` (${l.unidad})` : ""}`, 250);
    const h = Math.max(22, serv.length * 12 + 10);
    if (i % 2 === 0) { doc.setFillColor(245, 245, 245); doc.rect(40, y, W, h, "F"); }
    doc.setTextColor(20); doc.text(String(l.cantidad), c[0], y + 15); doc.text(serv, c[1], y + 15); doc.text(bs(l.precio), c[2], y + 15, { align: "right" }); doc.text(bs(l.subtotal), c[3], y + 15, { align: "right" });
    y += h;
  });
  doc.setFillColor(255, 241, 226); doc.rect(40, y + 6, W, 28, "F"); doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(20); doc.text("TOTAL", 52, y + 25);
  doc.setTextColor(168, 82, 11); doc.text(bs(b.total), c[3], y + 25, { align: "right" });
  y += 52; doc.setTextColor(102); doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(`SON: ${montoEnLetras(b.total)}`, 40, y);
  y += 28; doc.setTextColor(20); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("Condiciones", 40, y);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  [`Plazo de ejecución: ${b.plazo || "a coordinar con el cliente"}`, `Forma de pago: ${b.anticipo || "50% de anticipo y 50% al terminar"}`, `Garantía: ${b.garantia || "según el trabajo realizado"}`, "Incluye: mano de obra y herramientas.", "NO incluye materiales: los adquiere el cliente por su cuenta."]
    .forEach((t) => { y += 16; doc.text("•  " + t, 48, y); });
  y += 70; doc.setDrawColor(153); doc.line(70, y, 230, y); doc.line(330, y, 490, y);
  doc.setTextColor(102); doc.setFontSize(9); doc.text("Firma del trabajador", 150, y + 14, { align: "center" }); doc.text("Firma del cliente", 410, y + 14, { align: "center" });
  if (marca) { doc.setTextColor(242, 140, 40); doc.setFont("helvetica", "bold"); doc.text("Hecha con LoCotizo · Tu voz arma tu proforma", 40 + W / 2, H - 50, { align: "center" }); }
  return doc.output("blob");
}

// ---------- Inicio ----------
function iniciar() {
  pintarSaldo();
  if (!datos.nombre) return ver("registro");
  if (!datos.tarifas.length) { tarifasEdit = []; pintarTarifas(); return ver("tarifas"); }
  $("#saludo").textContent = `Hola, ${datos.nombre.split(" ")[0]} 👋`;
  ver("inicio");
}
$("#inTel").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 8); });
$("#btnRegistro").onclick = () => {
  const nombre = $("#inNombre").value.trim();
  const tel = $("#inTel").value.replace(/\D/g, "");
  if (!nombre) return toast("Escribí tu nombre");
  if (tel && !/^[67]\d{7}$/.test(tel)) return toast("El celular debe tener 8 números y empezar con 6 o 7");
  datos.nombre = nombre; datos.telefono = tel; guardar(); iniciar();
};

// ---------- Voz (reconocimiento del navegador) ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, texto = "";
function alternarVoz(boton, estado, alTerminar) {
  if (!SR) { toast("Este navegador no reconoce voz. Usá Chrome o escribí el texto."); return; }
  if (rec) { rec.stop(); return; }
  rec = new SR(); rec.lang = "es-BO"; rec.interimResults = true; rec.continuous = true; texto = "";
  let final = "";
  rec.onresult = (e) => {
    let parcial = "";
    for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) final += e.results[i][0].transcript + " "; else parcial += e.results[i][0].transcript; }
    texto = (final + parcial).trim(); if (estado) estado.textContent = "🎙️ " + texto;
  };
  rec.onerror = (e) => { if (e.error === "not-allowed") toast("Permití el micrófono en el navegador."); else if (e.error !== "aborted" && e.error !== "no-speech") toast("Error de voz: " + e.error); };
  rec.onend = () => { boton.classList.remove("grabando"); rec = null; const t = (final || texto).trim(); if (t) alTerminar(t); else if (estado) estado.textContent = "No te escuché. Tocá y hablá de nuevo."; };
  rec.start(); boton.classList.add("grabando");
  if (estado) estado.textContent = "Grabando… hablá y tocá de nuevo para terminar";
}

// ---------- Tarifas ----------
function pintarTarifas() {
  $("#listaTarifas").innerHTML = tarifasEdit.map((t, i) => `
    <div class="fila">
      <input value="${esc(t.servicio)}" data-i="${i}" data-k="servicio" placeholder="Servicio">
      <input value="${esc(t.unidad)}" data-i="${i}" data-k="unidad" placeholder="Unidad">
      <input value="${esc(t.precio)}" data-i="${i}" data-k="precio" placeholder="Bs" inputmode="decimal">
      <button class="x" data-del="${i}">✕</button>
    </div>`).join("");
  $("#listaTarifas").querySelectorAll("input").forEach((inp) => (inp.oninput = () => { tarifasEdit[inp.dataset.i][inp.dataset.k] = inp.value; }));
  $("#listaTarifas").querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { tarifasEdit.splice(b.dataset.del, 1); pintarTarifas(); }));
}
$("#btnMicTarifas").onclick = () => alternarVoz($("#btnMicTarifas"), $("#hintTarifas"), (t) => {
  const nuevas = extraerTarifas(t);
  if (!nuevas.length) return toast("No entendí precios. Decí, por ejemplo: cambio de grifo 80");
  tarifasEdit = [...tarifasEdit, ...nuevas]; pintarTarifas(); toast(`✅ ${nuevas.length} tarifa(s) anotadas`);
});
$("#btnAgregarTarifa").onclick = () => { tarifasEdit.push({ servicio: "", unidad: "unidad", precio: "" }); pintarTarifas(); };
$("#btnGuardarTarifas").onclick = () => {
  const tarifas = tarifasEdit.map((t) => ({ ...t, precio: Number(String(t.precio).replace(",", ".")) })).filter((t) => t.servicio && t.precio > 0);
  if (!tarifas.length) return toast("Agregá al menos una tarifa");
  datos.tarifas = tarifas; guardar(); toast("✅ Tarifas guardadas"); iniciar();
};
$("#navTarifas").onclick = () => { tarifasEdit = datos.tarifas.map((t) => ({ ...t })); pintarTarifas(); ver("tarifas"); };

// ---------- Cotizar ----------
function cotizar(t) {
  const c = extraerCotizacion(t, datos.tarifas);
  $("#estadoGrab").textContent = "Tocá para grabar el trabajo";
  if (!c.items.length) { toast(c.faltantes.length ? `Sin tarifa para: ${c.faltantes.join(", ")}. Agregala en "Mis tarifas".` : "No entendí el trabajo. Probá de nuevo."); return; }
  borrador = armarBorrador(c); pintarRevision(); ver("revision");
}
$("#btnMic").onclick = () => alternarVoz($("#btnMic"), $("#estadoGrab"), cotizar);
$("#btnTexto").onclick = () => { const t = $("#inTexto").value.trim(); if (t) cotizar(t); };

function pintarRevision() {
  $("#transcripcion").textContent = borrador.transcripcion ? `“${borrador.transcripcion}”` : "";
  $("#inCliente").value = borrador.cliente || "";
  $("#lineas").innerHTML = borrador.lineas.map((l, i) => `<div class="linea"><span><input class="cant" data-i="${i}" value="${l.cantidad}" inputmode="decimal" style="width:3em"> × ${esc(l.servicio)}</span><b id="st${i}">${bs(l.subtotal)}</b></div>`).join("");
  $("#lineas").querySelectorAll(".cant").forEach((inp) => (inp.oninput = () => {
    const l = borrador.lineas[inp.dataset.i]; l.cantidad = Number(inp.value.replace(",", ".")) || 0; l.subtotal = +(l.cantidad * l.precio).toFixed(2);
    $("#st" + inp.dataset.i).textContent = bs(l.subtotal); borrador.total = +borrador.lineas.reduce((s, x) => s + x.subtotal, 0).toFixed(2); $("#total").textContent = bs(borrador.total);
  }));
  $("#total").textContent = bs(borrador.total);
  $("#faltantes").textContent = borrador.faltantes.length ? `⚠️ Sin tarifa para: ${borrador.faltantes.join(", ")}. Agregala en "Mis tarifas".` : "";
}
$("#btnCorregir").onclick = () => ver("inicio");

// ---------- Generar ----------
function verAnuncio() {
  return new Promise((ok) => {
    let s = 5; $("#adSeg").textContent = s; $("#anuncio").classList.remove("hidden");
    const t = setInterval(() => { s--; $("#adSeg").textContent = s; if (s <= 0) { clearInterval(t); $("#anuncio").classList.add("hidden"); ok(); } }, 1000);
  });
}
$("#btnGenerar").onclick = async () => {
  borrador.cliente = $("#inCliente").value.trim();
  borrador.lineas = borrador.lineas.filter((l) => l.cantidad > 0);
  if (!borrador.lineas.length) return toast("La proforma no tiene servicios");
  const s = saldo();
  if (s.total <= 0) { toast("Ya usaste tus proformas. Recargá desde Bs 25."); return ver("recargas"); }
  const gratis = s.gratis > 0;
  if (gratis) await verAnuncio();
  cargando(true, "Generando PDF…");
  try {
    if (gratis) datos.gratisUsadas++; else datos.recargas--;
    datos.contador++; ultimoNumero = String(datos.contador).padStart(4, "0");
    ultimoPDF = generarPDF(borrador, ultimoNumero, gratis);
    datos.proformas.push({ numero: ultimoNumero, cliente: borrador.cliente, total: borrador.total, fecha: new Date().toISOString() });
    guardar(); pintarSaldo();
    $("#resNumero").textContent = `Proforma N.º ${ultimoNumero} · ${bs(borrador.total)}`;
    ver("resultado");
  } catch (e) { toast("No se pudo generar el PDF: " + e.message); } finally { cargando(false); }
};

// ---------- Compartir / descargar ----------
function descargar() { const a = document.createElement("a"); a.href = URL.createObjectURL(ultimoPDF); a.download = `Proforma_${ultimoNumero}.pdf`; document.body.appendChild(a); a.click(); a.remove(); }
$("#btnDescargar").onclick = descargar;
$("#btnCompartir").onclick = async () => {
  const archivo = new File([ultimoPDF], `Proforma_${ultimoNumero}.pdf`, { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: "Proforma", text: "Le envío la proforma del trabajo." }); } catch {}
    return;
  }
  descargar();
  window.open("https://wa.me/?text=" + encodeURIComponent(`Le envío la proforma N.º ${ultimoNumero} por ${bs(borrador.total)}.`), "_blank");
};
$("#btnNueva").onclick = () => { $("#inTexto").value = ""; ver("inicio"); };

// ---------- Recargas (demo) ----------
$("#navRecargas").onclick = () => abrirRecargas();
function abrirRecargas() { $("#pago").classList.add("hidden"); document.querySelectorAll(".pack").forEach((x) => x.classList.remove("sel")); ver("recargas"); }
$("#btnSaldo").onclick = () => datos.nombre && abrirRecargas();
$("#btnVolver").onclick = () => iniciar();
$("#btnRecargar").onclick = () => { datos.recargas += POR_RECARGA; guardar(); pintarSaldo(); toast(`✅ +${POR_RECARGA} proformas (demo)`); iniciar(); };

// Pago real por QR + comprobante por WhatsApp + código de activación
const WHATSAPP = "15556477390"; // número del bot de LoCotizo
const PAQUETES = { basico: { nombre: "Básico", precio: 25, cant: 10 }, emprendedor: { nombre: "Emprendedor", precio: 60, cant: 30 }, profesional: { nombre: "Profesional", precio: 100, cant: 60 } };
const SAL = "locotizo-2026";
function hash(str) { let h1 = 0xdeadbeef, h2 = 0x41c6ce57; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (4294967296 * (2097151 & h2) + (h1 >>> 0)); }
const codigoActivacion = (ref, p) => hash(`${ref}|${p}|${SAL}`).toString(36).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(-6).padStart(6, "X");
let paqueteSel = null;
function nuevaReferencia() { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let r = "LC-"; for (let i = 0; i < 5; i++) r += a[Math.floor(Math.random() * a.length)]; return r; }
document.querySelectorAll(".pack").forEach((b) => (b.onclick = () => {
  document.querySelectorAll(".pack").forEach((x) => x.classList.remove("sel")); b.classList.add("sel");
  paqueteSel = b.dataset.p; const p = PAQUETES[paqueteSel];
  datos.pedido = { ref: datos.pedido?.ref && !datos.pedido.usado ? datos.pedido.ref : nuevaReferencia(), paquete: paqueteSel, usado: false }; guardar();
  $("#pagoTit").textContent = `Paquete ${p.nombre}: ${p.cant} proformas`; $("#pagoMonto").textContent = `Bs ${p.precio}`; $("#pagoRef").textContent = datos.pedido.ref;
  $("#pago").classList.remove("hidden"); $("#pago").scrollIntoView({ behavior: "smooth" });
}));
$("#btnComprobante").onclick = () => {
  if (!datos.pedido) return toast("Elegí un paquete");
  const p = PAQUETES[datos.pedido.paquete];
  const msg = `Hola LoCotizo 👋 Pagué el paquete ${p.nombre} (Bs ${p.precio}, ${p.cant} proformas).\nCódigo de pedido: ${datos.pedido.ref}\nNombre: ${datos.nombre}${datos.telefono ? `\nCelular: ${datos.telefono}` : ""}\nAdjunto la captura del comprobante.`;
  window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(msg)}`, "_blank");
};
$("#btnActivar").onclick = () => {
  const cod = $("#inCodigo").value.trim().toUpperCase();
  if (!datos.pedido || datos.pedido.usado) return toast("Elegí un paquete primero");
  if (cod !== codigoActivacion(datos.pedido.ref, datos.pedido.paquete)) return toast("Código incorrecto. Revisalo o escribinos por WhatsApp.");
  const p = PAQUETES[datos.pedido.paquete];
  datos.recargas += p.cant; datos.pedido.usado = true; guardar(); pintarSaldo();
  $("#inCodigo").value = ""; $("#pago").classList.add("hidden");
  toast(`✅ Recarga activada: +${p.cant} proformas`); iniciar();
};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
iniciar();
