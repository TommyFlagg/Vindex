// ============================================================================
// VINDEX SALGSVERKTØY — SELJARENS DASHBORD
// ----------------------------------------------------------------------------
// Éin skjerm, ikkje faner. Jobben er å følgje opp kundar, så arbeidslista har
// hovudplassen og alt anna ligg synleg rundt: kart, nøkkeltal, påminningar,
// toppliste og dagens tips. Under dashbordet ligg kalender, ordre, plukkliste
// og arkiv — snarvegane i verktøylinja rullar dit, dei gøymer ingenting.
//
// Kvar kunde har ein temperatur som fortel kor lenge han har venta. Reglane
// for den ligg i js/oppfolging.js; innlogging, demodata og lagring ligg i
// js/verktoy-felles.js, som administratorsida deler med denne.
//
// Prisar finst berre her, aldri på nettsida.
// ============================================================================

import {
  fb, $, $$, app, erAdmin, erLager,
  settTeiknar, settOppstart, teikn, visDemohint,
  lastData, startDemo, tid, datoTekst, nesteAvtale,
  lagreLead, melding, opneModal, lukkModal, skrivUtDialog, demoLagreOrdre, demoNullstill,
  lagreKladd, hentKladd, slettKladd, kladdlagrar, sidanTekst,
} from "./verktoy-felles.js?v=412bbd48";
import { lastVarsel, teiknVarselboks } from "./varselboks.js?v=8a203db4";

settTeiknar(() => teiknAlt());
settOppstart(() => visVerktoy());
visDemohint(
  "<strong>Demomodus.</strong> Firebase er ikke satt opp ennå, så verktøyet kjører med " +
  "eksempeldata. Logg inn med hvilken som helst e-postadresse og passord — bruk " +
  "<code>admin@vindex.no</code> for administratorvisningen, eller " +
  "<code>lager@vindex.no</code> for lagervisningen.<br>" +
  "Endringene dine huskes i denne nettleseren, så du kan følge en sak fra selger til " +
  "hovedkontor. <button class=\"btn btn-ghost btn-sm mt-1\" id=\"demoNullstill\">Nullstill eksempeldataene</button>"
);
const nullstillKnapp = $("#demoNullstill");
if (nullstillKnapp)
  nullstillKnapp.addEventListener("click", () => {
    demoNullstill();
    location.reload();
  });
// ---------------------------------------------------------------------------
// Dashbordet
// ---------------------------------------------------------------------------
// Verktøyet er éin skjerm, ikkje ei samling faner. Jobben er å følgje opp
// kundar, så arbeidslista har hovudplassen og alt anna ligg synleg rundt.
// Snarvegane rullar til seksjonane under — dei gøymer ingenting.
const SNARVEGAR = [
  { id: "seksjonLeads", navn: "Kunder", roller: ["selger", "admin"] },
  { id: "seksjonKalender", navn: "Kalender", roller: ["selger", "admin"] },
  { id: "seksjonOrdre", navn: "Ordre", roller: ["selger", "admin", "lager"] },
  { id: "seksjonPlukk", navn: "Plukk", roller: ["selger", "admin", "lager"] },
  { id: "seksjonArkiv", navn: "Arkiv", roller: ["selger", "admin"] },
];

/** Alt panela treng, samla på éin stad. */
function panelKontekst() {
  return {
    brukar: app.brukar,
    seljarar: app.seljarar,
    leads: app.leads,
    // Kartet i sidekolonna skal vise nøyaktig det lista ville vist. Talde det
    // noko anna, kunne du klikke eit fylke som sa «3 kunder» og få tom liste.
    kartleads: synlegeLeads({ utanFylke: true }),
    ordrar: app.ordrar,
    erAdmin: erAdmin(),
    opneLead: (id) => opneLead(id),
    filtrerFylke: (fylkeId) => {
      app.fylkefilter = app.fylkefilter === fylkeId ? null : fylkeId;
      teikn();
    },
    valtFylke: app.fylkefilter,
  };
}

async function visVerktoy() {
  await lastVarsel();
  // Svardialogen og ein ny beskjed må kunne teikne boksen på nytt utan å
  // kjenne sida dei står på.
  window.__teiknVarsel = () => teiknVarselboks("varselboks");
  $("#login").classList.add("hidden");
  $("#verktoy").classList.remove("hidden");
  // Verktøyet opnar alltid øvst. Det er ei ny side for brukaren, same kvar han
  // sto sist.
  window.scrollTo(0, 0);
  $("#brukarMerke").textContent =
    app.brukar.navn + " · " + (app.brukar.rolle === "admin" ? "administrator" : app.brukar.rolle);

  // Lageret registrerer ikkje leads og har ikkje ei kundeliste å følgje opp.
  $("#nyttLead").classList.toggle("hidden", erLager());
  $("#tilAdmin").classList.toggle("hidden", !erAdmin());
  $("#dashbord").classList.toggle("hidden", erLager());
  $("#seksjonKalender").classList.toggle("hidden", erLager());
  $("#seksjonArkiv").classList.toggle("hidden", erLager());

  // Admin følgjer opp sine eigne kundar her som alle andre, men treng å kunne
  // sjå kva dei andre held på med — difor eit seljarfilter berre for han.
  const eigarVal = $("#filterEigar");
  eigarVal.classList.toggle("hidden", !erAdmin());
  if (erAdmin()) {
    eigarVal.innerHTML =
      '<option value="">Alle selgere</option>' +
      `<option value="${app.brukar.uid}">Bare mine</option>` +
      app.seljarar
        .filter((s) => s.rolle !== "lager" && s.id !== app.brukar.uid)
        .map((s) => `<option value="${s.id}">${vindexT(s.navn)}</option>`)
        .join("");
  }

  $("#filterStatus").innerHTML =
    '<option value="">Alle statuser</option>' +
    VINDEX_STATUSAR.map((s) => `<option value="${s.id}">${vindexT(s.navn)}</option>`).join("");
  $("#filterProdukt").innerHTML =
    '<option value="">Alle produkter</option>' +
    VINDEX_PRODUKT.map((p) => `<option value="${p.id}">${vindexT(p.navn)}</option>`).join("");
  $("#filterOrdrestatus").innerHTML =
    '<option value="">Alle ordrestatuser</option>' +
    VINDEX_ORDRESTATUSAR.map((s) => `<option value="${s.id}">${vindexT(s.navn)}</option>`).join("");

  teiknSnarvegar();
  merkBrotneFristar();
  teikn();
}

function teiknSnarvegar() {
  $("#snarvegar").innerHTML = SNARVEGAR.filter((s) => s.roller.includes(app.brukar.rolle))
    .map((s) => `<button class="fane" data-hopp="${s.id}">${vindexT(s.navn)}</button>`)
    .join("");
  $$("#snarvegar .fane").forEach((k) =>
    k.addEventListener("click", () => {
      const mal = document.getElementById(k.dataset.hopp);
      if (mal) mal.scrollIntoView({ behavior: "smooth", block: "start" });
    })
  );
}

/**
 * Set det permanente merket på leads som har passert 72 timar.
 *
 * Merket må lagrast, ikkje reknast ut på nytt kvar gong: poenget er at det
 * skal stå igjen etter at seljaren tek kontakt. Utrekninga åleine ville blitt
 * grøn i det same sekundet han ringte.
 */
async function merkBrotneFristar() {
  const naa = Date.now();
  const nye = app.leads.filter((l) => {
    if (l.fristBrote || !vindexStatusOpen(l.status) || l.arkivert) return false;
    return vindexTemperatur(l, naa).timar > VINDEX_TIMAR_ORANSJE;
  });
  for (const lead of nye) {
    await lagreLead(lead, { fristBrote: true }, [
      "Passerte 72 timer uten kontakt. Saken står som gjenoppretting til den er avgjort.",
    ]);
  }
}

function teiknAlt() {
  const dash = !erLager();
  // Seljaren les og svarar, men kringkastar ikkje. Ein beskjed til heile
  // selskapet er hovudkontoret og ordrekontoret sitt.
  teiknVarselboks("varselboks");
  if (dash) {
    const liste = synlegeLeads();
    teiknTempFilter();
    teiknArbeidsliste(liste);
    teiknMinetal();
    teiknOrdreinngangSeljar();
    teiknKampanjepanel();
    teiknAnmeldingar();
    teiknPaaminningar();
    vindexTeiknDashKart($("#dashKart"), panelKontekst());
    teiknPall();
    teiknTips();
    teiknAgenda();
    teiknArkiv();
  }
  teiknOrdrar();
  teiknPlukk();
}

["#filterStatus", "#filterProdukt", "#filterSok", "#filterEigar"].forEach((s) =>
  $(s).addEventListener("input", teikn)
);
$("#arkivSok").addEventListener("input", teiknArkiv);
$("#filterOrdrestatus").addEventListener("change", teiknOrdrar);
$("#skrivUt").addEventListener("click", () => window.print());
$("#skrivUtOrdre").addEventListener("click", () => window.print());

/** Leads som skal stå i arbeidslista — arkivet er ikkje med. */
function mineLeads() {
  const eigar = $("#filterEigar") && !$("#filterEigar").classList.contains("hidden")
    ? $("#filterEigar").value
    : app.brukar.uid;
  return app.leads.filter((l) => {
    if (l.arkivert) return false;
    if (eigar && l.seljarId !== eigar) return false;
    return true;
  });
}

function synlegeLeads({ utanFylke = false } = {}) {
  const sok = $("#filterSok").value.trim().toLowerCase();
  const status = $("#filterStatus").value;
  const produkt = $("#filterProdukt").value;
  const naa = Date.now();

  return mineLeads()
    .filter((l) => {
      if (app.tempfilter === "opne") {
        if (!vindexStatusOpen(l.status)) return false;
      } else if (app.tempfilter && vindexTemperatur(l, naa).id !== app.tempfilter) return false;
      if (!utanFylke && app.fylkefilter && ((vindexFinnFylke((l.kunde || {}).postnr) || {}).id) !== app.fylkefilter) return false;
      if (status && l.status !== status) return false;
      if (produkt && (l.produkt || {}).id !== produkt) return false;
      if (sok) {
        const heystakk = [
          (l.kunde || {}).navn, (l.kunde || {}).poststed, (l.kunde || {}).telefon,
          (l.kunde || {}).postnr, (l.produkt || {}).navn, l.distriktNavn,
        ].join(" ").toLowerCase();
        if (!heystakk.includes(sok)) return false;
      }
      return true;
    })
    // Det som har ventet lengst og er varmast, øvst. Det er heile poenget med
    // lista: du skal ikkje måtte leite etter kven du bør ringe.
    .sort((a, b) => vindexHastegrad(b, naa) - vindexHastegrad(a, naa));
}


// ---------------------------------------------------------------------------
// Arbeidslista
// ---------------------------------------------------------------------------
/** Merkelappen som viser kor lenge kunden har venta. Alltid med tekst. */
function tempMerke(lead, naa = Date.now()) {
  const t = vindexTemperatur(lead, naa);
  const def = vindexTemperaturDef(t.id);
  const tittel = t.id === "avslutta"
    ? def.forklaring
    : `${def.forklaring} Sist kontakt: ${t.sisteKontakt ? "for " + vindexTemperaturTekst(t.timar) + " siden" : "aldri — mottatt for " + vindexTemperaturTekst(t.timar) + " siden"}.`;
  return `<span class="temp temp-${t.id}" title="${tittel}">${def.kort}</span>`;
}

/**
 * Tellarane over lista.
 *
 * Dei er filter, ikkje pynt: talet du ser er knappen du trykker på. Det er
 * den kortaste vegen frå «fem har ventet for lenge» til å faktisk ta dei.
 */
function teiknTempFilter() {
  const naa = Date.now();
  const grunnlag = mineLeads();
  const tal = vindexTemperaturfordeling(grunnlag, naa);
  const rekkefolge = ["raud", "oransje", "gjenoppretting", "gron"];
  const farge = {
    raud: "var(--temp-raud)", oransje: "var(--temp-oransje)",
    gjenoppretting: "var(--temp-gron)", gron: "var(--temp-gron)",
  };

  $("#tempFilter").innerHTML =
    `<button data-temp="opne" class="${app.tempfilter === "opne" ? "aktiv" : ""}">
       <b>${grunnlag.filter((l) => vindexStatusOpen(l.status)).length}</b> åpne saker
     </button>
     <button data-temp="" class="${app.tempfilter ? "" : "aktiv"}">
       <b>${grunnlag.length}</b> alle
     </button>` +
    rekkefolge
      .filter((id) => tal[id] > 0)
      .map((id) => {
        const def = vindexTemperaturDef(id);
        return `<button data-temp="${id}" class="${app.tempfilter === id ? "aktiv" : ""}"
          title="${def.forklaring}">
          <span class="prikk" style="background:${farge[id]}"></span>
          <b>${tal[id]}</b> ${def.kort.toLowerCase()}
        </button>`;
      })
      .join("");

  $$("#tempFilter button").forEach((b) =>
    b.addEventListener("click", () => {
      app.tempfilter = b.dataset.temp || null;
      teikn();
    })
  );
}

function teiknArbeidsliste(liste) {
  const naa = Date.now();
  const totalt = mineLeads().length;
  $("#listeSamandrag").textContent =
    liste.length === totalt
      ? `${totalt} saker`
      : `${liste.length} av ${totalt} saker`;

  if (!liste.length) {
    $("#arbeidsliste").innerHTML = app.tempfilter || app.fylkefilter || $("#filterSok").value
      ? '<p class="hint">Ingen saker passer på filteret. <button class="btn btn-ghost btn-sm" id="nullstillFilter">Nullstill</button></p>'
      : '<p class="hint">Ingen forespørsler her ennå. Nye leads fra nettsiden dukker opp automatisk.</p>';
    const nullstill = $("#nullstillFilter");
    if (nullstill)
      nullstill.addEventListener("click", () => {
        app.tempfilter = null;
        app.fylkefilter = null;
        $("#filterSok").value = "";
        $("#filterStatus").value = "";
        $("#filterProdukt").value = "";
        teikn();
      });
    if (app.valtLead) visDetalj(app.valtLead);
    else $("#leadDetalj").innerHTML = "";
    return;
  }

  $("#arbeidsliste").innerHTML = liste
    .map((l) => {
      const t = vindexTemperatur(l, naa);
      const k = l.kunde || {};
      const p = l.produkt || {};
      const avtale = nesteAvtale(l);
      const bistand = l.bistand && l.bistand.status === "bedt"
        ? '<span class="bistandsmerke" title="Bistand fra daglig leder er etterspurt">Bistand bedt</span>'
        : "";
      return `<button type="button" class="leadrad leadrad-${t.id} ${l.id === app.valtLead ? "valt" : ""}" data-id="${l.id}">
        <span class="leadrad-namn">${vindexT(k.navn)}
          <span class="leadrad-merke">${bistand}</span></span>
        <span class="leadrad-stad">${vindexT(k.poststed)}${k.telefon ? " · " + k.telefon : ""}</span>
        <span class="leadrad-prod">${vindexT(p.navn)}${
          (l.produkter || []).length > 1 ? ` <span class="hint">+${l.produkter.length - 1}</span>` : ""
        } · <span class="tag tag-${l.status}">${vindexStatusNavn(l.status)}</span></span>
        <span class="leadrad-temp">${tempMerke(l, naa)}</span>
        <span class="leadrad-tid">${avtale ? "📅 " + datoTekst(avtale.start) : vindexTemperaturTekst(t.timar)}</span>
      </button>`;
    })
    .join("");

  $$("#arbeidsliste .leadrad").forEach((rad) =>
    rad.addEventListener("click", () => opneLead(rad.dataset.id))
  );

  if (app.valtLead && app.leads.some((l) => l.id === app.valtLead)) visDetalj(app.valtLead);
  else $("#leadDetalj").innerHTML = "";
}

// ---------------------------------------------------------------------------
// Sidekolonna
// ---------------------------------------------------------------------------
function teiknMinetal() {
  const grunnlag = mineLeads();
  const mineOrdrar = erAdmin()
    ? app.ordrar
    : app.ordrar.filter((o) => o.seljarId === app.brukar.uid);
  const tal = vindexNokkeltal(grunnlag, mineOrdrar);
  const naa = Date.now();
  const fordeling = vindexTemperaturfordeling(grunnlag, naa);
  const opne = tal.opne;
  // «Innenfor døgnet» er den eine måltalet som speglar regelen om 24 timar.
  // Gjenoppretting tel ikkje med: den er kontakta, men står framleis til
  // gode hos kunden.
  const iRute = fordeling.gron;
  const prosentIRute = opne ? Math.round((iRute / opne) * 100) : 100;
  const niva = prosentIRute >= 80 ? "god" : prosentIRute >= 50 ? "warn" : "bad";

  $("#minetal").innerHTML = `
    <div class="panel-topp">
      <h3>Mine tall</h3>
      <span class="spacer"></span>
      <span class="hint">${new Date().toLocaleDateString("nb-NO", { month: "long" })}</span>
    </div>
    <div class="kpi-row" style="grid-template-columns:repeat(2,1fr);margin-bottom:0.7rem">
      <div class="kpi"><div class="kpi-num">${opne}</div><div class="kpi-label">åpne saker</div></div>
      <div class="kpi"><div class="kpi-num">${tal.solgt}</div><div class="kpi-label">solgt</div></div>
    </div>
    <div class="malar">
      <div class="malar-topp">
        <span>Kontaktet siste døgn</span>
        <strong class="tekst-${niva}">${prosentIRute} %</strong>
      </div>
      <div class="malar-spor"><span class="malar-fyll malar-${niva}" style="width:${prosentIRute}%"></span></div>
      <p class="hint mb-0 mt-1">${iRute} av ${opne} åpne saker.
        ${fordeling.raud ? `<strong class="tekst-bad">${fordeling.raud}</strong> har ventet over tre døgn.` : ""}</p>
    </div>
    <dl class="minitabell mt-1">
      <dt>Median responstid</dt><dd>${vindexTimarTekst(tal.responstimar)}</dd>
      <dt>Treffprosent</dt><dd>${tal.konvertering === null ? "–" : tal.konvertering + " %"}</dd>
      <dt>Ordre i produksjon</dt><dd>${mineOrdrar.filter((o) => o.status === "i_produksjon").length}</dd>
    </dl>
    ${minSalsrute()}`;
}

function teiknPaaminningar() {
  const naa = new Date();
  const grunnlag = mineLeads();
  const avtalar = vindexAgenda(grunnlag, { fraDato: new Date(naa.getTime() - 3600000), dagarFram: 7 });
  const forfalne = grunnlag
    .filter((l) => {
      const frist = tid(l.oppfolgingFrist);
      return frist && frist.getTime() < naa.getTime() && vindexStatusOpen(l.status);
    })
    .sort((a, b) => tid(a.oppfolgingFrist) - tid(b.oppfolgingFrist));
  const utgatte = grunnlag.filter((l) => vindexBorArkiverast(l, naa.getTime()));

  const linje = (ikon, tekst, leadId) =>
    `<li><button class="lenkeknapp" data-hopplead="${leadId}">${ikon} ${tekst}</button></li>`;

  const deler = [];
  if (avtalar.length)
    deler.push(`<h4 class="mb-0 mt-1">Neste sju dager</h4>
      <ul class="paaminn">${avtalar
        .slice(0, 5)
        .map((a) =>
          linje(
            "📅",
            `<strong>${vindexAvtaleTid(a.start)}</strong> ${a.typeNavn || a.type} — ${vindexT((a.lead.kunde || {}).navn)}`,
            a.lead.id
          )
        )
        .join("")}</ul>`);
  if (forfalne.length)
    deler.push(`<h4 class="mb-0 mt-1">Forfalt oppfølging</h4>
      <ul class="paaminn">${forfalne
        .slice(0, 5)
        .map((l) => linje("⏰", `${vindexT((l.kunde || {}).navn)} — frist ${datoTekst(l.oppfolgingFrist)}`, l.id))
        .join("")}</ul>`);
  if (utgatte.length)
    deler.push(`<h4 class="mb-0 mt-1">Foreslått arkivert</h4>
      <p class="hint mb-0">${utgatte.length} sak${utgatte.length === 1 ? "" : "er"} har ligget over
        ${VINDEX_DAGAR_UTGATT} dager uten kontakt.</p>
      <ul class="paaminn">${utgatte
        .slice(0, 3)
        .map((l) => linje("📦", `${vindexT((l.kunde || {}).navn)}`, l.id))
        .join("")}</ul>`);

  $("#paaminningar").innerHTML =
    `<div class="panel-topp"><h3>Påminnelser</h3></div>` +
    (deler.length ? deler.join("") : '<p class="hint mb-0">Ingenting forfaller. Fint jobbet.</p>');

  $$("#paaminningar [data-hopplead]").forEach((b) =>
    b.addEventListener("click", () => opneLead(b.dataset.hopplead))
  );
}

/**
 * Pallen.
 *
 * Høgda på sokkelen tyder plassering, ikkje mengde — omsetninga står som tal
 * ved sida av. Blandar vi dei to, blir grafikken ei løgn om avstanden mellom
 * første og andre plass.
 */
function teiknPall() {
  // vindexPerSeljar gir { seljar, tal } — pakk ut til noko pallen kan lese.
  const rader = vindexPerSeljar(
    app.seljarar.filter((s) => s.rolle !== "lager" && !vindexErArkivert(s)),
    app.leads.filter((l) => !l.arkivert),
    app.ordrar
  )
    .map((r) => ({ id: r.seljar.id, navn: r.seljar.navn, solgt: r.tal.solgt, verdi: r.tal.ordreverdi || 0 }))
    .sort((a, b) => b.solgt - a.solgt || b.verdi - a.verdi);

  const topp = rader.slice(0, 3);
  if (!topp.length || !topp[0].solgt) {
    $("#pall").innerHTML = `<div class="panel-topp"><h3>Topplisten</h3></div>
      <p class="hint mb-0">Ingen salg registrert ennå i år.</p>`;
    return;
  }

  const medalje = ["🥇", "🥈", "🥉"];
  // Sølv, gull, bronse — pallen skal stå med den høgste i midten.
  const oppstilling = [topp[1], topp[0], topp[2]].filter(Boolean);
  const minPlass = rader.findIndex((r) => r.id === app.brukar.uid);
  const eg = minPlass >= 0 ? rader[minPlass] : null;

  $("#pall").innerHTML = `
    <div class="panel-topp">
      <h3>Topplisten</h3>
      <span class="spacer"></span>
      <span class="hint">antall salg i år</span>
    </div>
    <div class="pall">
      ${oppstilling
        .map((r) => {
          const plass = topp.indexOf(r) + 1;
          return `<div class="pall-plass pall-${plass} ${r.id === app.brukar.uid ? "meg" : ""}">
            <span class="pall-medalje" role="img" aria-label="${plass}. plass">${medalje[plass - 1]}</span>
            <span class="pall-namn">${vindexT(r.navn)}</span>
            <span class="pall-tal">${r.solgt} salg</span>
            <div class="pall-sokkel">${plass}</div>
          </div>`;
        })
        .join("")}
    </div>
    ${
      eg && minPlass > 2
        ? `<p class="pall-eg mb-0">Du er nummer <strong>${minPlass + 1}</strong> av ${rader.length}
             med ${eg.solgt} salg.${
               rader[minPlass - 1] && rader[minPlass - 1].solgt > eg.solgt
                 ? ` ${rader[minPlass - 1].solgt - eg.solgt} salg opp til ${vindexT(rader[minPlass - 1].navn)}.`
                 : ""
             }</p>`
        : eg
        ? `<p class="pall-eg mb-0">Du står på pallen. Hold plassen.</p>`
        : ""
    }`;
}

// ---------------------------------------------------------------------------
// Dagens tips, og hjartet
// ---------------------------------------------------------------------------
// Kven som har likt kva ligg i eitt dokument per tips. Det er ikkje viktige
// data, men det er hyggelege data: over tid ser vi kva slags tips folk faktisk
// har glede av, og då kan lista bli betre i staden for å stå og støve ned.
//
// Ein seljar kan like og angre. Vi lagrar uid-ar og ikkje berre eit tal, for
// eit tal kan ikkje trekkast tilbake.

let tipslikar = { id: null, likar: [] };

const tipslikarNokkel = "vindex_tipslikar";

function demoTipslikar() {
  try {
    return JSON.parse(localStorage.getItem(tipslikarNokkel) || "{}");
  } catch (e) {
    return {};
  }
}

async function lastTipslikar(tipsId) {
  if (VINDEX_DEMOMODUS) return demoTipslikar()[tipsId] || [];
  try {
    const snap = await fb.getDoc(fb.tipsDoc(tipsId));
    return (snap.exists() && snap.data().likar) || [];
  } catch (e) {
    // Eit hjarte som ikkje lastar skal ikkje stoppe dashbordet.
    console.error(e);
    return [];
  }
}

async function vekslTipslike(tipsId, uid, likarNo) {
  if (VINDEX_DEMOMODUS) {
    const alle = demoTipslikar();
    alle[tipsId] = likarNo
      ? (alle[tipsId] || []).filter((x) => x !== uid)
      : (alle[tipsId] || []).concat([uid]);
    try {
      localStorage.setItem(tipslikarNokkel, JSON.stringify(alle));
    } catch (e) { /* fullt eller privat vindauge */ }
    return alle[tipsId];
  }
  await fb.setDoc(
    fb.tipsDoc(tipsId),
    { likar: likarNo ? fb.arrayRemove(uid) : fb.arrayUnion(uid) },
    { merge: true }
  );
  return await lastTipslikar(tipsId);
}

/**
 * Kampanjane som gjeld meg, med kor mange av sakene mine dei treffer.
 *
 * Panelet er ei påminning om at kampanjen finst; det er kundekortet som gjer
 * jobben. Difor er talet det viktigaste her — «treffer 4 av sakene dine» er ei
 * oppgåve, «vi har en høstkampanje» er ein plakat.
 */
function teiknKampanjepanel() {
  const mine = mineLeads();
  const rader = (app.kampanjar || [])
    .filter((k) => vindexKampanjeGjeld(k, { seljarId: app.brukar.uid, postnr: null }) ||
                   mine.some((l) => vindexKampanjeGjeld(k, {
                     postnr: (l.kunde || {}).postnr, seljarId: l.seljarId })))
    .map((k) => ({
      k,
      treff: mine.filter((l) =>
        vindexKampanjeGjeld(k, { postnr: (l.kunde || {}).postnr, seljarId: l.seljarId })
      ).length,
    }));

  const boks = $("#kampanjepanel");
  if (!rader.length) {
    boks.classList.add("hidden");
    return;
  }
  boks.classList.remove("hidden");
  boks.innerHTML = `
    <div class="panel-topp"><h3>Kampanjer</h3><span class="spacer"></span>
      <span class="hint">${rader.length} som gjelder deg</span></div>
    ${rader
      .map(({ k, treff }) => {
        const st = vindexKampanjestatus(k);
        return `<div class="kampanjerad">
          <div>
            <strong>${k.tittel}</strong>
            <span class="hint">${st.merke}</span>
          </div>
          <span class="kampanjetreff${treff ? "" : " tom"}">${
            treff ? `${treff} av sakene dine` : "ingen av sakene dine"
          }</span>
        </div>`;
      })
      .join("")}
    <p class="hint mb-0">Selve teksten står på kundekortet til de kundene den gjelder.</p>`;
}

/**
 * Mine kundeanmeldingar.
 *
 * Seljaren ser sine eigne — det er hans arbeid kunden uttaler seg om — og
 * snittet for heile huset ved sida av, slik at talet har noko å målast mot.
 * Utan samanlikninga veit ingen om 4,3 er bra.
 */
function teiknAnmeldingar() {
  const boks = $("#anmeldingar");
  if (!boks) return;
  const mine = vindexAnmeldingarSortert(vindexAnmeldingarFor(app.anmeldingar, app.brukar.uid));
  const mitt = vindexAnmeldingssnitt(mine);
  const alle = vindexAnmeldingssnitt(app.anmeldingar);
  const demo = (app.anmeldingar || []).some((a) => a.demo);

  boks.innerHTML = `
    <div class="panel-topp"><h3>Mine kundeanmeldelser</h3><span class="spacer"></span>
      <span class="hint">${
        mitt.snitt === null ? "ingen ennå" : `${mitt.snitt} av 5 · ${mitt.tal}`
      }</span></div>
    ${
      demo
        ? ""
        : ""
    }
    ${
      mine.length
        ? mine
            .slice(0, 4)
            .map(
              (a) => `<div class="anmelding">
                <div class="anmelding-topp">
                  ${vindexStjerner(a.stjerner)}
                  <strong>${vindexT(a.navn)}</strong>
                  <span class="hint">${a.dato || ""}</span>
                </div>
                <p class="mb-0">${vindexT(a.tekst)}</p>
              </div>`
            )
            .join("")
        : `<p class="hint">Ingen anmeldelser knyttet til deg ennå. Hovedkontoret kobler dem
             til saken når de kommer inn.</p>`
    }
    ${
      alle.snitt === null
        ? ""
        : `<p class="hint mb-0">Hele huset: ${alle.snitt} av 5 på ${alle.tal} ${
            alle.tal === 1 ? "vurdering" : "vurderinger"
          }.</p>`
    }`;
}

function teiknTips() {
  const t = vindexDagensTips();
  const uid = app.brukar.uid;
  const likar = tipslikar.id === t.id ? tipslikar.likar : [];
  const likt = likar.includes(uid);
  const neste = vindexNesteTipsbyte();

  $("#dagensTips").innerHTML = `
    <p class="tips-merke">Dagens salgstips</p>
    <h3>${t.tittel}</h3>
    <p>${vindexT(t.tekst)}</p>
    <div class="tipsbotn">
      <button class="likeknapp${likt ? " likt" : ""}" id="tipsLike"
        aria-pressed="${likt}"
        title="${likt ? "Du har likt dette tipset" : "Lik dette tipset"}">
        <span class="likehjarte" aria-hidden="true">${likt ? "♥" : "♡"}</span>
        <span class="liketal">${likar.length || ""}</span>
        <span class="visually-hidden">${likt ? "Fjern like" : "Lik tipset"}</span>
      </button>
      <span class="hint">Nytt tips kl. ${neste.getHours()}.00</span>
    </div>`;

  // Hentar vi ikkje inn like-tala enno, gjer vi det no — og teiknar på nytt
  // berre denne boksen, ikkje heile dashbordet.
  if (tipslikar.id !== t.id) {
    tipslikar = { id: t.id, likar: [] };
    lastTipslikar(t.id).then((liste) => {
      if (tipslikar.id !== t.id) return;
      tipslikar.likar = liste;
      teiknTips();
    });
  }

  $("#tipsLike").addEventListener("click", async () => {
    const knapp = $("#tipsLike");
    knapp.disabled = true;
    // Hjartet svarer med ein gong. Går lagringa gale, rettar vi det etterpå —
    // eit like skal kjennast som eit trykk, ikkje som ein serverrunde.
    knapp.classList.add("hopp");
    try {
      tipslikar.likar = await vekslTipslike(t.id, uid, likt);
    } catch (e) {
      console.error(e);
      melding("Fikk ikke lagret. Prøv igjen.", "warn");
    }
    teiknTips();
  });
}

// ---------------------------------------------------------------------------
// Arkivet
// ---------------------------------------------------------------------------
function teiknArkiv() {
  const sok = $("#arkivSok").value.trim().toLowerCase();
  const liste = app.leads
    .filter((l) => l.arkivert)
    .filter((l) => (erAdmin() ? true : l.seljarId === app.brukar.uid))
    .filter((l) => {
      if (!sok) return true;
      const k = l.kunde || {};
      return [k.navn, k.poststed, k.telefon, (l.arkiv || {}).notat, vindexArkivgrunnNavn((l.arkiv || {}).grunn)]
        .join(" ").toLowerCase().includes(sok);
    })
    .sort((a, b) => new Date((b.arkiv || {}).tid || 0) - new Date((a.arkiv || {}).tid || 0));

  if (!liste.length) {
    $("#arkivListe").innerHTML = sok
      ? '<p class="hint">Ingen treff i arkivet.</p>'
      : '<p class="hint">Arkivet er tomt. Saker du avslutter havner her med begrunnelsen din.</p>';
    return;
  }

  $("#arkivListe").innerHTML = liste
    .map((l) => {
      const k = l.kunde || {};
      const a = l.arkiv || {};
      return `<div class="arkivrad">
        <span><strong>${vindexT(k.navn)}</strong>
          <span class="hint">· ${vindexT(k.poststed)} · ${vindexT((l.produkt || {}).navn)}
          · arkivert ${datoTekst(a.tid)} av ${a.av || "–"}</span></span>
        <span class="btn-row no-print">
          <span class="tag tag-muted">${vindexArkivgrunnNavn(a.grunn)}</span>
          <button class="btn btn-ghost btn-sm" data-hent="${l.id}">Hent tilbake</button>
        </span>
        ${a.notat ? `<span class="grunngiving">«${a.notat}»</span>` : ""}
      </div>`;
    })
    .join("");

  $$("#arkivListe [data-hent]").forEach((b) =>
    b.addEventListener("click", () => hentFraArkiv(b.dataset.hent))
  );
}

async function hentFraArkiv(id) {
  const lead = app.leads.find((l) => l.id === id);
  if (!lead) return;
  await lagreLead(lead, { arkivert: false, status: "oppfulgt" }, [
    "Hentet tilbake fra arkivet.",
  ]);
  app.valtLead = id;
  teikn();
  melding("Saken er tilbake i arbeidslista.");
  $("#seksjonLeads").scrollIntoView({ behavior: "smooth", block: "start" });
}

function opneArkiver(lead) {
  opneModal(
    "Arkiver saken",
    `<p class="hint">Skriv en kort begrunnelse til deg selv. Den er ikke noe kunden ser —
       den er der for at du skal forstå saken hvis den dukker opp igjen om et år.</p>
     <div class="field">
       <label for="arGrunn">Hva skjedde?</label>
       <select id="arGrunn">
         ${VINDEX_ARKIVGRUNNAR.map((g) => `<option value="${g.id}">${vindexT(g.navn)}</option>`).join("")}
       </select>
     </div>
     <div class="field">
       <label for="arNotat">Kort begrunnelse</label>
       <textarea id="arNotat" style="min-height:80px"
         placeholder="F.eks.: Ville ha svart aluminium, det leverer vi ikke."></textarea>
     </div>
     <p class="field-error hidden" id="arFeil">Skriv en kort begrunnelse først.</p>`,
    `<button class="btn btn-ghost" id="arAvbryt">Avbryt</button>
     <button class="btn btn-accent" id="arLagre">Arkiver</button>`
  );

  $("#arAvbryt").addEventListener("click", lukkModal);
  $("#arLagre").addEventListener("click", async () => {
    const notat = $("#arNotat").value.trim();
    if (notat.length < 3) {
      $("#arFeil").classList.remove("hidden");
      return;
    }
    const grunn = $("#arGrunn").value;
    await lagreLead(
      lead,
      {
        arkivert: true,
        // Ei sak som blir arkivert utan at kunden sa nei, er utgått — ikkje
        // avslått. Skilnaden betyr noko i statistikken.
        status: grunn === "avslag" ? "avslatt" : lead.status,
        arkiv: { grunn, notat, tid: new Date().toISOString(), av: app.brukar.navn },
      },
      [`Arkivert (${vindexArkivgrunnNavn(grunn)}): ${notat}`]
    );
    lukkModal();
    app.valtLead = null;
    teikn();
    melding("Saken er arkivert.");
  });
}


// ---------------------------------------------------------------------------
// Detaljpanel
// ---------------------------------------------------------------------------
/** Å opne eit lead tel som å ha sett det. */
async function opneLead(id) {
  const lead = app.leads.find((l) => l.id === id);
  if (!lead) return;
  app.valtLead = id;
  const ny = vindexLoftStatus(lead.status, "sett");
  if (ny !== lead.status) {
    await lagreLead(lead, { status: ny }, ["Åpnet av " + app.brukar.navn + " — markert som sett."]);
  }
  teikn();
}

/**
 * Produkta kunden bad om, alle saman.
 *
 * Skjemaet tek imot fleire produkt om gongen. `lead.produkt` er det første og
 * styrer framleis filtrering, søk og ordreskjema; `lead.produkter` har heile
 * lista. Eldre leads har berre `produkt`, og då blir det med éi rad — same
 * biletet som før.
 */
function produktRader(lead) {
  const liste = (lead.produkter || []).length ? lead.produkter : [lead.produkt || {}];
  const eining = (e) => (e === "m2" ? "m²" : e || "");
  return liste
    .map((p, i) => {
      const merke = liste.length > 1 ? `Produkt ${i + 1}` : "Produkt";
      return (
        `<dt>${merke}</dt><dd>${vindexT(p.navn)}${p.modellNavn ? " — " + vindexT(p.modellNavn) : ""}</dd>` +
        // Sprossetypane kunden peika på i skjemaet. Står dei her, veit seljaren
        // kva han skal sjå etter før han ringjer.
        (p.typar || [])
          .map((t) => `<dt>${vindexT(t.navn)}</dt><dd>${Number(t.antall) || 0} stk</dd>`)
          .join("") +
        `<dt>Omfang</dt><dd>${p.mengde || "–"} ${eining(p.enhet)}${p.farge ? ", farge " + p.farge : ""}</dd>`
      );
    })
    .join("");
}

/**
 * Bileta kunden la ved då han bad om tilbod.
 *
 * Leadet ber stien, ikkje ei lenke. Ei nedlastingslenke til biletet av nokon
 * sitt hus er open for alle som har ho, uansett kor tilfeldig ho ser ut —
 * difor blir ho henta her, med seljaren si innlogging, og lever berre så lenge
 * fana står open.
 */
function kundebiletBoks(l) {
  const liste = l.vedlegg || [];
  if (!liste.length) return "";
  return `<h3 class="mt-2">Bilder fra kunden</h3>
    <div class="kundebilete" data-kundebilete="${vindexT(l.id)}">
      ${liste
        .map(
          (v) => `<a class="kundebilete-kort" data-sti="${vindexT(v.sti)}" target="_blank" rel="noopener">
          <img alt="${vindexT(v.namn)}" loading="lazy">
          <span>${vindexT(v.namn)}</span>
        </a>`
        )
        .join("")}
    </div>`;
}

async function hentKundebilete(l) {
  const kort = [...document.querySelectorAll(`[data-kundebilete="${CSS.escape(l.id)}"] .kundebilete-kort`)];
  if (!kort.length) return;
  for (const el of kort) {
    try {
      const url = await fb.getDownloadURL(fb.storageRef(fb.storage, el.dataset.sti));
      el.href = url;
      el.querySelector("img").src = url;
    } catch (e) {
      // Eit bilete som ikkje kjem fram skal seie frå. Ei tom rute ser ut som
      // om kunden ikkje la ved noko.
      el.classList.add("manglar");
      el.querySelector("span").textContent = "Fikk ikke hentet dette bildet";
    }
  }
}

function visDetalj(id) {
  const l = app.leads.find((x) => x.id === id);
  if (!l) return;
  const k = l.kunde || {};
  const p = l.produkt || {};
  const skjema = vindexSkjemaFor(p.id);
  // Fleire ordrar per kunde er normalen, ikkje unntaket: kunden kjøper
  // rekkverket i mai og porten i august. Kvar ordre har si eiga levering og
  // si eiga produksjonskø, så dei skal stå kvar for seg.
  const ordrar = app.ordrar.filter((o) => o.leadId === l.id);
  const ordre = ordrar[0];
  const tilvalg = Object.entries(p.tilvalg || {})
    .map(([n, v]) => `<dt>${vindexT(n)}</dt><dd>${vindexT(v)}</dd>`)
    .join("");

  const seljarVal = erAdmin()
    ? `<div class="field" style="margin:0;min-width:200px">
         <label for="byttSeljar">Ansvarlig selger</label>
         <select id="byttSeljar">
           <option value="">— felles innboks —</option>
           ${app.seljarar
             .filter((s) => !vindexErArkivert(s) || s.id === l.seljarId)
             .map((s) => `<option value="${s.id}"${s.id === l.seljarId ? " selected" : ""}>${vindexT(s.navn)}</option>`)
             .join("")}
         </select>
       </div>`
    : "";

  const t = l.tilbud || {};
  const temp = vindexTemperatur(l);
  const rekna = vindexRegnTilbod(t, tilbodskontekst());

  // Kampanjane som gjeld akkurat denne kunden. Ein kampanje seljaren må hugse
  // å slå opp, er ein kampanje som ikkje blir seld — difor står den her, på
  // kortet, medan han har kunden på tråden.
  const kampanjar = vindexKampanjarFor(app.kampanjar, {
    postnr: k.postnr,
    seljarId: l.seljarId,
  });
  const avtaleListe = (l.avtaler || [])
    .slice()
    .sort((a, b) => new Date(a.start) - new Date(b.start))
    .map(
      (a) => `<div class="avtale ${a.type}">
        <span class="avtale-tid">${vindexAvtaleTid(a.start)}</span>
        <span>
          <span class="avtale-type">${a.typeNavn || a.type}</span><br>
          ${a.stad || ""}${a.notat ? '<br><span class="hint">' + a.notat + "</span>" : ""}
        </span>
        <span class="avtale-handling no-print">
          <button class="btn btn-ghost btn-sm" data-ics="${a.id}">Legg i telefonkalender</button>
        </span>
      </div>`
    )
    .join("");

  $("#leadDetalj").innerHTML = `
    <div class="detail">
      <div class="detail-head">
        <div>
          <h2 class="mt-0 mb-0">${vindexT(k.navn)}</h2>
          <p class="hint">${l.distriktNavn || ""} · mottatt ${datoTekst(l.opprettet)}
            ${l.kilde ? "· " + l.kilde : ""} · ref. ${l.id}</p>
        </div>
        <div class="btn-row no-print">
          ${k.telefon ? `<a class="btn btn-sm" id="ringKunde" href="tel:${String(k.telefon).replace(/\s/g, "")}">📞 Ring ${vindexT(k.telefon)}</a>` : ""}
          ${k.epost ? `<a class="btn btn-ghost btn-sm" id="epostKunde" href="mailto:${vindexT(k.epost)}?subject=${encodeURIComponent("Tilbud fra Vindex")}">✉️ Send e-post</a>` : ""}
        </div>
      </div>

      <!-- Temperaturen står øvst fordi den er det første seljaren treng å
           vite: haster denne, eller kan den vente til i morgon? -->
      <div class="temp-linje">
        ${tempMerke(l)}
        <span class="hint">${
          temp.sisteKontakt
            ? "Sist kontakt for " + vindexTemperaturTekst(temp.timar) + " siden"
            : "Aldri kontaktet — mottatt for " + vindexTemperaturTekst(temp.timar) + " siden"
        }${temp.brote && temp.id !== "avslutta" ? " · har passert 72 timer" : ""}</span>
        <span class="spacer"></span>
        <span class="btn-row no-print">
          ${
            l.bistand && l.bistand.status === "bedt"
              ? `<span class="bistandsmerke">Bistand bedt ${datoTekst(l.bistand.bedt)}</span>`
              : l.bistand
              ? `<span class="bistandsmerke svart">Besvart av daglig leder</span>`
              : `<button class="btn btn-ghost btn-sm" id="bedBistand">Involver daglig leder</button>`
          }
          ${l.arkivert ? "" : '<button class="btn btn-ghost btn-sm" id="arkiverLead">Arkiver</button>'}
        </span>
      </div>

      ${
        kampanjar.length
          ? `<div class="kampanjeband">
              ${kampanjar
                .map((kam) => {
                  const st = vindexKampanjestatus(kam);
                  return `<div class="kampanjelapp">
                    <div class="kampanjelapp-topp">
                      <strong>${kam.tittel}</strong>
                      <span class="hint">${st.merke}</span>
                    </div>
                    ${kam.tekst ? `<p class="mb-0">${vindexT(kam.tekst)}</p>` : ""}
                  </div>`;
                })
                .join("")}
            </div>`
          : ""
      }
      ${
        l.bistand
          ? `<div class="notice notice-info mt-1">
               <strong>${vindexBistandNavn(l.bistand.sak)}</strong> — bedt av ${l.bistand.av}
               ${datoTekst(l.bistand.bedt)}.<br>«${l.bistand.beskrivelse}»
               ${l.bistand.svar ? `<br><strong>Svar fra ${l.bistand.svarAv}:</strong> ${l.bistand.svar}` : ""}
               ${
                 erAdmin() && l.bistand.status === "bedt"
                   ? '<div class="btn-row mt-1 no-print"><button class="btn btn-sm" id="svarBistand">Svar</button></div>'
                   : ""
               }
             </div>`
          : ""
      }
      ${
        l.arkivert
          ? `<div class="notice notice-warn mt-1"><strong>Arkivert</strong>
               ${datoTekst((l.arkiv || {}).tid)} — ${vindexArkivgrunnNavn((l.arkiv || {}).grunn)}.
               ${(l.arkiv || {}).notat ? "«" + l.arkiv.notat + "»" : ""}</div>`
          : ""
      }

      ${(() => {
        // Kor mange gonger saka er fylgd opp, og kva klokka faktisk tel mot.
        // Før stod det berre «overskredet» utan at seljaren kunne sjå om han
        // hadde gjort noko med det — og utan å kunne styre det.
        const t = vindexTemperatur(l);
        const tal = vindexOppfolgingar(l);
        if (!tal && t.id !== "planlagt") return "";
        return `<p class="hint mt-1 oppfolgingslinje">
          ${tal ? `Fulgt opp <strong>${tal}</strong> ${tal === 1 ? "gang" : "ganger"}.` : ""}
          ${
            t.id === "planlagt"
              ? `Neste kontakt <strong>${datoTekst(t.frist)}</strong> — klokka teller mot den datoen.`
              : t.frist
              ? `Fristen ${datoTekst(t.frist)} er passert.`
              : ""
          }
        </p>`;
      })()}

      <div class="statusknappar no-print">
        ${VINDEX_STATUSAR.map(
          (s) => `<button class="statusknapp ${s.id === l.status ? "aktiv" : ""} ${s.id === "solgt" ? "solgt" : ""} ${s.id === "avslatt" ? "avslag" : ""}"
                    data-status="${s.id}">${vindexT(s.navn)}</button>`
        ).join("")}
      </div>

      <dl>
        <dt>Telefon</dt><dd>${k.telefon ? `<a href="tel:${String(k.telefon).replace(/\s/g, "")}">${vindexT(k.telefon)}</a>` : "–"}</dd>
        <dt>E-post</dt><dd>${k.epost ? `<a href="mailto:${vindexT(k.epost)}">${vindexT(k.epost)}</a>` : "–"}</dd>
        <dt>Adresse</dt><dd>${[k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ") || "–"}</dd>
        ${produktRader(l)}
        ${tilvalg}
        <dt>Montering</dt><dd>${l.montering ? "Vindex monterer" : "Kunden monterer selv"}</dd>
        ${k.kommentar ? `<dt>Kommentar</dt><dd>${vindexT(k.kommentar)}</dd>` : ""}
      </dl>

      ${kundebiletBoks(l)}

      <h3>Tilbud</h3>
      ${
        rekna.gyldig
          ? `<div class="notice ${t.deltMedKunde ? "notice-good" : "notice-info"}">
               <strong>${kr(rekna.sum)}</strong>${rekna.harFastpris ? " (fast materiellpris)" : ""}
               · ${rekna.linjer.filter((x) => x.navn).length} linjer
               · ${
                 t.deltMedKunde
                   ? "delt med kunden " + datoTekst(t.deltMedKunde)
                   : "<strong>ikke delt med kunden ennå</strong>"
               }${t.gyldigTil ? " · gyldig til " + t.gyldigTil : ""}
             </div>`
          : '<p class="hint">Ingen deleliste satt opp ennå. Sett den opp, så regner verktøyet ut tilbudet.</p>'
      }
      ${provisjonsrute(l, rekna)}
      <div class="btn-row mt-1 no-print">
        <button class="btn btn-sm" id="opneTilbod">${rekna.gyldig ? "Rediger tilbudet" : "Sett opp deleliste"}</button>
        ${
          samlaDelar(l).length > 1
            ? `<button class="btn btn-sm btn-accent" id="samlaTilbod">Samlet tilbud (${
                samlaDelar(l).length
              } deler)</button>`
            : ""
        }
        <button class="btn btn-sm btn-ghost" id="opneTerrasse">${
          (l.terrassetilbod || {}).pakker ? "Rediger terrassetilbudet" : "Terrassetilbud"
        }</button>
        <button class="btn btn-sm btn-ghost" id="opneSprosser">${
          (l.sprossetilbod || {}).rader ? "Rediger sprossetilbudet" : "Sprossetilbud"
        }</button>
        ${rekna.gyldig ? '<button class="btn btn-ghost btn-sm" id="visTilbod">Vis tilbudet</button>' : ""}
        ${
          rekna.gyldig && !t.deltMedKunde
            ? '<button class="btn btn-accent btn-sm" id="delTilbod">Del med kunden</button>'
            : ""
        }
        ${
          rekna.gyldig && l.status !== "solgt"
            ? '<button class="btn btn-accent btn-sm" id="akseptTilbod">Kunden aksepterte → fyll ordreseddelen</button>'
            : ""
        }
      </div>

      <h3 class="mt-2">Avtaler</h3>
      ${avtaleListe || '<p class="hint">Ingen avtaler ennå.</p>'}
      <div class="feltrutenett mt-1 no-print">
        <div class="field"><label for="avtaleType">Type</label>
          <select id="avtaleType">${VINDEX_AVTALETYPAR.map((a) => `<option value="${a.id}">${vindexT(a.navn)}</option>`).join("")}</select></div>
        <div class="field"><label for="avtaleDato">Dato og tid</label>
          <input id="avtaleDato" type="datetime-local"></div>
        <div class="field"><label for="avtaleVarighet">Varighet (min)</label>
          <input id="avtaleVarighet" type="number" min="15" step="15" value="60"></div>
        <div class="field brei"><label for="avtaleStad">Sted</label>
          <input id="avtaleStad" value="${[k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ")}"></div>
        <div class="field brei"><label for="avtaleNotat">Notat</label>
          <input id="avtaleNotat" placeholder="Hva skal avklares?"></div>
      </div>
      <div id="avtaleKrasj" class="no-print"></div>
      <div class="btn-row no-print"><button class="btn btn-sm" id="lagreAvtale">Lagre avtale</button></div>

      <h3 class="mt-2">Ordre</h3>
      ${
        ordrar.length
          ? `${ordrar
               .map(
                 (o) => `<p>Ordre <strong>${o.id}</strong> — ${vindexOrdrestatusNavn(o.status)}
                   <span class="hint">· ${datoTekst(o.opprettet)}</span>
                   <button class="btn btn-ghost btn-sm no-print" data-apneordre="${o.id}">Åpne og rediger</button></p>`
               )
               .join("")}
             <div class="btn-row no-print">
               <button class="btn btn-ghost btn-sm" id="apneSkjema">+ Ny ordre på samme kunde</button>
             </div>
             <p class="hint">Mersalg blir en ny ordre, ikke en endring av den forrige — den
               har sin egen levering og sin egen plass i produksjonskøen. Rettelser på det
               som allerede er bestilt gjør du i ordren over.</p>`
          : `<p class="hint">Ingen ordre registrert. Ordreskjemaet for dette produktet er
             «${skjema.kort}».</p>
             <div class="btn-row no-print"><button class="btn btn-accent btn-sm" id="apneSkjema">Fyll ut ${skjema.kort}</button></div>`
      }

      <h3 class="mt-2">Oppfølging og notat</h3>
      <div class="feltrutenett no-print">
        <div class="field"><label for="byttFrist">Neste oppfølging</label>
          <input id="byttFrist" type="date" value="${tid(l.oppfolgingFrist) && !isNaN(tid(l.oppfolgingFrist)) ? tid(l.oppfolgingFrist).toISOString().slice(0, 10) : ""}">
          <span class="hint">Denne datoen styrer nedtellingen. Har kunden sagt «ring meg
            om tre uker», setter du den her, og saken står ikke som overskredet før da.
            Trykker du «Oppfulgt» uten å sette dato, flyttes fristen ett døgn.</span></div>
        ${seljarVal}
        <div class="field brei"><label for="nyttNotat">Notat</label>
          <textarea id="nyttNotat" placeholder="Hva ble avtalt?" style="min-height:70px"></textarea></div>
      </div>
      <div class="btn-row no-print">
        <button class="btn" id="lagreOppfolging">Lagre</button>
        <span class="hint" id="lagreStatus"></span>
      </div>

      <h3 class="mt-2">Historikk</h3>
      <ul class="log">
        ${(l.logg || [])
          .slice()
          .reverse()
          .map(
            (h) => `<li><time>${new Date(h.tid).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })} · ${h.av}</time>${vindexT(h.tekst)}</li>`
          )
          .join("")}
      </ul>
    </div>`;

  koplaDetalj(l);
  hentKundebilete(l);          // medvite utan await: resten skal stå med ein gong
}

function koplaDetalj(l) {
  const k = l.kunde || {};

  // Å ringe eller sende e-post er ei kontakthandling — den skal registrerast
  // utan at seljaren må hugse å oppdatere statusen etterpå. Knappane er ekte
  // tel:- og mailto:-lenker, så nettlesaren og telefonen gjer sitt som vanleg;
  // vi berre lyttar på klikket og oppdaterer statusen i bakgrunnen.
  const kontakt = async (kanal) => {
    const ny = vindexLoftStatus(l.status, "kontaktet");
    // sisteKontakt er det temperaturen reknar frå. Utan dette ville klokka
    // halde fram å gå frå den dagen leadet kom inn, uansett kor mange gonger
    // seljaren hadde ringt.
    const foer = vindexTemperatur(l);
    await lagreLead(
      l,
      { ...(ny !== l.status ? { status: ny } : {}), sisteKontakt: new Date().toISOString() },
      [`Kontaktet kunden på ${kanal}.`]
    );
    teikn();
    melding(
      foer.brote
        ? "Registrert. Saken står som gjenoppretting til den er avgjort."
        : "Registrert som kontaktet."
    );
  };
  const ring = $("#ringKunde");
  if (ring) ring.addEventListener("click", () => kontakt("telefon"));
  const epost = $("#epostKunde");
  if (epost) epost.addEventListener("click", () => kontakt("e-post"));

  $$("#leadDetalj .statusknapp").forEach((b) =>
    b.addEventListener("click", async () => {
      const ny = b.dataset.status;
      if (ny === l.status) return;
      // Vinn eller tap: spør om årsaka med ein gong. Ventar vi, blir ho borte.
      if (ny === "solgt" || ny === "avslatt") return sporGrunn(l, ny);

      // Eit statusbytte er ei handling, og ei handling er kontakt. Gjekk saka
      // frå «tilbud sendt» til «oppfulgt», har seljaren nettopp gjort noko med
      // den — då skal den ikkje framleis stå som overskriden. Klokka blir
      // stilt, og fristen flytta eit døgn fram.
      //
      // «Ny» og «sett» tel ikkje: å sjå eit lead er ikkje å ringje det.
      const erKontakt = vindexStatusErKontakt(ny);
      const endring = { status: ny };
      if (erKontakt) {
        endring.sisteKontakt = new Date().toISOString();
        endring.oppfolgingFrist = vindexNyFrist(l, ny);
      }

      const hendingar = [`Status endret fra «${vindexStatusNavn(l.status)}» til «${vindexStatusNavn(ny)}».`];
      if (erKontakt && endring.oppfolgingFrist !== l.oppfolgingFrist)
        hendingar.push(`Neste oppfølging satt til ${datoTekst(endring.oppfolgingFrist)}.`);

      await lagreLead(l, endring, hendingar);
      teikn();
    })
  );

  $$("#leadDetalj [data-ics]").forEach((b) =>
    b.addEventListener("click", () => {
      const a = (l.avtaler || []).find((x) => x.id === b.dataset.ics);
      if (!a) return;
      const seljar = app.seljarar.find((s) => s.id === l.seljarId) || app.brukar;
      vindexLastNedIcs(`vindex-${a.type}-${(k.navn || "kunde").split(" ")[0]}.ics`, vindexIcs(a, l, seljar));
    })
  );

  // Tilbodet blir bygd i sin eigen dialog, ikkje som fem felt inne i panelet.
  // Delelista treng plass, og seljaren skal sjå summen bygge seg opp.
  const knapp = (id, handling) => {
    const el = $("#" + id);
    if (el) el.addEventListener("click", handling);
  };
  knapp("opneTilbod", () => opneTilbod(l));
  knapp("visTilbod", () => visTilbodsvindu(l));
  knapp("delTilbod", () => delTilbod(l));
  knapp("akseptTilbod", () => akseptertTilbod(l));
  knapp("bedBistand", () => opneBistand(l));
  knapp("svarBistand", () => opneBistandssvar(l));
  knapp("arkiverLead", () => opneArkiver(l));


  // ---- Krasjar den nye avtalen med noko? --------------------------------
  // Ein befaring som kolliderer blir elles oppdaga i bilen. Vi hindrar ikkje —
  // ein stram dag kan vere med vilje — men seljaren skal sjå det medan han
  // vel tida, ikkje etterpå.
  const krasjboks = $("#avtaleKrasj");
  if (krasjboks) {
    const mineAvtalar = () =>
      vindexAlleAvtalar(
        erAdmin() || erLager() ? app.leads : app.leads.filter((x) => x.seljarId === app.brukar.uid)
      );

    const visKrasj = () => {
      const naar = ($("#avtaleDato") || {}).value;
      const varighet = parseInt(($("#avtaleVarighet") || {}).value, 10) || 60;
      if (!naar) return (krasjboks.innerHTML = "");
      const alle = mineAvtalar();
      const krasj = vindexKollisjonar(alle, naar, varighet);
      const dagen = vindexSameDag(alle, naar).filter((a) => !krasj.includes(a));

      const rad = (a) =>
        `<li><strong>${vindexTidsrom(a)}</strong> ${a.typeNavn || a.type} —
          ${vindexT((a.lead.kunde || {}).navn)}${a.stad ? ` <span class="hint">${a.stad}</span>` : ""}</li>`;

      krasjboks.innerHTML = krasj.length
        ? `<div class="notice notice-warn mt-1"><strong>Krasjer med ${
            krasj.length === 1 ? "en avtale" : krasj.length + " avtaler"
          }:</strong>
            <ul class="krasjliste">${krasj.map(rad).join("")}</ul>
            ${
              dagen.length
                ? `<p class="hint mb-0">Ellers samme dag: ${dagen.map(vindexTidsrom).join(", ")}.</p>`
                : ""
            }
            <p class="hint mb-0">Du kan lagre likevel — noen dager er stramme med vilje.</p></div>`
        : dagen.length
        ? `<p class="hint mt-1">Ledig. Ellers denne dagen: ${dagen
            .map((a) => `${vindexTidsrom(a)} ${vindexT((a.lead.kunde || {}).navn)}`)
            .join(" · ")}</p>`
        : `<p class="hint mt-1">Ledig. Ingen andre avtaler denne dagen.</p>`;
    };

    ["#avtaleDato", "#avtaleVarighet"].forEach((sel) => {
      const el = $(sel);
      if (el) el.addEventListener("input", visKrasj);
    });
    visKrasj();
  }

  const lagreAvtale = $("#lagreAvtale");
  if (lagreAvtale)
    lagreAvtale.addEventListener("click", async () => {
      const naar = $("#avtaleDato").value;
      if (!naar) return melding("Velg dato og tid for avtalen.", "warn");
      const typeId = $("#avtaleType").value;
      const type = VINDEX_AVTALETYPAR.find((t) => t.id === typeId);
      const avtale = {
        id: "avtale-" + Date.now(),
        type: typeId,
        typeNavn: type ? type.navn : typeId,
        start: new Date(naar).toISOString(),
        varighetMin: parseInt($("#avtaleVarighet").value, 10) || (type ? type.varighetMin : 60),
        stad: $("#avtaleStad").value.trim(),
        notat: $("#avtaleNotat").value.trim(),
        opprettaAv: app.brukar.navn,
      };
      await lagreLead(l, {
        avtaler: (l.avtaler || []).concat([avtale]),
        sisteKontakt: new Date().toISOString(),
      }, [
        `${avtale.typeNavn} avtalt ${vindexAvtaleTid(avtale.start)}${avtale.stad ? " — " + avtale.stad : ""}.`,
      ]);
      // Last ned avtalen med ein gong, så den hamnar i telefonkalenderen.
      const seljar = app.seljarar.find((s) => s.id === l.seljarId) || app.brukar;
      vindexLastNedIcs(`vindex-${avtale.type}-${(k.navn || "kunde").split(" ")[0]}.ics`, vindexIcs(avtale, l, seljar));
      teikn();
      melding("Avtalen er lagret og lastet ned til kalenderen din.");
    });

  const lagreOppfolging = $("#lagreOppfolging");
  if (lagreOppfolging)
    lagreOppfolging.addEventListener("click", async () => {
      const frist = $("#byttFrist").value;
      const notat = $("#nyttNotat").value.trim();
      const nySeljar = $("#byttSeljar") ? $("#byttSeljar").value : l.seljarId;
      const hendingar = [];
      if (nySeljar !== l.seljarId) {
        const navn = (app.seljarar.find((s) => s.id === nySeljar) || {}).navn || "felles innboks";
        hendingar.push("Flyttet til " + navn + ".");
      }
      if (notat) hendingar.push(notat);
      await lagreLead(
        l,
        {
          oppfolgingFrist: frist ? new Date(frist + "T09:00:00").toISOString() : null,
          seljarId: nySeljar || null,
        },
        hendingar
      );
      teikn();
      melding("Lagret.");
    });

  const sprosseknapp = $("#opneSprosser");
  if (sprosseknapp) sprosseknapp.addEventListener("click", () => opneSprossetilbod(l));

  const terrasseknapp = $("#opneTerrasse");
  if (terrasseknapp) terrasseknapp.addEventListener("click", () => opneTerrassetilbod(l));

  const samlaknapp = $("#samlaTilbod");
  if (samlaknapp) samlaknapp.addEventListener("click", () => visSamlaTilbod(l));

  const apneSkjema = $("#apneSkjema");
  if (apneSkjema) apneSkjema.addEventListener("click", () => opneOrdreskjema(l));
  $$("#leadDetalj [data-apneordre]").forEach((b) =>
    b.addEventListener("click", () => {
      const o = app.ordrar.find((x) => x.id === b.dataset.apneordre);
      if (o) opneOrdreskjema(l, o);
    })
  );
}

// ---------------------------------------------------------------------------
// Nytt lead — manuell registrering
// ---------------------------------------------------------------------------
$("#nyttLead").addEventListener("click", opneNyttLead);

// Kjeldene for leads. Den faste lista er her. Hovudkontoret kan leggje til fleire utan å
// endre koden; dei blir lagra i settings/leadkilder, og alle seljarane les dei.
const VINDEX_KILDER_STANDARD = [
  "Ukjent", "Annonse", "DM", "Fabrikkbesøk", "Forhandler", "Internett", "Messe",
  "Tidligere kunde", "Via bekjente", "Telefon", "Kontaktskjema nett", "Finn.no",
  "Reklamasjon", "Reklamasjon Lys", "Stavik Feil", "Transportskade", "Gule hatter", "Kampanje",
];
let leadKilder = [];

async function lastLeadKilder() {
  leadKilder = [...VINDEX_KILDER_STANDARD];
  if (VINDEX_DEMOMODUS) return;
  try {
    const d = await fb.getDoc(fb.leadkilderDoc());
    if (d.exists()) {
      (d.data().liste || []).forEach((k) => {
        if (k && !leadKilder.some((x) => x.toLowerCase() === String(k).toLowerCase())) leadKilder.push(String(k));
      });
    }
  } catch (e) {
    console.warn("Fikk ikkje lest kjeldene for leads.", e);
  }
}

const kildeValg = () => leadKilder.map((k) => `<option value="${vindexT(k)}">${vindexT(k)}</option>`).join("");

function produktRadHtml() {
  return `<div class="knapperad nlProduktrad" style="margin-bottom:.4rem">
    <select class="nlProd" style="flex:1">${VINDEX_PRODUKT.map((p) => `<option value="${p.id}">${vindexT(p.navn)}</option>`).join("")}</select>
    <input class="nlMeng" type="number" min="0" step="0.5" placeholder="Omfang" style="width:7rem">
    <button class="btn btn-ghost btn-sm nlFjern" type="button">Fjern</button>
  </div>`;
}

/** Legg til ein ny kjelde. Berre hovudkontoret kan lagre han, fordi settings er låst for andre. */
async function lagreNyKilde() {
  const feil = $("#nlFeil");
  const vis = (tekst) => { feil.textContent = tekst; feil.classList.remove("hidden"); };
  const navn = $("#nlNyKilde").value.trim().replace(/\s+/g, " ");
  if (navn.length < 2) return vis("Skriv navnet på den nye kilden.");
  if (leadKilder.some((k) => k.toLowerCase() === navn.toLowerCase())) return vis("Kilden finst allereie.");
  try {
    if (!VINDEX_DEMOMODUS) {
      const d = await fb.getDoc(fb.leadkilderDoc());
      const liste = d.exists() ? (d.data().liste || []) : [];
      await fb.setDoc(fb.leadkilderDoc(), { liste: [...liste, navn] }, { merge: true });
    }
  } catch (err) {
    console.error(err);
    return vis("Kunne ikke lagre kilden. Prøv igjen.");
  }
  leadKilder.push(navn);
  $("#nlKilde").insertAdjacentHTML("beforeend", `<option value="${vindexT(navn)}">${vindexT(navn)}</option>`);
  $("#nlKilde").value = navn;
  $("#nlNyKilde").value = "";
  $("#nlNyKildeBoks").classList.add("hidden");
  feil.classList.add("hidden");
}

async function opneNyttLead() {
  await lastLeadKilder();
  const innhald = `
    <p class="hint">Leads fra nettsiden kommer inn automatisk. Her legger du inn dem som
      kommer på telefon, e-post, messe eller ved besøk — de fordeles på samme måte.</p>

    <!-- Så lenge den gamle nettsiden er i drift, kommer forespørslene som
         e-post. Lim inn hele e-posten her, så leser verktøyet ut feltene i
         stedet for at noen skal skrive dem inn på nytt. -->
    <details class="limboks" id="limBoks">
      <summary>Har du forespørselen som e-post? Lim den inn her</summary>
      <p class="hint mt-1">Kopier hele e-posten — også headere og signatur — og lim den inn.
        Verktøyet fyller ut det den finner, og du kontrollerer resten selv.</p>
      <textarea id="limTekst" style="min-height:120px;width:100%"
        placeholder="Navn: Ola Nordmann&#10;Telefon: 900 12 345&#10;Postnummer: 6440&#10;Melding: Ønsker tilbud på rekkverk, ca 20 meter"></textarea>
      <div class="btn-row mt-1">
        <button class="btn btn-sm" type="button" id="limLes">Les ut feltene</button>
        <span class="hint" id="limSvar"></span>
      </div>
    </details>

    <div class="feltrutenett mt-1">
      <div class="field"><label for="nlNavn">Navn *</label><input id="nlNavn" required></div>
      <div class="field"><label for="nlTelefon">Telefon *</label><input id="nlTelefon" type="tel"></div>
      <div class="field"><label for="nlEpost">E-post</label><input id="nlEpost" type="email"></div>
      <div class="field brei"><label for="nlAdresse">Adresse</label><input id="nlAdresse"></div>
      <div class="field"><label for="nlPostnr">Postnummer *</label><input id="nlPostnr" maxlength="4" inputmode="numeric">
        <p class="hint" id="nlDistrikt"></p></div>
      <div class="field"><label for="nlPoststed">Poststed</label><input id="nlPoststed"></div>
      <div class="field brei"><label>Produkt</label>
        <div id="nlProdukter">${produktRadHtml()}</div>
        <button class="btn btn-ghost btn-sm mt-1" type="button" id="nlLeggTilProdukt">+ Legg til produkt</button></div>
      <div class="field"><label for="nlKilde">Kilde *</label>
        <select id="nlKilde"><option value="">— velg kilde —</option>${kildeValg()}</select>
        ${erAdmin() ? `<button class="btn btn-ghost btn-sm mt-1" type="button" id="nlNyKildeVis">+ Ny kilde</button>
        <div class="hidden mt-1" id="nlNyKildeBoks"><input id="nlNyKilde" placeholder="Navn på ny kilde">
          <button class="btn btn-sm" type="button" id="nlNyKildeLagre">Legg til</button></div>` : ""}</div>
      <div class="field brei"><label for="nlKommentar">Kommentar</label><textarea id="nlKommentar" style="min-height:70px"></textarea></div>
      <div class="field brei"><label for="nlSeljar">Ansvarlig selger</label>
        <select id="nlSeljar">
          <option value="auto">Fordel automatisk ut fra postnummer</option>
          ${app.seljarar
            .filter((s) => s.rolle !== "lager" && !vindexErArkivert(s))
            .map((s) => `<option value="${s.id}"${s.id === app.brukar.uid ? " selected" : ""}>${vindexT(s.navn)}</option>`)
            .join("")}
        </select>
        <p class="hint">Standard er automatisk fordeling. Velg en selger for å overstyre.</p></div>
    </div>
    <p class="field-error hidden" id="nlFeil"></p>`;

  opneModal("Nytt lead", innhald, `
    <button class="btn btn-ghost" id="nlAvbryt">Avbryt</button>
    <button class="btn btn-accent" id="nlLagre">Registrer lead</button>`);

  // Vis distriktet med ein gong postnummeret er skrive inn.
  $("#nlPostnr").addEventListener("input", (e) => {
    const d = vindexFinnDistrikt(e.target.value);
    $("#nlDistrikt").textContent = d ? d.navn : "";
  });
  // Ein seljar som legg inn eit lead sjølv, tek det som regel sjølv.
  if (!erAdmin()) $("#nlSeljar").value = app.brukar.uid;

  $("#nlAvbryt").addEventListener("click", lukkModal);
  $("#nlLagre").addEventListener("click", lagreNyttLead);
  $("#limLes").addEventListener("click", lesInnLimtTekst);
  $("#nlLeggTilProdukt").addEventListener("click", () => $("#nlProdukter").insertAdjacentHTML("beforeend", produktRadHtml()));
  $("#nlProdukter").addEventListener("click", (e) => {
    const knapp = e.target.closest(".nlFjern");
    if (knapp && $$("#nlProdukter .nlProduktrad").length > 1) knapp.closest(".nlProduktrad").remove();
  });
  if ($("#nlNyKildeVis")) {
    $("#nlNyKildeVis").addEventListener("click", () => $("#nlNyKildeBoks").classList.toggle("hidden"));
    $("#nlNyKildeLagre").addEventListener("click", lagreNyKilde);
  }
}

/**
 * Les det som er limt inn, og fyll skjemaet.
 *
 * Vi skriv aldri over noko seljaren alt har fylt ut sjølv, og vi opprettar
 * ikkje leadet — skjemaet blir berre fylt, og han trykker «Registrer» sjølv.
 * Under står det kva som blei funne og kva som framleis manglar, slik at han
 * ser kva han godkjenner.
 */
function lesInnLimtTekst() {
  const tekst = $("#limTekst").value;
  const svar = $("#limSvar");
  if (tekst.trim().length < 10) {
    svar.textContent = "Lim inn e-posten først.";
    return;
  }

  const lest = vindexLesLead(tekst);
  const settOm = (id, verdi) => {
    const el = $(id);
    if (el && verdi && !el.value.trim()) el.value = verdi;
  };

  settOm("#nlNavn", lest.navn);
  settOm("#nlTelefon", lest.telefon);
  settOm("#nlEpost", lest.epost);
  settOm("#nlAdresse", lest.adresse);
  settOm("#nlPostnr", lest.postnr);
  settOm("#nlPoststed", lest.poststed);
  settOm("#nlKommentar", lest.kommentar);
  const forsteRad = $("#nlProdukter .nlProduktrad");
  if (forsteRad && lest.produktId && vindexProdukt(lest.produktId)) forsteRad.querySelector(".nlProd").value = lest.produktId;
  if (forsteRad && lest.mengde) forsteRad.querySelector(".nlMeng").value = lest.mengde;

  // Kjelda er kontaktskjema når leadet kom den vegen.
  $("#nlKilde").value = "Kontaktskjema nett";
  $("#nlDistrikt").textContent = lest.distrikt ? lest.distrikt.navn : "";

  const namn = {
    navn: "navn", telefon: "telefon", epost: "e-post", postnr: "postnummer",
    adresse: "adresse", poststed: "poststed", kommentar: "melding",
    produkt: "produkt", mengde: "omfang",
  };
  const funne = lest.funne.map((f) => namn[f] || f);
  svar.innerHTML = funne.length
    ? `Fant ${funne.join(", ")}.` +
      (lest.mangler.length
        ? ` <strong>Mangler ${lest.mangler.map((f) => namn[f]).join(" og ")}</strong> — fyll ut selv.`
        : " Kontroller feltene før du registrerer.")
    : "<strong>Fant ingenting å lese ut.</strong> Fyll ut feltene manuelt.";

  // Fokuset går til det første feltet som framleis er tomt, slik at seljaren
  // kan skrive vidare med ein gong.
  const tomt = ["#nlNavn", "#nlTelefon", "#nlPostnr"].find((id) => !$(id).value.trim());
  if (tomt) $(tomt).focus();
}

async function lagreNyttLead() {
  const feil = $("#nlFeil");
  const navn = $("#nlNavn").value.trim();
  const telefon = $("#nlTelefon").value.trim();
  const postnr = $("#nlPostnr").value.trim();
  const distrikt = vindexFinnDistrikt(postnr);

  if (navn.length < 2 || !telefon || !distrikt) {
    feil.textContent = "Navn, telefon og et gyldig norsk postnummer må fylles ut.";
    feil.classList.remove("hidden");
    return;
  }

  const kilde = $("#nlKilde").value;
  const produkter = $$("#nlProdukter .nlProduktrad").map((rad) => {
    const id = rad.querySelector(".nlProd").value;
    const p = vindexProdukt(id);
    return p ? {
      id,
      navn: p.navn,
      modellNavn: "",
      mengde: parseFloat(rad.querySelector(".nlMeng").value) || null,
      enhet: p.enhet,
      farge: VINDEX_FARGE.id,
      tilvalg: {},
    } : null;
  }).filter(Boolean);
  if (!kilde || !produkter.length) {
    feil.textContent = !kilde ? "Velg kilden for leadet." : "Legg til minst ett produkt.";
    feil.classList.remove("hidden");
    return;
  }
  const valtSeljar = $("#nlSeljar").value;
  const seljarId =
    valtSeljar === "auto"
      ? (vindexVelgSeljar(app.seljarar, distrikt.id) || {}).id || null
      : valtSeljar;

  const lead = {
    kilde,
    kunde: {
      navn,
      telefon,
      epost: $("#nlEpost").value.trim(),
      adresse: $("#nlAdresse").value.trim(),
      postnr,
      poststed: $("#nlPoststed").value.trim(),
      kommentar: $("#nlKommentar").value.trim(),
    },
    // `produkt` er det første produktet, slik lista over leads og kart har brukt det. Heile
    // lista ligg i `produkter`.
    produkt: produkter[0],
    produkter,
    montering: false,
    distriktId: distrikt.id,
    distriktNavn: distrikt.navn,
    seljarId,
    tildeltAutomatisk: valtSeljar === "auto",
    // Kven som skaffa saka. Ein lead seljaren registrerer sjølv, har han banka
    // opp — ein som kjem gjennom bestillingsskjemaet, har selskapet skaffa.
    // Skiljet er det «egengenerert» på seljarkortet er rekna av.
    opphav: "selger",
    registrertAv: app.brukar.uid,
    status: "ny",
    samtykke: true,
    avtaler: [],
    tilbud: null,
    logg: [
      {
        tid: new Date().toISOString(),
        av: app.brukar.navn,
        tekst:
          `Registrert manuelt av ${vindexT(app.brukar.navn)} (${kilde}). ` +
          (seljarId ? "Tildelt " + ((app.seljarar.find((s) => s.id === seljarId) || {}).navn || seljarId) + "." : "Ingen selger dekker distriktet — lagt i felles innboks."),
      },
    ],
  };

  // Sjølve lagringa har si eiga feilmelding, og den viser kva Firebase svarte. Visinga
  // etterpå skal ikkje sjå ut som ei mislukka lagring, for då blir leadet lagra ein gong til.
  try {
    if (VINDEX_DEMOMODUS) {
      lead.id = "manuell-" + Date.now();
      // Manuelt registrerte leads har alltid overlevd sidelastinga i demoen.
      // Her blir dei berre lagra på same stad som før.
      try {
        const lagra = JSON.parse(localStorage.getItem("vindex_demo_leads") || "[]");
        lagra.unshift({ ...lead, opprettet: new Date().toISOString() });
        localStorage.setItem("vindex_demo_leads", JSON.stringify(lagra));
      } catch (e) { /* fullt eller privat vindauge */ }
    } else {
      const ref = await fb.addDoc(fb.leadsCol(), {
        ...lead,
        opprettet: fb.serverTimestamp(),
        statusEndret: fb.serverTimestamp(),
      });
      lead.id = ref.id;
    }
  } catch (err) {
    console.error("Lagring av lead feila:", err);
    const kode = err && (err.code || err.message) ? String(err.code || err.message) : "ukjend feil";
    feil.textContent = `Kunne ikkje lagre leadet (${kode}). Prøv igjen.`;
    feil.classList.remove("hidden");
    return;
  }

  lead.opprettet = new Date().toISOString();
  app.leads.unshift(lead);
  lukkModal();
  app.valtLead = lead.id;
  try {
    teikn();
  } catch (err) {
    // Leadet er lagra. Det er visinga som feila.
    console.error("Leadet er lagra, men visinga feila:", err);
  }
}

// ---------------------------------------------------------------------------
// Ordreskjema
// ---------------------------------------------------------------------------
function feltHtml(f, verdi, brei, produktId) {
  const v = verdi === undefined || verdi === null ? "" : String(verdi).replace(/"/g, "&quot;");
  const id = "of_" + f.id;
  let input;
  if (f.type === "omrade") input = `<textarea id="${id}" style="min-height:70px">${v}</textarea>`;
  else if (f.type === "valg") {
    // Vala kjem anten frå feltet sjølv eller frå prislista. Har prislista
    // ingenting å tilby for dette produktet, blir feltet eit skrivefelt —
    // seljaren skal aldri møte ei tom nedtrekksliste.
    const grupper = vindexFeltval(f, produktId);
    const val = (liste) =>
      liste
        .map((o) => `<option value="${o.id}"${String(o.id) === String(verdi) ? " selected" : ""}>${vindexT(o.navn)}</option>`)
        .join("");
    if (!grupper.length) input = `<input id="${id}" value="${v}">`;
    else
      input = `<select id="${id}"${f.register ? ` data-register="${f.register}"` : ""}><option value="">–</option>${grupper
        .map((g) => (g.navn ? `<optgroup label="${vindexT(g.navn)}">${val(g.val)}</optgroup>` : val(g.val)))
        .join("")}</select>`;
  } else if (f.type === "hogd") {
    // Standardhøgda skal stå der, ikkje berre synast. Er modellen valt og
    // høgda tom, fyller vi inn den vanlege — det er ni av ti ordrar, og
    // seljaren slepp eit tastetrykk han uansett ville teke.
    //
    // Talfeltet er fasiten: det er den `samleSkjema` les. Nedtrekkslista er ein
    // snarveg som skriv inn i det, og gøymer seg når seljaren vil ha ei høgd
    // som ikkje står i lista. Då kan dei to aldri kome i utakt.
    const hogd = hogdverdi(verdi, produktId);
    input = `${hogdvalHtml(id, f, hogd, produktId)}
      <input id="${id}" type="number" step="any" min="0" value="${hogd}"
        class="${erStandardhogd(hogd, f, produktId) ? "hidden" : ""}">`;
  } else if (f.type === "tal") input = `<input id="${id}" type="number" step="any" min="0" value="${v}">`;
  else input = `<input id="${id}" value="${v}">`;
  return `<div class="field ${brei || f.type === "omrade" ? "brei" : ""}">
    <label for="${id}">${vindexT(f.navn)}${f.enhet ? ` <span class="optional">(${f.enhet})</span>` : ""}</label>
    ${input}
    ${f.register === "modell" ? `<p class="hint modellspek" id="${id}_spek">${modellspekHtml(verdi)}</p>` : ""}
    ${f.hjelp ? `<p class="hint">${f.hjelp}</p>` : ""}
  </div>`;
}

/**
 * Det som skiller denne modellen fra naboen, rett under nedtrekkslisten.
 *
 * Stakittprofil, avstand mellom stakittene, maks c/c stolpe. Dette er det
 * kunden spør om mens selgeren har henne på telefonen, og det står ellers bare
 * i permen. Er ingen modell valgt, står linjen tom i stedet for å ta plass.
 */
function modellspekHtml(kode) {
  if (!kode || typeof vindexModelldetalj !== "function") return "";
  const d = vindexModelldetalj(kode);
  if (!d || !d.spesifikasjon.length) return "";
  return d.spesifikasjon.join(" · ");
}

/**
 * Kva høgder som skal stå i lista for dette feltet.
 *
 * Feltet veit kva modellfelt det høyrer til, og modellen avgjer om det er
 * rekkverkshøgder eller leveggshøgda som gjeld. Er ingen modell valt enno,
 * viser vi rekkverkshøgdene — det er det vanlegaste, og lista blir teikna på
 * nytt så snart modellen er valt.
 */
function hogdvalFor(f, modellkode) {
  return vindexHogdval(modellkode || "");
}

/**
 * Høgda feltet faktisk skal stå med.
 *
 * Er modellen kjend og høgda tom, blir standardhøgda for den familien fylt inn.
 * Er ingen modell valt enno, står feltet tomt — ei høgd utan modell er ikkje
 * noko produksjonen kan bruke, og skal ikkje sjå ut som eit svar.
 */
function hogdverdi(verdi, modellkode) {
  if (verdi !== "" && verdi !== undefined && verdi !== null) return String(verdi);
  return modellkode ? String(vindexHogdval(modellkode).normal) : "";
}

function erStandardhogd(verdi, f, modellkode) {
  if (verdi === "" || verdi === undefined || verdi === null) return true;
  return hogdvalFor(f, modellkode).standard.includes(Number(verdi));
}

function hogdvalHtml(id, f, verdi, modellkode) {
  const val = hogdvalFor(f, modellkode);
  const standard = erStandardhogd(verdi, f, modellkode);
  const valt = verdi === "" || verdi === undefined || verdi === null ? "" : String(verdi);
  return `<select id="${id}_val" data-hogdfor="${id}" data-modellfelt="${f.knytModell || ""}">
    ${valt === "" ? '<option value="" selected>–</option>' : ""}
    ${val.standard
      .map((h) => `<option value="${h}"${standard && String(h) === valt ? " selected" : ""}>${h} mm${
        h === val.normal ? " (standard)" : ""
      }</option>`)
      .join("")}
    <option value="egen"${standard || valt === "" ? "" : " selected"}>Egendefinert …</option>
  </select>`;
}

function tabellHtml(tabell, rader) {
  const eksisterande = rader && rader.length ? rader : [];
  const talRader = Math.max(eksisterande.length + 1, tabell.startRader);
  const rad = (i) => {
    const r = eksisterande[i] || {};
    return `<tr>${tabell.kolonner
      .map((kol) => {
        const id = `rad_${i}_${kol.id}`;
        const v = r[kol.id] === undefined ? (kol.id === "lnr" ? i + 1 : "") : String(r[kol.id]).replace(/"/g, "&quot;");
        if (kol.type === "valg")
          return `<td>${`<select id="${id}">${kol.val
            .map((o) => `<option value="${o.id}"${String(o.id) === String(r[kol.id] || "") ? " selected" : ""}>${vindexT(o.navn)}</option>`)
            .join("")}</select>`}</td>`;
        if (kol.type === "tal") return `<td><input id="${id}" type="number" step="any" min="0" value="${v}"></td>`;
        return `<td><input id="${id}" value="${v}"></td>`;
      })
      .join("")}</tr>`;
  };
  return `<div class="skjemaseksjon">
    <h3>${tabell.tittel}</h3>
    ${tabell.hjelp ? `<p class="hint">${tabell.hjelp}</p>` : ""}
    <div class="table-scroll" style="border:none">
      <table class="maltabell" data-rader="${talRader}" data-kolonner="${tabell.kolonner.map((k) => k.id).join(",")}">
        <thead><tr>${tabell.kolonner.map((k) => `<th style="min-width:${k.bredde || "5rem"}">${vindexT(k.navn)}${k.enhet ? " (" + k.enhet + ")" : ""}</th>`).join("")}</tr></thead>
        <tbody>${Array.from({ length: talRader }, (_, i) => rad(i)).join("")}</tbody>
      </table>
    </div>
    <div class="btn-row mt-1"><button class="btn btn-ghost btn-sm" id="leggTilRad">+ Legg til linje</button></div>
    ${tabell.id === "vindu" && !erLager() ? `<div id="sprossepris" class="mt-1">${sprosseprisHtml(rader)}</div>` : ""}
  </div>`;
}

/**
 * Prisen på sprossene, rekna ut av måla som alt står i tabellen.
 *
 * Dette er eit hjelpemiddel for seljaren, ikkje eit tilbod: lista er
 * veiledande, og prisen kan overstyrast i tilbodet. Difor står den her og
 * ikkje i prisfelta lenger nede.
 */
function sprosseprisHtml(rader) {
  const r = vindexSprossesum(rader);
  if (!r.linjer.length) return "";

  const rad = (l) =>
    l.utanforTabellen
      ? `<li><span>Linje ${l.nr}<br><span class="hint">${l.ruter} ruter — utenfor prislisten</span></span>
           <span class="mengde">Må prises manuelt</span></li>`
      : `<li><span>Linje ${l.nr}<br><span class="hint">${l.antall} stk · ${l.ruter} ruter · ${l.kolonne} ruter, ≤ ${l.rad} mm</span></span>
           <span class="mengde">${kr(l.einingspris)} × ${l.antall} = ${kr(l.sum)}</span></li>`;

  return `<div class="notice notice-info">
    <strong>Veiledende pris etter ${VINDEX_PRISLISTE.namn}</strong>
    <ul class="plukk-linjer mt-1">${r.linjer.map(rad).join("")}</ul>
    <p class="mb-0"><strong>Sum sprosser: ${vindexPrisTekst(r.netto)}</strong>${
      r.frakt ? ` · frakt ${r.stk} sprosser: ${vindexPrisTekst(r.frakt)}` : ""
    }${r.uavklart ? ` · ${r.uavklart} linje${r.uavklart > 1 ? "r" : ""} må prises manuelt` : ""}</p>
    <p class="hint mb-0">Prisen er veiledende — det er tilbudet som gjelder.</p>
  </div>`;
}

const ordrekladdnokkel = (lead) => "ordre:" + lead.id;

// ---------------------------------------------------------------------------
// Vedlegg på ordreseddelen
// ---------------------------------------------------------------------------
// Vedlegga blir haldne her medan skjemaet står ope, og lagra saman med ordren.
let ordrevedlegg = [];

/**
 * Send filen dit den skal.
 *
 * I drift går den til Firebase Storage, i ei mappe per ordre. I demo finst det
 * ingen server, og då blir den liggande som ein data-URL i nettlesaren — nok
 * til å prøve flyten, og den forlèt aldri maskina.
 */
async function lastOppVedlegg(id, blob, fil) {
  if (VINDEX_DEMOMODUS) return vindexLesSomDataUrl(blob);
  const endelse = (fil.name.match(/\.[a-z0-9]+$/i) || [""])[0];
  const ref = fb.ordreVedleggRef("utkast", id + endelse);
  await fb.uploadBytes(ref, blob, { contentType: fil.type });
  return await fb.getDownloadURL(ref);
}

function vedleggHtml(liste) {
  if (!liste.length)
    return `<p class="hint mb-0">Ingen vedlegg ennå. Skisser med mål og bilder av stedet
      gjør at produksjonen slipper å gjette.</p>`;
  return `<ul class="vedleggsliste">${liste
    .map(
      (v) => `<li>
        ${vindexErBilete(v) ? `<img src="${v.url}" alt="${vindexT(v.navn)}">` : `<span class="vedleggsikon">PDF</span>`}
        <span class="vedleggsnavn">${vindexT(v.navn)}<br>
          <span class="hint">${vindexFilstorleik(v.storleik)}${
            v.original > v.storleik ? " · krympet fra " + vindexFilstorleik(v.original) : ""
          }</span></span>
        <button class="btn btn-ghost btn-sm" data-slettvedlegg="${v.id}" aria-label="Fjern ${vindexT(v.navn)}">✕</button>
      </li>`
    )
    .join("")}</ul>`;
}

/**
 * Kva står att på ordreseddelen — vist medan seljaren fyller ut.
 *
 * Delelista dekkjer varene, men ikkje måla. Indikatoren tel ned medan felta
 * blir fylte, så seljaren ser at han nærmar seg i staden for å oppdage det
 * fyrst i bekreftelsen.
 */
function manglarHtml(skjema, felt, rader, fraTilbod) {
  const manglar = vindexOrdremanglar(skjema, felt, rader);
  const varsel = vindexOrdrevarsel(skjema, felt);
  const varselHtml = varsel
    .map(
      (v) => `<div class="notice notice-${v.alvor === "feil" ? "bad" : "warn"} mt-1">
        <strong>${v.alvor === "feil" ? "Dette går ikke:" : "Avvik:"}</strong> ${vindexT(v.tekst)}
        ${v.krevGodkjenning ? "<br>Du må godkjenne avviket når ordren sendes." : ""}
      </div>`
    )
    .join("");

  if (!manglar.length)
    return (
      (fraTilbod && !varsel.length
        ? `<div class="notice notice-good"><strong>Alt som trengs er fylt ut.</strong>
             Kontroller målene, så kan ordren sendes.</div>`
        : "") + varselHtml
    );

  return `<div class="notice notice-warn">
    <strong>${manglar.length} ting gjenstår før ordren kan sendes:</strong><br>
    ${manglar.map((m) => "• " + m).join("<br>")}
  </div>${varselHtml}`;
}

function opneOrdreskjema(lead, eksisterande) {
  const produktId = (lead.produkt || {}).id;
  const skjema = vindexSkjemaFor(produktId);
  let verdiar = (eksisterande && eksisterande.felt) || {};
  let rader = (eksisterande && eksisterande.rader) || [];

  // Ordreseddelen er det lengste skjemaet i verktøyet. Blir seljaren avbroten
  // midt i, skal han ikkje måtte måle opp på nytt. `frisk` er sett når vi opnar
  // skjemaet på nytt sjølve — då er verdiane i handa ferskare enn utkastet.
  ordrevedlegg = ((eksisterande && eksisterande.vedlegg) || []).slice();

  let kladdTid = null;
  if (!(eksisterande && eksisterande.frisk)) {
    const kladd = hentKladd(ordrekladdnokkel(lead));
    if (kladd) {
      verdiar = { ...verdiar, ...(kladd.data.felt || {}) };
      if ((kladd.data.rader || []).length) rader = kladd.data.rader;
      kladdTid = kladd.tid;
    }
  }
  const k = lead.kunde || {};

  // Ei rekkverksordre har 101 felt i åtte seksjonar, og dei aller fleste er
  // tomme: ein ordre er anten rekkverk med stolpar, eller ein port, eller
  // LED-lys — sjeldan alt. Står alle opne, må seljaren rulle forbi nitti felt
  // han ikkje skal fylle ut for å finne dei ti han skal.
  //
  // Difor: ein seksjon som har noko i seg står open, resten er slått saman med
  // ei linje som seier kor mange felt som ligg der. Ingenting er borte — alt er
  // eitt klikk unna — men skjemaet viser det ordren faktisk gjeld.
  //
  // Kjem ordren frå eit tilbod, er felta alt fylte ut frå delelista, og då
  // opnar akkurat dei seksjonane tilbodet nemner. Det er der «berre det som
  // skal plukkast» kjem frå: tilbodet veit det, skjemaet treng berre å lese det.
  const harInnhald = (s) =>
    s.felt.some((f) => {
      const v = verdiar[f.id];
      return v !== undefined && v !== null && v !== "" && v !== "0" && v !== 0;
    });

  const seksjonar = skjema.seksjonar
    .map((s) => {
      if (s.kunSeljar && erLager()) return "";
      const felt = `<div class="feltrutenett">${s.felt
        .map((f) => feltHtml(f, verdiar[f.id], false, f.type === "hogd" ? verdiar[f.knytModell] : produktId))
        .join("")}</div>`;

      // Alltid opne: den seljaren uansett må innom. Leveringsadressa og
      // bekreftelsane kan ikkje stå gøymde bak eit klikk.
      if (s.alltidOpen || harInnhald(s))
        return `<div class="skjemaseksjon ${s.kunSeljar ? "intern" : ""}">
          <h3>${s.tittel}</h3>
          ${s.hjelp ? `<p class="hint">${s.hjelp}</p>` : ""}
          ${felt}
        </div>`;

      return `<details class="skjemaseksjon samanslegen ${s.kunSeljar ? "intern" : ""}">
        <summary>
          <span class="seksjonsnamn">${vindexT(s.tittel)}</span>
          <span class="hint">${s.felt.length} felt · ingenting fylt ut</span>
        </summary>
        ${s.hjelp ? `<p class="hint">${s.hjelp}</p>` : ""}
        ${felt}
      </details>`;
    })
    .join("");

  const innhald = `
    <div id="ordreskjema">
    ${
      kladdTid
        ? `<div class="notice notice-info">
             <strong>Fortsetter der du slapp.</strong> Det du hadde fylt ut ble lagret
             ${sidanTekst(kladdTid)}, og er hentet fram igjen.
             <button class="btn btn-ghost btn-sm mt-1" id="ofForkast">Forkast og start på nytt</button>
           </div>`
        : ""
    }
    <div class="notice notice-info">
      <strong>${vindexT(k.navn)}</strong> · ${[k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ")}
      · ${vindexT(k.telefon)} ${k.epost ? "· " + k.epost : ""}<br>
      Selger: ${(app.seljarar.find((s) => s.id === lead.seljarId) || {}).navn || app.brukar.navn}
    </div>
    ${skjema.standardar ? `<div class="notice notice-warn"><strong>Standarder:</strong> ${skjema.standardar.join(" · ")}</div>` : ""}
    ${skjema.tabell ? tabellHtml(skjema.tabell, rader) : ""}
    <div id="ordreManglar">${manglarHtml(skjema, verdiar, rader, eksisterande && eksisterande.fraTilbod)}</div>
    <div class="skjemaseksjon no-print" id="vedleggsseksjon">
      <h3>Skisser og bilder</h3>
      <p class="hint">Legg ved håndtegningen fra befaringen, foto av stedet eller en PDF.
        En skisse med mål på sier mer enn tre avsnitt i kommentarfeltet — og produksjonen
        slipper å ringe. Bilder krympes automatisk før de sendes.</p>
      <div class="btn-row">
        <label class="btn btn-ghost btn-sm" for="ofVedlegg">+ Legg ved bilde eller PDF</label>
        <input id="ofVedlegg" type="file" accept="image/*,application/pdf" multiple class="hidden">
        <span class="hint" id="ofVedleggStatus"></span>
      </div>
      <div id="ofVedleggListe" class="mt-1">${vedleggHtml(ordrevedlegg)}</div>
    </div>
    ${seksjonar}
    ${skjema.vilkar ? `<p class="hint">${skjema.vilkar}</p>` : ""}
    <p class="hint">Alt du fyller ut blir husket underveis, også om du lukker vinduet.</p>
    </div>`;

  opneModal(skjema.navn, innhald, `
    <span class="spacer hint">${
       eksisterande && eksisterande.id
         ? "Ordre " + vindexT(eksisterande.id)
         : "Ikke sendt til bestilling ennå"
     }</span>
    <button class="btn btn-ghost" id="ofLukk">Lukk</button>
    <button class="btn" id="ofSkrivUt">Skriv ut</button>
    <button class="btn btn-accent" id="ofBekreft">Kontroller og send til bestilling</button>`);

  const leggTil = $("#leggTilRad");
  if (leggTil)
    leggTil.addEventListener("click", () => {
      const data = samleSkjema(skjema);
      opneOrdreskjema(lead, {
        ...(eksisterande || {}),
        felt: data.felt,
        rader: data.rader.concat([{}]),
        frisk: true,
      });
    });

  // Spesifikasjonen under modellfeltet skal følgje valet. Lyttaren heng på
  // sjølve nedtrekkslista, som blir laga på nytt kvar gong dialogen opnar —
  // då forsvinn den med elementet, og kan ikkje overleve inn i neste dialog.
  $$("#modalInnhald select[data-register=\"modell\"]").forEach((sel) => {
    const spek = document.getElementById(sel.id + "_spek");
    if (spek) sel.addEventListener("change", () => (spek.textContent = modellspekHtml(sel.value)));

    // Modellen avgjer kva høgder som finst. Byter seljaren frå rekkverk til
    // levegg, skal høgdelista følgje med — og standardhøgda settast, men berre
    // når feltet er tomt eller står på den førre standarden. Ei høgd nokon har
    // skrive med vilje skal ingen overskrive.
    const hogdVeljar = document.querySelector(`select[data-modellfelt="${sel.id.replace("of_", "")}"]`);
    if (!hogdVeljar) return;
    const hogdFelt = document.getElementById(hogdVeljar.dataset.hogdfor);
    sel.addEventListener("change", () => {
      const val = vindexHogdval(sel.value);
      const naa = hogdFelt.value;
      const varStandard = naa === "" || [900, 1000, 1100, 1300, 1800].includes(Number(naa));
      const ny = varStandard ? String(val.normal) : naa;

      hogdVeljar.innerHTML = val.standard
        .map((h) => `<option value="${h}"${String(h) === ny ? " selected" : ""}>${h} mm${
          h === val.normal ? " (standard)" : ""
        }</option>`)
        .join("") + `<option value="egen"${val.standard.includes(Number(ny)) ? "" : " selected"}>Egendefinert …</option>`;

      hogdFelt.value = ny;
      hogdFelt.classList.toggle("hidden", val.standard.includes(Number(ny)));
      hogdFelt.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  // Nedtrekkslista for høgd skriv inn i talfeltet. «Egendefinert» viser
  // talfeltet i staden for å gøyme det.
  $$("#modalInnhald select[data-hogdfor]").forEach((veljar) => {
    const felt = document.getElementById(veljar.dataset.hogdfor);
    if (!felt) return;
    veljar.addEventListener("change", () => {
      if (veljar.value === "egen") {
        felt.classList.remove("hidden");
        felt.focus();
      } else {
        felt.value = veljar.value;
        felt.classList.add("hidden");
      }
      felt.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  // Prisboksen skal følgje måla medan dei blir skrivne. Vi teiknar berre boksen
  // på nytt, ikkje heile skjemaet — elles mistar seljaren markøren i feltet.
  const prisboks = $("#sprossepris");
  const maltabell = document.querySelector("table.maltabell");
  if (prisboks && maltabell)
    // Lyttaren heng på tabellen, ikkje på dialogen. Dialogen blir gjenbrukt av
    // tilbodet og bekreftelsen, og ein lyttar som overlever der ville rekne
    // sprossepris på felt som ikkje finst lenger.
    maltabell.addEventListener("input", () => {
      prisboks.innerHTML = sprosseprisHtml(samleSkjema(skjema).rader);
    });

  const lagreOrdrekladd = kladdlagrar(ordrekladdnokkel(lead), () => samleSkjema(skjema));
  const manglarboks = $("#ordreManglar");
  const oppdater = () => {
    lagreOrdrekladd();
    if (!manglarboks) return;
    const no = samleSkjema(skjema);
    manglarboks.innerHTML = manglarHtml(skjema, no.felt, no.rader, eksisterande && eksisterande.fraTilbod);
  };
  $("#ordreskjema").addEventListener("input", oppdater);
  $("#ordreskjema").addEventListener("change", oppdater);

  const vedleggsliste = $("#ofVedleggListe");
  const vedleggsstatus = $("#ofVedleggStatus");
  const teiknVedlegg = () => {
    vedleggsliste.innerHTML = vedleggHtml(ordrevedlegg);
    $$("#ofVedleggListe [data-slettvedlegg]").forEach((b) =>
      b.addEventListener("click", () => {
        ordrevedlegg = ordrevedlegg.filter((v) => v.id !== b.dataset.slettvedlegg);
        teiknVedlegg();
      })
    );
  };
  teiknVedlegg();

  $("#ofVedlegg").addEventListener("change", async (e) => {
    const filer = Array.from(e.target.files || []);
    e.target.value = "";                       // same fil skal kunne veljast igjen
    for (const fil of filer) {
      vedleggsstatus.textContent = `Legger ved ${fil.name} …`;
      try {
        ordrevedlegg.push(await vindexLagVedlegg(fil, lastOppVedlegg));
        vedleggsstatus.textContent = "";
      } catch (err) {
        console.error(err);
        vedleggsstatus.textContent = `${fil.name}: ${err.message}`;
      }
      teiknVedlegg();
    }
  });

  const forkastOrdre = $("#ofForkast");
  if (forkastOrdre)
    forkastOrdre.addEventListener("click", () => {
      slettKladd(ordrekladdnokkel(lead));
      opneOrdreskjema(lead, eksisterande ? { ...eksisterande, frisk: true } : null);
    });

  // Som i tilbodet: å lukke vinduet kastar ingenting.
  $("#ofLukk").addEventListener("click", lukkModal);
  $("#ofSkrivUt").addEventListener("click", () =>
    skrivUtDialog("Ordreseddel", lead.kunde || {}, skjema.kort));
  $("#ofBekreft").addEventListener("click", () => bekreftOrdre(lead, skjema, eksisterande, produktId));
}

/** Les alle felt og tabellrader ut av det opne ordreskjemaet. */
function samleSkjema(skjema) {
  const felt = {};
  skjema.seksjonar.forEach((s) =>
    s.felt.forEach((f) => {
      const el = document.getElementById("of_" + f.id);
      if (!el) return;
      const v = el.value.trim();
      if (v !== "") felt[f.id] = f.type === "tal" ? parseFloat(v) : v;
    })
  );

  const rader = [];
  const tab = document.querySelector("table.maltabell");
  if (tab && skjema.tabell) {
    const talRader = parseInt(tab.dataset.rader, 10) || 0;
    for (let i = 0; i < talRader; i++) {
      const rad = {};
      let harInnhald = false;
      skjema.tabell.kolonner.forEach((kol) => {
        const el = document.getElementById(`rad_${i}_${kol.id}`);
        if (!el) return;
        const v = el.value.trim();
        rad[kol.id] = v;
        // L.nr er førehandsutfylt, så den åleine tel ikkje som innhald.
        if (v !== "" && kol.id !== "lnr") harInnhald = true;
      });
      if (harInnhald) rader.push(rad);
    }
  }
  return { felt, rader };
}

// ---------------------------------------------------------------------------
// Bekreftelse før bestilling
// ---------------------------------------------------------------------------
function bekreftOrdre(lead, skjema, eksisterande, produktId) {
  const data = samleSkjema(skjema);
  const utkast = {
    skjemaId: skjema.id,
    produktId: produktId || (lead.produkt || {}).id,
    felt: data.felt,
    rader: data.rader,
    vedlegg: ordrevedlegg.slice(),
  };
  const { plukk, spesial } = vindexPlukkliste(utkast);

  if (!plukk.length && !spesial.length) {
    alert("Ordreskjemaet er tomt. Fyll ut mål eller antall før du sender til bestilling.");
    return;
  }

  const liste = (tittel, linjer) =>
    linjer.length
      ? `<h3>${tittel}</h3><ul class="plukk-linjer">${linjer
          .map((l) => `<li><span>${vindexT(l.navn)}<br><span class="hint">${l.seksjon}</span></span><span class="mengde">${l.verdi} ${l.enhet}</span></li>`)
          .join("")}</ul>`
      : "";

  const k = lead.kunde || {};
  const manglar = vindexOrdremanglar(skjema, data.felt, data.rader);
  const varsel = vindexOrdrevarsel(skjema, data.felt);
  const feil = varsel.filter((v) => v.alvor === "feil");
  const avvik = varsel.filter((v) => v.krevGodkjenning);
  opneModal(
    "Siste kontroll før ordren sendes",
    `${
      feil.length
        ? `<div class="notice notice-bad">
             <strong>Ordren kan ikke sendes slik den står:</strong><br>
             ${feil.map((v) => "• " + v.tekst).join("<br>")}<br>
             <span class="hint">Dette er en produksjonsgrense, ikke en vurdering — rett målet
               i skjemaet.</span>
           </div>`
        : ""
    }
    ${
      manglar.length
        ? `<div class="notice notice-bad">
             <strong>${manglar.length} ting er ikke fylt ut:</strong><br>
             ${manglar.map((m) => "• " + m).join("<br>")}<br>
             <span class="hint">Du kan sende likevel, men da må du bekrefte at det er med vilje.</span>
           </div>`
        : ""
    }
     <div class="notice notice-warn">
       <strong>Les gjennom før du sender.</strong> Alt som er produsert etter mål er
       spesialproduksjon og kan ikke returneres — det omfattes av forbrukerkjøpslovens
       regler om tilvirkningskjøp.
     </div>
     <dl class="detail" style="border:none;padding:0;box-shadow:none">
       <dt>Kunde</dt><dd>${vindexT(k.navn)} · ${vindexT(k.telefon)}</dd>
       <dt>Leveringsadresse</dt><dd>${data.felt.leveringsadresse || [k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ")}</dd>
       <dt>Selger</dt><dd>${vindexT(app.brukar.navn)}</dd>
       <dt>Skjema</dt><dd>${skjema.kort}</dd>
     </dl>
     ${liste("Spesialprodusert — går til produksjon", spesial)}
     ${liste("Lagervare — går til plukk", plukk)}
     ${
       ordrevedlegg.length
         ? `<h3>Vedlegg som følger ordren</h3>${vedleggHtml(ordrevedlegg).replace(/<button[^>]*>✕<\/button>/g, "")}`
         : `<p class="hint">Ingen skisser eller bilder er lagt ved.</p>`
     }
     ${
       avvik.length
         ? `<div class="notice notice-warn mt-1">
              <strong>Avvik som må godkjennes:</strong><br>
              ${avvik.map((v) => "• " + v.tekst).join("<br>")}
            </div>
            <label class="avkryssrad mt-1">
              <input type="checkbox" id="bkAvvik">
              <span><strong>Jeg godkjenner avviket</strong> og har informert kunden om at
                høyden er lavere enn normal rekkverkshøyde.</span>
            </label>`
         : ""
     }
     <div class="field mt-2">
       <label class="avkryssrad">
         <input type="checkbox" id="bkMal">
         <span>Jeg har kontrollert alle mål mot kundens oppgitte mål og skisse.</span>
       </label>
       <label class="avkryssrad mt-1">
         <input type="checkbox" id="bkRiktig">
         <span><strong>Jeg bekrefter at ordren er riktig og kan settes i produksjon.</strong>${
           manglar.length ? " Det som mangler ovenfor er utelatt med vilje." : ""
         }</span>
       </label>
       <label class="avkryssrad mt-1">
         <input type="checkbox" id="bkKunde">
         <span>Kunden har selv oppgitt målene på eget ansvar.</span>
       </label>
     </div>
     <p class="field-error hidden" id="bkFeil"></p>`,
    `<button class="btn btn-ghost" id="bkTilbake">Tilbake til skjemaet</button>
     <button class="btn btn-accent" id="bkSend">Send til bestilling</button>`
  );

  $("#bkTilbake").addEventListener("click", () => opneOrdreskjema(lead, { ...utkast, frisk: true }));
  $("#bkSend").addEventListener("click", async () => {
    // Rydd vekk feilmeldinga frå førre forsøk. Utan dette blir «Du må bekrefte
    // at målene er kontrollert» ståande raudt etter at haken er sett, og peikar
    // på noko som er i orden medan den verkelege feilen står ein annan stad.
    $("#bkFeil").classList.add("hidden");

    // To hakar, ikkje éin: den eine seier at måla er kontrollerte, den andre at
    // ordren kan setjast i produksjon. Det er to ulike vurderingar, og den siste
    // er den som ikkje kan gjerast om.
    const stopp = varsel.some((v) => v.alvor === "feil")
      ? "Målet må rettes før ordren kan sendes."
      : !$("#bkMal").checked
      ? "Du må bekrefte at målene er kontrollert."
      : avvik.length && !$("#bkAvvik").checked
      ? "Du må godkjenne avviket fra normal rekkverkshøyde."
      : !$("#bkRiktig").checked
      ? "Du må bekrefte at ordren er riktig før den kan sendes til produksjon."
      : "";
    if (stopp) {
      $("#bkFeil").textContent = stopp;
      $("#bkFeil").classList.remove("hidden");
      return;
    }
    await lagreOrdre(lead, skjema, utkast, {
      kundeOppgittMal: $("#bkKunde").checked ? "ja" : "nei",
      bekreftaRiktig: true,
      manglaVedSending: manglar,
      // Avviket blir ståande på ordren. Ringer kunden om eit halvt år og lurer
      // på kvifor rekkverket er lågt, skal svaret finnast.
      godkjentAvvik: avvik.length ? avvik.map((v) => v.tekst.replace(/\s+/g, " ").trim()) : null,
    }, eksisterande);
  });
}

/**
 * Fjern undefined før noko blir sendt til Firestore.
 *
 * Firestore avviser heile skrivinga om eitt einaste felt er undefined, og
 * feilmeldinga nemner ikkje kva felt det var. Eit manglande namn på brukaren —
 * til dømes fordi seljardokumentet har «Navn» med stor N, som JavaScript ikkje
 * kjenner att — tek då med seg heile ordren i fallet.
 *
 * Her blir dei skorne bort, slik at det som kan lagrast blir lagra.
 */
function utanUdefinerte(o) {
  if (Array.isArray(o)) return o.map(utanUdefinerte);
  if (o && typeof o === "object" && !(o instanceof Date)) {
    const ut = {};
    Object.entries(o).forEach(([k, v]) => {
      if (v !== undefined) ut[k] = utanUdefinerte(v);
    });
    return ut;
  }
  return o;
}

/**
 * Kvittering etter at ordren er sendt.
 *
 * Før lukka vindauget seg berre. Seljaren sat att utan ordrenummer, utan å vite
 * om den gjekk til produksjon eller til plukk, og utan noko å vise til om
 * kunden ringjer. «Det står i verktøyet» er eit dårleg svar når du sit i bilen.
 *
 * E-post kjem når Vindex har ein avsendar å sende frå. Til då gjer denne to
 * ting utan server: ho seier kva som skjedde, og ho let seljaren sende seg
 * sjølv eit samandrag frå sitt eige e-postprogram.
 */
function visKvittering(ordre, lead, { harSpesial, harPlukk }) {
  const k = lead.kunde || {};
  const { plukk, spesial } = vindexPlukkliste(ordre);
  const linjer = spesial.concat(plukk);

  const vegen = harSpesial
    ? "Den går til <strong>produksjon</strong> — noe skal lages etter mål."
    : harPlukk
    ? "Den går til <strong>plukk på lager</strong> — alt er lagervare."
    : "Den er <strong>bekreftet</strong>.";

  opneModal(
    "Ordren er sendt",
    `<div class="notice notice-good">
       <strong>Ordre ${vindexT(ordre.id)}</strong> er lagret. ${vegen}
     </div>
     ${
       // Beholdningen blir trukket fra delelisten, for det er der artikkel-
       // numrene står. Er ordren fylt ut rett i skjemaet uten en deleliste,
       // finnes det ingen numre å trekke fra — og da skal det stå her, ikke
       // oppdages på lageret om tre uker.
       Object.keys(ordre.lagerreservert || {}).length
         ? ""
         : `<div class="notice notice-warn">Ingenting ble reservert på lageret — denne
              ordren har ingen deleliste med artikkelnumre. Hovedkontoret må føre uttaket
              manuelt.</div>`
     }
     <dl class="saksfakta">
       <div><dt>Kunde</dt><dd>${vindexT(k.navn) || "—"}</dd></div>
       <div><dt>Levering</dt><dd>${vindexT(
         [k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ") || "—"
       )}</dd></div>
       <div><dt>Bekreftet av</dt><dd>${vindexT((ordre.bekrefta || {}).av || "—")}</dd></div>
       <div><dt>Dato</dt><dd>${datoTekst(ordre.opprettet)}</dd></div>
     </dl>
     ${
       linjer.length
         ? `<h3 class="mt-2">Dette er bestilt</h3>
            <ul class="kvitteringsliste">
              ${linjer
                .map(
                  (l) =>
                    `<li><span>${vindexT(l.navn)}</span><span class="mengde">${vindexT(
                      String(l.verdi)
                    )} ${vindexT(l.enhet || "")}</span></li>`
                )
                .join("")}
            </ul>`
         : ""
     }
     <p class="hint mt-2">Saken står nå som solgt, og ordren ligger under «Ordre».</p>`,
    `<button class="btn btn-ghost" id="kvitteringMail">Send meg et sammendrag</button>
     <button class="btn btn-ghost" id="kvitteringSkriv">Skriv ut</button>
     <button class="btn" id="kvitteringLukk">Ferdig</button>`
  );

  $("#kvitteringLukk").addEventListener("click", lukkModal);
  $("#kvitteringSkriv").addEventListener("click", () =>
    skrivUtDialog("Ordrebekreftelse", lead.kunde || {})
  );

  // mailto har ei praktisk lengdegrense i fleire e-postprogram, så dette er
  // eit samandrag og ikkje heile ordreseddelen. Den fulle seddelen står i
  // verktøyet, og lenka under peikar dit.
  $("#kvitteringMail").addEventListener("click", () => {
    const tekst = [
      `Ordre ${ordre.id}`,
      ``,
      `Kunde:    ${k.navn || "—"}`,
      `Levering: ${[k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ") || "—"}`,
      `Sendt:    ${datoTekst(ordre.opprettet)}`,
      `Status:   ${harSpesial ? "Til produksjon" : harPlukk ? "Til plukk" : "Bekreftet"}`,
      ``,
      `Bestilt:`,
      ...linjer.map((l) => `  - ${l.navn}: ${l.verdi} ${l.enhet || ""}`.trimEnd()),
      ``,
      `Hele ordreseddelen ligger i salgsverktøyet.`,
    ].join("\n");

    const adresse = (app.brukar || {}).epost || "";
    location.href =
      `mailto:${encodeURIComponent(adresse)}` +
      `?subject=${encodeURIComponent("Ordre " + ordre.id + " — " + (k.navn || "kunde"))}` +
      `&body=${encodeURIComponent(tekst)}`;
  });
}

async function lagreOrdre(lead, skjema, utkast, bekreftelse, eksisterande) {
  const { harPlukk, harSpesial } = vindexPlukkliste(utkast);
  const ordre = {
    leadId: lead.id,
    skjemaId: skjema.id,
    // Produktet blir lagra saman med ordren, ikkje berre henta frå leadet.
    // Lageret opnar ordren lenge etter, og då må modell- og portnamna framleis
    // kunne slåast opp i rett del av prislista.
    produktId: utkast.produktId || (lead.produkt || {}).id || "",
    // Har ordren spesialproduksjon, går den til produksjon. Er alt lagervare,
    // går den rett til plukk.
    status: harSpesial ? "i_produksjon" : harPlukk ? "til_plukk" : "bekreftet",
    seljarId: lead.seljarId || app.brukar.uid,
    seljarNavn:
      (app.seljarar.find((s) => s.id === lead.seljarId) || app.brukar).navn ||
      app.brukar.epost ||
      "ukjent",
    kunde: lead.kunde,
    distriktNavn: lead.distriktNavn || "",
    felt: utkast.felt,
    rader: utkast.rader,
    vedlegg: utkast.vedlegg || [],
    // Den som stadfestar skal alltid ha eit namn på seg. Ordreseddelen er det
    // einaste sporet av kven som sende ordren i produksjon.
    bekrefta: {
      av: app.brukar.navn || app.brukar.epost || "ukjent",
      tid: new Date().toISOString(),
      ...bekreftelse,
    },
    // Kva ordren har reservert og kva den har teke ut. Blir den lagra på nytt
    // med to stolpar meir, skal det førast to — ikkje heile ordren om att.
    lagerreservert: (eksisterande && eksisterande.lagerreservert) || {},
    lagertrekk: (eksisterande && eksisterande.lagertrekk) || {},
  };

  // Vart ordren skriven før det eventuelt gjekk gale?
  let lagra = false;

  try {
    // Same avgjerd i demo og i drift. Sto ho ulikt, ville demoen gått fint
    // gjennom ein veg som feila i drift — og det var akkurat det som skjedde:
    // demogreina tolererte ein manglande id, produksjonsgreina ikkje.
    const oppdater = vindexErOppdatering(eksisterande);

    if (VINDEX_DEMOMODUS) {
      ordre.id = oppdater ? eksisterande.id : "ordre-" + Date.now();
      ordre.opprettet = new Date().toISOString();
      app.ordrar = app.ordrar.filter((o) => o.id !== ordre.id).concat([ordre]);
      demoLagreOrdre(ordre);
    } else if (oppdater) {
      await fb.updateDoc(fb.orderDoc(eksisterande.id), utanUdefinerte(ordre));
      ordre.id = eksisterande.id;
      ordre.opprettet = eksisterande.opprettet;
      app.ordrar = app.ordrar.map((o) => (o.id === ordre.id ? ordre : o));
    } else {
      const ref = await fb.addDoc(fb.ordersCol(), utanUdefinerte({ ...ordre, opprettet: fb.serverTimestamp() }));
      ordre.id = ref.id;
      ordre.opprettet = new Date().toISOString();
      app.ordrar.unshift(ordre);
    }

    // Frå og med her ER ordren lagra. Feilar noko under, er det saka som ikkje
    // vart oppdatert — ikkje ordren som mangla. Skiljet avgjer kva seljaren
    // skal gjere: «prøv igjen» på ei lagra ordre lagar ei ordre nummer to, og
    // då står same kunde med to like i produksjonskøen.
    lagra = true;

    await lagreLead(lead, { status: "solgt", ordreId: ordre.id }, [
      `Ordre ${ordre.id} bekreftet av ${vindexT(app.brukar.navn || app.brukar.epost || "ukjent")} og sendt til ${
        harSpesial ? "produksjon" : "plukk på lager"
      }.`,
    ]);

    // Ordren er lagra — då er det ikkje eit utkast lenger.
    slettKladd(ordrekladdnokkel(lead));

    await trekkFraaLager(ordre, lead);

    teikn();
    visKvittering(ordre, lead, { harSpesial, harPlukk });
  } catch (err) {
    console.error(err);
    // «Prøv igjen» er eit dårleg råd når det som feila kjem til å feile likt
    // neste gong. Difor står grunnen her: manglar seljaren rettar, er det
    // reglane som seier frå, og då skal det stå reglar — ikkje «prøv igjen».
    const kode = String((err && err.code) || "");
    const forklaring = lagra
      ? `Ordre ${ordre.id} ER lagret og går til produksjon, men saken ble ikke oppdatert. ` +
        "Ikke send på nytt — da blir det to like ordrer. Si fra til hovedkontoret."
      : kode.includes("permission-denied")
      ? "Databasen avviste ordren. Brukeren din mangler rettigheter — si fra til hovedkontoret."
      : kode.includes("unavailable") || kode.includes("network")
      ? "Fikk ikke kontakt med databasen. Sjekk nettet og prøv igjen — ordren ligger som utkast."
      : "Ordren ble ikke lagret.";
    const detalj = (err && err.message) || String(err);

    const boks = $("#bkFeil");
    if (boks) {
      boks.innerHTML = `<strong>${vindexT(forklaring)}</strong><br>
        <span class="hint">${vindexT(detalj)}</span>`;
      boks.classList.remove("hidden");
      boks.scrollIntoView({ block: "nearest" });
    } else {
      alert(forklaring + "\n\n" + detalj);
    }
  }
}

/**
 * Ein stadfesta ordre RESERVERER varene.
 *
 * Før tok den dei ut med ein gong. Det er ikkje det same: ein ordre som er
 * bekrefta i dag og henta om tre veker stod som ute av lageret heile tida,
 * og lageret viste færre varer enn det faktisk hadde på hylla.
 *
 * Nå skriv bekreftinga ein reservasjon. Saldoen står, men det tilgjengelege
 * går ned, så ingen sel det same to gonger. Ordrekontoret tek varene ut når
 * ordren blir sett «klar».
 *
 * Den køyrer ETTER at ordren er lagra, og med vilje: går lagerføringa gale,
 * står ordren likevel. Ein ordre som ikkje finst er eit problem for kunden;
 * ei rørsle som manglar er eit problem for lageret, og det siste kan rettast
 * i ro.
 *
 * Seljaren kan skrive desse rørslene, men ikkje lese dei. Han får gjere det
 * han allereie gjer — sende ein ordre — utan å sjå noko han ikkje ser i dag.
 */
async function trekkFraaLager(ordre, lead) {
  const linjer = ((typeof vindexRegnTilbod === "function"
    ? vindexRegnTilbod(lead.tilbud || {})
    : {}).linjer) || [];
  if (!linjer.length) return;

  // Varekortet gir lokasjonen, og seier kva som ikkje er lagervare. Det blir
  // henta her og ikkje ved innlogging: seljaren treng det éin gong, når han
  // stadfestar, og ikkje kvar gong han opnar verktøyet.
  let varer = {};
  if (!VINDEX_DEMOMODUS) {
    try {
      const snap = await fb.getDocs(fb.varerCol());
      snap.docs.forEach((d) => (varer[d.id] = { artnr: d.id, ...d.data() }));
    } catch (e) {
      // Utan varekortet veit vi ikkje kva som er samansett. Då ville 3010 blitt
      // ført som ein artikkel med eigen beholdning, så vi reserverer ingenting,
      // og seljaren får beskjed.
      console.warn("Fikk ikke hentet varekortene til lagerføringen.", e);
      melding("Ordren er bekreftet, men varene er ikke reservert i lageret. Si fra til lager.", "warn");
      return;
    }
  }

  const { rorsler, trekt } = vindexOrdrerorsler(linjer, ordre.lagerreservert || {}, varer, {
    ref: "Reservert til ordre " + ordre.id,
    ordreId: ordre.id,
    type: VINDEX_RESERVERT,
  });
  if (!rorsler.length) return;

  try {
    if (VINDEX_DEMOMODUS) {
      ordre.lagerreservert = trekt;
      // Ordren vart lagra før reknestykket fanst. Skriv vi den ikkje på nytt,
      // står det tomt i lageret — og neste lagring reserverer heile ordren om
      // att i staden for differansen.
      demoLagreOrdre(ordre);
      return;
    }
    for (const r of rorsler) await fb.addDoc(fb.lagerpostCol(), r);
    // Reknestykket blir lagra FØRST etter at rørslene er skrivne. Stoppar det
    // mellom, blir noko ført to gonger neste gong — synleg, og til å rette.
    // Motsett veg ville reservasjonen blitt ståande for alltid.
    await fb.updateDoc(fb.orderDoc(ordre.id), { lagerreservert: trekt });
    ordre.lagerreservert = trekt;
  } catch (e) {
    console.error("Fikk ikke reservert varene på lageret.", e);
    melding(
      `Ordre ${ordre.id} er lagret, men lagerbeholdningen ble ikke oppdatert. ` +
        "Si fra til hovedkontoret — ordren går som normalt.",
      "warn"
    );
  }
}

// ---------------------------------------------------------------------------
// Kalender
// ---------------------------------------------------------------------------
function teiknAgenda() {
  const mine = erAdmin() || erLager() ? app.leads : app.leads.filter((l) => l.seljarId === app.brukar.uid);
  const avtalar = vindexAgenda(mine, { fraDato: new Date(Date.now() - 12 * 3600000), dagarFram: 120 });

  if (!avtalar.length) {
    $("#agenda").innerHTML =
      '<p class="spinner">Ingen avtaler framover. Avtaler lager du nede på et lead.</p>';
    return;
  }

  // Grupper på dag, så agendaen les seg som ein kalender og ikkje ei liste.
  const dagar = new Map();
  avtalar.forEach((a) => {
    const nokkel = a.start.toISOString().slice(0, 10);
    if (!dagar.has(nokkel)) dagar.set(nokkel, []);
    dagar.get(nokkel).push(a);
  });

  $("#agenda").innerHTML = Array.from(dagar.entries())
    .map(([dag, liste]) => {
      const overskrift = new Date(dag).toLocaleDateString("nb-NO", {
        weekday: "long",
        day: "numeric",
        month: "long",
      });
      return `<div class="agendadag">
        <h3>${overskrift}</h3>
        ${liste
          .map((a) => {
            const k = a.lead.kunde || {};
            return `<div class="avtale ${a.type}">
              <span class="avtale-tid">${a.start.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}</span>
              <span>
                <span class="avtale-type">${a.typeNavn || a.type}</span><br>
                <strong>${vindexT(k.navn)}</strong> — ${vindexT((a.lead.produkt || {}).navn)}<br>
                ${a.stad || ""}${a.notat ? '<br><span class="hint">' + a.notat + "</span>" : ""}
              </span>
              <span class="avtale-handling no-print">
                ${k.telefon ? `<a class="btn btn-ghost btn-sm" href="tel:${String(k.telefon).replace(/\s/g, "")}">Ring</a>` : ""}
                <button class="btn btn-ghost btn-sm" data-agenda-ics="${a.lead.id}|${a.id}">Legg i telefonkalender</button>
                <button class="btn btn-ghost btn-sm" data-agenda-lead="${a.lead.id}">Åpne lead</button>
              </span>
            </div>`;
          })
          .join("")}
      </div>`;
    })
    .join("");

  $$("#agenda [data-agenda-ics]").forEach((b) =>
    b.addEventListener("click", () => {
      const [leadId, avtaleId] = b.dataset.agendaIcs.split("|");
      const lead = app.leads.find((l) => l.id === leadId);
      const avtale = lead && (lead.avtaler || []).find((a) => a.id === avtaleId);
      if (!avtale) return;
      const seljar = app.seljarar.find((s) => s.id === lead.seljarId) || app.brukar;
      vindexLastNedIcs(`vindex-${avtale.type}.ics`, vindexIcs(avtale, lead, seljar));
    })
  );
  $$("#agenda [data-agenda-lead]").forEach((b) =>
    b.addEventListener("click", () => {
      opneLead(b.dataset.agendaLead);
    })
  );
}

// ---------------------------------------------------------------------------
// Ordrekonto
// ---------------------------------------------------------------------------
function ordreKort(o, { visPlukkBerre = false } = {}) {
  // Vedlegga er ofte det viktigaste på ein ordre: ei skisse med mål. Difor skal
  // dei synast der ordren blir lest, ikkje berre der den blei laga.
  const { plukk, spesial } = vindexPlukkliste(o);
  const k = o.kunde || {};
  const skjema = vindexSkjema(o.skjemaId);
  const liste = (tittel, linjer) =>
    linjer.length
      ? `<h4 class="mt-1 mb-0">${tittel}</h4><ul class="plukk-linjer">${linjer
          .map((l) => `<li><span>${vindexT(l.navn)}<br><span class="hint">${l.seksjon}</span></span><span class="mengde">${l.verdi} ${l.enhet}</span></li>`)
          .join("")}</ul>`
      : "";

  return `<div class="ordrekort">
    <div class="ordrekort-topp">
      <div>
        <h3 class="mt-0 mb-0">${vindexT(k.navn)}</h3>
        <p class="hint">Ordre ${o.id} · ${skjema ? skjema.kort : o.skjemaId} ·
          bekreftet ${datoTekst(o.opprettet)} av ${(o.bekrefta || {}).av || "–"}</p>
      </div>
      <div class="btn-row no-print">
        <span class="tag tag-${o.status === "levert" ? "solgt" : "kontaktet"}">${vindexOrdrestatusNavn(o.status)}</span>
      </div>
    </div>
    <dl class="detail" style="border:none;padding:0;box-shadow:none;margin:0.75rem 0">
      <dt>Kontakt</dt><dd>${k.telefon ? `<a href="tel:${String(k.telefon).replace(/\s/g, "")}">${vindexT(k.telefon)}</a>` : "–"}
        ${k.epost ? ` · <a href="mailto:${vindexT(k.epost)}">${vindexT(k.epost)}</a>` : ""}</dd>
      <dt>Leveringsadresse</dt><dd>${(o.felt || {}).leveringsadresse || [k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ")}</dd>
      <dt>Selger</dt><dd>${o.seljarNavn || "–"}${o.distriktNavn ? " · " + o.distriktNavn : ""}</dd>
      <dt>Kunde oppgav målene</dt><dd>${(o.bekrefta || {}).kundeOppgittMal === "ja" ? "Ja" : "Nei"}</dd>
    </dl>
    ${visPlukkBerre ? "" : liste("Spesialprodusert — produksjon", spesial)}
    ${liste("Lagervare — plukk", plukk)}
    ${
      (o.vedlegg || []).length
        ? `<h4 class="mt-1 mb-0">Skisser og bilder</h4>
           ${vedleggHtml(o.vedlegg).replace(/<button[^>]*>✕<\/button>/g, "")}`
        : ""
    }
    <div class="btn-row mt-1 no-print">
      <select data-ordrestatus="${o.id}">
        ${VINDEX_ORDRESTATUSAR.map((s) => `<option value="${s.id}"${s.id === o.status ? " selected" : ""}>${vindexT(s.navn)}</option>`).join("")}
      </select>
      <button class="btn btn-ghost btn-sm" data-ordrelead="${o.leadId}">Åpne kunde</button>
    </div>
  </div>`;
}

function koplaOrdrekort(rot) {
  $$(rot + " [data-ordrestatus]").forEach((sel) =>
    sel.addEventListener("change", async () => {
      const o = app.ordrar.find((x) => x.id === sel.dataset.ordrestatus);
      if (!o) return;
      o.status = sel.value;
      if (!VINDEX_DEMOMODUS) await fb.updateDoc(fb.orderDoc(o.id), { status: sel.value });
      teikn();
    })
  );
  $$(rot + " [data-ordrelead]").forEach((b) =>
    b.addEventListener("click", () => {
      opneLead(b.dataset.ordrelead);
    })
  );
}

function teiknOrdrar() {
  const filter = $("#filterOrdrestatus").value;
  const liste = app.ordrar
    .filter((o) => !filter || o.status === filter)
    .filter((o) => erAdmin() || erLager() || o.seljarId === app.brukar.uid);

  $("#ordreListe").innerHTML = liste.length
    ? liste.map((o) => ordreKort(o)).join("")
    : '<p class="spinner">Ingen ordrer ennå. En ordre opprettes når du bekrefter et ordreskjema på et lead.</p>';
  koplaOrdrekort("#ordreListe");
}

function teiknPlukk() {
  const liste = app.ordrar
    .filter((o) => vindexPlukkliste(o).harPlukk && o.status !== "levert")
    .filter((o) => erAdmin() || erLager() || o.seljarId === app.brukar.uid);

  $("#plukkListe").innerHTML = liste.length
    ? liste.map((o) => ordreKort(o, { visPlukkBerre: true })).join("")
    : '<p class="spinner">Ingenting å plukke akkurat nå.</p>';
  koplaOrdrekort("#plukkListe");
}

// ---------------------------------------------------------------------------
// Admin: seljarar og distrikt
// ---------------------------------------------------------------------------
/** Eitt kort per person i apparatet, med distrikta som kan hakast av. */
/**
 * Skriv om den offentlege rutingtabellen (settings/ruting).
 *
 * Bestillingsskjemaet må kunne slå opp kven som eig eit distrikt utan å vere
 * innlogga. Difor speglar vi distrikt -> seljar-id i eit eige dokument som
 * berre inneheld id-ar, aldri namn, telefon eller e-post.
 */
async function byggRuting() {
  const ruting = {};
  VINDEX_DISTRIKT.forEach((d) => {
    const eigarar = app.seljarar
      .filter(
        (s) =>
          s.aktiv !== false &&
          !vindexErArkivert(s) &&
          s.rolle !== "lager" &&
          (s.distrikt || []).includes(d.id)
      )
      .map((s) => s.id);
    if (eigarar.length) ruting[d.id] = eigarar;
  });
  await fb.setDoc(fb.doc(fb.db, "settings", "ruting"), ruting);
}

// ---------------------------------------------------------------------------
// Årsak ved vunnen eller tapt sak
// ---------------------------------------------------------------------------
/**
 * Spør kvifor saka blei vunnen eller tapt, og lagrar det på leadet.
 * Svaret blir aggregert per fylke på kartet, og er det næraste vi kjem eit
 * ærleg bilete av kvifor kundane vel oss — eller lar vere.
 */
function sporGrunn(lead, nyStatus) {
  const grunnar = VINDEX_GRUNNAR[nyStatus] || [];
  const vunnen = nyStatus === "solgt";

  const avkryss = (namn, liste, valde) =>
    liste
      .map(
        (g) => `<label class="choice">
          <input type="checkbox" name="${namn}" value="${g.id}"${(valde || []).includes(g.id) ? " checked" : ""}>
          <span class="choice-title">${vindexT(g.navn)}</span>
        </label>`
      )
      .join("");

  opneModal(
    vunnen ? "Solgt — hva avgjorde?" : "Avslått — hva var årsaken?",
    `<p class="hint">Kryss av alt som spilte inn — det er sjelden bare én ting.
       Dette er det eneste stedet vi får vite hvorfor, og det havner i statistikken
       for ditt fylke og i hovedkontorets oversikt.</p>

     <h4 class="mt-1 mb-0">${vunnen ? "Hva avgjorde?" : "Hva var årsaken?"}</h4>
     <div class="choices mt-1" id="grunnValg">${avkryss("grunn", grunnar)}</div>

     <h4 class="mt-2 mb-0">Hvem konkurrerte vi mot?</h4>
     <p class="hint">Vet du det ikke, si det — «vet ikke» er et ærligere svar enn
       ingenting, og teller ikke som at vi var alene.</p>
     <div class="choices mt-1" id="konkValg">${avkryss("konkurrent", VINDEX_KONKURRENTAR)}</div>

     ${
       vunnen
         ? ""
         : `<h4 class="mt-2 mb-0">Hvem valgte de?</h4>
            <div class="field mt-1">
              <select id="grunnValde">
                <option value="">– vet ikke / ikke aktuelt</option>
                ${VINDEX_KONKURRENTAR.filter((k) => !k.eiKonkurrent)
                  .map((k) => `<option value="${k.id}">${vindexT(k.navn)}</option>`)
                  .join("")}
              </select>
            </div>`
     }

     <div class="field mt-2">
       <label for="grunnNotat">Utdyp <span class="optional">(valgfritt)</span></label>
       <input id="grunnNotat" placeholder="${vunnen ? "Hva var utslagsgivende?" : "Hvem tok jobben, og til hvilken pris?"}">
     </div>
     <p class="field-error hidden" id="grunnFeil">Velg minst én årsak.</p>`,
    `<button class="btn btn-ghost" id="grunnAvbryt">Avbryt</button>
     <button class="btn ${vunnen ? "btn-accent" : ""}" id="grunnLagre">${vunnen ? "Registrer salg" : "Registrer avslag"}</button>`
  );

  // «Ingen — vi var alene» og «vet ikke» utelukkar dei andre: det er ikkje eit
  // felt der ein både var åleine og møtte Kystgjerdet.
  $$('#konkValg input[name="konkurrent"]').forEach((boks) =>
    boks.addEventListener("change", () => {
      const einerad = (VINDEX_KONKURRENTAR.find((k) => k.id === boks.value) || {}).eiKonkurrent;
      if (!boks.checked) return;
      $$('#konkValg input[name="konkurrent"]').forEach((annan) => {
        if (annan === boks) return;
        const annanEinerad = (VINDEX_KONKURRENTAR.find((k) => k.id === annan.value) || {}).eiKonkurrent;
        if (einerad || annanEinerad) annan.checked = false;
      });
    })
  );

  $("#grunnAvbryt").addEventListener("click", lukkModal);
  $("#grunnLagre").addEventListener("click", async () => {
    const valde = $$('#grunnValg input[name="grunn"]:checked').map((i) => i.value);
    if (!valde.length) {
      $("#grunnFeil").classList.remove("hidden");
      return;
    }
    const konkurrentar = $$('#konkValg input[name="konkurrent"]:checked').map((i) => i.value);
    const valdeLeverandor = vunnen ? "" : ($("#grunnValde") || {}).value || "";

    const tilbakemelding = {
      grunnar: valde,
      konkurrentar,
      valdeLeverandor,
      kommentar: $("#grunnNotat").value.trim(),
      tid: new Date().toISOString(),
      av: app.brukar.navn,
    };

    const grunntekst = valde.map((g) => vindexGrunnNavn(nyStatus, g)).join(", ");
    const konktekst = konkurrentar.length
      ? " Mot: " + konkurrentar.map(vindexKonkurrentNavn).join(", ") + "."
      : "";
    const valdtekst = valdeLeverandor ? ` Kunden valgte ${vindexKonkurrentNavn(valdeLeverandor)}.` : "";

    await lagreLead(lead, { status: nyStatus, tilbakemelding }, [
      `${vunnen ? "Solgt" : "Avslått"} — ${grunntekst}` +
        (tilbakemelding.kommentar ? ": " + tilbakemelding.kommentar : "") + "." + konktekst + valdtekst,
    ]);
    lukkModal();
    teikn();
    if (vunnen) konfetti();
    melding(vunnen ? "Salg registrert. Godt jobbet." : "Avslag registrert.", vunnen ? "good" : "info");
  });
}

/** Kort feiring når ein sal blir registrert. Bevisst kort — 1,4 sekund. */
function konfetti() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const fargar = ["#b8862f", "#10495a", "#0f7a52", "#f7eeda", "#6fa3b5"];
  const boks = document.createElement("div");
  boks.className = "konfetti";
  boks.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 42; i++) {
    const bit = document.createElement("i");
    bit.style.left = Math.random() * 100 + "vw";
    bit.style.background = fargar[i % fargar.length];
    bit.style.setProperty("--dx", (Math.random() * 160 - 80).toFixed(0) + "px");
    bit.style.setProperty("--spin", (Math.random() * 720 + 180).toFixed(0) + "deg");
    bit.style.animationDelay = (Math.random() * 220).toFixed(0) + "ms";
    boks.appendChild(bit);
  }
  document.body.appendChild(boks);
  setTimeout(() => boks.remove(), 1900);
}

// ---------------------------------------------------------------------------
// Live oppdatering
// ---------------------------------------------------------------------------
/**
 * Held leads og ordrar i takt med databasen utan at seljaren må laste på nytt.
 * Det er dette som gjer produksjonskøen reelt live: legg ein kollega inn ein
 * ordre, flyttar køtalet seg her med det same.
 */
// Tilbod bygd på ei deleliste
// ---------------------------------------------------------------------------
// Seljaren set opp linjene sjølv. Summen blir rekna ut medan han skriv, og kan
// overstyrast med ein fast materiellpris — då blir linjene ståande som
// spesifikasjon, og differansen vist som avslag i staden for å bli gøymd.
//
// Ingenting av dette når kunden før seljaren trykker «Del med kunden». Eit
// halvferdig tilbod skal kunne ligge og modne.

/** Utkastet som blir redigert i dialogen. Held seg mellom omteikningane. */
let tilbodsutkast = null;
/** Sett når dialogen blei opna på eit uferdig utkast, så vi kan seie frå. */
let tilbodsutkastFraKladd = null;
let lagreTilbodskladd = () => {};

const tilbodskladdnokkel = (lead) => "tilbod:" + lead.id;

/**
 * Provisjonsruta — bare for selgeren som eier leadet.
 *
 * Den vises ikke for hovedkontoret, ikke for lageret, og aldri i noe som
 * forlater skjermen: `no-print` holder den utenfor utskrifter, og den finnes
 * verken i tilbudet kunden får, i e-postene eller i statistikken.
 *
 * Provisjon er en sak mellom selskapet og den enkelte. Det er lett å lekke ved
 * et uhell — en utskrift på pauserommet, en skjermdeling i et møte — og derfor
 * er ruta bygd for å forsvinne i alle de tilfellene, ikke bare se diskret ut.
 */
function provisjonsrute(lead, rekna) {
  // Lageret har ingen kundar og dermed ingen provisjon.
  if (erLager()) return "";
  // Ikkje min kunde, ikkje min provisjon. Denne eine linja gjer heile jobben,
  // og ho gjeld uansett rolle: ein daglig leder som står som ansvarleg seljar
  // har provisjon på saka som alle andre, og skal sjå si eiga. Det som skal
  // vere stengt er å sjå andre sin — og det er akkurat det ho stenger.
  if (lead.seljarId !== app.brukar.uid) return "";
  const harSprosser = ((lead.sprossetilbod || {}).rader || []).length > 0;
  if (!rekna.gyldig && !harSprosser) return "";

  const meg = app.seljarar.find((s) => s.id === app.brukar.uid) || app.brukar;
  const pr = vindexProvisjon(rekna, meg);
  if (!pr) return "";
  // Sprosser har sitt eige tilbod og ville elles falle heilt utanfor.
  const sp = vindexSprosseprovisjon(lead.sprossetilbod, meg);

  // Linjene som faktisk gir provisjon, samla per gruppe og rabattrinn. To
  // sprosselinjer med same rabatt er éin sats, og skal stå som éi linje — det
  // er satsen seljaren treng å sjå, ikkje kvar einskild vare.
  const perSats = new Map();
  pr.linjer
    .filter((l) => l.prosent)
    .forEach((l) => {
      const nokkel = l.gruppeId + "|" + l.trinn;
      const rad = perSats.get(nokkel) || {
        navn: l.gruppenavn, trinn: l.trinn, prosent: l.prosent, netto: 0, sum: 0,
      };
      rad.netto += l.netto;
      rad.sum += l.sum;
      perSats.set(nokkel, rad);
    });

  return `<details class="provisjon no-print mt-1">
    <summary>Din provisjon på dette salget</summary>
    <div class="tilbodsum tilbodsum-liten mt-1">
      ${Array.from(perSats.values())
        .sort((a, b) => b.sum - a.sum)
        .map(
          (r) => `<div><span>${vindexT(r.navn)}${
            r.trinn ? ` · ${String(r.trinn).replace(".", ",")} % rabatt` : " · listepris"
          } <span class="hint">${r.prosent} % av ${kr(r.netto)}</span></span><span>${kr(r.sum)}</span></div>`
        )
        .join("")}
      ${
        sp
          ? `<div><span>Sprosser${sp.trinn ? ` · ${String(sp.trinn).replace(".", ",")} % rabatt` : " · listepris"}
               <span class="hint">${
                 sp.manglarSats ? "mangler sats" : `${sp.prosent} % av ${kr(sp.netto)}`
               }</span></span><span>${sp.manglarSats ? "–" : kr(sp.sum)}</span></div>`
          : ""
      }
      ${
        pr.overTabellen
          ? `<div><span class="tekst-warn">${pr.overTabellen} linje${
              pr.overTabellen > 1 ? "r" : ""
            } over 35 % rabatt <span class="hint">gir ingen provisjon · ${kr(
              pr.overTabellenGrunnlag
            )}</span></span><span>0 kr</span></div>`
          : ""
      }
      ${
        pr.manglarSats
          ? `<div><span class="tekst-warn">${pr.manglarSats} linje${
              pr.manglarSats > 1 ? "r" : ""
            } mangler sats <span class="hint">${kr(pr.manglarGrunnlag)} ikke regnet</span></span><span>–</span></div>`
          : ""
      }
      ${
        pr.grunnlag.utanProvisjon
          ? `<div><span class="hint">Uten provisjon: glassklemmer, stålfot, hengsler og låser</span><span class="hint">${kr(
              pr.grunnlag.utanProvisjon
            )}</span></div>`
          : ""
      }
      ${pr.grunnlag.frakt ? `<div><span class="hint">Frakt — ikke provisjonsgrunnlag</span><span class="hint">${kr(pr.grunnlag.frakt)}</span></div>` : ""}
      ${pr.grunnlag.montering ? `<div><span class="hint">Montering — eget oppgjør</span><span class="hint">${kr(pr.grunnlag.montering)}</span></div>` : ""}
      <div class="total"><span>Provisjon</span><span>${kr(pr.sum + (sp ? sp.sum : 0))}</span></div>
    </div>
    <p class="hint mb-0">Satsen faller med rabatten du gir, og regnes av summen etter
      rabatt — rabatt koster deg to ganger. Over 35 % er det ingen provisjon.${
        pr.sjolvstendig ? " Satser for selvstendig forhandler." : ""
      } Vises bare for deg, og følger ikke med i tilbudet, e-poster, utskrifter eller
      noen rapport.</p>
  </details>`;
}

function opneTilbod(lead) {
  const t = lead.tilbud || {};
  tilbodsutkast = {
    linjer: (t.linjer && t.linjer.length ? t.linjer : [vindexTomTilbodslinje()]).map((l) => ({ ...l })),
    rabattProsent: t.rabattProsent || "",
    rabattKr: t.rabattKrOverstyring !== undefined ? (t.rabattKrOverstyring ?? "") : (t.rabattKr || ""),
    fastpris: t.fastpris || "",
    gyldigTil: t.gyldigTil || "",
    notat: t.notat || "",
    montering: {
      timar: (t.montering || {}).timar || "",
      reisetimar: (t.montering || {}).reisetimar || "",
      menn: (t.montering || {}).menn || "",
      fastsum: (t.montering || {}).fastsum || "",
      rabattProsent: (t.montering || {}).rabattProsent || "",
      etterAvtale: !!(t.montering || {}).etterAvtale,
    },
    frakt: {
      kjelde: (t.frakt || {}).kjelde || "seksjonar",
      seksjonar: (t.frakt || {}).seksjonar || "",
      sprosser: (t.frakt || {}).sprosser || "",
      manuell: (t.frakt || {}).manuell || "",
    },
    visLinjeprisar: t.visLinjeprisar !== false,
    visRabatt: t.visRabatt !== false,
  };

  // Låg det eit uferdig utkast igjen frå sist, tek vi opp tråden der. Er
  // tilbodet lagra etter at utkastet blei skrive, er utkastet forelda — då
  // gjeld det lagra tilbodet.
  const kladd = hentKladd(tilbodskladdnokkel(lead));
  const nyareEnnTilbodet = kladd && (!t.dato || new Date(kladd.tid) > new Date(t.dato));
  tilbodsutkastFraKladd = null;
  if (kladd && nyareEnnTilbodet) {
    tilbodsutkast = { ...tilbodsutkast, ...kladd.data };
    tilbodsutkastFraKladd = kladd.tid;
  } else if (kladd) {
    slettKladd(tilbodskladdnokkel(lead));
  }

  lagreTilbodskladd = kladdlagrar(tilbodskladdnokkel(lead), () => tilbodsutkast);
  teiknTilbodsdialog(lead);
}

/**
 * Seier frå om standardseksjonar i delelista.
 *
 * To ting seljaren treng å vite: kor mange løpemeter seksjonane utgjer — for
 * det er det kunden tenkjer i — og at prisen på ein standardseksjon er rekna
 * av meterprisen, ikkje henta frå ei standardliste. Den lista har vi ikkje
 * fått, og då skal det stå, ikkje gøymast bak eit tal som ser sikkert ut.
 */
function standardvarselHtml(r) {
  const std = r.linjer.filter((l) => l.navn && l.seksjonslengd);
  if (!std.length) return "";
  const meter = std.reduce((n, l) => n + (l.meter || 0), 0);
  return `<div class="notice notice-info mt-1">
    <strong>${std.length} linje${std.length > 1 ? "r" : ""} med standardseksjoner</strong>
    — til sammen ${String(Math.round(meter * 10) / 10).replace(".", ",")} løpemeter.
    De går til plukk på lager, ikke til produksjon, og tåler
    ${VINDEX_RABATTGRUPPER[1].maks} % rabatt mot ${VINDEX_RABATTGRUPPER[0].maks} % på
    seksjoner etter mål.
    <br><span class="hint">Prisen er regnet som meterpris × lengde. Prislisten for
    2026 oppgir ikke egen pris på standardseksjoner — får vi den, blir dette
    eksakt. Overstyr på linjen i mellomtiden.</span>
  </div>`;
}

/**
 * Listeprisen rett under delelista, i liten skrift.
 *
 * Summen står i bunnen òg, men den er langt nede når lista er lang. Her ser
 * seljaren fortløpande kva delelista er verdt etter prislista, medan han
 * bygger den.
 */
function listeprisHtml(r) {
  if (!r.listesum) return "";
  const bit = [`Delelisten etter prisliste: <strong>${kr(r.listesum)}</strong> inkl. mva
    (${kr(vindexEksMva(r.listesum))} eks. mva)`];
  if (r.listesum !== r.linjesum) bit.push(`med prisene du skrev: ${kr(r.linjesum)}`);
  if (r.utanforLista)
    bit.push(`${r.utanforLista} linje${r.utanforLista > 1 ? "r" : ""} står ikke i prislisten`);
  return bit.join(" · ");
}

// ---------------------------------------------------------------------------
// Terrassetilbod
// ---------------------------------------------------------------------------
// Terrassegulv blir selt i pakker og ikkje i kvadratmeter. Kunden seier 20 m²
// og får 21,63 — og den differansen skal han sjå før han seier ja, ikkje når
// lasset kjem. Difor eit eige tilbod, som sprossene.

let terrasseutkast = null;
const terrassekladdnokkel = (lead) => "terrasse:" + lead.id;

function opneTerrassetilbod(lead) {
  const lagra = lead.terrassetilbod || {};
  // Eit nytt tilbod startar tomt. Før kom skruar og bjelkar med av seg sjølve,
  // og då sto det ein sum i ruta før seljaren hadde teke eit einaste val — og
  // ein sum du ikkje har valt, er ein sum du ikkje kontrollerer.
  //
  // Eit lagra tilbod blir opna slik det vart lagra, og eit uferdig utkast blir
  // henta fram att lenger nede. Det er berre den heilt tomme starten som er
  // endra.
  const nytt = !lead.terrassetilbod;
  terrasseutkast = {
    lengd: lagra.lengd || "",
    breidd: lagra.breidd || "",
    m2: lagra.m2 || "",
    friForm: !!lagra.friForm,
    fyllprofil: lagra.fyllprofil || "3311",
    prisEining: lagra.prisEining || "m2",
    skruer: nytt ? false : lagra.skruer !== false,
    bjelkar: nytt ? false : lagra.bjelkar !== false,
    bjelkeMeter: lagra.bjelkeMeter || "",
    langsideList: nytt ? "" : lagra.langsideList || "3314",
    langsideMeter: lagra.langsideMeter || "",
    endeList: nytt ? "" : lagra.endeList || "3316",
    endeMeter: lagra.endeMeter || "",
    dekklist: lagra.dekklist || "",
    oringar: lagra.oringar || "",
    skruerManuell: lagra.skruerManuell || "",
    merknader: lagra.merknader || "",
    rabatt: lagra.rabatt === undefined ? "" : lagra.rabatt,
  };
  const kladd = hentKladd(terrassekladdnokkel(lead));
  let fraKladd = null;
  if (kladd && kladd.data) {
    terrasseutkast = { ...terrasseutkast, ...kladd.data };
    fraKladd = kladd.lagra;
  }
  teiknTerrassedialog(lead, fraKladd);
}

/**
 * Måla foreslår mengdene, men overstyrer dei ikkje.
 *
 * Bjelkemeterne og kantlistene kjem av lengd og breidd, og dei er framlegg:
 * arket seier maks 600 mm mellom bjelkane, men kor gulvet ligg veit seljaren
 * betre enn vi gjer. Har han skrive eit tal sjølv, står det.
 */
function terrasseframlegg(u) {
  const L = parseFloat(u.lengd) || 0;
  const B = parseFloat(u.breidd) || 0;
  return {
    m2: u.friForm ? parseFloat(u.m2) || 0 : Math.round(L * B * 100) / 100,
    // Ei rad per 600 mm, pluss den siste. Kvar rad er like brei som gulvet.
    bjelkeMeter: L && B ? Math.round((Math.ceil(L / 0.6) + 1) * B * 10) / 10 : 0,
    langsideMeter: L ? Math.round(L * 2 * 10) / 10 : 0,
    endeMeter: B ? Math.round(B * 2 * 10) / 10 : 0,
  };
}

function terrassesumHtml(r) {
  if (!r)
    return `<div class="tilbodsum mt-1" id="terrSum">
      <div><span class="hint">Skriv inn mål, så regner verktøyet ut pakker og pris.</span><span></span></div>
    </div>`;
  const b = r.beregning;
  return `<div class="tilbodsum mt-1" id="terrSum">
    <div><span>Ønsket areal</span><span>${b.onska} m²</span></div>
    <div><span><strong>Leveres</strong> — hele pakker
      <span class="hint">${b.pakker} pakker · ${b.planker} planker · ${b.meter} lm</span></span>
      <span><strong>${b.m2} m²</strong></span></div>
    ${
      b.overskot
        ? `<div><span class="hint">Kunden får ${b.overskot} m² mer enn han ba om — gulvet selges i hele pakker</span><span class="hint">+ ${b.overskot} m²</span></div>`
        : ""
    }
    ${r.linjer
      .map(
        (l) => `<div><span>${vindexT(l.navn)} <span class="hint">${l.antall} ${l.enhet}${
          l.merknad ? " · " + l.merknad : ""
        }${l.rabattProsent ? ` · ÷ ${l.rabattProsent} %` : l.rabattGjeld ? "" : " · ingen rabatt"}</span></span>
        <span class="linjesum">${
          l.rabattKr
            ? `<span class="hint strok">${kr(l.sum)}</span> ${kr(l.nettosum)}`
            : kr(l.sum)
        }</span></div>`
      )
      .join("")}
    <div><span>Materiell</span><span class="linjesum">${kr(r.sum)}</span></div>
    ${
      r.rabattKr
        ? `<div><span>Rabatt${r.rabattAvkorta ? ` <span class="tekst-warn">(avkortet til ${r.maksRabatt} %)</span>` : ""}</span><span class="linjesum">− ${kr(r.rabattKr)}</span></div>`
        : ""
    }
    ${
      r.frakt && r.frakt.overTabellen
        ? `<div><span>Frakt (${r.frakt.pakker} pakker)
             <span class="tekst-warn">Fraktlisten stopper på ${r.frakt.satsFor} pakker.
               Høyeste sats er brukt — den faktiske frakten blir høyere og må hentes inn
               før tilbudet sendes.</span></span>
           <span class="linjesum">${kr(r.frakt.pris)}</span></div>`
        : r.frakt && r.frakt.pris !== null
        ? `<div><span>Frakt (${r.frakt.pakker} pakker)</span><span class="linjesum">${kr(r.frakt.pris)}</span></div>`
        : `<div><span class="tekst-warn">Frakt står ikke i fraktlisten</span><span>må hentes inn</span></div>`
    }
    <div class="total"><span>Sum</span><span class="linjesum">${kr(r.total)}</span></div>
    <div><span class="hint">Herav uten mva</span><span class="hint">${kr(vindexEksMva(r.total))}</span></div>
  </div>`;
}

function teiknTerrassedialog(lead, fraKladd) {
  const u = terrasseutkast;
  const f = terrasseframlegg(u);
  const val = {
    ...u,
    m2: f.m2,
    bjelkeMeter: u.bjelkeMeter || f.bjelkeMeter,
    langsideMeter: u.langsideMeter || f.langsideMeter,
    endeMeter: u.endeMeter || f.endeMeter,
  };
  const r = vindexTerrasselinjer(val);

  const listeval = (id, koder, valt) =>
    `<select id="${id}"><option value="">— ingen —</option>${koder
      .map((k) => {
        const d = vindexTerrassedel(k);
        return `<option value="${k}"${valt === k ? " selected" : ""}>${vindexT(d.navn)} — ${d.bruk}</option>`;
      })
      .join("")}</select>`;

  opneModal(
    "Terrassetilbud til " + ((lead.kunde || {}).navn || "kunden"),
    `<div id="terrasseskjema">
      ${
        fraKladd
          ? `<div class="notice notice-info"><strong>Fortsetter der du slapp.</strong> Lagret ${sidanTekst(fraKladd)}.</div>`
          : ""
      }
      <div class="feltrutenett">
        <div class="field"><label for="terrLengd">Lengde (m)</label>
          <input id="terrLengd" type="number" min="0" step="0.1" value="${u.lengd}"></div>
        <div class="field"><label for="terrBreidd">Bredde (m)</label>
          <input id="terrBreidd" type="number" min="0" step="0.1" value="${u.breidd}"></div>
        <div class="field"><label for="terrM2">Areal (m²)</label>
          <input id="terrM2" type="number" min="0" step="0.01" value="${f.m2 || ""}">
          <span class="hint">Skriv arealet rett inn hvis du har det. Fyller du ut lengde og
            bredde, regnes det ut herfra.</span></div>
        <div class="field"><label class="hakelinje"><input type="checkbox" id="terrFriForm"
          ${u.friForm ? "checked" : ""}> Ujevn form — ikke regn ut fra lengde og bredde</label></div>
        <div class="field"><label for="terrRabatt">Rabatt på gulvet (%)</label>
          <input id="terrRabatt" type="number" min="0" max="${VINDEX_TERRASSE_MAKSRABATT}"
            step="1" value="${u.rabatt === undefined || u.rabatt === null ? "" : u.rabatt}">
          <span class="hint">Maks ${VINDEX_TERRASSE_MAKSRABATT} % — terrassebordet produseres
            etter mål. Skruer, lister og bjelker står foreløpig uten rabatt.</span></div>
      </div>

      <h3 class="mt-2">Gulvet</h3>
      <div class="feltrutenett">
        <div class="field brei"><label for="terrFyll">Fyllprofiler</label>
          <select id="terrFyll">
            ${["3311", "3313"]
              .map((k) => {
                const d = vindexTerrassedel(k);
                return `<option value="${k}"${u.fyllprofil === k ? " selected" : ""}>Med fyllprofil — ${d.farge}</option>`;
              })
              .join("")}
            <option value="ingen"${u.fyllprofil === "ingen" ? " selected" : ""}>Uten fyllprofiler — plank per løpemeter</option>
          </select>
          <span class="hint">Med fyllprofil prises gulvet per m² (3010, profilene er inkludert).
            Uten prises planken per løpemeter (3310).</span></div>
        <div class="field"><label for="terrPrisEining">Vis prisen</label>
          <select id="terrPrisEining"${u.fyllprofil === "ingen" ? " disabled" : ""}>
            <option value="m2"${u.prisEining === "m2" ? " selected" : ""}>Per kvadratmeter</option>
            <option value="pakke"${u.prisEining === "pakke" ? " selected" : ""}>Per pakke</option>
          </select>
          <span class="hint">Samme sum — bare en annen måte å vise den på</span></div>
      </div>

      <h3 class="mt-2">Underlag og kanter</h3>
      <div class="feltrutenett">
        <div class="field brei"><label class="hakelinje"><input type="checkbox" id="terrBjelkar"
          ${u.bjelkar ? "checked" : ""}> Bjelker (strø) under gulvet</label>
          <span class="hint">Maks 600 mm mellom bjelkene. Forslaget under er regnet av målene.</span></div>
        <div class="field"><label for="terrBjelkeMeter">Bjelke (lm)</label>
          <input id="terrBjelkeMeter" type="number" min="0" step="0.5"
            value="${u.bjelkeMeter || f.bjelkeMeter || ""}"></div>
        <div class="field brei"><label for="terrLangside">Kantlist langsider</label>
          ${listeval("terrLangside", ["3314", "3315"], u.langsideList)}</div>
        <div class="field"><label for="terrLangsideMeter">Langsider (lm)</label>
          <input id="terrLangsideMeter" type="number" min="0" step="0.5"
            value="${u.langsideMeter || f.langsideMeter || ""}"></div>
        <div class="field brei"><label for="terrEnde">Kantlist ender</label>
          ${listeval("terrEnde", ["3316", "3317"], u.endeList)}</div>
        <div class="field"><label for="terrEndeMeter">Ender (lm)</label>
          <input id="terrEndeMeter" type="number" min="0" step="0.5"
            value="${u.endeMeter || f.endeMeter || ""}"></div>
      </div>

      <h3 class="mt-2">Tilbehør</h3>
      <div class="feltrutenett">
        <div class="field"><label for="terrDekklist">Dekklist (stk)</label>
          <input id="terrDekklist" type="number" min="0" step="1" value="${u.dekklist}"></div>
        <div class="field"><label for="terrOringar">O-ringer (stk)</label>
          <input id="terrOringar" type="number" min="0" step="1" value="${u.oringar}">
          <span class="hint">På skruene mellom kantblikk og gulv</span></div>
        <div class="field"><label for="terrSkruer">Skruepakninger</label>
          <input id="terrSkruer" type="number" min="0" step="1" value="${u.skruerManuell}"
            placeholder="${r ? r.beregning.skrupakkar : ""}"${u.skruer ? "" : " disabled"}>
          <span class="hint">Tom = regnet av pakkene</span></div>
        <div class="field brei"><label class="hakelinje"><input type="checkbox" id="terrSkruerMed"
          ${u.skruer ? "checked" : ""}> Ta med skruer <span class="hint">regnet av pakkene ·
          kantlistene er ikke med i tallet</span></label></div>
        <div class="field brei"><label for="terrMerknader">Merknader</label>
          <textarea id="terrMerknader" style="min-height:56px">${u.merknader}</textarea></div>
      </div>

      <div id="terrSumBoks">${terrassesumHtml(r)}</div>
      <p class="hint">${VINDEX_TERRASSE.mvaTekst} Prisgrunnlag: Terrassegulv 2026.</p>
    </div>`,
    `<button class="btn btn-ghost" id="terrAvbryt">Lukk</button>
     <button class="btn" id="terrSkrivUt">Skriv ut</button>
     <button class="btn btn-accent" id="terrLagre">Lagre terrassetilbudet</button>`
  );

  const lagreKladden = kladdlagrar(terrassekladdnokkel(lead), () => terrasseutkast);

  const les = () => {
    const v = (id) => ($("#" + id) || {}).value || "";
    Object.assign(terrasseutkast, {
      lengd: v("terrLengd"),
      breidd: v("terrBreidd"),
      friForm: $("#terrFriForm").checked,
      m2: v("terrM2"),
      fyllprofil: v("terrFyll"),
      prisEining: v("terrPrisEining") || "m2",
      skruer: $("#terrSkruerMed").checked,
      bjelkar: $("#terrBjelkar").checked,
      bjelkeMeter: v("terrBjelkeMeter"),
      langsideList: v("terrLangside"),
      langsideMeter: v("terrLangsideMeter"),
      endeList: v("terrEnde"),
      endeMeter: v("terrEndeMeter"),
      dekklist: v("terrDekklist"),
      oringar: v("terrOringar"),
      skruerManuell: v("terrSkruer"),
      merknader: v("terrMerknader"),
      rabatt: v("terrRabatt"),
    });
  };

  // Berre summen blir teikna på nytt medan seljaren skriv — aldri felta.
  // Same grunn som i delelista: markøren skal bli ståande.
  $("#terrasseskjema").addEventListener("input", (hending) => {
    les();
    const ff = terrasseframlegg(terrasseutkast);

    // Arealet blir rekna ut av lengd og breidd — men ikkje medan seljaren
    // skriv i arealfeltet sjølv, og ikkje når lengd og breidd står tomme.
    // Utan desse to skreiv utrekninga over talet han nett hadde tasta inn,
    // teikn for teikn, og feltet såg ut til å vere øydelagt.
    const skrivIArealet = hending && hending.target && hending.target.id === "terrM2";
    const harMaal = (parseFloat(terrasseutkast.lengd) || 0) > 0 && (parseFloat(terrasseutkast.breidd) || 0) > 0;
    if (!terrasseutkast.friForm && !skrivIArealet && harMaal && $("#terrM2"))
      $("#terrM2").value = ff.m2 || "";

    // Framlegga står som plasshaldar, ikkje som utfylt verdi.
    //
    // Før vart dei skrivne rett inn i tomme felt, og då fekk seljaren ein sum
    // han ikkje hadde valt. No ser han talet grått i feltet og kan ta det ved
    // å skrive det — eller la vere. Eit framlegg er eit framlegg; det som står
    // i tilbodet skal vere valt.
    [["terrBjelkeMeter", "bjelkeMeter"], ["terrLangsideMeter", "langsideMeter"],
     ["terrEndeMeter", "endeMeter"]].forEach(([id, nokkel]) => {
      const el = $("#" + id);
      if (el && ff[nokkel]) el.placeholder = "forslag: " + ff[nokkel];
    });

    $("#terrSumBoks").innerHTML = terrassesumHtml(
      vindexTerrasselinjer({
        ...terrasseutkast,
        m2: ff.m2,
        bjelkeMeter: terrasseutkast.bjelkeMeter || ff.bjelkeMeter,
        langsideMeter: terrasseutkast.langsideMeter || ff.langsideMeter,
        endeMeter: terrasseutkast.endeMeter || ff.endeMeter,
      })
    );
    lagreKladden();
  });
  $("#terrasseskjema").addEventListener("change", () => {
    les();
    // Feltet blir aldri låst. Seljaren har ofte arealet frå kunden og vil
    // skrive det rett inn; låser vi det til ein hake, må han finne haken
    // først. Hakar han av, sluttar vi berre å rekne det ut på nytt.
    // Utan fyllprofil er gulvet prisa per løpemeter, og då finst det ikkje
    // noko val mellom m² og pakke å ta.
    $("#terrPrisEining").disabled = terrasseutkast.fyllprofil === "ingen";
    $("#terrSkruer").disabled = !terrasseutkast.skruer;
  });

  $("#terrAvbryt").addEventListener("click", lukkModal);
  $("#terrSkrivUt").addEventListener("click", () =>
    skrivUtDialog("Tilbud terrassegulv", lead.kunde || {}));
  $("#terrLagre").addEventListener("click", async () => {
    les();
    const ff = terrasseframlegg(terrasseutkast);
    const rr = vindexTerrasselinjer({ ...terrasseutkast, m2: ff.m2 });
    if (!rr) return melding("Skriv inn mål på gulvet først.", "warn");
    await lagreLead(
      lead,
      {
        terrassetilbod: {
          ...terrasseutkast,
          m2: ff.m2,
          m2Levert: rr.beregning.m2,
          pakker: rr.beregning.pakker,
          linjer: rr.linjer,
          sum: rr.total,
          dato: new Date().toISOString(),
          av: app.brukar.navn,
        },
      },
      [`Terrassetilbud satt opp: ${rr.beregning.m2} m² i ${rr.beregning.pakker} pakker, ${kr(rr.total)}.`]
    );
    slettKladd(terrassekladdnokkel(lead));
    lukkModal();
    teikn();
    melding("Terrassetilbudet er lagret.");
  });
}

// ---------------------------------------------------------------------------
// Sprossetilbod
// ---------------------------------------------------------------------------
// Sprosser er ikkje ei linje i ei deleliste. Dei har eit eige måleskjema med
// tolv linjer, ei eiga prismatrise etter mål og rutetal, og eigne tillegg —
// og dei blir bestilte til vindauge, ikkje til eit uterom. Difor har dei eigen
// knapp ved sida av delelista, og eige tilbod.
//
// Kvar linje blir teikna opp medan seljaren skriv. Ei sprosse er vanskeleg å
// snakke om og lett å teikne.

let sprosseutkast = null;
const sprossekladdnokkel = (lead) => "sprosser:" + lead.id;

function opneSprossetilbod(lead) {
  const lagra = lead.sprossetilbod || {};
  sprosseutkast = {
    rader: (lagra.rader || []).map((r) => ({ ...r })),
    merknader: lagra.merknader || "",
    onsketLevering: lagra.onsketLevering || "",
    rabatt: lagra.rabatt || 0,
    utanFrakt: !!lagra.utanFrakt,
  };
  const kladd = hentKladd(sprossekladdnokkel(lead));
  let fraKladd = null;
  if (kladd && (!lagra.dato || new Date(kladd.tid) > new Date(lagra.dato))) {
    sprosseutkast = { ...sprosseutkast, ...kladd.data };
    fraKladd = kladd.tid;
  }
  if (!sprosseutkast.rader.length) sprosseutkast.rader = [{}, {}, {}];
  sprosseutkast.rader = sprosseutkast.rader.map(vindexNormaliserSprosserad);
  teiknSprossedialog(lead, fraKladd);
}

const SPROSSEKOLONNAR = () => vindexSkjema("sprosser").tabell.kolonner;

/**
 * Standardtypane som knappar.
 *
 * Kvar knapp er teikna med same motor som linja sjølv, i miniatyr og utan
 * målsetting. Det seljaren peikar på er dermed nøyaktig det som blir teikna
 * når han har valt — ikkje eit foto som liknar.
 *
 * Knappane står i dei to familiane dei høyrer til: eitt felt, eller toppfelt
 * med losholt. Det er den einaste skilnaden som betyr noko i skjemaet under —
 * i den eine familien er «Ruter B/H» heile vindauget, i den andre er dei
 * toppfeltet. Ei lang rekkje med tretten knappar sa ingenting om det.
 *
 * To av dei er same knapp ein gong til: R er type 2 utan midtstolpe, og 3 er
 * 2 × 2 med grovt sprosseverk. Dei blir ståande — 3 er eit av dei ni nummera
 * produksjonen les, og R står i bilderekkja kunden peikar på — men dei seier
 * frå om det når du held musa over.
 *
 * «Egen» heilt til slutt er utvegen for alt som ikkje har ein knapp. Då tel
 * ruter i bredde og høgde igjen, slik dei alltid har gjort.
 */
function typeveljarHtml(i, valtType) {
  const mini = (t) =>
    vindexSprossegrafikk(
      { type_nr: t.nr, fals_b: 1200, fals_h: 1000 },
      { bredde: 52, hogd: 43, visMaal: false, utanMaal: true }
    );
  const knapp = (t) => {
    const valt = String(valtType) === String(t.nr);
    const tittel = `${vindexTypenamn(t)} — ${vindexT(t.navn)}${t.sameSom ? " (" + vindexT(t.sameSom) + ")" : ""}`;
    return `<button type="button" class="typeknapp${valt ? " valt" : ""}"
      data-sptype="${t.nr}" data-sprad="${i}" title="${tittel}" aria-pressed="${valt}">
      ${mini(t)}<span>${t.nr}</span><em>${vindexT(t.kort)}</em>
    </button>`;
  };
  const gruppe = (tittel, innhald) =>
    `<div class="typegruppe"><span class="typegruppenamn">${tittel}</span>
      <div class="typerad">${innhald}</div></div>`;
  return `<div class="typeveljar" role="group" aria-label="Standardtype for linje ${i + 1}">
    ${gruppe("Ett felt", VINDEX_SPROSSETYPAR.filter((t) => !t.over).map(knapp).join(""))}
    ${gruppe("Toppfelt med losholt",
      VINDEX_SPROSSETYPAR.filter((t) => t.over).map(knapp).join(""))}
    ${gruppe("Egne mål",
      `<button type="button" class="typeknapp fri${valtType ? "" : " valt"}" data-sptype=""
        data-sprad="${i}" title="Egne mål — ruter i bredde og høyde"
        aria-pressed="${valtType ? "false" : "true"}"><span>Egen</span></button>`)}
  </div>`;
}

/**
 * Figuren på ei linje.
 *
 * Før kom teikninga først når både falsbreidd og falshøgd var skrivne inn. Vel
 * ein seljar ein standardtype og går vidare til neste vindauge, sat han igjen
 * med «Velg type, eller fyll inn mål og ruter» på ei linje han nettopp hadde
 * valt type på — og på ein ordre med tjue vindauge såg det ut som om
 * teikninga hadde slutta å virke etter dei par første.
 *
 * Difor: har vi måla, teiknar vi etter måla. Har vi dei ikkje, teiknar vi
 * typen i normalproporsjon og seier tydeleg at målet manglar. Eit mål vi har
 * funne på er verre enn ingen — så målsettinga blir ståande av.
 */
function sprossefigurHtml(rad, interaktiv = false) {
  const harMaal = parseFloat(rad.fals_b) > 0 && parseFloat(rad.fals_h) > 0;
  if (harMaal) {
    const teikning = vindexSprossegrafikk(rad, { interaktiv });
    if (teikning) return teikning;
  }
  const utanMaal = vindexSprossegrafikk(rad, { utanMaal: true, visMaal: false, interaktiv });
  if (!utanMaal) return '<span class="hint">Velg type, eller fyll inn mål og ruter</span>';
  return utanMaal + '<span class="hint figurmerknad">Tegningen viser typen — fyll inn falsmål</span>';
}

function sprosseradHtml(rad, i) {
  const kol = SPROSSEKOLONNAR();
  // Feltet under losholten har ingenting å seie på eit vindauge utan losholt.
  // Det står der likevel, men grått, så rekkja av felt er den same frå linje
  // til linje og ingen leitar etter noko som flytta seg.
  const todelt = vindexSprosseoppsett(rad).todelt;
  const felt = (k) => {
    const id = `sp_${i}_${k.id}`;
    const av = k.berreTodelt && !todelt;
    const v = rad[k.id] === undefined ? (k.id === "lnr" ? i + 1 : "") : String(rad[k.id]).replace(/"/g, "&quot;");
    if (k.type === "valg")
      return `<select id="${id}" data-sprad="${i}" data-spfelt="${k.id}"${
        av ? ' disabled title="Gjelder bare typer med losholt"' : ""}>${k.val
        .map((o) => `<option value="${o.id}"${String(o.id) === String(rad[k.id] || "") ? " selected" : ""}>${vindexT(o.navn)}</option>`)
        .join("")}</select>`;
    if (k.type === "tal")
      return `<input id="${id}" type="number" min="0" step="1" value="${v}" data-sprad="${i}" data-spfelt="${k.id}">`;
    return `<input id="${id}" value="${v}" data-sprad="${i}" data-spfelt="${k.id}">`;
  };

  const pris = vindexSprosselinjepris(rad);
  // Ei linje som ikkje er fylt ut er ein tom plass på skjermen — på papiret er
  // den berre «Velg type, eller fyll inn mål og ruter» i ei rute kunden ikkje
  // skal lese.
  const tom = !Object.values(rad).some((v) => v !== "" && v !== undefined && v !== null);
  return `<div class="sprosselinje${tom ? " linje-tom" : ""}">
    <div class="sprossefigurboks" data-figur="${i}">${sprossefigurHtml(rad, true)}</div>
    <div class="sprossefelt">
      <div class="brei">
        <span class="typeetikett">Standardtype</span>
        ${typeveljarHtml(i, rad.type_nr)}
      </div>
      ${kol
        .filter((k) => k.id !== "lnr" && k.id !== "type_nr")
        .map((k) => `<label class="field"><span>${vindexT(k.navn)}${k.enhet ? " (" + k.enhet + ")" : ""}</span>${felt(k)}</label>`)
        .join("")}
    </div>
    <div class="sprossepris">
      <span class="hint">Linje ${i + 1}</span>
      ${
        !pris
          ? '<span class="hint">–</span>'
          : pris.utanforTabellen
          ? '<span class="hint">Utenfor prislisten<br>må prises manuelt</span>'
          : `<strong>${kr(pris.sum)}</strong>
             <span class="hint">${pris.antall} × ${kr(pris.einingspris)}${
               pris.tilleggsum ? "<br>+ tillegg " + kr(pris.tilleggsum) : ""
             }</span>`
      }
      <div class="sprosselinjeknappar">
        <button class="btn btn-ghost btn-sm" data-spkopi="${i}"
          title="Lag en kopi av denne linjen" aria-label="Dupliser linje ${i + 1}">Dupliser</button>
        <button class="btn btn-ghost btn-sm" data-spslett="${i}" aria-label="Slett linje ${i + 1}">✕</button>
      </div>
    </div>
  </div>`;
}

/**
 * Kor mykje rabatt sprosser toler.
 *
 * Kvar sprosse blir laga etter mål, og høyrer difor til den produserte gruppa
 * i rabattarket — ikkje til lagervarene. Grensa står i prisboka, så den følgjer
 * med når arket blir endra.
 */
const SPROSSE_MAKSRABATT = () =>
  (VINDEX_RABATTGRUPPER.find((g) => g.id === "produsert") || { maks: 0 }).maks;

function sprossesumHtml(u) {
  const r = vindexSprossesum(u.rader, { rabatt: u.rabatt, utanFrakt: u.utanFrakt });
  const maks = SPROSSE_MAKSRABATT();
  const overMaks = r.rabatt > maks;
  const pr = vindexSprosseprovisjon(
    { rader: u.rader, rabatt: u.rabatt, utanFrakt: u.utanFrakt },
    app.brukar
  );

  return `<div class="tilbodsum mt-1" id="sprosseSum">
    <div><span>Antall sprosser</span><span>${r.stk || "–"}</span></div>
    <div><span>Sprosser</span><span class="linjesum">${kr(r.grunnsum)}</span></div>
    ${
      r.rabattKr
        ? `<div><span>Rabatt ${r.rabatt} %</span><span class="linjesum">− ${kr(r.rabattKr)}</span></div>`
        : ""
    }
    ${
      r.frakt
        ? `<div><span>Frakt (${r.stk} sprosser)</span><span class="linjesum">${kr(r.frakt)}</span></div>`
        : u.utanFrakt
        ? `<div><span>Frakt</span><span class="hint">Kunden henter selv</span></div>`
        : ""
    }
    <div class="total"><span>Sum</span><span class="linjesum">${kr(r.sum)}</span></div>
    <div><span class="hint">Herav uten mva</span><span class="hint">${kr(vindexEksMva(r.sum))}</span></div>
    ${
      r.uavklart
        ? `<div><span class="hint">${r.uavklart} linje${r.uavklart > 1 ? "r" : ""} må prises manuelt</span><span></span></div>`
        : ""
    }
    ${
      overMaks
        ? `<div><span class="tekst-varsel">Over ${maks} % — sprosser lages etter mål</span><span></span></div>`
        : ""
    }
    ${
      pr && !pr.manglarSats
        ? `<div><span class="hint">Din provisjon${pr.trinn !== null && pr.trinn !== undefined ? " (" + String(pr.prosent).replace(".", ",") + " % på " + pr.trinn + " % rabatt)" : ""}</span><span class="hint">${kr(pr.sum)}</span></div>`
        : pr
        ? `<div><span class="hint">Provisjonssats mangler for dette rabattnivået</span><span></span></div>`
        : ""
    }
  </div>`;
}

function teiknSprossedialog(lead, fraKladd) {
  const u = sprosseutkast;
  const skjema = vindexSkjema("sprosser");

  opneModal(
    "Sprossetilbud til " + ((lead.kunde || {}).navn || "kunden"),
    `<div id="sprosseskjema">
      ${
        fraKladd
          ? `<div class="notice notice-info"><strong>Fortsetter der du slapp.</strong>
               Lagret ${sidanTekst(fraKladd)}.</div>`
          : ""
      }
      <div class="notice notice-warn">
        <strong>Standarder:</strong> ${skjema.standardar.join(" · ")}
      </div>
      <div id="sprosselinjer">${u.rader.map(sprosseradHtml).join("")}</div>
      <div class="btn-row mt-1"><button class="btn btn-ghost btn-sm" id="spNyLinje">+ Legg til vindu</button></div>
      <div class="feltrutenett mt-2">
        <div class="field"><label for="spLevering">Ønsket levering</label>
          <input id="spLevering" value="${(u.onsketLevering || "").replace(/"/g, "&quot;")}"></div>
        <div class="field"><label for="spRabatt">Rabatt (%)</label>
          <input id="spRabatt" type="number" min="0" max="100" step="1" value="${u.rabatt || 0}">
          <p class="hint">Veiledende grense ${SPROSSE_MAKSRABATT()} % — sprosser lages etter mål.
            Rabatten gjelder sprossene, ikke frakten.</p></div>
        <div class="field"><label for="spUtanFrakt">Frakt</label>
          <select id="spUtanFrakt">
            <option value="">Frakt etter prisliste</option>
            <option value="ja"${u.utanFrakt ? " selected" : ""}>Kunden henter selv — ingen frakt</option>
          </select></div>
        <div class="field brei"><label for="spMerknader">Merknader</label>
          <textarea id="spMerknader" style="min-height:60px">${u.merknader || ""}</textarea></div>
      </div>
      <div id="sprosseSumBoks">${sprossesumHtml(u)}</div>
      <p class="hint">${VINDEX_PRISLISTE.mvaTekst} Prisgrunnlag: Sprosser 2026.</p>
    </div>`,
    `<button class="btn btn-ghost" id="spAvbryt">Lukk</button>
     <button class="btn" id="spSkrivUt">Skriv ut</button>
     <button class="btn btn-accent" id="spLagre">Lagre sprossetilbudet</button>`
  );

  const lagreKladden = kladdlagrar(sprossekladdnokkel(lead), () => sprosseutkast);

  // Berre figuren og prisen på linja blir teikna på nytt medan seljaren skriv —
  // aldri felta. Same grunn som i delelista: markøren skal bli ståande.
  const oppdaterLinje = (i) => {
    const boks = document.querySelectorAll(".sprosselinje")[i];
    if (!boks) return;
    boks.querySelector(".sprossefigurboks").innerHTML = sprossefigurHtml(u.rader[i], true);
    const pris = vindexSprosselinjepris(u.rader[i]);
    const prisboks = boks.querySelector(".sprossepris");
    const knapp = prisboks.querySelector(".sprosselinjeknappar").outerHTML;
    prisboks.innerHTML =
      `<span class="hint">Linje ${i + 1}</span>` +
      (!pris
        ? '<span class="hint">–</span>'
        : pris.utanforTabellen
        ? '<span class="hint">Utenfor prislisten<br>må prises manuelt</span>'
        : `<strong>${kr(pris.sum)}</strong><span class="hint">${pris.antall} × ${kr(pris.einingspris)}${
            pris.tilleggsum ? "<br>+ tillegg " + kr(pris.tilleggsum) : ""
          }</span>`) +
      knapp;
    kopleSlett();
    $("#sprosseSumBoks").innerHTML = sprossesumHtml(u);
  };

  const kopleType = () =>
    $$("#sprosselinjer [data-sptype]").forEach((b) =>
      b.addEventListener("click", () => {
        const i = parseInt(b.dataset.sprad, 10);
        const nr = b.dataset.sptype;
        const t = vindexSprossetype(nr);
        u.rader[i] = {
          ...u.rader[i],
          type_nr: nr,
          // Rutetalet følgjer typen, så prisen blir rekna av det same som blir
          // teikna. For dei todelte typane er det summen av begge sonene.
          // Typen fyller ut felta i staden for å overstyre dei. Då kan
          // seljaren endre kva som helst etterpå — og eit nytt klikk på
          // typen set alt tilbake.
          ...(t
            ? {
                ...(t.over
                  ? { ruter_b: t.over.rb, ruter_h: t.over.rh, ruter_under: String(t.under.rb) }
                  : { ruter_b: t.rb, ruter_h: t.rh, ruter_under: "" }),
                midtstolpe: t.midtstolpe ? "34" : "0",
                losholt: t.losholt ? "34" : "0",
              }
            : {}),
        };
        lagreKladd(sprossekladdnokkel(lead), u);
        teiknSprossedialog(lead, null);
      })
    );
  kopleType();

  /**
   * Eit klikk i teikninga set markøren i feltet som styrer den delen.
   *
   * Ei sprosselinje har fjorten felt. Å finne «ruter i bredden» blant dei tek
   * lengre tid enn å peike på den loddrette sprossa i teikninga og seie «den
   * der». Teikninga er laga av dei same tala som felta, så ho veit allereie
   * kva som høyrer saman — det einaste som mangla var å seie det vidare.
   *
   * Lytta ligg på boksen og ikkje på kvar enkelt del, fordi figuren blir
   * teikna på nytt for kvart tastetrykk. Ei lytte per del ville blitt kopla av
   * med ein gong.
   */
  const kopleFigurklikk = () =>
    $$("#sprosselinjer .sprossefigurboks").forEach((boks) => {
      if (boks.dataset.kopla) return;
      boks.dataset.kopla = "1";
      boks.addEventListener("click", (e) => {
        const del = e.target.closest("[data-spfelt]");
        if (!del) return;
        const i = boks.dataset.figur;
        const felt = document.getElementById(`sp_${i}_${del.dataset.spfelt}`);
        if (!felt) return;
        felt.focus();
        if (typeof felt.select === "function") felt.select();
        felt.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    });
  kopleFigurklikk();

  const kopleSlett = () => {
    $$("#sprosselinjer [data-spslett]").forEach((b) =>
      b.addEventListener("click", () => {
        u.rader.splice(parseInt(b.dataset.spslett, 10), 1);
        if (!u.rader.length) u.rader.push({});
        lagreKladd(sprossekladdnokkel(lead), u);
        teiknSprossedialog(lead, null);
      })
    );
    // Ein ordre har gjerne femten til tjuefem vindauge, og dei er ofte like
    // på alt anna enn eit par millimeter. Å skrive inn alle felta på nytt for
    // kvar linje er den jobben ingen orkar å gjere nøyaktig.
    $$("#sprosselinjer [data-spkopi]").forEach((b) =>
      b.addEventListener("click", () => {
        const i = parseInt(b.dataset.spkopi, 10);
        // Kopien blir lagd rett under originalen, ikkje nedst. Linjene står i
        // den rekkjefølgja vindauga står i huset.
        const kopi = { ...u.rader[i] };
        delete kopi.lnr;              // linjenummeret følgjer plasseringa
        u.rader.splice(i + 1, 0, kopi);
        lagreKladd(sprossekladdnokkel(lead), u);
        teiknSprossedialog(lead, null);
        // Markøren rett i falsbreidda på kopien: det er nesten alltid målet
        // som skal endrast.
        setTimeout(() => document.querySelector(`#sp_${i + 1}_fals_b`)?.focus(), 30);
      })
    );
  };
  kopleSlett();

  $("#sprosseskjema").addEventListener("input", (e) => {
    const felt = e.target.dataset ? e.target.dataset.spfelt : null;
    if (felt) {
      const i = parseInt(e.target.dataset.sprad, 10);
      u.rader[i] = { ...u.rader[i], [felt]: e.target.value };
      oppdaterLinje(i);
    }
    u.merknader = ($("#spMerknader") || {}).value || "";
    u.onsketLevering = ($("#spLevering") || {}).value || "";
    if (e.target.id === "spRabatt") {
      u.rabatt = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0));
      $("#sprosseSumBoks").innerHTML = sprossesumHtml(u);
    }
    lagreKladden();
  });

  $("#sprosseskjema").addEventListener("change", (e) => {
    if (e.target.id !== "spUtanFrakt") return;
    u.utanFrakt = e.target.value === "ja";
    $("#sprosseSumBoks").innerHTML = sprossesumHtml(u);
    lagreKladden();
  });

  $("#spNyLinje").addEventListener("click", () => {
    u.rader.push({});
    lagreKladd(sprossekladdnokkel(lead), u);
    teiknSprossedialog(lead, null);
  });

  $("#spAvbryt").addEventListener("click", lukkModal);
  $("#spSkrivUt").addEventListener("click", () =>
    skrivUtDialog("Sprossetilbud", lead.kunde || {}));
  $("#spLagre").addEventListener("click", async () => {
    const r = vindexSprossesum(u.rader, { rabatt: u.rabatt, utanFrakt: u.utanFrakt });
    if (!r.linjer.length) return melding("Fyll inn minst ett vindu med mål og ruter.", "warn");

    await lagreLead(
      lead,
      {
        sprossetilbod: {
          rader: u.rader.filter((x) => Object.values(x).some((v) => v !== "" && v !== undefined)),
          merknader: u.merknader,
          onsketLevering: u.onsketLevering,
          rabatt: r.rabatt,
          utanFrakt: !!u.utanFrakt,
          antall: r.stk,
          // Same tal som står i dialogen. Summen blir rekna ein stad, i
          // vindexSprossesum — tillegga og rabatten med.
          sprosser: r.netto,
          frakt: r.frakt || 0,
          sum: r.sum,
          dato: new Date().toISOString(),
          av: app.brukar.navn,
        },
      },
      [
        `Sprossetilbud satt opp: ${r.stk} sprosser, ${kr(r.sum)}` +
          (r.rabattKr ? ` (etter ${r.rabatt} % rabatt)` : "") + ".",
      ]
    );
    slettKladd(sprossekladdnokkel(lead));
    lukkModal();
    teikn();
    melding("Sprossetilbudet er lagret.");
  });
}

/**
 * Frakt — fast linje i tilbodet, med prisen frå fraktabellen.
 *
 * Frakta blir ikkje rekna av vekt, men av kor mange seksjonar som skal sendast.
 * Seljaren vel bandet, og lista gir prisen — då er det ingen som gjettar, og
 * ingen som gløymer frakta før kunden har sagt ja.
 */
function fraktfeltHtml(f, r) {
  const band = (liste, valt, alt) =>
    `<option value="">–</option>` +
    liste
      .map((b) => {
        const v = b.til;
        return `<option value="${v}"${String(v) === String(valt) ? " selected" : ""}>${b.fra}–${b.til} ${alt} — ${vindexKr(b.inkl)}</option>`;
      })
      .join("");

  return `<fieldset class="monteringsfelt mt-2">
    <legend>Frakt</legend>
    <div class="feltrutenett">
      <div class="field"><label for="tbFraktKjelde">Hvordan sendes det</label>
        <select id="tbFraktKjelde">
          <option value="seksjonar"${f.kjelde === "seksjonar" ? " selected" : ""}>Etter antall seksjoner</option>
          <option value="sprosser"${f.kjelde === "sprosser" ? " selected" : ""}>Etter antall sprosser</option>
          <option value="manuell"${f.kjelde === "manuell" ? " selected" : ""}>Egen sum</option>
          <option value="hentes"${f.kjelde === "hentes" ? " selected" : ""}>Kunden henter selv</option>
        </select></div>
      <div class="field${f.kjelde === "seksjonar" ? "" : " hidden"}" id="fraktFeltSeksjonar"><label for="tbFraktSeksjonar">Antall seksjoner som sendes</label>
        <select id="tbFraktSeksjonar">${band(VINDEX_FRAKT_REKKVERK, f.seksjonar, "seksjoner")}</select></div>
      <div class="field${f.kjelde === "sprosser" ? "" : " hidden"}" id="fraktFeltSprosser"><label for="tbFraktSprosser">Antall sprosser</label>
        <select id="tbFraktSprosser">${band(VINDEX_FRAKT_SPROSSER, f.sprosser, "sprosser")}</select></div>
      <div class="field${f.kjelde === "manuell" ? "" : " hidden"}" id="fraktFeltManuell"><label for="tbFraktManuell">Fraktsum (kr)</label>
        <input id="tbFraktManuell" type="number" min="0" step="50" value="${f.manuell}"></div>
    </div>
    <div id="fraktSum">${fraktSumHtml(r)}</div>
  </fieldset>`;
}

function fraktSumHtml(r) {
  if (r.hentesSjolv)
    return `<p class="hint mb-0">Kunden henter selv — ingen frakt på tilbudet.</p>`;
  if (r.utanforTabellen)
    return `<div class="notice notice-warn mt-1 mb-0">Antallet er utenfor fraktabellen.
      Transporten må avtales — velg «Egen sum» og skriv inn prisen.</div>`;
  if (!r.sum) return "";
  return `<div class="tilbodsum tilbodsum-liten mt-1">
    ${r.rad && r.rad.paller ? `<div><span>${r.rad.paller} pall${r.rad.paller === "1" ? "" : "er"} · ${r.rad.vektKg} kg</span><span></span></div>` : ""}
    <div class="total"><span>Frakt</span><span>${kr(r.sum)}</span></div>
  </div>`;
}

/**
 * Montering og reise — eige felt, eigen sum.
 *
 * Montering er ikkje ei linje i delelista. Det er arbeid, det blir avtalt for
 * seg, og ofte er timane ikkje kjende før nokon har vore på staden. Difor kan
 * feltet stå som «etter avtale» heilt til det er avklart, utan at tilbodet
 * blir ugyldig eller summen blir feil.
 */
function monteringsfeltHtml(m, r) {
  const sats = VINDEX_MONTERING;
  const av = m.etterAvtale;
  return `<fieldset class="monteringsfelt mt-2">
    <legend>Montering og reise</legend>
    <label class="avkryssrad">
      <input type="checkbox" id="tbMontAvtale"${av ? " checked" : ""}>
      <span>Ikke med i tilbudet — avtales særskilt</span>
    </label>
    <div class="feltrutenett mt-1${av ? " hidden" : ""}" id="montFelt">
      <div class="field"><label for="tbMontTimar">Monteringstimer pr. mann</label>
        <input id="tbMontTimar" type="number" min="0" step="0.5" value="${m.timar}">
        <p class="hint">${vindexKr(sats.timepris.pris)} pr. time (${sats.timepris.kode})</p></div>
      <div class="field"><label for="tbMontReise">Reisetimer pr. mann</label>
        <input id="tbMontReise" type="number" min="0" step="0.5" value="${m.reisetimar}">
        <p class="hint">${vindexKr(sats.reisetid.pris)} pr. time (${sats.reisetid.kode})</p></div>
      <div class="field"><label for="tbMontMenn">Antall montører</label>
        <input id="tbMontMenn" type="number" min="1" step="1" value="${m.menn}" placeholder="1"></div>
      <div class="field brei"><label for="tbMontFast">Fast sum for montering (kr)</label>
        <input id="tbMontFast" type="number" min="0" step="100" value="${m.fastsum}">
        <p class="hint">Fylles denne ut, overstyrer den timeberegningen.</p></div>
      <div class="field"><label for="tbMontRabatt">Rabatt på montering (%)</label>
        <input id="tbMontRabatt" type="number" min="0" max="${sats.rabattProsent}" step="1" value="${m.rabattProsent || 0}">
        <p class="hint">Maks ${sats.rabattProsent} %. Rabatten står på montering-raden og er ikke med i rabatten på materiellet.</p></div>
    </div>
    <div id="montSum">${monteringSumHtml(r)}</div>
    <p class="hint mb-0">${sats.inkluderer} ${sats.reisemerknad}</p>
  </fieldset>`;
}

/**
 * Den utrekna delen av monteringsfeltet.
 *
 * Skilt ut for seg fordi den inneheld ingen skrivefelt: då kan den teiknast
 * på nytt for kvart tastetrykk utan at markøren i talfeltet blir flytta.
 */
/**
 * Raden «Materiell etter rabatt» under ordrelinjene. Den blir teikna på nytt
 * medan seljaren skriv, så han ser kva delelista blir før montering og frakt.
 * Ved avtalt pris er det den avtalte prisen. Påslag blir vist som pluss.
 */
function delsumRadHtml(r) {
  if (!r.linjesum) return "";
  return `<tr class="delsum">
    <td colspan="5"><span class="bolknamn">Materiell etter rabatt</span>
      ${r.harFastpris ? `<span class="hint">avtalt pris</span>` : ""}</td>
    <td class="tal">${r.rabattKr >= 0 ? "− " + kr(r.rabattKr) : "+ " + kr(-r.rabattKr)}</td>
    <td class="tal linjesum">${kr(r.prosjekt)}</td><td></td>
  </tr>`;
}

function monteringSumHtml(r) {
  const sats = VINDEX_MONTERING;
  // Ingen timar, ingen fast sum, ingen avtale — då er det ingenting å vise.
  // Ein sum på null kroner ser ut som eit svar, og det er det ikkje.
  if (!r.oppgitt) return "";
  if (r.etterAvtale)
    return `<p class="hint mb-0">Montering og reise er ikke med i tilbudet. Kunden ser ingen
      montering-linje, og summen nedenfor gjelder materiell.</p>`;

  const menn = r.menn > 1 ? "montører" : "montør";
  return `<div class="tilbodsum tilbodsum-liten mt-1">
      ${
        r.harFastsum
          ? `<div><span>Fast sum montering</span><span>${kr(r.fastsum)}</span></div>`
          : `<div><span>Montering ${r.timar || 0} t × ${r.menn} ${menn}</span><span>${kr(r.arbeid)}</span></div>
             <div><span>Reisetid ${r.reisetimar || 0} t × ${r.menn} ${menn}</span><span>${kr(r.reise)}</span></div>`
      }
      ${r.rabattKr ? `<div><span>Rabatt (${r.rabattProsent} %)</span><span>− ${kr(r.rabattKr)}</span></div>` : ""}
      <div class="total"><span>Sum montering og reise</span><span>${kr(r.sum)}</span></div>
    </div>
    ${
      r.kanFaaRabatt && !r.rabattProsent
        ? `<div class="notice notice-info mt-1">
             <strong>${r.timar} timer pr. mann.</strong> ${sats.rabattTekst}
             Det utgjør inntil ${kr(Math.round((r.foerRabatt * r.maksRabatt) / 100))}.
             Du velger selv om den skal gis.
           </div>`
        : ""
    }`;
}

/**
 * Summane nedst i tilbodsdialogen.
 *
 * Som monteringssummen: ingen skrivefelt her inne, så den kan teiknast på nytt
 * for kvart tastetrykk utan å røre markøren i felta over.
 */
function tilbodsumHtml(r) {
  return `<div><span>Sum etter prisliste</span><span class="linjesum">${kr(r.listesum)}</span></div>
    ${
      r.utanforLista
        ? `<div><span class="hint">${r.utanforLista} linje${r.utanforLista > 1 ? "r" : ""} står ikke i prislisten og telles med prisen du skrev</span><span></span></div>`
        : ""
    }
    ${
      r.listesum !== r.linjesum
        ? `<div><span>Sum med prisene du skrev</span><span class="linjesum">${kr(r.linjesum)}</span></div>`
        : ""
    }
    ${r.rabattKr ? `<div><span>Rabatt${r.rabattProsent ? " (inntil " + r.rabattProsent + " %)" : ""}</span><span class="linjesum">− ${kr(r.rabattKr)}</span></div>` : ""}
    ${
      r.harFastpris
        ? `<div class="avvik"><span>Fast materiellpris i stedet for ${kr(r.etterRabatt)}</span>
             <span class="linjesum">${r.avvik > 0 ? "− " + kr(r.avvik) : r.avvik < 0 ? "+ " + kr(-r.avvik) : "±0"}</span></div>`
        : ""
    }
    ${
      r.montering.oppgitt || r.frakt.oppgitt
        ? `<div><span>Materiell</span><span class="linjesum">${kr(r.prosjekt)}</span></div>`
        : ""
    }
    ${
      r.frakt.oppgitt
        ? `<div><span>Frakt</span><span class="linjesum">${
            r.frakt.hentesSjolv ? "Kunden henter" : r.frakt.utanforTabellen ? "Må avtales" : kr(r.frakt.sum)
          }</span></div>`
        : ""
    }
    ${
      r.montering.oppgitt
        ? `<div><span>Montering og reise</span><span class="linjesum">${
             r.montering.etterAvtale ? "Etter avtale" : kr(r.montering.sum)
           }</span></div>`
        : ""
    }
    <div class="total"><span>Avtalt pris til kunden</span><span class="linjesum">${kr(r.sum)}</span></div>
    <div><span class="hint">Herav uten mva</span><span class="hint">${kr(vindexEksMva(r.sum))}</span></div>
    ${
      r.avvikFraListe
        ? `<div class="avvik"><span>${
            r.avvikFraListe > 0 ? "Kunden betaler mindre enn prislisten" : "Kunden betaler mer enn prislisten"
          }</span><span class="linjesum">${r.avvikFraListe > 0 ? "− " : "+ "}${kr(Math.abs(r.avvikFraListe))}</span></div>`
        : ""
    }
    ${r.montering.etterAvtale ? `<div><span class="hint">Montering kommer i tillegg, etter avtale</span><span></span></div>` : ""}
    ${rabattvarselHtml(r)}`;
}

/**
 * Sier fra når rabatten støter mot grensene i prislisten.
 *
 * En rabatt som stilltiende ble kappet er verre enn ingen rabatt: selgeren tror
 * han har gitt 40 %, kunden har fått 25, og ingen av dem vet det.
 */
/**
 * Konteksten tilbodet blir rekna i.
 *
 * Daglig leder er ikkje bunden av rabattgrensene. Ein seljar er det, og skal
 * gå vegen om «Involver daglig leder» når han vil lenger.
 */
const tilbodskontekst = () => ({ utanGrenser: erAdmin() });

function rabattvarselHtml(r) {
  // Er grensene fråvekne, er det ikkje eit varsel lenger — det er ei
  // opplysning om kven som har opna for det, og den skal stå tydeleg.
  if (r.utanGrenser || r.overGrense)
    return `<div><span class="hint" style="grid-column:1/-1">Rabattgrensene er fraveket${
      r.overGrense ? ` på ${r.overGrense} linje${r.overGrense > 1 ? "r" : ""}` : ""
    }. Det er daglig leder som kan gjøre det, og det står i historikken på saken.</span></div>`;

  const bitar = [];
  if (r.avkortaLinjer)
    bitar.push(`${r.avkortaLinjer} linje${r.avkortaLinjer > 1 ? "r" : ""} tåler mindre rabatt enn du ba om`);
  if (r.rabattAvkorta)
    bitar.push(`rabatten er avkortet til ${kr(r.rabattKr)} — maks er ${kr(r.maksRabattKr)} på denne listen`);
  if (r.rabattMeirEnnKr)
    bitar.push(`linjene med egen rabatt gir til sammen ${kr(r.rabattKr)}, mer enn kronesummen du skrev (${kr(r.rabattKrOnska)})`);
  if (r.fastprisOverGrensa)
    bitar.push(`fastprisen gir ${kr(r.fastprisRabatt)} i avslag, mer enn de ${kr(r.maksRabattKr)} prislisten åpner for`);
  if (!bitar.length) return "";
  return `<div><span class="hint" style="grid-column:1/-1">⚠︎ ${
    bitar.join(". ")
  }. Grensene er 25 % på produserte seksjoner, 35 % på standard, 40 % på lys og strøm, og 0 % på stålfot, stolpefester og porthengsler.
    Trenger kunden mer, er det <strong>Involver daglig leder</strong> som åpner for det — han er ikke bundet av grensene.</span></div>`;
}

function teiknTilbodsdialog(lead) {
  const u = tilbodsutkast;
  const r = vindexRegnTilbod(u, tilbodskontekst());

  // Lysdelane skal ha luft rundt seg. Dei høyrer til eit eige spørsmål — vil
  // kunden ha lys? — og har si eiga rabattgrense og si eiga provisjon. Står
  // dei midt i stolpane, blir dei lesne som ein stolpe til.
  const forrigeVaregruppe = [];
  const rader = u.linjer
    .map((linje, i) => {
      const lys = linje.varegruppe === "lys";
      const forrige = i > 0 ? u.linjer[i - 1] : null;
      const nyttBolk = lys && (!forrige || forrige.varegruppe !== "lys");
      return (nyttBolk
        ? `<tr class="linjebolk"><td colspan="8">
             <span class="bolknamn">Belysning</span>
             <span class="hint">Egen rabattgrense: inntil 40 %. Over 35 % faller
               provisjonen til 0,8 %.</span>
           </td></tr>`
        : "") + `<tr data-linje="${i}"${lys ? ' class="lyslinje"' : ""}>
        <td class="artnr">${vindexT(linje.kode || "")}</td>
        <td>${
          linje.varegruppe
            ? // Følgjelinjer: artikkelen er eit val i si eiga gruppe, ikkje
              // fritekst. Prislista har elleve stolpar, og seljaren skal kunne
              // byte på linja utan å finne fram i heile lista på nytt.
              `<select data-felt="vare" data-varegruppe="${linje.varegruppe}">${(
                vindexPrisbokGrupper().find((g) => g.navn === VINDEX_FOLGEGRUPPER[linje.varegruppe]) || { val: [] }
              ).val
                .map((o) => `<option value="${o.id}"${o.id === linje.kode ? " selected" : ""}>${vindexT(o.navn)}</option>`)
                .join("")}</select>
               <input data-felt="tekst" class="hvafelt" value="${vindexT(linje.tekst || "")}"
                 placeholder="Egen tekst (valgfritt, erstattar artikkelnamnet)">${
                linje.merknad ? `<span class="hint">${vindexT(linje.merknad)}</span>` : ""
              }`
            : `<input data-felt="navn" class="hvafelt" value="${(linje.navn || "").replace(/"/g, "&quot;")}"
                 placeholder="F.eks. Rekkverk VBC 1000 mm">`
        }</td>
        <td style="width:5.5rem"><input data-felt="antall" type="number" min="0" step="0.5" value="${linje.antall}"></td>
        <td style="width:9rem">${
          vindexErStolpe(linje.kode)
            ? `<select data-felt="plassering">${VINDEX_STOLPEPLASSERING.map(
                (pl) => `<option value="${pl.id}"${pl.id === linje.plassering ? " selected" : ""}>${vindexT(pl.navn)}</option>`
              ).join("")}</select>`
            : linje.modellkode && vindexHarStandard(linje.modellkode)
            ? // Modellinjer: éin veljar som avgjer alt. Prisband, rabattgrense og
              // om ordren går til plukk eller til CNC følgjer av dette valet.
              `<select data-felt="utforing" data-modell="${linje.modellkode}">${vindexUtforingsval(linje.modellkode)
                .map((v) => `<option value="${v.id}"${v.id === (linje.utforing || "maal") ? " selected" : ""}>${vindexT(v.navn)}</option>`)
                .join("")}</select>`
            : `<select data-felt="enhet">${VINDEX_TILBODSENHETAR.map(
                (e) => `<option value="${e}"${e === linje.enhet ? " selected" : ""}>${e}</option>`
              ).join("")}</select>`
        }</td>
        <td style="width:7rem"><input data-felt="enhetspris" type="number" min="0" step="10" value="${linje.enhetspris}"></td>
        <td class="rabattcelle">${
          // Grensa står på linja, ikkje berre i ei fotnote. Seljaren skal sjå
          // at stolpeføter er null og at ein seksjon etter mål er 25 medan den
          // same frå hylla er 35 — i det han skriv talet, ikkje etterpå.
          r.linjer[i].maksRabatt === 0
            ? `<span class="hint">ingen rabatt</span>`
            : `<input data-felt="rabatt" type="number" min="0" max="${r.linjer[i].maksRabatt}"
                 step="1" class="${r.linjer[i].rabattAvkorta ? "over-grensa" : ""}"
                 placeholder="${r.rabattProsent || 0}"
                 value="${linje.rabatt === undefined || linje.rabatt === null ? "" : linje.rabatt}"
                 aria-label="Rabatt i prosent, maks ${r.linjer[i].maksRabatt}">
               <span class="hint">maks ${r.linjer[i].maksRabatt} %</span>`
        }</td>
        <td class="tal linjesum">${
          r.linjer[i].rabattKr
            ? `<span class="hint strok">${kr(r.linjer[i].sum)}</span><br>${kr(
                r.linjer[i].sum - r.linjer[i].rabattKr
              )}`
            : kr(r.linjer[i].sum)
        }</td>
        <td class="linjeknappar">
          <button class="btn btn-ghost btn-sm" data-opp="${i}" ${i === 0 ? "disabled" : ""}
            aria-label="Flytt linjen opp" title="Flytt opp">↑</button>
          <button class="btn btn-ghost btn-sm" data-ned="${i}" ${
            i === u.linjer.length - 1 ? "disabled" : ""
          } aria-label="Flytt linjen ned" title="Flytt ned">↓</button>
          <button class="btn btn-ghost btn-sm" data-kopier="${i}"
            aria-label="Lag en kopi av linjen" title="Kopier">⧉</button>
          <button class="btn btn-ghost btn-sm" data-slett="${i}"
            aria-label="Slett linjen" title="Slett">✕</button>
        </td>
      </tr>`;
    })
    .join("");

  const innhald = `
    <div id="tilbodsskjema">
    ${
      tilbodsutkastFraKladd
        ? `<div class="notice notice-info">
             <strong>Fortsetter der du slapp.</strong> Det du hadde begynt på ble lagret
             ${sidanTekst(tilbodsutkastFraKladd)}, og er hentet fram igjen.
             <button class="btn btn-ghost btn-sm mt-1" id="tbForkast">Forkast og start på nytt</button>
           </div>`
        : ""
    }
    <p class="hint">Prisene finnes bare her, aldri på nettsiden. Kunden ser ingenting
      før du deler tilbudet. Alt du skriver blir husket underveis, også om du
      lukker vinduet.</p>
    <div class="field">
      <label for="tbPrisbok">Hent fra prislisten ${VINDEX_PRISLISTE.namn}</label>
      <select id="tbPrisbok">
        <option value="">Velg en artikkel — den legges til som ny linje …</option>
        ${vindexPrisbokGrupper()
          .map((g) => `<optgroup label="${vindexT(g.navn)}">${g.val
            .map((o) => `<option value="${o.id}">${vindexT(o.navn)}</option>`)
            .join("")}</optgroup>`)
          .join("")}
      </select>
      <input id="tbPrisbokSok" list="tbPrisbokListe" autocomplete="off" class="mt-1"
        placeholder="Søk på artikkelnummer eller navn …">
      <datalist id="tbPrisbokListe">${vindexPrisbokGrupper()
        .flatMap((g) => g.val)
        .map((o) => `<option value="${vindexT(o.navn)} (${vindexT(o.id)})"></option>`)
        .join("")}</datalist>
      <p class="hint">Prisen kommer ferdig utfylt inkl. mva, men du kan overstyre den på linjen.
        Velger du en modell, kommer stolper, topp, krans og veggfeste med av seg selv —
        med antall 0, så du fyller inn det prosjektet trenger og sletter resten.</p>
      ${
        tilbodsutkast.linjer.some((l) => l.varegruppe === "lys")
          ? ""
          : `<button type="button" class="btn btn-ghost btn-sm" id="tbLys">
               + Kunden vil ha lys
             </button>`
      }
    </div>
    <div class="table-scroll" style="border:none">
      <table class="linjer">
        <thead><tr>
          <th>Artnr</th><th>Hva</th><th class="tal">Antall</th><th>Enhet / plassering</th>
          <th class="tal">Pris per enhet</th><th>Rabatt</th><th class="tal">Sum</th><th></th>
        </tr></thead>
        <tbody id="tilbodsrader">${rader}</tbody>
        <tbody id="tbDelsum">${delsumRadHtml(r)}</tbody>
        <tfoot>
          ${
            // Montering og frakt høyrer til tilbodet, men ikkje til rabatten.
            // Dei sto berre i eigne felt under tabellen, og då las seljaren
            // delelista som om det var heile tilbodet. No står dei her, med
            // luft over og med grunnen skriven ut — så ingen prøver å gi
            // rabatt på ein fraktpris som er ei rekning frå transportøren.
            r.montering && r.montering.sum
              ? `<tr class="utanforrabatt">
                   <td colspan="5"><span class="bolknamn">Montering</span>
                     <span class="hint">${vindexT(r.montering.forklaring || "Arbeid, ikke materiell")}</span></td>
                   <td>${
                     r.montering.rabattKr
                       ? `<span class="hint">− ${kr(r.montering.rabattKr)} (${r.montering.rabattProsent} %)</span>`
                       : `<span class="hint">ingen rabatt</span>`
                   }</td>
                   <td class="tal linjesum">${kr(r.montering.sum)}</td><td></td>
                 </tr>`
              : ""
          }
          ${
            r.frakt && r.frakt.pris
              ? `<tr class="utanforrabatt">
                   <td colspan="5"><span class="bolknamn">Frakt</span>
                     <span class="hint">${
                       r.frakt.pakker ? r.frakt.pakker + " pakker — " : ""
                     }regning fra transportøren, ikke vår margin</span></td>
                   <td><span class="hint">ingen rabatt</span></td>
                   <td class="tal linjesum">${kr(r.frakt.pris)}</td><td></td>
                 </tr>`
              : ""
          }
        </tfoot>
      </table>
    </div>
    <div class="btn-row mt-1">
      <button class="btn btn-ghost btn-sm" id="tbNyLinje">+ Legg til linje</button>
    </div>
    <p class="hint mt-1 mb-0" id="tbListepris">${listeprisHtml(r)}</p>
    <div id="tbStandardvarsel">${standardvarselHtml(r)}</div>

    <div class="feltrutenett mt-2">
      <div class="field"><label for="tbRabattP">Rabatt (%)</label>
        <input id="tbRabattP" type="number" min="0" max="100" step="1" value="${u.rabattProsent}"></div>
      <div class="field"><label for="tbRabattKr">Rabatt (kr)</label>
        <input id="tbRabattKr" type="number" min="0" step="100" value="${u.rabattKr}"
          placeholder="${r.rabattProsent ? Math.round((r.linjesum * r.rabattProsent) / 100) : ""}"></div>
      <div class="field"><label for="tbFastpris">Fast pris for materiellet (kr)</label>
        <input id="tbFastpris" type="number" min="0" step="100" value="${u.fastpris}">
        <p class="hint">Erstatter listeprisen på delelisten. Frakt og montering
          kommer i tillegg — de har egne felt lenger nede.</p></div>
      <div class="field"><label for="tbGyldig">Gyldig til</label>
        <input id="tbGyldig" type="date" value="${u.gyldigTil}"></div>
      <div class="field brei"><label for="tbNotat">Notat til kunden</label>
        <textarea id="tbNotat" style="min-height:60px"
          placeholder="Leveringstid, forbehold, hva som er inkludert …">${u.notat || ""}</textarea></div>
    </div>

    ${monteringsfeltHtml(u.montering, r.montering)}
    ${fraktfeltHtml(u.frakt, r.frakt)}

    <label class="avkryssrad mt-2">
      <input type="checkbox" id="tbVisLinjeprisar"${u.visLinjeprisar ? " checked" : ""}>
      <span>Vis prisen på hver linje i tilbudet kunden får</span>
    </label>
    <p class="hint">Uten haken ser kunden hva som inngår, men bare én pris —
      den avtalte, inkludert frakt.</p>

    <label class="avkryssrad">
      <input type="checkbox" id="tbVisRabatt"${u.visRabatt !== false ? " checked" : ""}>
      <span>Vis rabatten til kunden</span>
    </label>
    <p class="hint">Av: kunden ser ikkje prisen på linjene eller rabatten, berre det
      avtalte beløpet for materiellet. Gjeld når prisen blir vist.</p>

    <div class="tilbodsum mt-2" id="tbSummar">${tilbodsumHtml(r)}</div>
    <p class="hint mt-1">Prisene i listen er inkl. mva — det er det privatkunden
      betaler. Tallet uten mva står ved siden av, for de tilfellene du trenger det.
      Prisgrunnlag: ${VINDEX_PRISLISTE.kjelde}.</p>
    </div>`;

  opneModal(
    "Tilbud til " + ((lead.kunde || {}).navn || "kunden"),
    innhald,
    `<span class="spacer hint">${
      (lead.tilbud || {}).deltMedKunde ? "Delt med kunden " + datoTekst(lead.tilbud.deltMedKunde) : "Ikke delt med kunden"
    }</span>
     <button class="btn btn-ghost" id="tbAvbryt">Avbryt</button>
     <button class="btn btn-accent" id="tbLagre">Lagre tilbudet</button>`
  );

  // Les alt inn i utkastet og teikn på nytt, så summen følgjer med medan
  // seljaren skriv. Fokuset blir sett tilbake der han var.
  const les = () => {
    // Berre rader som faktisk er ei linje. Tabellen har òg bolkskilje
    // («Belysning») og fotrader for montering og frakt, og indeksen i tabellen
    // er difor ikkje den same som indeksen i lista. Den står på rada.
    $$("#tilbodsrader tr[data-linje]").forEach((rad) => {
      const i = parseInt(rad.dataset.linje, 10);
      const linje = u.linjer[i];
      if (!linje) return;
      const foerUtforing = linje.utforing;
      const foerVare = linje.kode;
      rad.querySelectorAll("[data-felt]").forEach((felt) => {
        const verdi = felt.value;
        // «vare» er nedtrekket på ei følgjelinje. Den skriv ikkje eit felt som
        // heiter vare — den byter kva artikkel linja er.
        if (felt.dataset.felt === "vare") {
          linje.kode = verdi;
          return;
        }
        linje[felt.dataset.felt] =
          ["antall", "enhetspris", "rabatt"].includes(felt.dataset.felt)
            ? verdi === "" ? "" : parseFloat(verdi)
            : verdi;
      });

      // Byter seljaren artikkel på ei følgjelinje, følgjer namn og pris med.
      // Ein pris han har overstyrt sjølv blir ståande så lenge artikkelen er
      // den same — det er berre byttet som set den på nytt.
      if (linje.varegruppe && linje.kode !== foerVare) {
        const art = vindexPrislinje(linje.kode);
        if (art) {
          linje.navn = art.navn;
          linje.enhet = art.enhet || "stk";
          linje.enhetspris = art.pris;
        }
      }

      // Byter seljaren mellom «etter mål» og ein standardlengd, byter både
      // eininga og prisen betydning: 24 løpemeter er ikkje 24 seksjoner.
      // Difor blir prisen sett på nytt — men berre når valet faktisk endra seg,
      // så ein pris seljaren har overstyrt ikkje blir skriven over.
      if (linje.modellkode && linje.utforing !== foerUtforing) {
        const lengd = vindexUtforingslengd(linje.utforing);
        linje.seksjonslengd = lengd;
        if (lengd) {
          const std = vindexStandardpris(linje.modellkode, lengd);
          linje.enhet = "seksjoner";
          if (std) linje.enhetspris = std.pris;
        } else {
          linje.enhet = "lm";
          const m = vindexModellpris(linje.modellkode);
          if (m != null) linje.enhetspris = m;
        }
      }
    });
    const verdiAv = (id) => {
      const el = $(id);
      return el ? el.value : "";
    };
    u.rabattProsent = verdiAv("#tbRabattP");
    u.rabattKr = verdiAv("#tbRabattKr");
    u.fastpris = verdiAv("#tbFastpris");
    u.gyldigTil = verdiAv("#tbGyldig");
    u.notat = verdiAv("#tbNotat");

    const avtale = $("#tbMontAvtale");
    u.montering = {
      timar: verdiAv("#tbMontTimar"),
      reisetimar: verdiAv("#tbMontReise"),
      menn: verdiAv("#tbMontMenn"),
      fastsum: verdiAv("#tbMontFast"),
      rabattProsent: verdiAv("#tbMontRabatt"),
      // «Etter avtale» skjuler felta, men lèt dei stå i skjemaet — timane
      // seljaren alt har skrive blir difor med, og kjem tilbake om han
      // ombestemmer seg.
      etterAvtale: avtale ? avtale.checked : false,
    };

    u.frakt = {
      kjelde: verdiAv("#tbFraktKjelde") || "seksjonar",
      seksjonar: verdiAv("#tbFraktSeksjonar"),
      sprosser: verdiAv("#tbFraktSprosser"),
      manuell: verdiAv("#tbFraktManuell"),
    };

    const linjeprisar = $("#tbVisLinjeprisar");
    u.visLinjeprisar = linjeprisar ? linjeprisar.checked : true;
    const rabattsynleg = $("#tbVisRabatt");
    u.visRabatt = rabattsynleg ? rabattsynleg.checked : true;
  };

  /**
   * Oppdater berre tala som er rekna ut — aldri felta seljaren skriv i.
   *
   * Før teikna vi heile dialogen på nytt for kvart tastetrykk, og sette
   * markøren tilbake etterpå. Det gjekk ikkje på talfelt: `setSelectionRange`
   * finst ikkje på `input[type=number]`, så markøren hamna på plass null, og
   * «25» kom ut som «52». No blir skrivefelta ståande urørte, og berre
   * summane bytta ut.
   */
  const oppdaterSummar = () => {
    const rekna = vindexRegnTilbod(u, tilbodskontekst());
    rekna.linjer.forEach((l, i) => {
      const rad = document.querySelector(`tr[data-linje="${i}"]`);
      if (!rad) return;
      // Summen må vise rabatten i det han blir skriven, ikkje først når
      // dialogen blir teikna på nytt. Ser seljaren same tal etter å ha skrive
      // 30 %, trur han feltet ikkje verka og skriv det ein gong til.
      const celle = rad.querySelector(".linjesum");
      if (celle)
        celle.innerHTML = l.rabattKr
          ? `<span class="hint strok">${kr(l.sum)}</span><br>${kr(l.sum - l.rabattKr)}`
          : kr(l.sum);
      // Og grensa skal vise seg på feltet med ein gong den er broten.
      const rabattfelt = rad.querySelector('[data-felt="rabatt"]');
      if (rabattfelt) rabattfelt.classList.toggle("over-grensa", !!l.rabattAvkorta);
    });
    const summar = $("#tbSummar");
    if (summar) summar.innerHTML = tilbodsumHtml(rekna);
    const montSum = $("#montSum");
    if (montSum) montSum.innerHTML = monteringSumHtml(rekna.montering);
    const fraktSum = $("#fraktSum");
    if (fraktSum) fraktSum.innerHTML = fraktSumHtml(rekna.frakt);
    const delsumboks = $("#tbDelsum");
    if (delsumboks) delsumboks.innerHTML = delsumRadHtml(rekna);
    const listeboks = $("#tbListepris");
    if (listeboks) listeboks.innerHTML = listeprisHtml(rekna);
    const stdboks = $("#tbStandardvarsel");
    if (stdboks) stdboks.innerHTML = standardvarselHtml(rekna);
    const rabattKr = $("#tbRabattKr");
    if (rabattKr)
      rabattKr.placeholder = rekna.rabattProsent
        ? String(Math.round((rekna.linjesum * rekna.rabattProsent) / 100))
        : "";
  };

  // Lyttaren heng på skjemaet, ikkje på dialogen. Dialogen blir gjenbrukt av
  // ordreseddelen og bekreftelsen, og ein lyttar frå tilbodet ville då lese
  // etter felt som ikkje finst — og kaste feil ved kvart tastetrykk.
  $("#tilbodsskjema").addEventListener("input", (e) => {
    // Prisbok-veljaren har si eiga handtering under. Køyrer vi omteikninga her
    // òg, blir lista teikna på nytt før valet er lese, og artikkelen forsvinn.
    if (e.target && e.target.id === "tbPrisbok") return;
    les();
    // «Etter avtale» viser og skjuler felta over. Det er einaste gongen
    // strukturen endrar seg, og då held det å skru klassa av og på — vi treng
    // framleis ikkje teikne felta på nytt.
    if (e.target && e.target.id === "tbMontAvtale") {
      const felt = $("#montFelt");
      if (felt) felt.classList.toggle("hidden", e.target.checked);
    }
    // Utføringa er det einaste valet som endrar eit anna felt på same linja.
    // Ein select har ingen markør å miste, så vi skriv den nye prisen rett inn
    // i staden for å teikne heile skjemaet på nytt.
    if (e.target && e.target.dataset && e.target.dataset.felt === "utforing") {
      const rad = e.target.closest("tr[data-linje]");
      const i = rad && parseInt(rad.dataset.linje, 10);
      const prisfelt = rad && rad.querySelector('[data-felt="enhetspris"]');
      if (prisfelt && u.linjer[i]) prisfelt.value = u.linjer[i].enhetspris;
    }
    // Same for ei følgjelinje der artikkelen blir bytt: les() har alt sett den
    // nye prisen på linja, men feltet på skjermen står med den gamle til nokon
    // skriv den inn. Ein seljar som ser 684 kr etter å ha valt ein stolpe til
    // 1 152, trur prisen er overstyrt.
    if (e.target && e.target.dataset && e.target.dataset.felt === "vare") {
      const rad = e.target.closest("tr[data-linje]");
      const i = rad && parseInt(rad.dataset.linje, 10);
      const linje = u.linjer[i];
      if (linje) {
        const prisfelt = rad.querySelector('[data-felt="enhetspris"]');
        if (prisfelt) prisfelt.value = linje.enhetspris;
        const einingsfelt = rad.querySelector('[data-felt="enhet"]');
        if (einingsfelt) einingsfelt.value = linje.enhet;
        const artcelle = rad.querySelector("td.artnr");
        if (artcelle) artcelle.textContent = linje.kode || "";
      }
    }
    if (e.target && e.target.id === "tbFraktKjelde") {
      const valt = e.target.value;
      [["fraktFeltSeksjonar", "seksjonar"], ["fraktFeltSprosser", "sprosser"], ["fraktFeltManuell", "manuell"]]
        .forEach(([id, kjelde]) => {
          const el = document.getElementById(id);
          if (el) el.classList.toggle("hidden", valt !== kjelde);
        });
    }
    oppdaterSummar();
    lagreTilbodskladd();
  });

  // Fritekst-søket går same veg som nedtrekket: artikkelnummeret i parentes
  // blir sett i veljaren, og veljarens eigen lyttar legg linja til.
  $("#tbPrisbokSok").addEventListener("change", (e) => {
    const treff = /\(([^()]+)\)\s*$/.exec(e.target.value || "");
    e.target.value = "";
    const velg = $("#tbPrisbok");
    if (!treff || !velg || !velg.querySelector(`option[value="${CSS.escape(treff[1])}"]`)) return;
    velg.value = treff[1];
    velg.dispatchEvent(new Event("change", { bubbles: true }));
  });

  $("#tbPrisbok").addEventListener("change", (e) => {
    const linje = vindexPrislinje(e.target.value);
    e.target.value = "";
    if (!linje) return;
    les();
    // Er den einaste linja tom, blir den fylt ut i staden for at vi legg til
    // ei ny — elles sit seljaren att med ei blank linje øvst i tilbodet.
    const siste = u.linjer[u.linjer.length - 1];
    const tom = siste && !siste.navn && !siste.enhetspris;
    const ny = {
      ...vindexTomTilbodslinje(),
      // Artikkelnummeret blir med på linja, ikkje berre i namnet: det er slik
      // verktøyet kan kjenne igjen monteringstimane og minne om rabatten.
      kode: linje.kode || "",
      // Modellkoden på linja gjer at vi kan tilby standardlengdene som finst
      // for nettopp denne modellen — og at ordreseddelen veit kva den er.
      modellkode: (vindexAlleModellar().find((m) => m.artikkel === linje.kode) || {}).kode || "",
      utforing: "maal",
      navn: linje.navn + (linje.kode ? " (" + linje.kode + ")" : ""),
      antall: 1,
      enhet: VINDEX_TILBODSENHETAR.includes(linje.enhet) ? linje.enhet : "stk",
      enhetspris: linje.pris,
      // Dei fleste stolpane i eit prosjekt står på linje. Seljaren endrar dei
      // få som er hjørne eller ende — det er raskare enn å velje alle.
      plassering: vindexErStolpe(linje.kode) ? "linje" : "",
    };
    if (tom) u.linjer[u.linjer.length - 1] = ny;
    else u.linjer.push(ny);

    // Ein modell dreg med seg stolpar, topp, krans og veggfeste. Dei kjem med
    // antal 0 — kor mange hjørnestolpar prosjektet treng står ikkje i
    // prislista, det står på tomta. Ei linje med null i er ikkje med i summen,
    // så ei linje som ikkje skulle vore der kostar ingenting om den blir
    // ståande.
    //
    // Vi legg dei berre til ein gong per modell: har seljaren alt sletta
    // stolpelinjene og legg til same modell igjen, skal dei ikkje kome tilbake.
    const folgjer = vindexFolgelinjer(linje);
    const alt = u.linjer.some((l) => l.folgjer === (linje.kode || linje.navn));
    if (folgjer.length && !alt)
      folgjer.forEach((f) => u.linjer.push({ ...vindexTomTilbodslinje(), ...f }));

    lagreKladd(tilbodskladdnokkel(lead), u);
    teiknTilbodsdialog(lead);
  });

  // Lys er eit spørsmål, ikkje ein artikkel. Svarar kunden ja, treng tilbodet
  // tre linjer: lyset i toppen, kabelen mellom dei, og trafoen som driv det.
  const lysknapp = $("#tbLys");
  if (lysknapp)
    lysknapp.addEventListener("click", () => {
      les();
      vindexLyslinjer().forEach((f) => u.linjer.push({ ...vindexTomTilbodslinje(), ...f }));
      lagreKladd(tilbodskladdnokkel(lead), u);
      teiknTilbodsdialog(lead);
    });

  $("#tbNyLinje").addEventListener("click", () => {
    les();
    u.linjer.push(vindexTomTilbodslinje());
    lagreKladd(tilbodskladdnokkel(lead), u);
    teiknTilbodsdialog(lead);
  });

  // Rekkjefølgja på linjene er ikkje kosmetikk. Tilbodet blir lese av kunden,
  // og ei deleliste der stolpane står mellom to rekkverksmodellar er vanskeleg
  // å kontrollere. Difor kan linjene flyttast.
  const flytt = (frå, til) => {
    les();
    if (til < 0 || til >= u.linjer.length) return;
    const [linje] = u.linjer.splice(frå, 1);
    u.linjer.splice(til, 0, linje);
    lagreKladd(tilbodskladdnokkel(lead), u);
    teiknTilbodsdialog(lead);
  };
  $$("#tilbodsrader [data-opp]").forEach((b) =>
    b.addEventListener("click", () => flytt(Number(b.dataset.opp), Number(b.dataset.opp) - 1))
  );
  $$("#tilbodsrader [data-ned]").forEach((b) =>
    b.addEventListener("click", () => flytt(Number(b.dataset.ned), Number(b.dataset.ned) + 1))
  );

  // Kopi: same artikkel ein gong til, rett under. Brukt når same modell går
  // igjen i ei anna lengd, eller same stolpe står på ein annan plassering —
  // då er det antalet og plasseringa som skal endrast, ikkje alt det andre.
  $$("#tilbodsrader [data-kopier]").forEach((b) =>
    b.addEventListener("click", () => {
      les();
      const i = Number(b.dataset.kopier);
      u.linjer.splice(i + 1, 0, { ...u.linjer[i] });
      lagreKladd(tilbodskladdnokkel(lead), u);
      teiknTilbodsdialog(lead);
    })
  );

  $$("#tilbodsrader [data-slett]").forEach((b) =>
    b.addEventListener("click", () => {
      les();
      u.linjer.splice(parseInt(b.dataset.slett, 10), 1);
      if (!u.linjer.length) u.linjer.push(vindexTomTilbodslinje());
      lagreKladd(tilbodskladdnokkel(lead), u);
      teiknTilbodsdialog(lead);
    })
  );

  const forkast = $("#tbForkast");
  if (forkast)
    forkast.addEventListener("click", () => {
      slettKladd(tilbodskladdnokkel(lead));
      tilbodsutkastFraKladd = null;
      opneTilbod(lead);
    });

  // «Avbryt» lukker vinduet, men kastar ikkje arbeidet. Skal utkastet vekk,
  // finst det ein eigen knapp for det — og det skal vere eit val, ikkje noko
  // som skjer fordi ein trykte feil stad.
  $("#tbAvbryt").addEventListener("click", lukkModal);
  $("#tbLagre").addEventListener("click", async () => {
    les();
    const rekna = vindexRegnTilbod(u, tilbodskontekst());
    if (!rekna.gyldig) return melding("Legg inn minst én linje med pris, eller en fast pris for materiellet.", "warn");

    const tilbud = {
      ...(lead.tilbud || {}),
      linjer: u.linjer.filter((x) => x.navn || x.enhetspris),
      rabattProsent: parseFloat(u.rabattProsent) || 0,
      rabattKr: rekna.rabattKr,
      // Det seljaren skreiv i kronefeltet er overstyringa. Summen over er det
      // som blei gitt, og han blir ikkje lest tilbake som overstyring.
      rabattKrOverstyring: Number.isFinite(parseFloat(u.rabattKr)) ? parseFloat(u.rabattKr) : null,
      fastpris: rekna.fastpris,
      gyldigTil: u.gyldigTil,
      notat: u.notat.trim(),
      frakt: { ...u.frakt, sum: rekna.frakt.sum },
      visLinjeprisar: u.visLinjeprisar,
      visRabatt: u.visRabatt,
      montering: {
        ...u.montering,
        // Summen blir lagra ferdig rekna, så ordreseddelen og statistikken
        // slepp å rekne den ut på nytt frå satsar som kan ha endra seg.
        sum: rekna.montering.sum,
      },
      sum: rekna.sum,
      dato: new Date().toISOString(),
      av: app.brukar.navn,
      // Har daglig leder gått over grensene, blir det lagra på tilbodet og
      // ikkje avgjort av kven som ser på det. Elles ville prisen kunden fekk
      // endra seg neste gong seljaren opna tilbodet sitt, fordi grensene då
      // slo inn igjen — og kunden hadde fått eit anna tal enn han vart lova.
      ...(rekna.overGrense
        ? {
            utanGrenser: true,
            grenserFraveketAv: app.brukar.navn,
            grenserFraveketDato: new Date().toISOString(),
          }
        : {}),
    };
    await lagreLead(lead, { tilbud }, [
      `Tilbud satt opp: ${kr(rekna.sum)}${rekna.harFastpris ? " (fast materiellpris)" : ""}, ${
        tilbud.linjer.length
      } linjer. Ikke delt med kunden ennå.`,
      // Eit fråvik frå rabattgrensene skal stå i historikken med namn på seg.
      // Det er den einaste staden nokon kan sjå kvifor prisen er som den er.
      rekna.overGrense
        ? `Rabattgrensene fraveket på ${rekna.overGrense} linje${
            rekna.overGrense > 1 ? "r" : ""
          } av ${vindexT(app.brukar.navn)}.`
        : "",
    ]);
    // Tilbodet er lagra på leadet no — utkastet har gjort jobben sin.
    slettKladd(tilbodskladdnokkel(lead));
    tilbodsutkastFraKladd = null;
    lukkModal();
    teikn();
    melding("Tilbudet er lagret. Del det når du er klar.");
  });
}

/** Tilbodet slik kunden ser det — utskriftsvenleg. */
/**
 * Summeringa av materiellet på kundeutskrifta.
 *
 * Med rabatten synleg: veiledende sum, det som er gjeve i rabatt og det avtalte
 * beløpet. Med rabatten skjult: berre det avtalte beløpet, så kunden ikkje kan
 * rekne seg fram til rabatten ved å trekkje frå.
 */
function materielRaderKunde(r) {
  const avtalt = (tekst) => `<div><span>${tekst}</span><span>${kr(r.prosjekt)}</span></div>`;
  if (!r.visRabatt) return avtalt(r.harFastpris ? "Fast pris for materiell" : "Materiell");
  // Påslag: avtalt pris over veiledende sum. Kunden skal ikkje kunne rekne det ut.
  if (r.harFastpris && r.paslag) return avtalt("Avtalt pris materiell");
  if (r.harFastpris) {
    return `<div><span>Veiledende sum materiell</span><span>${kr(r.linjesum)}</span></div>
      ${r.fastprisRabatt > 0 ? `<div><span>Rabatt</span><span>− ${kr(r.fastprisRabatt)}</span></div>` : ""}
      ${avtalt("Avtalt pris materiell")}`;
  }
  if (r.rabattKr) {
    return `<div><span>Veiledende sum materiell</span><span>${kr(r.linjesum)}</span></div>
      <div><span>Rabatt</span><span>− ${kr(r.rabattKr)}</span></div>
      ${avtalt("Materiell etter rabatt")}`;
  }
  return avtalt("Sum materiell");
}

function tilbodsHtml(lead) {
  const t = lead.tilbud || {};
  const r = vindexRegnTilbod(t, tilbodskontekst());
  const k = lead.kunde || {};
  const seljar = app.seljarar.find((s) => s.id === lead.seljarId) || app.brukar;

  return `<div class="tilbodsark">
    <p class="hint mb-0">${vindexT(VINDEX_FIRMA.navn)} · ${vindexT(VINDEX_FIRMA.adresse)} · ${vindexT(VINDEX_FIRMA.telefon)}</p>
    <h3 class="mt-1">Tilbud til ${vindexT(k.navn)}</h3>
    <p class="hint">${[k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ")}
      · ${new Date().toLocaleDateString("nb-NO")}${t.gyldigTil ? " · gyldig til " + t.gyldigTil : ""}</p>
    ${
      r.visLinjeprisar && r.visRabatt && !r.paslag
        ? `<table class="data">
             <thead><tr><th>Beskrivelse</th><th>Antall</th><th>Pris per enhet</th><th>Sum</th></tr></thead>
             <tbody>
               ${r.linjer
                 .filter((l) => l.navn)
                 .map(
                   (l) => `<tr><td>${vindexT(l.navn)}</td><td>${l.antall} ${l.enhet}</td>
                     <td>${kr(l.enhetspris)}</td><td>${kr(l.sum)}</td></tr>`
                 )
                 .join("")}
             </tbody>
           </table>`
        : `<h4 class="mt-1">Dette inngår</h4>
           <table class="data">
             <thead><tr><th>Beskrivelse</th><th>Antall</th></tr></thead>
             <tbody>
               ${r.linjer
                 .filter((l) => l.navn)
                 .map((l) => `<tr><td>${vindexT(l.navn)}</td><td>${l.antall} ${l.enhet}</td></tr>`)
                 .join("")}
             </tbody>
           </table>`
    }
    <div class="tilbodsum">
      ${
        r.visLinjeprisar
          ? `${materielRaderKunde(r)}
            ${
              r.frakt.oppgitt
                ? `<div><span>Frakt</span><span>${
                    r.frakt.hentesSjolv ? "Kunden henter selv" : r.frakt.utanforTabellen ? "Avtales" : kr(r.frakt.sum)
                  }</span></div>`
                : ""
            }
            ${
              r.montering.oppgitt && !r.montering.etterAvtale
                ? `<div><span>Montering og reise</span><span>${kr(r.montering.sum)}</span></div>`
                : ""
            }`
          : ""
      }
      <div class="total"><span>${totaletikett(r)}</span><span>${kr(r.sum)}</span></div>
    </div>
    <p class="hint mt-1">${VINDEX_PRISLISTE.mvaTekst} Sum uten mva: ${kr(vindexEksMva(r.sum))}. ${
      VINDEX_FIRMA.garantiAr ? VINDEX_FIRMA.garantiAr + " års garanti." : ""
    }</p>
    ${
      r.montering.oppgitt && !r.montering.etterAvtale
        ? `<p class="hint">Montering utføres av Vindex. ${VINDEX_MONTERING.inkluderer}
             ${VINDEX_MONTERING.reisemerknad}</p>`
        : ""
    }
    ${t.notat ? `<p>${t.notat}</p>` : ""}
    <p class="mt-2">Med vennlig hilsen<br><strong>${vindexT(seljar.navn)}</strong><br>
      ${vindexT(seljar.telefon)} ${seljar.epost ? "· " + seljar.epost : ""}</p>
  </div>`;
}

/**
 * Kva totalen faktisk omfattar.
 *
 * «Inkludert frakt og montering» på eit tilbod der kunden hentar sjølv og
 * monteringa ikkje er avtalt, er ikkje ei forenkling — det er feil. Etiketten
 * fortel kva som er med, og ikkje meir.
 */
function totaletikett(r) {
  const med = [];
  if (r.frakt.oppgitt && !r.frakt.hentesSjolv && !r.frakt.utanforTabellen) med.push("frakt");
  if (r.montering.oppgitt && !r.montering.etterAvtale) med.push("montering");
  if (!med.length) return "Avtalt pris";
  return "Avtalt pris, inkludert " + med.join(" og ");
}

// ---------------------------------------------------------------------------
// Samla tilbod
// ---------------------------------------------------------------------------
// Ein kunde som skal ha rekkverk, sprosser og terrassegulv har tre tilbod i
// verktøyet og skal ha eitt ark i handa. Dette er det arket.
//
// Dei tre blir ikkje slegne saman i datamodellen, og det er med vilje: dei blir
// rekna på heilt ulike måtar — rekkverket per linje med rabatt og grenser,
// sprossene av ein rutetabell, terrassegulvet av pakker. Å tvinge dei inn i
// same form ville øydelagt alle tre. Dei står difor som kvar sin bolk med si
// eiga sum, og blir lagde saman til slutt.
//
// Frakta står som tre linjer, ikkje ei. Kvar varegruppe har si eiga frakttabell,
// og vi slår dei ikkje saman på eige initiativ — det er ei prissak, ikkje ei
// utrekningssak.

/** Kva tilbod finst på denne kunden? */
function samlaDelar(lead) {
  const delar = [];

  const t = lead.tilbud || {};
  const r = vindexRegnTilbod(t, tilbodskontekst());
  // Prisane på linjene og rabatten er berre med når kunden skal sjå dei.
  const visPrisar = r.visLinjeprisar && r.visRabatt;
  const visLinjesummar = visPrisar && !r.paslag;
  // Med fast pris er rabatten det fastprisen tek av linjesummen, ikkje
  // linjerabatten. Då står summen og rabatten og materiellet opp mot kvarandre.
  const rabattKunde = r.harFastpris ? Math.max(0, r.fastprisRabatt) : r.rabattKr;
  if (r.gyldig)
    delar.push({
      id: "deleliste",
      tittel: "Rekkverk, gjerde og levegg",
      linjer: r.linjer.filter((l) => l.navn).map((l) => ({
        navn: l.navn, antall: l.antall, enhet: l.enhet, sum: l.sum,
      })),
      materiell: r.prosjekt,
      rabatt: visPrisar ? rabattKunde : 0,
      linjesum: r.linjesum,
      frakt: r.frakt.oppgitt && !r.frakt.hentesSjolv && !r.frakt.utanforTabellen ? r.frakt.sum : 0,
      fraktMerknad: r.frakt.hentesSjolv ? "Kunden henter selv" : r.frakt.utanforTabellen ? "Avtales" : "",
      montering: r.montering.oppgitt && !r.montering.etterAvtale ? r.montering.sum : 0,
      visLinjeprisar: visLinjesummar,
    });

  const sp = lead.sprossetilbod || {};
  if ((sp.rader || []).length) {
    const s = vindexSprossesum(sp.rader, { rabatt: sp.rabatt, utanFrakt: sp.utanFrakt });
    delar.push({
      id: "sprosser",
      tittel: "Sprosser",
      linjer: [
        { navn: "Sprosser etter måleskjema", antall: s.stk, enhet: "stk", sum: s.grunnsum },
      ].concat(
        visPrisar && s.rabattKr
          ? [{ navn: `Rabatt ${s.rabatt} %`, antall: 1, enhet: "", sum: -s.rabattKr }]
          : []
      ),
      // `materiell` er grunnlaget for rabatt og provisjon lenger ute, og frakt
      // står for seg. Før blei frakta lagd til to gonger her: ein gong inne i
      // summen og ein gong i fraktfeltet.
      materiell: s.netto,
      frakt: s.frakt || 0,
      uavklart: s.uavklart,
      visLinjeprisar: visPrisar,
    });
  }

  const te = lead.terrassetilbod || {};
  if ((te.linjer || []).length)
    delar.push({
      id: "terrasse",
      tittel: "Terrassegulv",
      linjer: te.linjer.map((l) => ({ navn: l.navn, antall: l.antall, enhet: l.enhet, sum: l.sum })),
      materiell: te.linjer.reduce((n, l) => n + l.sum, 0),
      frakt: (vindexTerrassefrakt(te.pakker) || {}).pris || 0,
      fraktMerknad: (vindexTerrassefrakt(te.pakker) || {}).utanforTabellen ? "Over 25 pakker — avtales" : "",
      visLinjeprisar: true,
    });

  return delar;
}

function samlaTilbodHtml(lead) {
  const delar = samlaDelar(lead);
  const k = lead.kunde || {};
  const seljar = app.seljarar.find((s) => s.id === lead.seljarId) || app.brukar;

  const materiell = delar.reduce((n, d) => n + d.materiell, 0);
  const frakt = delar.reduce((n, d) => n + d.frakt, 0);
  const montering = delar.reduce((n, d) => n + (d.montering || 0), 0);
  const total = materiell + frakt + montering;

  return `<div class="tilbodsark">
    <p class="hint mb-0">${vindexT(VINDEX_FIRMA.navn)} · ${vindexT(VINDEX_FIRMA.adresse)} · ${vindexT(VINDEX_FIRMA.telefon)}</p>
    <h3 class="mt-1">Tilbud til ${vindexT(k.navn)}</h3>
    <p class="hint">${[k.adresse, k.postnr, k.poststed].filter(Boolean).join(", ")}
      · ${new Date().toLocaleDateString("nb-NO")}</p>

    ${delar
      .map(
        (d) => `<h4 class="mt-2">${d.tittel}</h4>
          <table class="data">
            <thead><tr><th>Beskrivelse</th><th>Antall</th>${
              d.visLinjeprisar ? "<th>Sum</th>" : ""
            }</tr></thead>
            <tbody>${d.linjer
              .map(
                (l) => `<tr><td>${vindexT(l.navn)}</td><td>${l.antall} ${l.enhet || ""}</td>${
                  d.visLinjeprisar ? `<td>${kr(l.sum)}</td>` : ""
                }</tr>`
              )
              .join("")}</tbody>
          </table>
          <div class="tilbodsum tilbodsum-liten">
            ${
              d.rabatt
                ? `<div><span>Veiledende sum materiell</span><span>${kr(d.linjesum)}</span></div>
                   <div><span>Rabatt</span><span>− ${kr(d.rabatt)}</span></div>`
                : ""
            }
            <div><span>Materiell</span><span>${kr(d.materiell)}</span></div>
            ${
              d.frakt
                ? `<div><span>Frakt</span><span>${kr(d.frakt)}</span></div>`
                : d.fraktMerknad
                ? `<div><span>Frakt</span><span>${d.fraktMerknad}</span></div>`
                : ""
            }
            ${d.montering ? `<div><span>Montering og reise</span><span>${kr(d.montering)}</span></div>` : ""}
            ${
              d.uavklart
                ? `<div><span class="hint">${d.uavklart} linje${
                    d.uavklart > 1 ? "r" : ""
                  } må prises manuelt</span><span></span></div>`
                : ""
            }
          </div>`
      )
      .join("")}

    <h4 class="mt-2">Til sammen</h4>
    <div class="tilbodsum">
      <div><span>Materiell</span><span>${kr(materiell)}</span></div>
      ${
        frakt
          ? `<div><span>Frakt — ${delar.filter((d) => d.frakt).length} forsendelser</span><span>${kr(frakt)}</span></div>`
          : ""
      }
      ${montering ? `<div><span>Montering og reise</span><span>${kr(montering)}</span></div>` : ""}
      <div class="total"><span>Avtalt pris</span><span>${kr(total)}</span></div>
    </div>
    <p class="hint mt-1">${VINDEX_PRISLISTE.mvaTekst} Sum uten mva: ${kr(vindexEksMva(total))}.${
      VINDEX_FIRMA.garantiAr ? " " + VINDEX_FIRMA.garantiAr + " års garanti." : ""
    }</p>
    ${
      delar.filter((d) => d.frakt).length > 1
        ? `<p class="hint">Hver varegruppe sendes fra sin egen produksjon og har egen frakt.</p>`
        : ""
    }
    <p class="mt-2">Med vennlig hilsen<br><strong>${vindexT(seljar.navn)}</strong><br>
      ${vindexT(seljar.telefon)} ${seljar.epost ? "· " + seljar.epost : ""}</p>
  </div>`;
}

function visSamlaTilbod(lead) {
  const delar = samlaDelar(lead);
  opneModal(
    "Samlet tilbud — " + delar.length + " deler",
    samlaTilbodHtml(lead),
    `<button class="btn btn-ghost" id="stLukk">Lukk</button>
     <button class="btn" id="stSkrivUt">Skriv ut / lagre som PDF</button>`
  );
  $("#stLukk").addEventListener("click", lukkModal);
  $("#stSkrivUt").addEventListener("click", () => skrivUtDialog("Tilbud", lead.kunde || {}));
}

function visTilbodsvindu(lead) {
  opneModal(
    "Tilbudet slik kunden ser det",
    tilbodsHtml(lead),
    `<span class="spacer hint">${
      (lead.tilbud || {}).deltMedKunde ? "Delt " + datoTekst(lead.tilbud.deltMedKunde) : "Ikke delt med kunden"
    }</span>
     <button class="btn btn-ghost" id="tvLukk">Lukk</button>
     <button class="btn" id="tvSkrivUt">Skriv ut / lagre som PDF</button>`
  );
  $("#tvLukk").addEventListener("click", lukkModal);
  $("#tvSkrivUt").addEventListener("click", () => skrivUtDialog("Tilbud", lead.kunde || {}));
}

/**
 * Del tilbodet med kunden.
 *
 * Dette er det einaste steget som gjer tilbodet synleg utanfor verktøyet, så
 * det skal vere eit medvite klikk — og det er her statusen går til «tilbud
 * sendt», ikkje når summen blei rekna ut.
 */
async function delTilbod(lead) {
  const t = lead.tilbud || {};
  const r = vindexRegnTilbod(t, tilbodskontekst());
  const k = lead.kunde || {};

  opneModal(
    "Del tilbudet med kunden",
    `<p>Tilbudet på <strong>${kr(r.sum)}</strong>${r.harFastpris ? " (fast materiellpris)" : ""}
       blir markert som sendt til <strong>${vindexT(k.navn)}</strong>.</p>
     <p class="hint">Verktøyet sender ingenting selv — du sender tilbudet slik du pleier,
       på e-post eller i posten. Dette registrerer at det er gjort, slik at oppfølgingen
       og statistikken stemmer.</p>
     ${
       k.epost
         ? `<p class="mt-1"><a class="btn btn-sm" id="dtEpost"
              href="mailto:${vindexT(k.epost)}?subject=${encodeURIComponent("Tilbud fra Vindex")}&body=${encodeURIComponent(
             "Hei " + (k.navn || "") + ",\\n\\nTakk for henvendelsen. Her er tilbudet vårt på " +
               kr(r.sum) + " inkl. mva (" + kr(vindexEksMva(r.sum)) + " eks. mva)." +
               "\\n\\n" + (t.notat || "") +
               "\\n\\nMed vennlig hilsen\\n" + app.brukar.navn + "\\n" + VINDEX_FIRMA.navn
           )}">✉️ Åpne e-post til ${vindexT(k.epost)}</a></p>`
         : '<p class="hint">Kunden har ingen e-postadresse registrert.</p>'
     }`,
    `<button class="btn btn-ghost" id="dtAvbryt">Avbryt</button>
     <button class="btn btn-accent" id="dtBekreft">Marker som sendt</button>`
  );

  $("#dtAvbryt").addEventListener("click", lukkModal);
  $("#dtBekreft").addEventListener("click", async () => {
    const naa = new Date().toISOString();
    await lagreLead(
      lead,
      {
        tilbud: { ...t, deltMedKunde: naa, sum: r.sum },
        status: vindexLoftStatus(lead.status, "tilbud_sendt"),
        // Å sende tilbod er kundekontakt. Utan dette ville leadet blitt raudt
        // dagen etter, sjølv om seljaren nettopp hadde vore i kontakt.
        sisteKontakt: naa,
      },
      [`Tilbud på ${kr(r.sum)} delt med kunden.`]
    );
    lukkModal();
    teikn();
    melding("Tilbudet er registrert som sendt.");
  });
}

/** Kunden sa ja: gå rett til ordreseddelen med delelista som utgangspunkt. */
function akseptertTilbod(lead) {
  const t = lead.tilbud || {};
  const r = vindexRegnTilbod(t, tilbodskontekst());
  const skjema = vindexSkjemaFor((lead.produkt || {}).id);

  // Delelista blir lest om til felt på ordreseddelen med ein gong, slik at
  // seljaren ser kva som blir overført før han seier ja — og kva som ikkje kan
  // overførast fordi det ikkje står der.
  const overfort = vindexTilbodTilOrdre(t, (lead.produkt || {}).id);
  const felt = {
    ...overfort.felt,
    referanse: "Tilbud " + datoTekst(t.dato),
    pris_tilpasset: r.prosjekt,
    pris_montering: r.montering.etterAvtale ? "" : r.montering.sum,
    pris_total: r.sum,
  };
  if (overfort.uplassert.length)
    felt.kommentarer = overfort.uplassert.map((l) => `${l.antall} ${l.enhet} ${vindexT(l.navn)}`).join("\n");

  const manglar = vindexOrdremanglar(skjema, felt, []);
  const overforte = Object.keys(overfort.felt).length;

  opneModal(
    "Kunden aksepterte",
    `<p>Tilbudet på <strong>${kr(r.sum)}</strong> er akseptert. Ordreseddelen —
       «${skjema.kort}» — fylles ut av delelisten, så du slipper å skrive den om igjen.</p>

     <div class="notice notice-good">
       <strong>${overforte} felt fylles ut automatisk.</strong><br>
       ${
         overforte
           ? Object.entries(overfort.felt)
               .map(([id, v]) => `${feltnamn(skjema, id)}: ${feltvisning(skjema, id, v, (lead.produkt || {}).id)}`)
               .join("<br>")
           : "Delelisten har ingen linjer å overføre — bare fast pris for materiellet."
       }
     </div>

     ${
       overfort.uplassert.length
         ? `<div class="notice notice-info mt-1">
              <strong>Disse har ikke et eget felt på ordreseddelen</strong> og legges i
              kommentarfeltet, så produksjonen ser dem:<br>
              ${overfort.uplassert.map((l) => `${l.antall} ${l.enhet} ${vindexT(l.navn)}`).join("<br>")}
            </div>`
         : ""
     }

     ${
       manglar.length
         ? `<div class="notice notice-warn mt-1">
              <strong>Dette må du fylle ut selv.</strong> Delelisten er en prisliste, ikke
              en arbeidstegning — målene finnes ikke der:<br>
              ${manglar.map((m) => "• " + m).join("<br>")}
            </div>`
         : ""
     }

     <p class="hint">Ordreseddelen er det produksjonen lager etter. Målene må kontrolleres
       der uansett — du får en siste bekreftelse før den sendes.</p>`,
    `<button class="btn btn-ghost" id="atAvbryt">Ikke ennå</button>
     <button class="btn btn-accent" id="atOrdre">Åpne ordreseddelen</button>`
  );

  $("#atAvbryt").addEventListener("click", lukkModal);
  $("#atOrdre").addEventListener("click", async () => {
    await lagreLead(lead, { tilbud: { ...t, akseptert: new Date().toISOString() } }, [
      `Kunden aksepterte tilbudet på ${kr(r.sum)}. Ordreseddelen fylt ut fra delelisten (${overforte} felt).`,
    ]);
    opneOrdreskjema(lead, { felt, rader: [], frisk: true, fraTilbod: true });
  });
}

/** Namnet på eit felt slik det står i skjemaet — brukt når vi viser kva som blei overført. */
function feltnamn(skjema, id) {
  for (const seksjon of skjema.seksjonar) {
    const f = seksjon.felt.find((x) => x.id === id);
    if (f) return f.navn;
  }
  return id;
}

function feltvisning(skjema, id, verdi, produktId) {
  for (const seksjon of skjema.seksjonar) {
    const f = seksjon.felt.find((x) => x.id === id);
    if (f) return vindexFelttekst(f, verdi, produktId);
  }
  return verdi;
}

// ---------------------------------------------------------------------------
// Bistand frå daglig leder
// ---------------------------------------------------------------------------
function opneBistand(lead) {
  const leiar = (VINDEX_KONTAKTAR || []).find((k) => /daglig leder/i.test(k.rolle || "")) || {};

  opneModal(
    "Involver daglig leder",
    `<p class="hint">Forespørselen legger seg på dette leadet, ikke i en innboks. Både du
       og daglig leder ser den her, og den blir stående til den er besvart.</p>
     <div class="field">
       <label for="biSak">Hva gjelder det?</label>
       <select id="biSak">
         ${VINDEX_BISTANDSSAKER.map((s) => `<option value="${s.id}">${vindexT(s.navn)}${s.hjelp ? " — " + s.hjelp : ""}</option>`).join("")}
       </select>
     </div>
     <div class="field">
       <label for="biTekst">Kort om saken</label>
       <textarea id="biTekst" style="min-height:90px"
         placeholder="Hva står du fast på, og hva trenger du svar på?"></textarea>
     </div>
     <p class="field-error hidden" id="biFeil">Skriv noen ord om hva du trenger hjelp til.</p>
     ${
       leiar.navn
         ? `<p class="hint">Går til ${vindexT(leiar.navn)}${leiar.telefon ? " · " + leiar.telefon : ""}.
              Haster det, ring — dette er ikke et varslingssystem.</p>`
         : ""
     }`,
    `<button class="btn btn-ghost" id="biAvbryt">Avbryt</button>
     <button class="btn btn-accent" id="biSend">Be om bistand</button>`
  );

  $("#biAvbryt").addEventListener("click", lukkModal);
  $("#biSend").addEventListener("click", async () => {
    const beskrivelse = $("#biTekst").value.trim();
    if (beskrivelse.length < 5) {
      $("#biFeil").classList.remove("hidden");
      return;
    }
    const sak = $("#biSak").value;
    await lagreLead(
      lead,
      {
        bistand: {
          sak,
          beskrivelse,
          bedt: new Date().toISOString(),
          av: app.brukar.navn,
          avId: app.brukar.uid,
          status: "bedt",
        },
      },
      [`Ba daglig leder om bistand (${vindexBistandNavn(sak)}): ${beskrivelse}`]
    );
    lukkModal();
    teikn();
    melding("Daglig leder ser forespørselen på leadet.");
  });
}

function opneBistandssvar(lead) {
  const b = lead.bistand || {};
  opneModal(
    "Svar på bistandsforespørselen",
    `<div class="notice notice-info">
       <strong>${vindexBistandNavn(b.sak)}</strong> — ${b.av}, ${datoTekst(b.bedt)}<br>«${b.beskrivelse}»
     </div>
     <div class="field">
       <label for="bsSvar">Svar</label>
       <textarea id="bsSvar" style="min-height:90px"
         placeholder="Hva er avklart, og hva kan selgeren love kunden?"></textarea>
     </div>
     <p class="field-error hidden" id="bsFeil">Skriv et svar først.</p>`,
    `<button class="btn btn-ghost" id="bsAvbryt">Avbryt</button>
     <button class="btn btn-accent" id="bsLagre">Send svar</button>`
  );

  $("#bsAvbryt").addEventListener("click", lukkModal);
  $("#bsLagre").addEventListener("click", async () => {
    const svar = $("#bsSvar").value.trim();
    if (svar.length < 3) {
      $("#bsFeil").classList.remove("hidden");
      return;
    }
    await lagreLead(
      lead,
      {
        bistand: {
          ...b,
          status: "besvart",
          svar,
          svarAv: app.brukar.navn,
          svarTid: new Date().toISOString(),
        },
      },
      [`Daglig leder svarte: ${svar}`]
    );
    lukkModal();
    teikn();
    melding("Svaret ligger på leadet.");
  });
}


// ---------------------------------------------------------------------------
// Ordreinngang — same tal som hovudkontoret ser
// ---------------------------------------------------------------------------
// Seljaren skal kunne sjå korleis året ligg an mot i fjor utan å spørje nokon.
// Diagrammet er det same som på hovudkontorsida, og hentar frå same stad —
// vindexAarsdata() — så dei to sidene aldri viser ulike tal for same året.
//
// Panelet hjå seljaren viser heile selskapet, ikkje berre hans eigne ordrar.
// Det er referansen han treng: er mai svak i år, er det verdt å vite om det
// gjeld han eller alle.
let ordreinngangAarSeljar = null;  // vel år ved fyrste teikning

function ordreinngangAaraSeljar() {
  const ut = new Set([new Date().getFullYear()]);
  (app.ordrar || []).forEach((o) => {
    const d = tid(o.opprettet);
    if (d) ut.add(d.getFullYear());
  });
  Object.entries(typeof VINDEX_ORDREINNGANG === "object" ? VINDEX_ORDREINNGANG : {})
    .forEach(([a, v]) => { if (v && (v.manad || []).some((m) => m.sum)) ut.add(Number(a)); });
  if (VINDEX_FJOR && (VINDEX_FJOR.manad || []).some((m) => m.sum)) ut.add(VINDEX_FJOR.aar);
  return Array.from(ut).sort();
}

function teiknOrdreinngangSeljar() {
  const el = $("#ordreinngangSeljar");
  if (!el || erLager()) return;
  const aara = ordreinngangAaraSeljar();
  if (ordreinngangAarSeljar === null) ordreinngangAarSeljar = vindexStartaar(aara, app.ordrar);
  if (!aara.includes(ordreinngangAarSeljar)) ordreinngangAarSeljar = aara[aara.length - 1];

  const data = vindexAarsdata(ordreinngangAarSeljar, app.ordrar);
  const forrige = vindexAarsdata(ordreinngangAarSeljar - 1, app.ordrar);
  const sum = data.manad.reduce((n, m) => n + m.sum, 0);

  el.innerHTML = `
    <div class="panel-topp">
      <h2>Ordreinngang</h2>
      <span class="spacer"></span>
      <span class="hint">Hele selskapet, eks. mva</span>
    </div>
    <div class="fanerad mt-1 no-print">
      ${aara
        .map(
          (a) => `<button class="fane${a === ordreinngangAarSeljar ? " aktiv" : ""}"
            data-seljaraar="${a}" aria-pressed="${a === ordreinngangAarSeljar}">${a}</button>`
        )
        .join("")}
    </div>
    ${
      vindexErDemotal(ordreinngangAarSeljar)
        ? `<div class="notice notice-warn mt-1"><strong>Demotall.</strong> Tallene for
             ${ordreinngangAarSeljar} er oppdiktet for demonstrasjon.</div>`
        : ""
    }
    ${
      data.manad.length
        ? manadsdiagram(data.manad, forrige.manad, ordreinngangAarSeljar,
                        forrige.manad.length ? ordreinngangAarSeljar - 1 : null)
        : `<p class="notice notice-info mt-1">Ingen tall for ${ordreinngangAarSeljar} ennå.</p>`
    }
    ${
      data.manad.length
        ? `<p class="hint mb-0 mt-1">${
            ordreinngangAarSeljar === new Date().getFullYear() ? "Hittil i år" : "Året"
          }: <strong>${kr(sum)}</strong>${
            data.periode && data.periode !== "hele året" ? ` (${data.periode})` : ""
          }.</p>`
        : ""
    }`;

  $$("#ordreinngangSeljar [data-seljaraar]").forEach((b) =>
    b.addEventListener("click", () => {
      ordreinngangAarSeljar = Number(b.dataset.seljaraar);
      teiknOrdreinngangSeljar();
    })
  );
}

// ---------------------------------------------------------------------------
// Mitt salg og min provisjon
// ---------------------------------------------------------------------------
// Provisjonen har til no berre stått på kvar einskild sak. Det svarer på «kva
// fekk eg for denne», men ikkje på «kor ligg eg an» — og det siste er det
// seljaren faktisk lurer på når han opnar verktøyet.
//
// Grunnlaget er dei solgte sakene mine, ikkje ordrane: det er tilbodet som
// ber rabatten, og rabatten er det som avgjer satsen. Ei solgt sak utan
// tilbodslinjer tel som salg utan provisjonsgrunnlag, og det skal synast —
// eit tal som ser lågt ut utan forklaring får folk til å tru det er feil.

function minSalsstatus(aar = new Date().getFullYear()) {
  if (erLager()) return null;
  const meg = app.seljarar.find((s) => s.id === app.brukar.uid) || app.brukar;
  const mine = (app.leads || []).filter(
    (l) => l.seljarId === app.brukar.uid && l.status === "solgt"
  );

  let salg = 0, provisjon = 0, tal = 0, utanGrunnlag = 0, manglarSats = 0, overGrensa = 0;
  mine.forEach((l) => {
    const naar = tid(l.statusEndret) || tid(l.opprettet);
    if (!naar || naar.getFullYear() !== aar) return;
    tal++;

    const rekna = vindexRegnTilbod(l.tilbud || {}, tilbodskontekst());
    const harSprosser = ((l.sprossetilbod || {}).rader || []).length > 0;

    if (!rekna.gyldig && !harSprosser) {
      // Ingen tilbodslinjer. Salet er likevel eit sal — står det ein ordre på
      // saka, veit vi kva det vart. Provisjonen kan vi ikkje rekne, for det er
      // rabatten på linjene som avgjer satsen, og den finst ikkje her.
      const ordre = (app.ordrar || []).find((o) => o.leadId === l.id);
      const verdi = ordre ? vindexOrdreVerdi(ordre) : 0;
      salg += verdi;
      utanGrunnlag++;
      return;
    }

    salg += rekna.sum || 0;
    const pr = vindexProvisjon(rekna, meg);
    if (pr) {
      provisjon += pr.sum;
      manglarSats += pr.manglarSats;
      overGrensa += pr.overTabellen;
    }
    const sp = vindexSprosseprovisjon(l.sprossetilbod, meg);
    if (sp) {
      salg += sp.netto || 0;
      provisjon += sp.sum || 0;
      if (sp.manglarSats) manglarSats++;
    }
  });

  return { aar, salg, provisjon, tal, utanGrunnlag, manglarSats, overGrensa };
}

function minSalsrute() {
  const st = minSalsstatus();
  if (!st) return "";
  if (!vindexHarProvisjonssatsar() && !st.salg) return "";

  const merknader = [];
  if (st.utanGrunnlag)
    merknader.push(
      st.utanGrunnlag === 1
        ? "1 solgt sak har ingen tilbudslinjer — den teller i salget, men gir ingen provisjon her."
        : `${st.utanGrunnlag} solgte saker har ingen tilbudslinjer — de teller i salget, men gir ingen provisjon her.`
    );
  if (st.manglarSats)
    merknader.push(`${st.manglarSats} linje${st.manglarSats === 1 ? "" : "r"} mangler sats.`);
  if (st.overGrensa)
    merknader.push(`${st.overGrensa} linje${st.overGrensa === 1 ? "" : "r"} over 35 % — ingen provisjon.`);

  return `
    <div class="minsals no-print">
      <div class="panel-topp" style="margin-bottom:.5rem">
        <h3 class="mt-0 mb-0">Mitt salg ${st.aar}</h3>
        <span class="spacer"></span>
        <span class="hint">${st.tal} solgt${st.tal === 1 ? "" : "e"}</span>
      </div>
      <div class="kpi-row" style="grid-template-columns:repeat(2,1fr)">
        <div class="kpi">
          <div class="kpi-num">${vindexKrKort(st.salg)}</div>
          <div class="kpi-label">solgt for</div>
        </div>
        <div class="kpi">
          <div class="kpi-num tekst-god">${vindexKrKort(st.provisjon)}</div>
          <div class="kpi-label">min provisjon</div>
        </div>
      </div>
      ${merknader.length ? `<p class="hint mb-0 mt-1">${merknader.join(" ")}</p>` : ""}
      <p class="hint mb-0 mt-1">Regnet av tilbudene på sakene du har solgt i år.
        Frakt, glassklemmer, stålfot, porthengsler og låser gir ingen provisjon.</p>
    </div>`;
}
