// ============================================================================
// VINDEX — LAGER OG INNKJØP PÅ HOVUDKONTORET
// ----------------------------------------------------------------------------
// Dette er skjermbiletet til motoren i js/lager.js. Motoren reknar, denne fila
// teiknar; ingen tal blir rekna ut her.
//
// Sikringa ligg ikkje i det som blir teikna. Ho ligg i at innkjøpsprisane er
// ei eiga samling med eigen regel: Firestore-reglar verkar på dokument og
// ikkje på felt, så eit varekort ein seljar får lese ville teke med seg alt
// som stod på det. Difor er varekortet og innkjøpslina to dokument med same
// artikkelnummer, og difor hentar denne sida dei i to kall.
// ============================================================================

import {
  $, $$, app, fb, melding, opneModal, lukkModal, skrivUtDel,
} from "./verktoy-felles.js?v=412bbd48";
import { eksportValg, kopleEksport, tabellRader } from "./eksport.js?v=46733ba1";

// Alt som er henta, samla ein stad. Fyllast i lastLager og lesast av resten.
const VINDEX_KOSTFAKTORDOK = "_kostfaktor";

export const lagerdata = {
  varer: [], innkjop: {}, poster: [], bestillingar: [],
  grupper: {}, standard: VINDEX_KOSTFAKTOR_STANDARD, henta: false, feil: "",
  // Saldoen blir rekna av eit grunnlag pluss rørslene etter det. Historikken
  // lenger tilbake blir henta når nokon ber om den.
  heileHistorikken: false, grunnlagTid: "", nyeRorsler: 0,
  arskurs: {}, valutaLogg: [],
};

let fane = "varer";
let sok = "";
// Grensa er ein tryggleiksventil, ikkje ei sidevising.
//
// Ho stod på 200, og rad 200 er artikkel 4557 — så det såg ut som om
// registeret slutta der. Eg heva ho til 600, og då slutta det på 7750 i
// staden. Feilen var ikkje talet; feilen var at det fanst eit tal i det heile
// tatt like over det registeret faktisk er.
//
// Eit vareregister på 790 rader er ingenting for ein nettlesar. Grensa ligg no
// så høgt at ho berre slår inn dersom nokon ein gong får eit register i ein
// heilt annan storleik, og då seier ho tydeleg frå med ein knapp.
const VINDEX_RADGRENSE = 5000;
let visAlle = false;
// 364 av 790 artiklar er arbeid, frakt og montering. Dei har kostpris, men
// ingen beholdning, og dei er ikkje det folk leitar etter når dei opnar
// varelista. Dei er framleis eitt klikk unna.
let berreLagervarer = true;
// Lokasjonsfilteret i varelista. "" er alle, "__uten__" er artiklar utan lokasjon,
// elles namnet på ein lokasjon. Same reglar som Beholdning: ein artikkel står på
// dei lokasjonane vindexStader gir.
let lokfilter = "";

// ---------------------------------------------------------------------------
// Henting
// ---------------------------------------------------------------------------

/**
 * Hentar dei fire samlingane.
 *
 * `innkjop` og `bestilling` er stengde for alle andre enn hovudkontoret, så
 * dei kan feile på ein lagerbrukar utan at det er noko gale. Vi lèt dei feile
 * stille og viser varene likevel — ei side som krasjar fordi du ikkje har lov
 * til å sjå éin av fire ting, er ei side som ikkje seier kva som skjedde.
 */
/**
 * Hent alle rørslene, heile vegen tilbake.
 *
 * Dette er den tunge vegen, og den finst framleis fordi den trengst: skal ein
 * vite kva som stod på lager ein dato i fjor, må rørslene frå i fjor vere her.
 * Den blir køyrd når nokon ber om historikken, ikkje ved kvar sidelasting.
 */
export async function lastAlleRorsler() {
  // Demodata ER heile historikken. Utan dette blir flagget aldri sett, og
  // bevegelsesfana ber om historikken på nytt for kvar omteikning — som ho
  // sjølv utløyser. Ei evig løkke, og den hang testane.
  if (VINDEX_DEMOMODUS) { lagerdata.heileHistorikken = true; return; }
  if (lagerdata.heileHistorikken) return;
  try {
    const snap = await fb.getDocs(fb.lagerpostCol());
    lagerdata.poster = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    lagerdata.heileHistorikken = true;
    lagerdata.nyeRorsler = lagerdata.poster.length;
  } catch (e) {
    melding("Fikk ikke hentet hele bevegelseshistorikken: "
      + (e && e.message ? e.message : e), "warn");
  }
}

/**
 * Skriv eit nytt saldogrunnlag.
 *
 * Grunnlaget er ein snarveg og ikkje ei sanning, så det blir alltid bygd av
 * alle rørslene — aldri av det førre grunnlaget pluss noko. Ein sum som blir
 * bygd på ein sum arvar feilen for alltid.
 */
async function skrivSaldogrunnlag() {
  if (VINDEX_DEMOMODUS || app.brukar.rolle !== "admin") return;
  await lastAlleRorsler();
  if (!lagerdata.heileHistorikken) return;
  try {
    await fb.setDoc(fb.lagersaldoDoc(),
      vindexByggSnapshot(lagerdata.poster, new Date().toISOString()));
  } catch (e) {
    console.warn("Fikk ikke skrevet saldogrunnlaget.", e);
  }
}

export async function lastLager() {
  if (VINDEX_DEMOMODUS) { demolager(); return; }
  lagerdata.feil = "";
  lagerdata.kostdataFeil = false;
  lagerdata.heileHistorikken = false;
  try {
    // Saldoen er framleis summen av rørslene. Men rørslene blir aldri færre,
    // og å lese alle ved kvar sidelasting blir tyngre for kvar dag. Difor:
    // summen fram til eit tidspunkt, pluss det som har kome etterpå.
    const grunnlag = await fb.getDoc(fb.lagersaldoDoc()).catch(() => null);
    const snapshot = grunnlag && grunnlag.exists() ? grunnlag.data() : null;
    // Eit grunnlag utan reservasjonar er frå før det blei rett. Det blir ikkje brukt:
    // då les vi alt ein gong, og neste skriving tek med reservasjonane.
    const sidan = snapshot && snapshot.tid && snapshot.reservert ? snapshot.tid : "";
    const [v, poster] = await Promise.all([
      fb.getDocs(fb.varerCol()),
      fb.getDocs(sidan
        ? fb.query(fb.lagerpostCol(), fb.where("tid", ">", sidan))
        : fb.lagerpostCol()),
    ]);
    lagerdata.varer = v.docs.map((d) => ({ artnr: d.id, ...d.data() }));
    const nye = poster.docs.map((d) => ({ id: d.id, ...d.data() }));
    lagerdata.nyeRorsler = nye.length;
    lagerdata.grunnlagTid = sidan;
    // Grunnlaget blir gjort om til vanlege rørsler, så ingenting nedanfor
    // treng vite at det finst.
    lagerdata.poster = sidan ? [...vindexSnapshotPostar(snapshot), ...nye] : nye;
    lagerdata.heileHistorikken = !sidan;
  } catch (e) {
    lagerdata.feil = "Fikk ikke hentet varelisten: " + (e && e.message ? e.message : e);
  }
  // Har det hopa seg opp nok rørsler etter grunnlaget, blir det skrive på nytt.
  // Det skjer når hovudkontoret er inne, og krev ingen tenar.
  if (lagerdata.nyeRorsler > 500) skrivSaldogrunnlag();
  // Årskursen og historikken over han. Små samlingar: ei linje per valuta, og
  // ei linje per endring.
  try {
    const [vk, lg] = await Promise.all([
      fb.getDocs(fb.valutakursCol()),
      fb.getDocs(fb.valutakursLoggCol()),
    ]);
    lagerdata.arskurs = {};
    vk.docs.forEach((d) => (lagerdata.arskurs[d.id] = d.data() || {}));
    lagerdata.valutaLogg = lg.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    lagerdata.arskurs = {};
    lagerdata.valutaLogg = [];
    lagerdata.kostdataFeil = true;
  }
  // Listene for lokasjon, enhet og gruppe. Manglar dokumentet, eller feilar lesinga, blir standardlista brukt.
  try {
    const ls = await fb.getDoc(fb.listerDoc());
    lagerdata.lister = vindexListerMed(ls.exists() ? ls.data() : null);
  } catch (e) {
    lagerdata.lister = vindexListerMed(null);
  }
  // Varsla blir sjekka når hovudkontoret opnar lageret. Dei treng ingen
  // tenar: den som kan bestille er den som er her.
  oppdaterLagervarsel();
  try {
    const [i, b] = await Promise.all([
      fb.getDocs(fb.innkjopCol()),
      fb.getDocs(fb.bestillingCol()),
    ]);
    lagerdata.innkjop = {};
    // `_kostfaktor` er ikkje ein artikkel. Den ligg i same samlinga fordi
    // påslag er innkjøpsdata og skal vere like stengt, og blir plukka ut her
    // så den ikkje dukkar opp som artikkel nummer 789.
    i.docs.forEach((d) => {
      if (d.id === VINDEX_KOSTFAKTORDOK) {
        const k = d.data() || {};
        lagerdata.grupper = k.grupper || {};
        lagerdata.standard = k.standard || VINDEX_KOSTFAKTOR_STANDARD;
      } else {
        lagerdata.innkjop[d.id] = d.data() || {};
      }
    });
    lagerdata.bestillingar = b.docs.map((d) => ({ nr: d.id, ...d.data() }));
  } catch (e) {
    // Ingen melding: ein lagerbrukar SKAL ikkje få desse. Men strukturimporten må vite det,
    // for ein kostpris rekna utan innkjøpa blir feil, og då blir han frosen.
    lagerdata.innkjop = {};
    lagerdata.bestillingar = [];
    lagerdata.kostdataFeil = true;
  }
  lagerdata.henta = true;
}

function demolager() {
  lagerdata.heileHistorikken = true;
  lagerdata.arskurs = { CNY: { valuta: "CNY", kurs: 1.45, endraTid: "2026-01-05T09:00:00.000Z", endraAvNavn: "Magnus Farstad" } };
  lagerdata.valutaLogg = [
    { id: "d1", valuta: "CNY", fra: 1.40, til: 1.45, tid: "2026-01-05T09:00:00.000Z", avNavn: "Magnus Farstad", merknad: "Årskurs 2026" },
  ];
  lagerdata.varer = [
    { artnr: "7522", benevning: "Picket A11 127x127", gruppe: "1", enhet: "stk", lagervare: true, veilPris: 12 },
    { artnr: "7551", benevning: "Stolpe 127x127 hvit", gruppe: "1", enhet: "stk", lagervare: true, veilPris: 289 },
    { artnr: "3310", benevning: "Terrassebord løpemeter", gruppe: "3", enhet: "lm", lagervare: true, veilPris: 122 },
    { artnr: "3010", benevning: "Terrassebord pr. m²", gruppe: "3", enhet: "m2", lagervare: true, veilPris: 800,
      bestarAv: [{ artnr: "3310", antall: 6.55 }] },
    { artnr: "3030", benevning: "Arbeidskost", gruppe: "16", enhet: "min", lagervare: false, veilPris: 6.66 },
  ];
  lagerdata.innkjop = {
    7522: { innkjopspris: 3.89, valuta: "CNY", kurs: 1.45 },
    7551: { innkjopspris: 25.23, valuta: "CNY", kurs: 1.45 },
    3310: { innkjopspris: 50.04, valuta: "NOK", kurs: 1 },
    3030: { innkjopspris: 8.3, valuta: "NOK", kurs: 1 },
  };
  lagerdata.poster = [
    { id: "d1", artnr: "7522", lokasjon: "Lager 3", antall: 7492, type: "telling", tid: "2026-09-01" },
    { id: "d2", artnr: "7522", lokasjon: "Lager 3", antall: -120, type: "ordre", ref: "V-1042", tid: "2026-09-12" },
    { id: "d3", artnr: "7551", lokasjon: "Lager 3", antall: 1873, type: "innkjop", ref: "PO-68", tid: "2026-09-02" },
    { id: "d4", artnr: "3310", lokasjon: "Stavik", antall: 940, type: "telling", tid: "2026-09-01" },
  ];
  lagerdata.bestillingar = [
    { nr: "68", leverandor: "Zhejiang Tianjie", valuta: "CNY", kurs: 1.45, sendt: "2026-06-10",
      ventaLevert: "2026-09-02", lokasjon: "Lager 3", linjer: [
        { artnr: "7551", deiraArtnr: "5050", bestilt: 1873, enhetspris: 25.23, motteke: 1873, levDato: "2026-08-05" },
        { artnr: "7522", deiraArtnr: "1515", bestilt: 7492, enhetspris: 3.89, levDato: "2026-09-02" },
      ] },
  ];
  lagerdata.grupper = {};
  lagerdata.henta = true;
}

// ---------------------------------------------------------------------------
// Teikning
// ---------------------------------------------------------------------------

const FANER = [
  { id: "varer", navn: "Varer" },
  { id: "beholdning", navn: "Beholdning" },
  { id: "bevegelser", navn: "Bevegelser" },
  { id: "valuta", navn: "Valutakurs" },
  { id: "innkjop", navn: "Innkjøpsordrer" },
];

export function teiknLagerside() {
  const el = $("#lagerside");
  if (!el) return;
  if (!lagerdata.henta) { el.innerHTML = `<div class="panel"><p class="hint">Henter …</p></div>`; return; }

  el.innerHTML = `
    <nav class="fanerad" aria-label="Lager">
      ${FANER.map((f) => `<button class="fane${fane === f.id ? " aktiv" : ""}" data-lagerfane="${f.id}">${vindexT(f.navn)}</button>`).join("")}
      <span class="knapperad" style="margin-left:auto">
        ${eksportValg("lagerEksport")}
        <button class="btn btn-ghost btn-sm" id="lagerSkrivUt">Skriv ut</button>
      </span>
    </nav>
    ${lagerdata.feil ? `<div class="notice notice-warn mt-2">${vindexT(lagerdata.feil)}</div>` : ""}
    <div id="lagerinnhald" class="mt-2"></div>`;

  kopleEksport("lagerEksport", () => {
    const el = $("#lagerinnhald");
    return { tittel: lagertittel(), el, rader: tabellRader(el) };
  });
  $("#lagerSkrivUt").addEventListener("click", () =>
    skrivUtDel($("#lagerinnhald"), lagertittel()));

  $$("[data-lagerfane]").forEach((k) =>
    k.addEventListener("click", () => { fane = k.dataset.lagerfane; visAlle = false; teiknLagerside(); })
  );

  const inn = $("#lagerinnhald");
  if (fane === "varer") teiknVarer(inn);
  else if (fane === "beholdning") teiknBeholdning(inn);
  else if (fane === "valuta") teiknValuta(inn);
  else if (fane === "bevegelser") {
    // Bevegelsesfana ER historikken. Den hentar heile vegen tilbake, og gjer
    // det her i staden for ved kvar sidelasting.
    if (!lagerdata.heileHistorikken)
      lastAlleRorsler().then(() => {
        // Berre teikne på nytt om hentinga faktisk gav oss noko nytt.
        if (lagerdata.heileHistorikken) teiknLagerside();
      });
    teiknBevegelser(inn);
  }
  else teiknInnkjop(inn);
}

function tal(n, des = 0) {
  return (Number(n) || 0).toLocaleString("nb-NO", { minimumFractionDigits: des, maximumFractionDigits: des });
}
function kroner(n) { return tal(n, 2) + " kr"; }

/** Kostprisen slik den blir rekna: innkjøpspris, kurs, kostfaktor. */
/** Kostpris for ein enkeltartikkel, frå innkjøpa. Strukturvarer får vi ikkje herfrå. */
function enkeltKostpris(artnr) {
  const i = lagerdata.innkjop[artnr];
  if (!i) return 0;
  const vare = lagerdata.varer.find((v) => String(v.artnr) === String(artnr)) || {};
  const faktor = vindexKostfaktor(
    { gruppe: vare.gruppe, kostfaktor: i.kostfaktor }, lagerdata.grupper, lagerdata.standard
  );
  const arskurs = (lagerdata.arskurs[i.valuta || "NOK"] || {}).kurs;
  return vindexKostpris(i, faktor, arskurs).kostpris;
}

/**
 * Kostpris som beholdninga og tellelista bruker. For ei sett saman vare blir delane summerte,
 * og underartiklar som er tekne ut av kostverdien for eit halvfabrikat, blir ikkje med.
 */
function kostprisFor(artnr) {
  const vare = lagerdata.varer.find((v) => String(v.artnr) === String(artnr)) || {};
  if (!(vare.bestarAv || []).length) return enkeltKostpris(artnr);
  const varer = {};
  lagerdata.varer.forEach((x) => (varer[String(x.artnr)] = x));
  return vindexStrukturKostpris(String(artnr), varer, (a) => enkeltKostpris(a)).kostpris;
}

// -- Varer -------------------------------------------------------------------

function trefflista() {
  const t = sok.trim().toLowerCase();
  // Filteret gjeld lista, ikkje søket. Søkjer du på eit artikkelnummer som
  // ikkje er lagervare, skal du finne det — elles er svaret «finst ikkje»,
  // og det er feil svar.
  const grunnlag0 = berreLagervarer && !t
    ? lagerdata.varer.filter((v) => v.lagervare !== false)
    : lagerdata.varer;
  const grunnlag = lokfilter
    ? grunnlag0.filter((v) => vindexStader(v, vindexSaldoPerLokasjon(lagerdata.poster, v.artnr))
        .includes(lokfilter === "__uten__" ? "" : lokfilter))
    : grunnlag0;
  if (!t) return grunnlag;
  return grunnlag.filter(
    (v) => String(v.artnr).toLowerCase().includes(t)
      || String(v.benevning || "").toLowerCase().includes(t)
      || String(v.leverandor || "").toLowerCase().includes(t)
  );
}

function teiknVarer(el) {
  const treff = trefflista();
  const vis = visAlle ? treff : treff.slice(0, VINDEX_RADGRENSE);
  el.innerHTML = `
    <div class="panel">
      <div class="knapperad">
        <input id="lagerSok" placeholder="Søk artikkelnummer eller benevning" value="${vindexT(sok)}"
          style="flex:1;min-width:220px">
        <button class="btn btn-sm" id="nyVare">Ny artikkel</button>
        <button class="btn btn-ghost btn-sm" id="importer">Importer fra regneark</button>
        <button class="btn btn-ghost btn-sm" id="kostfaktorar">Kostfaktor per gruppe</button>
        <button class="btn btn-ghost btn-sm" id="importerStruktur">Importer strukturer</button>
        ${app.brukar.rolle === "admin" ? '<button class="btn btn-ghost btn-sm" id="importerVinpro">Importer HS og opprinnelse</button>' : ""}
        ${app.brukar.rolle === "admin" ? '<button class="btn btn-ghost btn-sm" id="listerknapp">Lister</button>' : ""}
        <button class="btn btn-ghost btn-sm" id="importerLokasjon">Importer lokasjoner</button>
        <button class="btn btn-ghost btn-sm" id="minstelager">Sett minstebeholdning</button>
        <button class="btn btn-ghost btn-sm" id="telleliste">Varetelling</button>
      </div>
      <label class="hakelinje mt-1"><input type="checkbox" id="berreLager"
        ${berreLagervarer ? "checked" : ""}> Vis kun lagervarer
        <span class="hint">— arbeid, frakt og montering er skjult. Søk finner dem uansett.</span></label>
      <div class="knapperad mt-1">
        <label>Lokasjon
          <select id="lagerLok">
            <option value="">Alle lokasjoner</option>
            <option value="__uten__"${lokfilter === "__uten__" ? " selected" : ""}>Uten lokasjon</option>
            ${listerForVisning().lokasjoner.map((l) =>
              `<option value="${vindexT(l)}"${l === lokfilter ? " selected" : ""}>${vindexT(l)}</option>`).join("")}
          </select></label>
      </div>
      <p class="hint mt-1"><strong>${tal(lagerdata.varer.length)} artikler i registeret</strong>${
        sok.trim() ? ` · ${tal(treff.length)} treff på søket`
          : berreLagervarer ? ` · ${tal(treff.length)} er lagervarer` : ""}.
        ${treff.length > vis.length
          ? `<strong>Listen er kortet ned til ${tal(vis.length)} rader.</strong>
             <button class="btn btn-ghost btn-sm" id="visAlleVarer">Vis alle ${tal(treff.length)}</button>`
          : ""}</p>
      ${!lagerdata.varer.length
        ? `<div class="notice mt-2">Registeret er tomt. Marker listen i Bravo, kopier,
             og trykk <strong>Importer fra regneark</strong> — det trengs ingen eksportfil.</div>`
        : `<table class="tabell mt-2">
            <thead><tr><th>Artnr</th><th>Benevning</th><th>Enhet</th><th class="hgr">Veil. pris</th>
              <th class="hgr">Kostpris</th><th class="hgr">Saldo</th>
              <th class="hgr">Reservert</th><th class="hgr">Min.</th>
              <th>Leverandør</th><th>Salgsvare</th><th>Ikke lagervare</th></tr></thead>
            <tbody>${vis.map(varerad).join("")}</tbody>
          </table>`}
    </div>`;

  const sokfelt = $("#lagerSok");
  sokfelt.addEventListener("input", () => {
    sok = sokfelt.value;
    const p = sokfelt.selectionStart;
    teiknVarer(el);
    const nytt = $("#lagerSok");
    nytt.focus();
    nytt.setSelectionRange(p, p);
  });
  $("#berreLager").addEventListener("change", (e) => {
    berreLagervarer = e.target.checked;
    teiknVarer(el);
  });
  $("#lagerLok").addEventListener("change", (e) => {
    lokfilter = e.target.value;
    visAlle = false;
    teiknVarer(el);
  });
  const alleKnapp = $("#visAlleVarer");
  if (alleKnapp) alleKnapp.addEventListener("click", () => { visAlle = true; teiknVarer(el); });
  $("#nyVare").addEventListener("click", () => opneVare(null));
  $("#importer").addEventListener("click", opneImport);
  $("#kostfaktorar").addEventListener("click", opneGruppefaktorar);
  $("#importerStruktur").addEventListener("click", opneStrukturimport);
  if ($("#importerVinpro")) $("#importerVinpro").addEventListener("click", opneVinproimport);
  if ($("#listerknapp")) $("#listerknapp").addEventListener("click", opneLister);
  $("#importerLokasjon").addEventListener("click", opneLokasjonimport);
  $("#minstelager").addEventListener("click", opneMinstelager);
  $("#telleliste").addEventListener("click", opneTelleliste);
  // Minstetalet kan skrivast rett i lista. Å opne eit artikkelkort for kvar av
  // 790 varer er ikkje ein jobb nokon gjer — og eit tal som er tungt å endre
  // blir ståande feil.
  $$("#lagerinnhald [data-minste]").forEach((felt) => {
    felt.addEventListener("click", (e) => e.stopPropagation());
    felt.addEventListener("change", async () => {
      const nr = felt.dataset.minste;
      const verdi = Math.max(0, Math.round(Number(felt.value) || 0));
      felt.value = verdi || "";
      const vare = lagerdata.varer.find((v) => String(v.artnr) === String(nr));
      if (!vare) return;
      const for_ = vare.minste;
      vare.minste = verdi;
      // Merket følgjer det nye talet med ein gong, utan å teikne lista på
      // nytt: ei omteikning ville teke fokus frå feltet ein står i.
      const merke = $(`[data-laagt="${nr}"]`);
      if (merke) {
        const tilgjengeleg = vindexLagersaldo(lagerdata.poster, nr)
          - vindexReservert(lagerdata.poster, nr);
        merke.classList.toggle("hidden", !(verdi > 0 && tilgjengeleg < verdi));
      }
      const rad = felt.closest("tr");
      if (rad) rad.classList.toggle("lagerlaagt", merke ? !merke.classList.contains("hidden") : false);
      if (VINDEX_DEMOMODUS) return;
      try {
        await fb.setDoc(fb.vareDoc(nr), { minste: verdi }, { merge: true });
        // Varslinga skal følgje det nye talet, ikkje det som stod då sida
        // vart lasta.
        await oppdaterLagervarsel();
        if (typeof window.__teiknVarsel === "function") window.__teiknVarsel();
      } catch (e) {
        vare.minste = for_;
        felt.value = for_ || "";
        melding("Fikk ikke lagret minstetallet: " + (e && e.message ? e.message : e), "warn");
      }
    });
  });

  $$("#lagerinnhald [data-vare]").forEach((r) =>
    r.addEventListener("click", () => opneVare(r.dataset.vare))
  );
}

function varerad(v) {
  const kost = kostprisFor(v.artnr);
  const lagervare = v.lagervare !== false;
  const saldoTal = lagervare ? vindexLagersaldo(lagerdata.poster, v.artnr) : 0;
  const reservert = lagervare ? vindexReservert(lagerdata.poster, v.artnr) : 0;
  const saldo = lagervare ? tal(saldoTal) : "";
  const minste = parseFloat(v.minste) || 0;
  // Det tilgjengelege avgjer, ikkje saldoen: er halve hylla lova bort, er
  // varen i praksis tom — og det er då ein vil vite det.
  const laagt = lagervare && minste > 0 && saldoTal - reservert < minste;
  return `<tr data-vare="${vindexT(v.artnr)}" style="cursor:pointer"${laagt ? ' class="lagerlaagt"' : ""}>
    <td><code>${vindexT(v.artnr)}</code></td>
    <td>${vindexT(v.benevning)}${vindexErStrukturvare(v) ? ' <span class="merke">struktur</span>' : ""}</td>
    <td>${vindexT(v.enhet || "")}</td>
    <td class="hgr">${v.veilPris ? kroner(v.veilPris) : ""}</td>
    <td class="hgr">${kost ? kroner(kost) : '<span class="hint">—</span>'}</td>
    <td class="hgr">${saldo}</td>
    <td class="hgr">${reservert ? tal(reservert) : '<span class="hint">—</span>'}</td>
    <td class="hgr">${lagervare
      ? `<input class="minsteinn" type="number" min="0" step="1" inputmode="numeric"
           value="${minste || ""}" data-minste="${vindexT(v.artnr)}" placeholder="—"
           aria-label="Minste beholdning for ${vindexT(v.artnr)}">
         <span class="merke merke-aatvaring${laagt ? "" : " hidden"}"
           data-laagt="${vindexT(v.artnr)}" title="Under minstebeholdningen">lavt</span>`
      : ""}</td>
    <td>${vindexT(v.leverandor || "")}</td>
    <td>${v.salgsvare === false ? "nei" : "ja"}</td>
    <td>${lagervare ? "" : "ja"}</td>
  </tr>`;
}

/**
 * Varsla om lågt lager.
 *
 * Eitt varsel per artikkel, med artikkelnummeret som dokument-id. Går den same
 * varen under grensa to gonger, er det framleis éi sak — ikkje to. Kjem den
 * over igjen, blir varselet lukka av seg sjølv: ein beskjed om noko som er i
 * orden er støy, og støy er korleis folk lærer seg å sjå forbi varselboksen.
 *
 * Berre hovudkontoret skriv desse. Lageret kan sjå dei, men databasen slepp
 * ikkje lagerrolla til å lage varsel — og det er rett: det er innkjøpet som
 * eig beskjeden om at noko må bestillast.
 */
async function oppdaterLagervarsel() {
  if (VINDEX_DEMOMODUS || app.brukar.rolle !== "admin") return;
  const varekart = {};
  lagerdata.varer.forEach((v) => (varekart[v.artnr] = v));
  const laage = vindexLaagtLager(varekart, lagerdata.poster);
  const under = new Set(laage.map((r) => String(r.artnr)));

  let gamle = [];
  try {
    const snap = await fb.getDocs(fb.varselCol());
    gamle = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    return; // Får vi ikkje lese varsla, skal vi ikkje skrive dei heller.
  }
  const opne = new Map(
    gamle.filter((v) => v.slag === "lager" && v.artnr && v.status !== "avklart")
         .map((v) => [String(v.artnr), v])
  );

  try {
    for (const r of laage) {
      const fraa = opne.get(String(r.artnr));
      const tekst =
        `${r.benevning || "Artikkel " + r.artnr}: ${tal(r.tilgjengeleg)} tilgjengelig` +
        `${r.reservert ? ` (${tal(r.saldo)} på lager, ${tal(r.reservert)} reservert)` : ""}` +
        `, minste er ${tal(r.minste)}.`;
      // Står varselet alt med same tal, er det ingenting nytt å seie.
      if (fraa && fraa.tekst === tekst) continue;
      await fb.setDoc(fb.varselDoc("lager-" + r.artnr), {
        slag: "lager",
        til: "alle",
        artnr: String(r.artnr),
        tittel: `Lavt lager: ${r.artnr} ${r.benevning || ""}`.trim(),
        tekst,
        status: "ope",
        opprettaAv: app.brukar.uid,
        opprettaNavn: app.brukar.navn || app.brukar.epost,
        opprettet: new Date().toISOString(),
      }, { merge: true });
    }
    for (const [artnr, v] of opne) {
      if (under.has(artnr)) continue;
      await fb.setDoc(fb.varselDoc(v.id), {
        status: "avklart",
        svar: "Beholdningen er over minstetallet igjen.",
        svarTid: new Date().toISOString(),
      }, { merge: true });
    }
  } catch (e) {
    console.warn("Fikk ikke oppdatert lagervarslene.", e);
  }
}

/**
 * Knappen som hentar dagens kurs.
 *
 * Same sak på artikkelkortet og på innkjøpsordren, så den står eitt sted.
 * Felta heiter `<prefiks>_valuta`, `<prefiks>_kurs` og `<prefiks>_kurssvar`.
 *
 * Kursen blir henta, VIST og godkjent — ikkje skriven rett inn. Eit tal som
 * endrar kostprisen på heile registeret skal eit menneske ha sett på først.
 */
function kopleKurshenting(prefiks, kvar) {
  const knapp = $(`#${prefiks}_hentkurs`);
  if (!knapp) return;
  knapp.addEventListener("click", async () => {
    const valuta = String($(`#${prefiks}_valuta`).value || "").trim().toUpperCase();
    const svarboks = $(`#${prefiks}_kurssvar`);
    const sei = (html, klasse = "notice") => {
      svarboks.className = `${klasse} mt-1`;
      svarboks.innerHTML = html;
      svarboks.classList.remove("hidden");
    };
    if (!valuta || valuta === "NOK") {
      sei("Kronekurs er alltid 1 — det er ingenting å hente.", "notice");
      return;
    }
    knapp.disabled = true;
    const gammalTekst = knapp.textContent;
    knapp.textContent = "Henter …";
    try {
      const res = await fetch(vindexKursadresse(valuta), { headers: { Accept: "text/csv" } });
      if (!res.ok) throw new Error("Norges Bank svarte " + res.status);
      const kurs = vindexLesKursSvar(await res.text());
      if (!kurs) throw new Error("Svaret kunne ikke leses");
      const naa = Number($(`#${prefiks}_kurs`).value) || 0;
      const rimeleg = vindexKursrimeleg(kurs.kurs, naa);
      sei(
        // Kursen blir vist slik han blir oppgitt — «100 CNY = 143,92 NOK» er
        // det ein finn igjen i nettbanken. Talet systemet reknar med står ved
        // sida av, så omrekninga er til å kontrollere og ikkje å tru på.
        (kurs.per > 1
          ? `<strong>${tal(kurs.per)} ${valuta} = ${tal(kurs.raa, 4)} NOK</strong>` +
            ` — det gir <strong>${tal(kurs.kurs, 4)}</strong> per ${valuta}`
          : `<strong>1 ${valuta} = ${tal(kurs.kurs, 4)} NOK</strong>`) +
          `${kurs.dato ? ` · kurs fra ${vindexT(kurs.dato)}` : ""} · Norges Bank.` +
          `${naa ? ` Står nå på ${tal(naa, 4)}.` : ""}` +
          (rimeleg ? "" : " <strong>Dette er mer enn en halvering eller dobling —" +
            " sjekk at det stemmer før du bruker det.</strong>") +
          ` <button class="btn btn-sm" type="button" id="${prefiks}_brukkurs">Bruk ${tal(kurs.kurs, 4)}</button>`,
        rimeleg ? "notice" : "notice notice-warn"
      );
      $(`#${prefiks}_brukkurs`).addEventListener("click", () => {
        const felt = $(`#${prefiks}_kurs`);
        felt.value = kurs.kurs;
        felt.dispatchEvent(new Event("input", { bubbles: true }));
        felt.dispatchEvent(new Event("change", { bubbles: true }));
        sei(`Kursen er satt til ${tal(kurs.kurs, 4)}. Trykk Lagre for å ta han med.`,
          "notice notice-good");
      });
    } catch (e) {
      sei(
        `Fikk ikke hentet kursen: ${vindexT(e && e.message ? e.message : String(e))}. ` +
          "Skriv den inn manuelt — kursen står på fakturaen fra leverandøren, " +
          "eller på norges-bank.no.",
        "notice notice-warn"
      );
    } finally {
      knapp.disabled = false;
      knapp.textContent = gammalTekst;
    }
  });
}

// -- Valutakurs -------------------------------------------------------------
//
// Hovudkontoret set årskursen per valuta. Han gjeld for alle artiklane i
// valutaen og for nye innkjøpsordrar, og han blir ståande til nokon endrar han.
// Kvar endring blir lagt til i historikken — ingen godkjenning, berre spor.
// Då kan ein gå tilbake i tid og sjå kva ein vare kosta på ein dato.

function teiknValuta(el) {
  const kanEndre = app.brukar && app.brukar.rolle === "admin";
  const kursar = lagerdata.arskurs || {};
  const valutaar = Object.keys(kursar).sort();
  const logg = [...(lagerdata.valutaLogg || [])]
    .sort((a, b) => String(b.tid || "").localeCompare(String(a.tid || "")));

  el.innerHTML = `
    <div class="panel">
      <p class="hint">Årskursen blir sett av hovudkontoret og gjeld for heile året. Han blir
        ståande til han blir endra, og kvar endring blir logga. Ein innkjøpsordre blir rekna med
        kursen som galdt då ordren blei laga.</p>
      <table class="tabell mt-2">
        <thead><tr><th>Valuta</th><th class="hgr">Årskurs</th><th>Sist endra</th><th>Av</th></tr></thead>
        <tbody>${valutaar.length ? valutaar.map((v) => `<tr>
          <td><strong>${vindexT(v)}</strong></td>
          <td class="hgr">${tal(kursar[v].kurs, 4)}</td>
          <td>${kursar[v].endraTid ? vindexT(new Date(kursar[v].endraTid).toLocaleDateString("nb-NO")) : ""}</td>
          <td>${vindexT(kursar[v].endraAvNavn || "")}</td></tr>`).join("")
          : `<tr><td colspan="4"><span class="hint">Ingen årskurs er satt ennå.</span></td></tr>`}</tbody>
      </table>

      ${kanEndre ? `
      <h3 class="mt-2">Sett årskurs</h3>
      <div class="feltrutenett">
        ${felt("vk_valuta", "Valuta", "CNY")}
        ${felt("vk_kurs", "Kurs (per 1 enhet)", "", 'type="number" step="0.0001"')}
        <div class="field"><label>&nbsp;</label>
          <button class="btn btn-ghost btn-sm" type="button" id="vk_hentkurs">Hent fra Norges Bank</button></div>
        ${felt("vk_merknad", "Merknad (valgfritt)", "")}
      </div>
      <div id="vk_kurssvar" class="notice mt-1 hidden"></div>
      <div class="knapperad mt-1"><button class="btn" id="vk_lagre">Lagre årskurs</button></div>
      <p class="hint">Kurs er per 1 enhet. Kina noterer per hundre — «100 CNY = 143,92 NOK» gir 1,4392.
        Store svingingar justerer du her; merknaden er der for å forklare kvifor.</p>`
      : `<p class="hint mt-2">Det er hovudkontoret som set årskursen.</p>`}

      <h3 class="mt-2">Kva kurs galdt på ein dato?</h3>
      <div class="knapperad">
        ${felt("vk_oppslag_valuta", "Valuta", "CNY")}
        ${felt("vk_oppslag_dato", "Dato", "", 'type="date"')}
        <button class="btn btn-ghost btn-sm" type="button" id="vk_slaa">Slå opp</button>
      </div>
      <div id="vk_svar" class="notice mt-1 hidden"></div>

      <h3 class="mt-2">Historikk</h3>
      ${logg.length ? `<table class="tabell">
        <thead><tr><th>Når</th><th>Valuta</th><th class="hgr">Frå</th><th class="hgr">Til</th><th>Av</th><th>Merknad</th></tr></thead>
        <tbody>${logg.map((x) => `<tr>
          <td>${vindexT(new Date(x.tid).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" }))}</td>
          <td>${vindexT(x.valuta)}</td>
          <td class="hgr">${x.fra == null ? '<span class="hint">—</span>' : tal(x.fra, 4)}</td>
          <td class="hgr">${tal(x.til, 4)}</td>
          <td>${vindexT(x.avNavn || "")}</td>
          <td>${vindexT(x.merknad || "")}</td></tr>`).join("")}</tbody>
      </table>` : `<div class="notice mt-1">Ingen endringar er logga ennå.</div>`}
    </div>`;

  kopleKurshenting("vk", "årskursen");
  $("#vk_slaa").addEventListener("click", () => {
    const v = String($("#vk_oppslag_valuta").value || "").trim().toUpperCase();
    const d = $("#vk_oppslag_dato").value;
    const svar = $("#vk_svar");
    svar.classList.remove("hidden");
    if (!v || !d) { svar.textContent = "Skriv inn valuta og dato."; return; }
    const kurs = vindexKursPaaDato(lagerdata.valutaLogg, v, d + "T23:59:59");
    svar.textContent = kurs == null
      ? `Ingen årskurs for ${v} på ${d}.`
      : `Årskursen for ${v} på ${d} var ${tal(kurs, 4)}.`;
  });
  if (kanEndre) $("#vk_lagre").addEventListener("click", lagreValutakurs);
}

/**
 * Set ny årskurs. Ingen godkjenning: lagra med det same, og endringa blir
 * lagt til i historikken med kven, når og kva kursen var før.
 */
async function lagreValutakurs() {
  const valuta = String($("#vk_valuta").value || "").trim().toUpperCase();
  const ny = parseFloat(String($("#vk_kurs").value).replace(",", "."));
  if (!valuta || valuta === "NOK") { melding("Kronekurs er alltid 1 — ingenting å lagre.", "warn"); return; }
  if (!(ny > 0)) { melding("Skriv inn kursen først.", "warn"); return; }
  const fra = (lagerdata.arskurs[valuta] || {}).kurs;
  if (fra === ny) { melding("Kursen er uendra.", "warn"); return; }

  const naa = new Date().toISOString();
  const avNavn = app.brukar.navn || app.brukar.epost || "";
  const merknad = String($("#vk_merknad").value || "").trim();
  const doc = { valuta, kurs: ny, endraTid: naa, endraAv: app.brukar.uid || "", endraAvNavn: avNavn };
  const linje = { valuta, fra: fra == null ? null : fra, til: ny, tid: naa,
    av: app.brukar.uid || "", avNavn, merknad };

  if (VINDEX_DEMOMODUS) {
    lagerdata.arskurs[valuta] = doc;
    lagerdata.valutaLogg.push({ id: "demo-" + naa, ...linje });
    teiknLagerside();
    melding("Årskurs lagra (demomodus).");
    return;
  }
  try {
    await fb.setDoc(fb.valutakursDoc(valuta), doc, { merge: true });
    await fb.addDoc(fb.valutakursLoggCol(), linje);
    await lastLager();
    teiknLagerside();
    melding(`Årskurs ${valuta} satt til ${tal(ny, 4)}.`);
  } catch (e) {
    melding("Fikk ikke lagra årskursen: " + (e && e.message ? e.message : e), "warn");
  }
}

// -- Varetelling -------------------------------------------------------------
//
// Ei telling går fysisk. Nokon går langs hyllene med eit ark og tel, og
// skjemaet skal følgje føtene: ein lokasjon av gangen, artiklane i nummerorden
// innanfor. Difor hakene — ein tel sjeldan heile lageret på ein gong, men ein
// hylle eller eit rom.
//
// Forventa tal kan haldast skjult. Det er ikkje pirk: ser teljaren at det skal
// stå 1 270, tel han til 1 270. Ei blindtelling finn feil; ei stadfesting
// finn dei ikkje. Men den som vil ha tala med, får det — somme tider skal ein
// ettergå ein mistanke, og då er det nettopp avviket ein er ute etter.

// null er «ikkje valt ennå». Ei tom liste er «ingen», og den skal bli ståande.
let telleval = { lokasjonar: null, blind: true };
// Tala som blir skrivne inn att, nøkla på artikkel og lokasjon. Dei ligg her
// og ikkje i feltet, så dialogen kan teiknast på nytt utan at nokon mistar
// det dei har skrive.
let telletal = {};

function opneTelleliste() {
  const varekart = {};
  lagerdata.varer.forEach((v) => (varekart[v.artnr] = v));
  const stader = vindexLokasjonsliste(varekart, lagerdata.poster);
  if (telleval.lokasjonar === null) telleval.lokasjonar = stader.map((s) => s.lokasjon);

  const teikn = () => {
    const rader = vindexTelleliste(varekart, lagerdata.poster,
      { lokasjonar: telleval.lokasjonar });
    opneModal("Varetelling", `
      <p>Velg hvilke lokasjoner som skal telles. Listen sorteres på lokasjon og
        artikkelnummer — samme rekkefølge som den som går langs hyllene.</p>
      <div class="tabellramme" style="max-height:34vh;overflow:auto">
        <table class="tabell">
          <thead><tr><th></th><th>Lokasjon</th><th class="hgr">Artikler</th></tr></thead>
          <tbody>${stader.map((s) => `<tr>
            <td><input type="checkbox" data-tellelok="${vindexT(s.lokasjon)}"
              ${telleval.lokasjonar.includes(s.lokasjon) ? "checked" : ""}></td>
            <td>${s.lokasjon ? vindexT(s.lokasjon) : '<em>uten lokasjon</em>'}</td>
            <td class="hgr">${tal(s.artiklar)}</td></tr>`).join("")}</tbody>
        </table>
      </div>
      <div class="knapperad mt-1">
        <button class="btn btn-ghost btn-sm" id="telleAlle">Velg alle</button>
        <button class="btn btn-ghost btn-sm" id="telleIngen">Velg ingen</button>
      </div>
      <label class="hakelinje mt-2"><input type="checkbox" id="telleBlind"
        ${telleval.blind ? "checked" : ""}> Blindtelling — ikke vis forventet antall
        <span class="hint">— ser telleren at det skal stå 1 270, teller han til 1 270.
          En blindtelling finner feil; en bekreftelse gjør det ikke.</span></label>
      <p class="hint mt-2"><strong>${tal(rader.length)} linjer</strong> i tellelisten.
        Artikler med null på lageret er med: en vare systemet tror er tom, men som
        står på hyllen, er nettopp det en telling skal finne.</p>
      <div id="telleark" class="hidden"></div>`,
      `${eksportValg("telleEksport")}
       <button class="btn" id="telleSkriv">Skriv ut telleliste</button>
       <button class="btn btn-accent" id="telleFoer">Før inn tall</button>
       <button class="btn btn-ghost" id="telleLukk">Lukk</button>`);

    $("#telleLukk").addEventListener("click", lukkModal);
    const telleark = document.createElement("div");
    telleark.innerHTML = tellearkHtml(rader, telleval.blind);
    kopleEksport("telleEksport", () => ({
      tittel: "Varetelling", el: telleark, rader: telleRader(rader, telleval.blind),
    }));
    $$("[data-tellelok]").forEach((h) =>
      h.addEventListener("change", () => {
        const lok = h.dataset.tellelok;
        telleval.lokasjonar = h.checked
          ? [...new Set([...telleval.lokasjonar, lok])]
          : telleval.lokasjonar.filter((x) => x !== lok);
        teikn();
      })
    );
    $("#telleAlle").addEventListener("click", () => {
      telleval.lokasjonar = stader.map((s) => s.lokasjon); teikn();
    });
    $("#telleIngen").addEventListener("click", () => {
      telleval.lokasjonar = []; teikn();
    });
    $("#telleBlind").addEventListener("change", () => {
      telleval.blind = $("#telleBlind").checked; teikn();
    });
    $("#telleFoer").addEventListener("click", () => {
      if (!rader.length) {
        melding("Velg minst én lokasjon først.", "warn");
        return;
      }
      opneTelleinnforing(rader);
    });
    $("#telleSkriv").addEventListener("click", () => {
      if (!rader.length) {
        melding("Velg minst én lokasjon først.", "warn");
        return;
      }
      const ark = $("#telleark");
      ark.innerHTML = tellearkHtml(rader, telleval.blind);
      skrivUtDel(ark, "Varetelling",
        telleval.lokasjonar.length === stader.length
          ? "Alle lokasjoner"
          : telleval.lokasjonar.map((l) => l || "uten lokasjon").join(", "));
    });
  };
  teikn();
}

/**
 * Tala frå arket, inn igjen.
 *
 * Same rekkjefølgje som arket — det er heile poenget. Den som sit med papiret
 * skal kunne gå nedover begge samtidig utan å leite.
 *
 * Her er forventa antal alltid synleg, sjølv om arket var blindt. Under
 * tellinga skal ein ikkje sjå fasiten; når tala skal førast, er det nettopp
 * AVVIKET ein er ute etter, og det skal synast før nokon trykkjer lagre.
 */
/**
 * Kostpris for halvfabrikat-delen: heile strukturen, men utan dei underartiklane
 * som er tekne ut av kostverdien. Helfabrikat-delen bruker kostprisFor (heile strukturen).
 */
function kostprisHalv(artnr) {
  const varer = {};
  lagerdata.varer.forEach((x) => (varer[String(x.artnr)] = x));
  return vindexStrukturKostpris(String(artnr), varer, (a) => enkeltKostpris(a), [], true).kostpris;
}

/**
 * Halvfabrikat blir telt i to tal, helf. og halv., men lagerpostane får éin total.
 * Summen blir talet på linja. Manglar éin del, er linja ikkje talt.
 */
function settTelleSum(r) {
  const n = `${r.artnr}|${r.lokasjon}`;
  const h = telletal[`${n}|helf`];
  const v = telletal[`${n}|halv`];
  const tomt = (x) => x === undefined || x === null || x === "";
  if (tomt(h) || tomt(v)) { delete telletal[n]; return; }
  telletal[n] = String(Math.round((parseFloat(h) + parseFloat(v)) * 10000) / 10000);
}

/** To talfelt for ei halvfabrikat-linje, med kostverdi pr. stk for kvar del. */
function telleFeltHalv(r, i) {
  const n = `${r.artnr}|${r.lokasjon}`;
  const h = telletal[`${n}|helf`];
  const v = telletal[`${n}|halv`];
  const tomt = (x) => x === undefined || x === null || x === "";
  const kF = kostprisFor(r.artnr);
  const kH = kostprisHalv(r.artnr);
  const felt = (del, verdi) => `<label class="hint">${del}
    <input class="minsteinn" type="number" step="0.01" inputmode="decimal"
      data-telt="${vindexT(`${n}|${del === "helf." ? "helf" : "halv"}`)}" data-rad="${i}"
      value="${tomt(verdi) ? "" : vindexT(String(verdi))}"></label>`;
  const delvis = tomt(h) !== tomt(v);
  return `<div class="telle-halv">
    ${felt("helf.", h)} ${felt("halv.", v)}
    <div class="hint">${kroner(kF)} / ${kroner(kH)} pr. stk</div>
    ${delvis ? '<div class="hint"><strong>Mangler ein del</strong></div>' : ""}
  </div>`;
}

function opneTelleinnforing(rader) {
  const teikn = () => {
    const rorsler = vindexTellerorsler(rader, telletal);
    const skrivne = rader.filter((r) =>
      telletal[`${r.artnr}|${r.lokasjon}`] !== undefined
      && telletal[`${r.artnr}|${r.lokasjon}`] !== "").length;
    const verdi = rorsler.reduce((n, r) => n + r.antall * kostprisFor(r.artnr), 0);

    opneModal("Før inn telling", `
      <p class="hint">Skriv tallene fra arket. <strong>Tom rute betyr «ikke talt»</strong> —
        ikke «talt til null». Bare linjer med avvik blir ført, og de blir ført som
        differansen: lageret er en rekke hendelser, og en telling er en av dem.</p>
      <div class="tabellramme" style="max-height:52vh;overflow:auto">
        <table class="tabell">
          <thead><tr><th>Artnr</th><th>Benevning</th><th>Lokasjon</th>
            <th class="hgr">Forventet</th><th class="hgr">Talt</th><th class="hgr">Avvik</th></tr></thead>
          <tbody>${rader.map((r, i) => {
            const n = `${r.artnr}|${r.lokasjon}`;
            const skrive = telletal[n];
            const har = skrive !== undefined && skrive !== "";
            const avvik = har ? parseFloat(skrive) - r.forventa : null;
            const talfelt = r.halvfabrikat ? telleFeltHalv(r, i)
              : `<input class="minsteinn" type="number" step="0.01"
                inputmode="decimal" data-telt="${vindexT(n)}" data-rad="${i}"
                value="${har ? vindexT(String(skrive)) : ""}">`;
            return `<tr${avvik ? ' class="lagerlaagt"' : ""}>
              <td><code>${vindexT(r.artnr)}</code></td>
              <td>${vindexT(r.benevning)}${r.halvfabrikat ? ' <span class="hint">(halvfabrikat)</span>' : ""}</td>
              <td>${r.lokasjon ? vindexT(r.lokasjon) : '<span class="hint">—</span>'}</td>
              <td class="hgr">${tal(r.forventa)}</td>
              <td class="hgr">${talfelt}</td>
              <td class="hgr">${avvik === null ? '<span class="hint">—</span>'
                : avvik === 0 ? '<span class="hint">0</span>'
                : `<strong>${avvik > 0 ? "+" : ""}${tal(avvik)}</strong>`}</td>
            </tr>`;
          }).join("")}</tbody>
        </table>
      </div>
      <div class="notice mt-2">
        <strong>${tal(skrivne)} av ${tal(rader.length)} linjer er talt.</strong>
        ${rorsler.length
          ? ` ${tal(rorsler.length)} har avvik, til sammen ${kroner(verdi)} i lagerverdi.`
          : " Ingen avvik — ingenting blir ført."}
      </div>`,
      `<button class="btn" id="telleLagre"${rorsler.length ? "" : " disabled"}>${
         `Før ${tal(rorsler.length)} ${rorsler.length === 1 ? "rettelse" : "rettelser"}`}</button>
       <button class="btn btn-ghost" id="telleTilbake">Tilbake</button>`);

    $$("[data-telt]").forEach((felt) => {
      felt.addEventListener("change", () => {
        telletal[felt.dataset.telt] = felt.value;
        const rad = rader[Number(felt.dataset.rad)];
        if (rad && rad.halvfabrikat) settTelleSum(rad);
        const plass = $$("[data-telt]").indexOf(felt);
        teikn();
        // Teikninga tek fokus. Gi det tilbake til neste rute, så ein kan gå
        // nedover lista med tabulator slik ein går nedover arket.
        const alle = $$("[data-telt]");
        const neste = alle[Math.min(plass + 1, alle.length - 1)];
        if (neste) { neste.focus(); neste.select(); }
      });
    });
    $("#telleTilbake").addEventListener("click", opneTelleliste);
    const lagre = $("#telleLagre");
    if (!rorsler.length) return;
    lagre.addEventListener("click", async () => {
      lagre.disabled = true;
      const dato = new Date().toLocaleDateString("nb-NO");
      const ferdige = vindexTellerorsler(rader, telletal, { ref: `Varetelling ${dato}` });
      // Halv-mengda som er telt opp, held seg til neste telling, og blir skrive på varekortet.
      const halvTalt = {};
      rader.forEach((r) => {
        if (!r.halvfabrikat) return;
        const h = telletal[`${r.artnr}|${r.lokasjon}|halv`];
        if (h === undefined || h === "") return;
        halvTalt[r.artnr] = (halvTalt[r.artnr] || 0) + (parseFloat(h) || 0);
      });
      if (VINDEX_DEMOMODUS) {
        ferdige.forEach((r) => lagerdata.poster.push({ id: "t" + Math.random(), ...r }));
        Object.entries(halvTalt).forEach(([nr, antall]) => {
          const v = lagerdata.varer.find((x) => String(x.artnr) === nr);
          if (v) v.halvTalt = { antall, tid: new Date().toISOString() };
        });
        telletal = {};
        lukkModal(); teiknLagerside();
        melding(`${ferdige.length} rettelser ført (demomodus).`);
        return;
      }
      let inn = 0;
      for (let i = 0; i < ferdige.length; i += 150) {
        const bolk = ferdige.slice(i, i + 150);
        const batch = fb.writeBatch(fb.db);
        bolk.forEach((r) => batch.set(fb.doc(fb.lagerpostCol()), r));
        try {
          await batch.commit();
          inn += bolk.length;
          lagre.textContent = `Fører … ${inn} av ${ferdige.length}`;
        } catch (e) {
          console.error(e);
          melding(`Stoppet etter ${inn} rettelser: ${e && e.message ? e.message : e}`, "warn");
          lagre.disabled = false;
          return;
        }
      }
      try {
        const halvNr = Object.keys(halvTalt);
        for (let i = 0; i < halvNr.length; i += 150) {
          const batch = fb.writeBatch(fb.db);
          halvNr.slice(i, i + 150).forEach((nr) => batch.set(fb.vareDoc(nr),
            { halvTalt: { antall: halvTalt[nr], tid: new Date().toISOString() } }, { merge: true }));
          await batch.commit();
        }
      } catch (e) {
        console.error(e);
        melding(`Telling ført, men halvfabrikat-tallet ble ikke lagret: ${e && e.message ? e.message : e}`, "warn");
      }
      telletal = {};
      await lastLager();
      lukkModal();
      teiknLagerside();
      melding(`Varetelling ført: ${tal(inn)} rettelser.`);
    });
  };
  teikn();
}

/** Tellelista som tabell, til Excel og CSV. Blindtelling viser ikkje forventa tal. */
function telleRader(rader, blind) {
  const hode = blind
    ? ["Lokasjon", "Artnr", "Benevning", "Enhet", "Talt antall", "Merknad"]
    : ["Lokasjon", "Artnr", "Benevning", "Enhet", "Forventet", "Talt antall", "Merknad"];
  const linjer = [];
  rader.forEach((r) => {
    const lok = r.lokasjon || "Uten lokasjon";
    // Halvfabrikat: éin linje for helf. og éin for halv., forventa gjeld begge samla.
    const delar = r.halvfabrikat ? ["helfabrikat", "halvfabrikat"] : [""];
    delar.forEach((del, k) => {
      const ben = del ? `${r.benevning} (${del})` : r.benevning;
      const forv = blind ? null : (k === 0 ? r.forventa : "");
      const merk = r.halvfabrikat && k === 0 ? "Forventet gjeld helf. og halv. samla" : "";
      linjer.push(blind
        ? [lok, String(r.artnr), ben, r.enhet, "", merk]
        : [lok, String(r.artnr), ben, r.enhet, forv, "", merk]);
    });
  });
  return [hode, ...linjer];
}

/** Sjølve arket. Ei linje per artikkel per lokasjon, med plass til å skrive. */
function tellearkHtml(rader, blind) {
  let foregaaende = null;
  const linje = (r, del, forventaCelle) => `<tr>
        <td><code>${vindexT(r.artnr)}</code></td>
        <td>${vindexT(r.benevning)}${del ? ` <em>(${del})</em>` : ""}</td>
        <td>${vindexT(r.enhet)}</td>
        ${blind ? "" : `<td class="hgr">${forventaCelle}</td>`}
        <td>${r.lokasjon ? vindexT(r.lokasjon) : "Uten lokasjon"}</td>
        <td class="tellefelt"></td>
        <td class="tellefelt"></td>
      </tr>`;
  const linjer = rader.map((r) => {
    const nyLokasjon = r.lokasjon !== foregaaende;
    foregaaende = r.lokasjon;
    const ny = nyLokasjon
      ? `<tr class="tellelokasjon"><td colspan="${blind ? 6 : 7}"><strong>${
          r.lokasjon ? vindexT(r.lokasjon) : "Uten lokasjon"}</strong></td></tr>`
      : "";
    // Halvfabrikat: éin linje for helfabrikat og éin for halvfabrikat. Forventet står på den første.
    if (!r.halvfabrikat) return `${ny}${linje(r, "", tal(r.forventa))}`;
    return `${ny}${linje(r, "helfabrikat", `${tal(r.forventa)} <span class="hint">(helf. + halv.)</span>`)}`
      + `${linje(r, "halvfabrikat", '<span class="hint">↑ samla</span>')}`;
  }).join("");
  return `<table class="tabell telleark">
    <thead><tr><th>Artnr</th><th>Benevning</th><th>Enhet</th>
      ${blind ? "" : '<th class="hgr">Forventet</th>'}
      <th>Under lokasjon</th><th>Talt antall</th><th>Merknad</th></tr></thead>
    <tbody>${linjer}</tbody>
  </table>
  <p style="margin-top:1.5rem">Telt av: ______________________________
    &nbsp;&nbsp;&nbsp; Dato: ________________
    &nbsp;&nbsp;&nbsp; Kontrollert av: ______________________________</p>`;
}

// -- Minstebeholdning --------------------------------------------------------
//
// Vindex bestiller 10–15 gonger i året, og varene kjem sjøvegen frå Kina. Ein
// artikkel som går tom veka etter ei bestilling er borte i to månader. Difor
// skal systemet seie frå FØR hylla er tom, ikkje når den er det.
//
// Kva «før» er, finst det ikkje datagrunnlag for å rekne ut enno — forbruket
// ligg i Bravo, ikkje her. Det som finst er kva dei faktisk vel å halde på
// lager, og ein femdel av det er eit forsvarleg utgangspunkt. Forslaget blir
// vist før noko blir skrive, og kvart tal kan endrast etterpå.

function opneMinstelager() {
  const kandidatar = lagerdata.varer
    .filter((v) => v.lagervare !== false)
    .map((v) => ({
      artnr: v.artnr,
      benevning: v.benevning || "",
      saldo: vindexLagersaldo(lagerdata.poster, v.artnr),
      staar: parseFloat(v.minste) || 0,
    }))
    .filter((r) => r.saldo > 0)
    .map((r) => ({ ...r, forslag: vindexMinstelagerforslag(r.saldo) }));

  const nye = kandidatar.filter((r) => !r.staar);
  const har = kandidatar.length - nye.length;

  opneModal("Minstebeholdning", `
    <p>Systemet varsler når tilgjengelig beholdning går under et minstetall. Her settes
      et forslag på de artiklene som ikke har et tall fra før — <strong>en femdel av det
      som står på lageret i dag</strong>, rundet til noe man kan si høyt.</p>
    <p class="hint">Dette er et utgangspunkt, ikke en sannhet. Forbruket ligger i Bravo og
      ikke her, så et minstetall regnet av faktisk forbruk finnes det ikke grunnlag for ennå.
      Hvert tall kan endres på artikkelkortet etterpå, og tomt felt betyr ingen varsling.</p>
    ${har ? `<div class="notice mt-1">${tal(har)} artikler har et tall fra før.
      <strong>De blir ikke rørt.</strong></div>` : ""}
    ${!nye.length
      ? `<div class="notice notice-good mt-2">Alle lagerartikler med beholdning har
           allerede et minstetall.</div>`
      : `<p class="mt-2"><strong>${tal(nye.length)} artikler får et minstetall:</strong></p>
         <div class="tabellramme" style="max-height:46vh;overflow:auto">
         <table class="tabell">
           <thead><tr><th>Artnr</th><th>Benevning</th><th class="hgr">På lager</th>
             <th class="hgr">Minste</th></tr></thead>
           <tbody>${nye.map((r) => `<tr>
             <td><code>${vindexT(r.artnr)}</code></td>
             <td>${vindexT(r.benevning)}</td>
             <td class="hgr">${tal(r.saldo)}</td>
             <td class="hgr"><strong>${tal(r.forslag)}</strong></td></tr>`).join("")}</tbody>
         </table></div>`}`,
    nye.length
      ? `<button class="btn" id="settMinste">Sett minstetall på ${tal(nye.length)} artikler</button>
         <button class="btn btn-ghost" id="minsteAvbryt">Avbryt</button>`
      : `<button class="btn btn-ghost" id="minsteAvbryt">Lukk</button>`);

  $("#minsteAvbryt").addEventListener("click", lukkModal);

  if (!nye.length) return;
  const knapp = $("#settMinste");
  knapp.addEventListener("click", async () => {
    knapp.disabled = true;
    if (VINDEX_DEMOMODUS) {
      nye.forEach((r) => {
        const v = lagerdata.varer.find((x) => String(x.artnr) === String(r.artnr));
        if (v) v.minste = r.forslag;
      });
      lukkModal(); teiknLagerside();
      melding("Satt (demomodus — ingenting er skrevet til databasen).");
      return;
    }
    let inn = 0;
    for (let i = 0; i < nye.length; i += 150) {
      const bolk = nye.slice(i, i + 150);
      const batch = fb.writeBatch(fb.db);
      bolk.forEach((r) => batch.set(fb.vareDoc(r.artnr), { minste: r.forslag }, { merge: true }));
      try {
        await batch.commit();
        inn += bolk.length;
        knapp.textContent = `Setter … ${inn} av ${nye.length}`;
      } catch (e) {
        console.error(e);
        melding(`Stoppet etter ${inn} artikler: ${e && e.message ? e.message : e}`, "warn");
        knapp.disabled = false;
        return;
      }
    }
    await lastLager();
    lukkModal();
    teiknLagerside();
    melding(`Minstetall satt på ${tal(inn)} artikler.`);
  });
}

// -- Beholdning --------------------------------------------------------------

// Kva lokasjonar beholdninga viser. null er alle, og då følgjer nye lokasjonar
// med av seg sjølve. Ei tom liste er ingen.
let beholdval = { lokasjonar: null };
// Talt antall frå opplasta telleliste, nøkla på «artnr|lokasjon». Ligg her til Magnus har
// sett over dei og trykt «Før rettelser», slik at ingenting blir ført før det.
let beholdtal = {};
let beholdEl = null;
// Av som standard: strukturvarene står som ei linje per lokasjon. Avhukinga viser dei som rader.
let beholdVisStruktur = false;
// Søket i beholdninga. Det filtrerer på artikkelnummer og benevning, og summene følger lista.
let beholdsok = "";
const beholdTreff = (r, s) => !s
  || String(r.artnr).toLowerCase().includes(s)
  || String(r.benevning || "").toLowerCase().includes(s);

// Alle linjene som kan teljast: beholdninga for alle lokasjonar, og dei opplasta linjene
// som ikkje står der (til dømes ein artikkel med null på lageret).
function tellelinjerForOpplasting(varekart) {
  const alle = vindexBeholdningsliste(varekart, lagerdata.poster, {})
    .map((r) => ({ ...r, forventa: r.saldo }));
  const kjent = new Set(alle.map((r) => `${r.artnr}|${r.lokasjon}`));
  Object.keys(beholdtal).forEach((k) => {
    if (kjent.has(k)) return;
    const i = k.indexOf("|");
    const artnr = k.slice(0, i);
    const lok = k.slice(i + 1);
    const v = lagerdata.varer.find((x) => String(x.artnr) === artnr) || {};
    const saldo = vindexSaldoPerLokasjon(lagerdata.poster, artnr)[lok] || 0;
    alle.push({ artnr, lokasjon: lok, benevning: v.benevning || "", saldo, forventa: saldo });
  });
  return alle;
}

/**
 * Varekort som ikkje stemmer med beholdninga.
 * «rettes»: artiklar som står på éin lokasjon i beholdninga, der varekortet seier ein annan eller ingen.
 * «flere»: artiklar med beholdning på fleire lokasjonar (også «uten lokasjon» i tillegg til ein lokasjon).
 * Då veit vi ikkje kva som er rett før dei er talt. Ein kan ikkje rette dei automatisk.
 */
function kortAvvik(varer, poster, berørte = null) {
  const rettes = [];
  const flere = [];
  (varer || []).forEach((v) => {
    if (!v || v.lagervare === false || vindexErStrukturvare(v)) return;
    if (berørte && !berørte.has(String(v.artnr))) return;
    const per = vindexSaldoPerLokasjon(poster, v.artnr);
    const ikkjeNull = Object.keys(per).filter((k) => per[k]);
    if (ikkjeNull.length > 1) {
      flere.push({ artnr: v.artnr, benevning: v.benevning || "", lokasjonar: ikkjeNull });
      return;
    }
    const til = vindexEinLokasjon(per);
    const kort = v.lokasjon || "";
    if (til && til !== "" && til !== kort) {
      rettes.push({ artnr: v.artnr, benevning: v.benevning || "", fra: kort, til });
    }
  });
  return { rettes, flere };
}

/** Set lokasjonen på varekorta. Berre lokasjonen blir endra. Returnerer talet på varekort. */
async function rettVarekort(liste) {
  if (!liste.length) return 0;
  if (!VINDEX_DEMOMODUS) {
    for (let i = 0; i < liste.length; i += 400) {
      const batch = fb.writeBatch(fb.db);
      liste.slice(i, i + 400).forEach((r) => batch.set(fb.vareDoc(r.artnr), { lokasjon: r.til }, { merge: true }));
      await batch.commit();
    }
  }
  liste.forEach((r) => {
    const v = lagerdata.varer.find((x) => String(x.artnr) === String(r.artnr));
    if (v) v.lokasjon = r.til;
  });
  return liste.length;
}

/**
 * Tomme varekort får lokasjonen der lageret ligg, når det ligg på éin stad.
 * Berre tomme kort blir endra. Kort med ein annan lokasjon blir ståande, og dei
 * står i «Varekort som ikkje stemmer med beholdninga».
 */
async function fyllTommeVarekort(artnrs) {
  const berørte = new Set((artnrs || []).map(String));
  if (!berørte.size) return 0;
  const liste = kortAvvik(lagerdata.varer, lagerdata.poster, berørte).rettes.filter((r) => !r.fra);
  return rettVarekort(liste);
}

/**
 * Same som fyllTommeVarekort, men feilen blir returnert i staden for kasta. Lageret er
 * alt ført når denne blir kalla, så ein feil på varekortet skal ikkje sjå ut som ein
 * feil på føringa.
 */
async function fyllTommeVarekortSikkert(artnrs) {
  try {
    return { n: await fyllTommeVarekort(artnrs), feil: "" };
  } catch (e) {
    console.error(e);
    return { n: 0, feil: e && e.message ? e.message : String(e) };
  }
}

/** Åpnar limboksen for telleliste. Tala blir sette inn i beholdninga, ikkje førte. */
function opneTellelisteOpplasting() {
  let funnet = null;
  opneModal("Last opp telleliste", `
    <p class="hint">Lim inn telllista frå regnearket: artikkelnummer, lokasjon og talt antall.
      Tabulator eller semikolon mellom kolonnene. Overskrift er valgfri. Mangler lokasjonen,
      blir det lokasjonen på varekortet. Same artikkel og lokasjon blir lagt saman.
      Tala blir sette inn i beholdninga, der Magnus retter før noe blir ført.</p>
    <div class="field"><label for="tl_tekst">Limt inn</label>
      <textarea id="tl_tekst" style="min-height:160px;font-family:monospace;font-size:12px"></textarea></div>
    <div id="tl_svar"></div>`,
    `<button class="btn" id="tl_bruk" disabled>Bruk tallene</button>
     <button class="btn btn-ghost" id="tl_avbryt">Avbryt</button>`);

  const vis = () => {
    funnet = vindexLesTelleliste($("#tl_tekst").value, lagerdata.varer, lagerdata.poster);
    const par = Object.keys(funnet.summer).length;
    const varsel = funnet.ukjende.length || funnet.feil.length;
    $("#tl_svar").innerHTML = `<div class="notice ${varsel ? "notice-warn" : "notice-good"} mt-2">
      <strong>${tal(funnet.antallLinjer)} linjer lest, ${tal(par)} artikkel og lokasjon.</strong>
      ${funnet.ukjende.length ? `<br>Ukjende artikkelnummer: ${funnet.ukjende.map((n) => `<code>${vindexT(n)}</code>`).join(" ")}` : ""}
      ${funnet.feil.length ? `<br>Ikkje tolka (${tal(funnet.feil.length)}): ${funnet.feil.slice(0, 10).map((f) => `<code>${vindexT(f.linje)}</code>`).join(" ")}` : ""}
    </div>`;
    $("#tl_bruk").disabled = !par;
  };
  $("#tl_tekst").addEventListener("input", vis);
  $("#tl_avbryt").addEventListener("click", lukkModal);
  $("#tl_bruk").addEventListener("click", () => {
    // Talt på ein lokasjon er heile lageret til artikkelen. Då skal «uten lokasjon» vere 0,
    // elles blir ein negativ saldo der stå att. Det blir vist i lista, så Magnus kan endre det.
    const nullet = [];
    Object.keys(funnet.summer).forEach((k) => {
      const i = k.indexOf("|");
      const artnr = k.slice(0, i);
      const lok = k.slice(i + 1);
      if (lok === "" || `${artnr}|` in funnet.summer) return;
      if (vindexSaldoPerLokasjon(lagerdata.poster, artnr)[""]) {
        funnet.summer[`${artnr}|`] = 0;
        nullet.push(artnr);
      }
    });
    beholdtal = { ...beholdtal, ...funnet.summer };
    lukkModal();
    if (beholdEl) teiknBeholdning(beholdEl);
    melding("Tallene er lagt inn i beholdninga. Kontroller avvikene før du fører."
      + (nullet.length ? ` ${tal(nullet.length)} artiklar med beholdning uten lokasjon er satt til 0 der dei er talt.` : ""));
  });
}

/**
 * Fører dei opplasta tala som telle-bevegelsar, éi for kvar linje med avvik. Same regel som
 * den vanlege tellinga: det som blir ført, er differansen, ikkje det talde talet.
 * Magnus har sett over tala før han trykker, og bekreftinga viser kor mange rettelsar det blir.
 */
async function forOpplastetTelling() {
  const varekart = {};
  lagerdata.varer.forEach((v) => (varekart[v.artnr] = v));
  const dato = new Date().toLocaleDateString("nb-NO");
  const ferdige = vindexTellerorsler(tellelinjerForOpplasting(varekart), beholdtal,
    { ref: `Varetelling ${dato} (opplasting)` });
  if (!ferdige.length) { melding("Ingen avvik å føre.", "warn"); return; }
  if (!window.confirm(`Før ${ferdige.length} rettelser? De blir ført som bevegelser, og de blir ikkje slette.`)) return;

  let inn = 0;
  try {
    if (VINDEX_DEMOMODUS) {
      ferdige.forEach((r) => lagerdata.poster.push({ id: "t" + Math.random(), ...r }));
      inn = ferdige.length;
    } else {
      for (let i = 0; i < ferdige.length; i += 150) {
        const bolk = ferdige.slice(i, i + 150);
        const batch = fb.writeBatch(fb.db);
        bolk.forEach((r) => batch.set(fb.doc(fb.lagerpostCol()), r));
        await batch.commit();
        inn += bolk.length;
      }
    }
  } catch (e) {
    console.error(e);
    // Det som er ført, er ført. Vi les inn at saldoen på nytt, så ein ny prøve ikkje fører det to gonger.
    if (!VINDEX_DEMOMODUS) await lastLager();
    melding(`Stoppet etter ${tal(inn)} av ${tal(ferdige.length)} rettelser: ${e && e.message ? e.message : e}`, "warn");
    teiknLagerside();
    return;
  }
  if (!VINDEX_DEMOMODUS) await lastLager();
  // Varekort for artiklane som er talt, får lokasjonen beholdninga no står på, når det er éin.
  const berørte = new Set(ferdige.map((r) => String(r.artnr)));
  let kortRettet = 0;
  let kortFeil = "";
  try {
    kortRettet = await rettVarekort(kortAvvik(lagerdata.varer, lagerdata.poster, berørte).rettes);
  } catch (e) {
    console.error(e);
    kortFeil = " Varekortene fikk ikkje ny lokasjon: " + (e && e.message ? e.message : e);
  }
  beholdtal = {};
  teiknLagerside();
  melding(`Varetelling ført: ${tal(inn)} rettelser.${kortRettet ? ` Lokasjon er satt på ${tal(kortRettet)} varekort.` : ""}${kortFeil}`,
    kortFeil ? "warn" : undefined);
}

function teiknBeholdning(el) {
  const varekart = {};
  lagerdata.varer.forEach((v) => (varekart[v.artnr] = { ...v, kostpris: kostprisFor(v.artnr) }));
  const stader = vindexLokasjonsliste(varekart, lagerdata.poster,
    { beholdning: true, medStruktur: beholdVisStruktur });
  const valde = beholdval.lokasjonar || stader.map((s) => s.lokasjon);
  const sok = beholdsok.trim().toLowerCase();
  const rader = vindexBeholdningsliste(varekart, lagerdata.poster,
    { lokasjonar: valde, medStruktur: beholdVisStruktur })
    .filter((r) => beholdTreff(r, sok));
  // Når strukturvarene står som egne rader, er verdien deira allereie med, og då skal
  // linja «Strukturvarer (ikke listet)» bort, elles blir verdien telt to gonger.
  // Med søk er det artiklar vi viser, og verdien for strukturvarene er ikkje knytt til éin artikkel.
  const strukturar = beholdVisStruktur || sok ? []
    : vindexStrukturSummer(varekart, lagerdata.poster, { lokasjonar: valde });

  // Éi gruppe per lokasjon, så kvar lokasjon får si eiga sum, og totalen står til slutt.
  // Strukturvarene blir ikkje lista, men verdien deira står på lokasjonen sin.
  const grupper = [];
  const gruppe = (lok) => {
    let g = grupper.find((x) => x.lokasjon === lok);
    if (!g) grupper.push(g = { lokasjon: lok, rader: [], struktur: null, kostverdi: 0, salgsverdi: 0 });
    return g;
  };
  rader.forEach((r) => {
    const g = gruppe(r.lokasjon);
    g.rader.push(r);
    g.kostverdi += r.kostverdi;
    g.salgsverdi += r.salgsverdi;
  });
  strukturar.forEach((s) => {
    const g = gruppe(s.lokasjon);
    g.struktur = s;
    g.kostverdi += s.kostverdi;
    g.salgsverdi += s.salgsverdi;
  });
  grupper.sort((a, b) =>
    (a.lokasjon === "") - (b.lokasjon === "") || a.lokasjon.localeCompare(b.lokasjon, "nb"));
  const totalt = grupper.reduce((s, g) => ({
    kostverdi: s.kostverdi + g.kostverdi,
    salgsverdi: s.salgsverdi + g.salgsverdi,
  }), { kostverdi: 0, salgsverdi: 0 });
  // Saldo kan vere stykk og meter i same liste. Heile tal blir viste heile.
  const talSaldo = (n) => (Number.isInteger(n) ? tal(n) : tal(n, 2));
  beholdEl = el;
  // Talt-feltet og avviket for éi linje. Kvar linje har sin nøkkel, så tala blir ståande.
  const talCelle = (r) => {
    const k = `${r.artnr}|${r.lokasjon}`;
    const har = beholdtal[k] !== undefined && beholdtal[k] !== "";
    return `<td class="hgr"><input type="number" step="0.01" inputmode="decimal" class="minsteinn"
        data-beholdtal="${vindexT(k)}" value="${har ? vindexT(String(beholdtal[k])) : ""}"></td>
      <td class="hgr">${har ? talSaldo(beholdtal[k] - (r.saldo || 0)) : '<span class="hint">—</span>'}</td>`;
  };
  // Opplasta linjer som ikkje står i beholdninga for dei valde lokasjonane.
  const synlige = new Set(rader.map((r) => `${r.artnr}|${r.lokasjon}`));
  const ekstra = tellelinjerForOpplasting(varekart).filter((r) => {
    const k = `${r.artnr}|${r.lokasjon}`;
    return beholdtal[k] !== undefined && !synlige.has(k) && valde.includes(r.lokasjon)
      && beholdTreff(r, sok);
  });
  // Varekort som ikkje stemmer med beholdninga. Dei som står på éin lokasjon, kan rettast.
  const avvik = kortAvvik(lagerdata.varer, lagerdata.poster);

  el.innerHTML = `
    <div class="panel">
      <div class="nokkeltal">
        <div class="tal"><span class="hint">Kostverdi</span><strong>${kroner(totalt.kostverdi)}</strong></div>
        <div class="tal"><span class="hint">Salgsverdi</span><strong>${kroner(totalt.salgsverdi)}</strong></div>
        <div class="tal"><span class="hint">Lokasjoner</span><strong>${grupper.length}</strong></div>
      </div>
      <p class="hint mt-1">Beholdningen er summen av bevegelsene, ikke et lagret tall. Derfor kan
        vi svare på hva som sto på lager en dato tilbake i tid, og derfor kan ikke to ordrer som
        bekreftes samtidig skrive over hverandre. Arbeid, frakt og montering teller ikke med,
        og en strukturvare telles ikke i tillegg til delene den består av.</p>
      <div class="no-print mt-2">
        <p class="hint">Velg lokasjonene som skal med. Utskrift og Excel-fil følger valget, og tallene
          over gjelder for de valgte.</p>
        <input id="beholdSok" type="search" placeholder="Søk artikkelnummer eller benevning"
          value="${vindexT(beholdsok)}" style="width:100%;max-width:28rem;margin:.4rem 0">
        ${sok ? `<p class="hint">${tal(rader.length)} treff på «${vindexT(beholdsok.trim())}».</p>` : ""}
        <div class="knapperad">
          ${stader.map((s) => `<label class="hakelinje"><input type="checkbox" data-beholdlok="${vindexT(s.lokasjon)}"
            ${valde.includes(s.lokasjon) ? "checked" : ""}> ${s.lokasjon ? vindexT(s.lokasjon) : "uten lokasjon"}
            <span class="hint">(${tal(s.artiklar)})</span></label>`).join("")}
        </div>
        <div class="knapperad mt-1">
          <button class="btn btn-ghost btn-sm" id="beholdAlle">Velg alle</button>
          <button class="btn btn-ghost btn-sm" id="beholdIngen">Velg ingen</button>
        </div>
        <label class="hakelinje mt-1"><input type="checkbox" id="beholdStruktur"
          ${beholdVisStruktur ? "checked" : ""}> Vis strukturvarer som egne rader
          <span class="hint">— av: verdien står som én linje per lokasjon. På: hver strukturvare står i listen.</span></label>
      </div>
      ${avvik.rettes.length || avvik.flere.length ? `<div class="notice ${avvik.flere.length ? "notice-warn" : ""} mt-2">
        <strong>Varekort som ikkje stemmer med beholdninga.</strong>
        ${avvik.rettes.length ? `<br>${tal(avvik.rettes.length)} artiklar står på éin lokasjon i beholdninga, men ikkje der varekortet seier.
          <div class="knapperad mt-1"><button class="btn btn-sm" id="rettKort">Sett lokasjon på ${tal(avvik.rettes.length)} varekort</button></div>` : ""}
        ${avvik.flere.length ? `<br>${tal(avvik.flere.length)} artiklar har beholdning på fleire lokasjonar, eller både på ein lokasjon og uten lokasjon.
          Dei må tellast før varekortet kan rettast: ${avvik.flere.slice(0, 12).map((f) => `<code>${vindexT(f.artnr)}</code>`).join(" ")}${avvik.flere.length > 12 ? " …" : ""}` : ""}
      </div>` : ""}
      ${!valde.length ? `<div class="notice mt-2">Velg minst én lokasjon for å se beholdningen.</div>`
        : !grupper.length ? `<div class="notice mt-2">${sok ? "Ingen treff på søket." : "Ingen bevegelser registrert ennå."}</div>` : `
      <table class="tabell mt-2">
        <thead><tr><th>Artnr</th><th>Benevning</th><th>Lokasjon</th>
          <th class="hgr">Kostverdi</th><th class="hgr">Salgsverdi</th>
          <th class="hgr">Talt</th><th class="hgr">Avvik</th><th class="hgr">Saldo</th></tr></thead>
        <tbody>${grupper.map((g) => `
          ${g.rader.map((r) => `<tr>
            <td><a href="#" class="lenke" data-varekort="${vindexT(r.artnr)}"><code>${vindexT(r.artnr)}</code></a></td>
            <td>${vindexT(r.benevning)}${r.struktur ? ' <span class="hint">(strukturvare)</span>' : ""}</td>
            <td>${vindexT(r.lokasjon || "uten lokasjon")}</td>
            <td class="hgr">${kroner(r.kostverdi)}</td>
            <td class="hgr">${kroner(r.salgsverdi)}</td>
            ${talCelle(r)}
            <td class="hgr">${talSaldo(r.saldo)}</td>
          </tr>`).join("")}
          ${g.struktur ? `<tr><td colspan="3">Strukturvarer (ikke listet): ${tal(g.struktur.antall)} artikler med beholdning. Verdien står her, og delane står i listen over.</td>
            <td class="hgr">${kroner(g.struktur.kostverdi)}</td>
            <td class="hgr">${kroner(g.struktur.salgsverdi)}</td><td></td><td></td><td></td></tr>` : ""}
          <tr><td colspan="3"><strong>Sum ${vindexT(g.lokasjon || "uten lokasjon")}</strong></td>
            <td class="hgr"><strong>${kroner(g.kostverdi)}</strong></td>
            <td class="hgr"><strong>${kroner(g.salgsverdi)}</strong></td><td></td><td></td><td></td></tr>`).join("")}
          <tr><td colspan="3"><strong>Sum alle valgte lokasjoner</strong></td>
            <td class="hgr"><strong>${kroner(totalt.kostverdi)}</strong></td>
            <td class="hgr"><strong>${kroner(totalt.salgsverdi)}</strong></td><td></td><td></td><td></td></tr>
        </tbody>
      </table>`}
      ${ekstra.length ? `<h3 class="mt-2">Fra telleliste, ikke i beholdningen</h3>
        <table class="tabell mt-1">
          <thead><tr><th>Artnr</th><th>Benevning</th><th>Lokasjon</th>
            <th class="hgr">Kostverdi</th><th class="hgr">Salgsverdi</th>
            <th class="hgr">Talt</th><th class="hgr">Avvik</th><th class="hgr">Saldo</th></tr></thead>
          <tbody>${ekstra.map((r) => `<tr>
            <td><code>${vindexT(r.artnr)}</code></td>
            <td>${vindexT(r.benevning)}</td>
            <td>${vindexT(r.lokasjon || "uten lokasjon")}</td>
            <td></td><td></td>
            ${talCelle(r)}
            <td class="hgr">${talSaldo(r.saldo)}</td>
          </tr>`).join("")}</tbody>
        </table>` : ""}
      <div class="knapperad mt-2">
        <button class="btn btn-ghost btn-sm" id="nyTelling">Registrer telling</button>
        <button class="btn btn-ghost btn-sm" id="lastTelleliste">Last opp telleliste</button>
        ${Object.keys(beholdtal).length ? `<button class="btn btn-sm" id="forTelling"${
          vindexTellerorsler(tellelinjerForOpplasting(varekart), beholdtal).length ? "" : " disabled"}>Før ${
          tal(vindexTellerorsler(tellelinjerForOpplasting(varekart), beholdtal).length)} rettelser</button>
          <button class="btn btn-ghost btn-sm" id="tomTelling">Tøm opplastingen</button>` : ""}
      </div>
    </div>`;
  $("#nyTelling").addEventListener("click", opneTelling);
  $("#lastTelleliste").addEventListener("click", opneTellelisteOpplasting);

  const teikn = () => teiknBeholdning(el);
  $$("[data-beholdlok]").forEach((h) =>
    h.addEventListener("change", () => {
      const nå = new Set(valde);
      if (h.checked) nå.add(h.dataset.beholdlok); else nå.delete(h.dataset.beholdlok);
      beholdval.lokasjonar = stader.map((s) => s.lokasjon).filter((x) => nå.has(x));
      teikn();
    })
  );
  // Artikkelnummeret i beholdninga opnar varekortet, så du slepp å leite etter artikkelen.
  $$("[data-varekort]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      opneVare(a.dataset.varekort);
    })
  );
  $$("[data-beholdtal]").forEach((inp) =>
    inp.addEventListener("change", () => {
      const k = inp.dataset.beholdtal;
      if (inp.value === "") delete beholdtal[k]; else beholdtal[k] = parseFloat(inp.value);
      teikn();
    })
  );
  if ($("#tomTelling")) $("#tomTelling").addEventListener("click", () => { beholdtal = {}; teikn(); });
  if ($("#forTelling")) $("#forTelling").addEventListener("click", forOpplastetTelling);
  $("#beholdStruktur").addEventListener("change", (e) => {
    beholdVisStruktur = e.target.checked;
    teikn();
  });
  if ($("#rettKort")) $("#rettKort").addEventListener("click", async () => {
    if (!window.confirm(`Sett lokasjonen fra beholdninga på ${avvik.rettes.length} varekort? Det endrer bare lokasjonen.`)) return;
    try {
      const n = await rettVarekort(avvik.rettes);
      melding(`Lokasjon er satt på ${tal(n)} varekort.`);
      teikn();
    } catch (e) {
      console.error(e);
      melding("Fikk ikkje oppdatert varekorta: " + (e && e.message ? e.message : e), "warn");
    }
  });
  // Søkefeltet blir teikna på nytt for kvar tast. Då må fokus og markøren komme attende.
  const sokefelt = $("#beholdSok");
  sokefelt.addEventListener("input", () => {
    beholdsok = sokefelt.value;
    const p = sokefelt.selectionStart;
    teikn();
    const nytt = $("#beholdSok");
    nytt.focus();
    nytt.setSelectionRange(p, p);
  });
  $("#beholdAlle").addEventListener("click", () => { beholdval.lokasjonar = null; teikn(); });
  $("#beholdIngen").addEventListener("click", () => { beholdval.lokasjonar = []; teikn(); });
}

// -- Bevegelsar --------------------------------------------------------------
//
// Beholdningsfana viser kva saldoen ER. Denne viser KVIFOR. Det er to ulike
// spørsmål, og det andre er det ein stiller når noko ser rart ut.
//
// Den viser òg rørsler på artiklar som ikkje står i varekortregisteret.
// Beholdningsfana kan ikkje gjere det — ho går gjennom varene — og då ville
// eit uttak på eit artikkelnummer vi ikkje kjenner vore usynleg. Ei rørsle som
// ikkje finst nokon stad er verre enn ei som står feil.

function teiknBevegelser(el) {
  const t = sok.trim().toLowerCase();
  const namn = {};
  lagerdata.varer.forEach((v) => (namn[String(v.artnr)] = v.benevning || ""));

  const alle = lagerdata.poster
    // Saldogrunnlaget er ein sum og ikkje ei hending. Det høyrer ikkje heime i
    // ei liste over kva som har skjedd.
    .filter((pp) => pp.type !== "grunnlag" && !pp.fraGrunnlag)
    .filter((pp) => !t || String(pp.artnr).toLowerCase().includes(t)
      || String(namn[pp.artnr] || "").toLowerCase().includes(t)
      || String(pp.ref || "").toLowerCase().includes(t))
    .sort((a, b) => String(b.tid || "").localeCompare(String(a.tid || "")));
  const vis = visAlle ? alle : alle.slice(0, VINDEX_RADGRENSE);

  // Rørsler på artikkelnummer vi ikkje kjenner. Dei tel ikkje med i
  // lagerverdien og er usynlege i beholdningsfana, så dei skal seiast frå om.
  const ukjende = [...new Set(
    lagerdata.poster.filter((pp) => !namn[String(pp.artnr)]).map((pp) => String(pp.artnr))
  )];

  el.innerHTML = `
    <div class="panel">
      <div class="knapperad">
        <input id="lagerSok" placeholder="Søk artikkelnummer, benevning eller referanse"
          value="${vindexT(sok)}" style="flex:1;min-width:220px">
      </div>
      ${!lagerdata.heileHistorikken
        ? `<p class="hint mt-1">Henter hele historikken …</p>` : ""}
      <p class="hint mt-1">${tal(alle.length)} bevegelser totalt${
        sok.trim() ? `, ${tal(alle.length)} treff på søket` : ""}.
        ${alle.length > vis.length
          ? `<strong>Listen er kortet ned til de ${tal(vis.length)} nyeste.</strong>
             <button class="btn btn-ghost btn-sm" id="visAlleBev">Vis alle ${tal(alle.length)}</button>`
          : ""}
        En bevegelse blir aldri endret eller slettet — en feil rettes med en ny linje.</p>
      ${ukjende.length
        ? `<div class="notice notice-warn mt-2"><strong>${ukjende.length}
             ${ukjende.length === 1 ? "artikkelnummer har" : "artikkelnumre har"} bevegelser, men
             finnes ikke i vareregisteret:</strong> ${vindexT(ukjende.slice(0, 12).join(", "))}${
               ukjende.length > 12 ? " …" : ""}.
             De teller ikke med i lagerverdien og vises ikke under Beholdning. Legg inn
             varekortet, så kommer de på plass — bevegelsene står allerede.</div>`
        : ""}
      ${!vis.length
        ? `<div class="notice mt-2">${lagerdata.poster.length
             ? "Ingen treff." : "Ingen bevegelser registrert ennå."}</div>`
        : `<table class="tabell mt-2">
            <thead><tr><th>Når</th><th>Artnr</th><th>Benevning</th><th>Lokasjon</th>
              <th class="hgr">Antall</th><th>Type</th><th>Referanse</th></tr></thead>
            <tbody>${vis.map((pp) => `<tr>
              <td>${vindexT(String(pp.tid || "").slice(0, 16).replace("T", " "))}</td>
              <td><code>${vindexT(pp.artnr)}</code></td>
              <td>${namn[String(pp.artnr)]
                ? vindexT(namn[String(pp.artnr)])
                : '<span class="hint">ukjent artikkel</span>'}</td>
              <td>${pp.lokasjon ? vindexT(pp.lokasjon) : '<span class="hint">ikke stedfestet</span>'}</td>
              <td class="hgr"><strong style="color:var(--${Number(pp.antall) < 0 ? "bad" : "good"})">
                ${Number(pp.antall) > 0 ? "+" : ""}${tal(pp.antall)}</strong></td>
              <td>${vindexT(pp.type || "")}</td>
              <td>${vindexT(pp.ref || "")}</td>
            </tr>`).join("")}</tbody>
          </table>`}
    </div>`;

  const alleBev = $("#visAlleBev");
  if (alleBev) alleBev.addEventListener("click", () => { visAlle = true; teiknBevegelser(el); });

  const sokfelt = $("#lagerSok");
  sokfelt.addEventListener("input", () => {
    sok = sokfelt.value;
    const pos = sokfelt.selectionStart;
    teiknBevegelser(el);
    const nytt = $("#lagerSok");
    nytt.focus();
    nytt.setSelectionRange(pos, pos);
  });
}

// -- Innkjøpsordrar ----------------------------------------------------------

function teiknInnkjop(el) {
  el.innerHTML = `
    <div class="panel">
      <div class="knapperad">
        <button class="btn btn-sm" id="nyPo">Ny innkjøpsordre</button>
      </div>
      ${!lagerdata.bestillingar.length
        ? `<div class="notice mt-2">Ingen innkjøpsordrer lagt inn.</div>`
        : `<table class="tabell mt-2">
            <thead><tr><th>Nr</th><th>Leverandør</th><th>Sendt</th><th>Status</th>
              <th class="hgr">Verdi</th><th class="hgr">Rest</th></tr></thead>
            <tbody>${lagerdata.bestillingar.map(porad).join("")}</tbody>
          </table>`}
      <p class="hint mt-1">Statusen blir regnet av linjene og lagres ikke. Hver linje har sin egen
        leveringsdato — på en container kommer sjelden alt samtidig — så ankomst meldes per linje.
        Det leverandøren bekrefter holdes skilt fra det vi bestilte.</p>
    </div>`;
  $("#nyPo").addEventListener("click", () => opnePo(null));
  $$("#lagerinnhald [data-po]").forEach((r) =>
    r.addEventListener("click", () => opnePo(lagerdata.bestillingar.find((b) => String(b.nr) === r.dataset.po)))
  );
}

function porad(b) {
  const status = vindexPostatus(b);
  const verdi = vindexPoverdi(b);
  const rest = vindexPorestanse(b).reduce((s, l) => s + l.restar, 0);
  return `<tr data-po="${vindexT(b.nr)}" style="cursor:pointer">
    <td><code>PO-${vindexT(b.nr)}</code></td>
    <td>${vindexT(b.leverandor)}</td>
    <td>${vindexT(b.sendt || "")}</td>
    <td><span class="merke">${vindexT(status)}</span></td>
    <td class="hgr">${tal(verdi.iValuta, 2)} ${vindexT(b.valuta || "")}<br>
      <span class="hint">${kroner(verdi.iKroner)}</span></td>
    <td class="hgr">${tal(rest)}</td>
  </tr>`;
}

// ---------------------------------------------------------------------------
// Varekortet
// ---------------------------------------------------------------------------
// Dialogen viser begge sider av artikkelen, men skriv til to dokument. Felta
// under «Innkjøp» hamnar i `innkjop/{artnr}`, som ingen seljar kjem til.
// ---------------------------------------------------------------------------

function felt(id, merkelapp, verdi, ekstra = "") {
  return `<div class="field"><label for="${id}">${vindexT(merkelapp)}</label>
    <input id="${id}" value="${String(verdi == null ? "" : verdi).replace(/"/g, "&quot;")}" ${ekstra}></div>`;
}

// -- Import av HS og opprinnelse frå VinPro-fanen -----------------------------------
// Førehandsvisninga viser kva som blir endra, før noko blir skrive. Felt som er tomme
// i fila, overskriv ingenting. Rader med feil blir viste og hoppa over, dei andre blir
// importerte. Ved «Legg inn» blir lagerdata lesne på nytt. Er førehandsvisninga ikkje lik
// den du såg, stoppar importen.

function opneVinproimport() {
  opneModal("Importer HS og opprinnelse", `
    <p class="lead">Kopier fanen «VinPro importutkast» i Magnus sin Excel-fil, og lim inn her.
      Kolonnene blir funne på overskrifta. Ingenting blir lagra før du trykker «Legg inn».</p>
    <div class="field"><label for="vp_tekst">Limt inn</label>
      <textarea id="vp_tekst" style="min-height:130px;font-family:monospace;font-size:12px"></textarea></div>
    <div id="vp_fasit"></div>
  `, `<button class="btn" id="vp_lagre" disabled>Legg inn</button>
      <button class="btn btn-ghost" id="vp_avbryt">Avbryt</button>`);

  const tegn = () => {
    const f = vindexForhandsvisImport(vindexLesVinpro($("#vp_tekst").value), lagerdata.varer);
    const liste = (rader) => rader.slice(0, 40).map((x) => `<code>${vindexT(x.artnr)}</code>`).join(" ")
      + (rader.length > 40 ? " …" : "");
    $("#vp_fasit").innerHTML = `
      <div class="notice ${f.feil.length ? "notice-warn" : "notice-good"} mt-2">
        <strong>${f.endringar.length}</strong> artikler får nye verdier.
        ${f.feil.length ? `<strong>${f.feil.length}</strong> rader kan ikke brukes og blir hoppa over.` : ""}
      </div>
      ${f.feil.length ? `<div class="notice notice-warn mt-1"><strong>Rader med feil:</strong><ul>${f.feil.map((x) =>
        `<li><code>${vindexT(x.artnr)}</code>: ${vindexT(x.feil.join(", "))}</li>`).join("")}</ul></div>` : ""}
      ${f.ukjende.length ? `<div class="notice notice-warn mt-1"><strong>${f.ukjende.length} artikkelnummer finst ikke i Vindex:</strong> ${liste(f.ukjende)}</div>` : ""}
      ${f.utanFil.length ? `<div class="notice notice-warn mt-1"><strong>${f.utanFil.length} artikler i Vindex står ikke i fila.</strong>
        De må kontrolleres før de eventuelt slettes: ${liste(f.utanFil)}</div>` : ""}
      ${f.endringar.length ? `<table class="tabell mt-2"><thead><tr><th>Artnr</th><th>Vare</th><th>Endring</th></tr></thead><tbody>
        ${f.endringar.slice(0, 200).map((e) => `<tr><td><code>${vindexT(e.artnr)}</code></td><td>${vindexT(e.benevning)}</td>
          <td class="hint">${Object.entries(e.endra).map(([k, v]) =>
            `${vindexT(k)}: ${vindexT(String(v.fra === "" || v.fra === null ? "—" : v.fra))} → <strong>${vindexT(String(v.til))}</strong>`).join("<br>")}</td></tr>`).join("")}
        </tbody></table>${f.endringar.length > 200 ? `<p class="hint">Viser 200 av ${f.endringar.length}.</p>` : ""}` : ""}
    `;
    $("#vp_lagre").disabled = !f.endringar.length;
    return f;
  };

  $("#vp_tekst").addEventListener("input", tegn);
  $("#vp_avbryt").addEventListener("click", lukkModal);
  $("#vp_lagre").addEventListener("click", () => kjorVinproimport(tegn()));
}

async function kjorVinproimport(f) {
  const knapp = $("#vp_lagre");
  knapp.disabled = true;
  if (!VINDEX_DEMOMODUS) await lastLager();
  const f2 = vindexForhandsvisImport(vindexLesVinpro($("#vp_tekst").value), lagerdata.varer);
  if (JSON.stringify(f.endringar) !== JSON.stringify(f2.endringar)) {
    knapp.disabled = false;
    melding("Varelista har endret seg siden førehandsvisninga. Sjekk lista på nytt før du legger inn.", "warn");
    $("#vp_tekst").dispatchEvent(new Event("input"));
    return;
  }
  const skriv = f2.endringar.map((e) => {
    const data = {};
    Object.entries(e.endra).forEach(([k, v]) => { data[k] = v.til; });
    return { artnr: e.artnr, data };
  });
  try {
    if (VINDEX_DEMOMODUS) {
      skriv.forEach(({ artnr, data }) => {
        const j = lagerdata.varer.findIndex((v) => String(v.artnr) === artnr);
        if (j >= 0) lagerdata.varer[j] = { ...lagerdata.varer[j], ...data };
      });
    } else {
      // Skrivingane er samla i bolkar. Er det noko som feilar halvvegs, kan lista limast inn på nytt:
      // ein artikkel som alt er oppdatert, får same verdiar igjen.
      for (let i = 0; i < skriv.length; i += 400) {
        const batch = fb.writeBatch(fb.db);
        skriv.slice(i, i + 400).forEach(({ artnr, data }) => batch.set(fb.vareDoc(artnr), data, { merge: true }));
        await batch.commit();
      }
      await lastLager();
    }
  } catch (e) {
    knapp.disabled = false;
    melding("Fikk ikke lagret: " + (e && e.message ? e.message : e), "warn");
    return;
  }
  lukkModal();
  teiknLagerside();
  melding(`Oppdaterte ${skriv.length} artikler med kategori, HS6 og opprinnelse.`
    + (f2.feil.length ? ` ${f2.feil.length} rader blei hoppa over.` : ""));
}

// -- Lister: lokasjon, enhet og artikkelgruppe ---------------------------------------
// Berre admin legg til. Verdiane blir lagra i settings/lister. Ein artikkel som alt har ein
// verdi som ikkje står i lista, beheld verdien til han blir redigert. Ingen artiklar får ny
// lokasjon av at ei liste blir endra.

function listerForVisning() {
  return lagerdata.lister || vindexListerMed(null);
}

/** Ein nedtrekksliste. Verdien frå artikkelen blir vist sjølv om han ikkje står i lista. */
function valgliste(liste, valgt, tomtekst) {
  const elementer = liste.map((x) => (typeof x === "string" ? { verdi: x, tekst: x } : x));
  if (valgt && !elementer.some((e) => e.verdi === valgt)) elementer.push({ verdi: valgt, tekst: valgt });
  const tom = tomtekst === null ? "" : `<option value="">${vindexT(tomtekst)}</option>`;
  return tom + elementer.map((e) =>
    `<option value="${vindexT(e.verdi)}"${e.verdi === valgt ? " selected" : ""}>${vindexT(e.tekst)}</option>`).join("");
}

/** Lagrar éi liste i settings/lister. Dei andre listene blir ståande som dei er. */
async function lagreListeverdi(nokkel, nytt) {
  const neste = { ...listerForVisning(), [nokkel]: nytt };
  if (!VINDEX_DEMOMODUS) await fb.setDoc(fb.listerDoc(), neste, { merge: true });
  lagerdata.lister = neste;
}

function opneLister() {
  const l = listerForVisning();
  opneModal("Lister", `
    <p class="lead">Lista som varekortet bruker. Berre hovudkontoret legg til nye verdiar.</p>
    <h3 class="mt-2">Lokasjonar</h3>
    <p class="hint">${l.lokasjoner.map((x) => vindexT(x)).join(" · ")}</p>
    <div class="knapperad"><input id="ny_lok" type="text" placeholder="Ny lokasjon">
      <button class="btn btn-sm" id="lok_legg">Legg til</button></div>
    <h3 class="mt-2">Einingar</h3>
    <p class="hint">${l.enheter.map((x) => vindexT(x)).join(" · ")}</p>
    <div class="knapperad"><input id="ny_enh" type="text" placeholder="Ny eining">
      <button class="btn btn-sm" id="enh_legg">Legg til</button></div>
    <h3 class="mt-2">Artikkelgrupper</h3>
    <p class="hint">${l.grupper.map((g) => `${vindexT(g.nr)} ${vindexT(g.navn)}`).join(" · ")}</p>
    <div class="knapperad"><input id="ny_grp_nr" type="text" placeholder="Nummer">
      <input id="ny_grp_navn" type="text" placeholder="Navn">
      <button class="btn btn-sm" id="grp_legg">Legg til</button></div>
  `, `<button class="btn btn-ghost" id="lister_lukk">Lukk</button>`);

  const lagreOg = async (fn) => {
    try {
      await fn();
      opneLister();
    } catch (e) {
      melding("Fikk ikke lagret: " + (e && e.message ? e.message : e), "warn");
    }
  };
  $("#lister_lukk").addEventListener("click", lukkModal);
  $("#lok_legg").addEventListener("click", () => {
    const r = vindexLeggTil(l.lokasjoner, $("#ny_lok").value);
    if (r.feil) { melding(r.feil, "warn"); return; }
    lagreOg(() => lagreListeverdi("lokasjoner", r.liste));
  });
  $("#enh_legg").addEventListener("click", () => {
    const r = vindexLeggTil(l.enheter, $("#ny_enh").value.toUpperCase());
    if (r.feil) { melding(r.feil, "warn"); return; }
    lagreOg(() => lagreListeverdi("enheter", r.liste));
  });
  $("#grp_legg").addEventListener("click", () => {
    const nr = $("#ny_grp_nr").value.trim();
    const navn = $("#ny_grp_navn").value.trim();
    if (!nr || !navn) { melding("Skriv inn både nummer og navn.", "warn"); return; }
    if (l.grupper.some((g) => String(g.nr).toLowerCase() === nr.toLowerCase())) {
      melding(`Gruppe ${nr} finst allereie.`, "warn");
      return;
    }
    lagreOg(() => lagreListeverdi("grupper", [...l.grupper, { nr, navn }]));
  });
}

function opneVare(artnr) {
  const ny = !artnr;
  const v = ny ? { enhet: "stk", lagervare: true } : (lagerdata.varer.find((x) => String(x.artnr) === String(artnr)) || {});
  const i = ny ? {} : (lagerdata.innkjop[artnr] || {});
  const saldo = ny ? 0 : vindexLagersaldo(lagerdata.poster, artnr);
  // Varekortet er tomt for artiklar som ble ført før lokasjonen blei fylt inn automatisk.
  // Då viser vi lokasjonen beholdninga har, men berre når han står på éin stad.
  const beholdningLok = !ny && !v.lokasjon ? vindexEinLokasjon(vindexSaldoPerLokasjon(lagerdata.poster, artnr)) : null;
  const hjemLok = v.lokasjon || beholdningLok || "";

  opneModal(ny ? "Ny artikkel" : `Artikkel ${artnr}`, `
    <div class="feltrutenett">
      ${felt("vf_artnr", "Artikkelnummer", v.artnr || "", ny ? "" : "disabled")}
      ${felt("vf_benevning", "Benevning", v.benevning || "")}
      <div class="field"><label for="vf_lokasjon">Lokasjon</label>
        <select id="vf_lokasjon">${valgliste(listerForVisning().lokasjoner, hjemLok, "— ingen lokasjon —")}</select>
        ${beholdningLok ? `<p class="hint">Beholdninga har varen på ${vindexT(beholdningLok)}. Lagre varekortet for å feste lokasjonen.</p>` : ""}
        <p class="hint" id="vf_lokforslag"></p></div>
      <div class="field brei"><label class="hakelinje"><input type="checkbox" id="vf_halvfabrikat"
        ${v.halvfabrikat ? "checked" : ""}> Halvfabrikater</label>
        <p class="hint">Er det mulig at produktet har halvfabrikater på lager? Telles som ein heil artikkel. Underartiklar du hakar av, blir ikkje rekna med i kostverdien for halvfabrikata.</p>
        ${(v.bestarAv || []).length ? `<details class="mt-1"${v.halvfabrikat ? " open" : ""}><summary>Underartiklar (${(v.bestarAv || []).length})</summary>
          <table class="tabell mt-1"><thead><tr><th>Artnr</th><th>Benevning</th><th class="hgr">Antall</th><th>Ikkje med i kostverdi</th></tr></thead>
          <tbody>${(v.bestarAv || []).map((d) => `<tr><td><code>${vindexT(String(d.artnr))}</code></td>
            <td>${vindexT((lagerdata.varer.find((x) => String(x.artnr) === String(d.artnr)) || {}).benevning || "")}</td>
            <td class="hgr">${vindexT(String(d.antall))}</td>
            <td><input type="checkbox" class="vf_utelat" value="${vindexT(String(d.artnr))}"
              ${(v.utelatKostverdi || []).map(String).includes(String(d.artnr)) ? "checked" : ""}></td></tr>`).join("")}</tbody>
          </table></details>` : `<p class="hint">Ingen underartiklar. Halvfabrikat får først effekt når artikkelen har struktur.</p>`}
      </div>
      ${felt("vf_leverandor", "Leverandør", v.leverandor || "")}
      ${felt("vf_nettovekt", "Nettovekt, kg per enhet", v.nettovekt || "", 'type="number" step="0.001" min="0"')}
      <div class="field"><label for="vf_kategori">Kategori</label>
        <select id="vf_kategori">${VINDEX_KATEGORIAR.map((k) =>
          `<option${(v.kategori || "Salgsvare") === k ? " selected" : ""}>${k}</option>`).join("")}</select></div>
      ${felt("vf_hs6", "HS6 (seks siffer)", v.hs6 || "", 'inputmode="numeric" maxlength="6"')}
      ${felt("vf_opprinnelse", "Opprinnelse (NO, CN eller NO/CN)", v.opprinnelse || "", 'autocomplete="off"')}
      <div class="field"><label for="vf_gruppe">Artikkelgruppe</label>
        <select id="vf_gruppe">${valgliste(listerForVisning().grupper.map((g) => ({ verdi: String(g.nr), tekst: `${g.nr} · ${g.navn}` })), String(v.gruppe || ""), "— ingen gruppe —")}</select></div>
      <div class="field"><label for="vf_enhet">Enhet</label>
        <select id="vf_enhet">${valgliste(listerForVisning().enheter, String(v.enhet || "STK"), null)}</select></div>
      ${felt("vf_veil", "Veiledende pris", v.veilPris || "", 'type="number" step="0.01"')}
      ${felt("vf_minste", "Minste beholdning", v.minste || "",
        `type="number" step="1" min="0" placeholder="forslag: ${vindexMinstelagerforslag(saldo)}"`)}
    </div>
    <p class="hint">Varsles når tilgjengelig beholdning går under dette tallet. Tomt felt
      betyr ingen varsling. Forslaget i feltet er en femdel av det som står på lageret i dag —
      omtrent det som går med mellom to bestillinger når det bestilles 10–15 ganger i året.</p>
    <label class="hakelinje"><input type="checkbox" id="vf_lagervare" ${v.lagervare === false ? "" : "checked"}>
      Lagervare</label>
    <p class="hint">Arbeid, frakt og montering er ikke lagervarer. De har kostpris, men ingen
      beholdning, og skal verken ut i en plukkliste eller telles med i lagerverdien.</p>
    <label class="hakelinje"><input type="checkbox" id="vf_salgsvare" ${v.salgsvare === false ? "" : "checked"}>
      Salgsvare</label>
    <p class="hint">Kan selges selv om den ikke ligger på lager, for eksempel varer som skaffes
      eller lages etter bestilling.</p>

    <h3 class="mt-2">Innkjøp</h3>
    <p class="hint">Dette lagres i en egen samling som bare hovedkontoret kan lese. Selgerne får
      ikke se noe av det — ikke fordi verktøyet skjuler det, men fordi databasen ikke slipper
      dem til.</p>
    ${i.kjelde === "bravo" ? `<div class="notice notice-warn">Innkjøpsprisen her er
      <strong>kostprisen fra Bravo</strong>, ikke en pris fra en leverandør — kostpris er
      innkjøpsprisen med påslaget allerede i. Tallet stemmer med det Bravo viser, men står
      til den virkelige innkjøpsprisen legges inn. Da settes kostfaktoren på toppen.</div>` : ""}
    <div class="feltrutenett">
      ${felt("vf_innpris", "Innkjøpspris", i.innkjopspris || "", 'type="number" step="0.0001"')}
      ${felt("vf_valuta", "Valuta", i.valuta || "NOK")}
      ${felt("vf_kurs", "Kurs", i.kurs || 1, 'type="number" step="0.0001"')}
      <div class="field"><label>&nbsp;</label>
        <button class="btn btn-ghost btn-sm" type="button" id="vf_hentkurs">Hent dagens kurs</button></div>
      <div class="field"><label for="vf_faktortype">Kostfaktor</label>
        <select id="vf_faktortype">
          <option value="">Følg artikkelgruppen</option>
          <option value="prosent"${(i.kostfaktor || {}).type === "prosent" ? " selected" : ""}>Prosent påslag</option>
          <option value="kroner"${(i.kostfaktor || {}).type === "kroner" ? " selected" : ""}>Kroner påslag</option>
          <option value="skrevet"${(i.kostfaktor || {}).type === "skrevet" ? " selected" : ""}>Skrevet sum (fast kostpris)</option>
        </select></div>
      ${felt("vf_faktor", "Påslag, eller kostpris ved skrevet sum", (i.kostfaktor || {}).verdi != null ? i.kostfaktor.verdi : "", 'type="number" step="0.01"')}
    </div>
    <p class="hint">Kursen er <strong>per 1 enhet</strong>. Kina noterer per hundre —
      står det «100 CNY = 143,92 NOK», er kursen her <strong>1,4392</strong>. «Hent dagens
      kurs» regner om selv og viser begge tallene.</p>
    <div id="vf_kurssvar" class="notice mt-1 hidden"></div>
    <div id="vf_kostpris" class="notice mt-2"></div>
    <p class="hint" id="vf_arv"></p>
    ${ny ? "" : `<p class="hint mt-2">Beholdning nå: <strong>${tal(saldo)}</strong> ${vindexT(v.enhet || "")}.</p>`}
    ${ny || !vindexErStrukturvare(v) ? "" : strukturvising(v)}
  `, `<button class="btn" id="vf_lagre">Lagre</button>
      <button class="btn btn-ghost" id="vf_avbryt">Avbryt</button>`);

  const vis = () => {
    const type = $("#vf_faktortype").value;
    // Står feltet på «følg artikkelgruppen», skal det synast KVA den då blir.
    // Ein tom nedtrekk som ikkje seier noko er det same som å skjule talet.
    const arva = vindexKostfaktor({ gruppe: v.gruppe }, lagerdata.grupper, lagerdata.standard);
    $("#vf_arv").textContent = type === "skrevet"
      ? "Kostprisen er skrevet inn på denne artikkelen, og overstyrer både innkjøpsprisen og gruppen."
      : type
      ? "Påslaget er satt på denne artikkelen, og overstyrer gruppen."
      : `Følger ${arva.kjelde === "gruppe" ? "artikkelgruppe " + v.gruppe : "standarden"}: ` +
        `${arva.verdi} ${arva.type === "kroner" ? "kr" : "%"}.`;
    const r = vindexKostpris(
      { innkjopspris: Number($("#vf_innpris").value) || 0, valuta: $("#vf_valuta").value,
        kurs: Number($("#vf_kurs").value) || 1 },
      type ? { type, verdi: Number($("#vf_faktor").value) || 0 } : arva,
      (lagerdata.arskurs[$("#vf_valuta").value] || {}).kurs
    );
    $("#vf_kostpris").innerHTML =
      `${tal(r.pris, 4)} ${vindexT(r.valuta)} × ${tal(r.kurs, 4)} = <strong>${kroner(r.iKroner)}</strong>` +
      // Ingen valuta står i 20 kroner per eining. Eit slikt tal er nesten
      // alltid ei hundrenotering skriven rett av, og då blir kostprisen hundre
      // gonger for høg utan å sjå feil ut.
      (r.kurs > 20 ? ` <span class="merke merke-aatvaring">Kurs ${tal(r.kurs, 2)} er høy for
        én enhet — er dette notert per 100?</span>` : "") +
      (r.paaslag ? ` + ${kroner(r.paaslag)} påslag` : "") +
      ` &rarr; kostpris <strong>${kroner(r.kostpris)}</strong>`;
  };
  kopleKurshenting("vf", "artikkelen");

  ["vf_innpris", "vf_valuta", "vf_kurs", "vf_faktor", "vf_faktortype"].forEach((id) =>
    $("#" + id).addEventListener("input", vis)
  );
  vis();

  // Lokasjonen i same artikkelgruppe. Foreslår berre når feltet er tomt, og skriv aldri over det du har valt.
  const oppdaterLokForslag = () => {
    const s = vindexTypiskLokasjon(lagerdata.varer, $("#vf_gruppe").value, ny ? null : artnr);
    $("#vf_lokforslag").textContent = s
      ? `Lik artikkelgruppe står mest på ${s.lokasjon} (${s.antal} av ${s.totalt}).` : "";
    if (s && s.forslag && !$("#vf_lokasjon").value) $("#vf_lokasjon").value = s.lokasjon;
  };
  $("#vf_gruppe").addEventListener("change", oppdaterLokForslag);
  oppdaterLokForslag();
  $("#vf_avbryt").addEventListener("click", lukkModal);
  $("#vf_lagre").addEventListener("click", () => lagreVare(ny, v));
  if (!ny && vindexErStrukturvare(v)) kopleProduksjon(v);
}

async function lagreVare(ny, gammal) {
  const hs6Inn = $("#vf_hs6").value.replace(/\D/g, "");
  if (hs6Inn && hs6Inn.length !== 6) { melding("HS6 må ha seks siffer, eller stå tom.", "warn"); return; }
  const oprInn = $("#vf_opprinnelse").value.trim().toUpperCase();
  if (oprInn && !/^[A-Z]{2}(\/[A-Z]{2})?$/.test(oprInn)) {
    melding("Opprinnelse må vere landkode, til dømes NO eller NO/CN.", "warn");
    return;
  }
  const nr = String($("#vf_artnr").value || "").trim();
  if (!nr) { melding("Artikkelnummer må fylles ut.", "warn"); return; }
  if (ny && lagerdata.varer.some((v) => String(v.artnr) === nr)) {
    melding(`Artikkel ${nr} finnes allerede.`, "warn"); return;
  }

  const vare = {
    benevning: $("#vf_benevning").value.trim(),
    gruppe: $("#vf_gruppe").value,
    enhet: $("#vf_enhet").value || "STK",
    veilPris: Number($("#vf_veil").value) || 0,
    minste: Number($("#vf_minste").value) || 0,
    lagervare: $("#vf_lagervare").checked,
    salgsvare: $("#vf_salgsvare").checked,
    leverandor: $("#vf_leverandor").value.trim(),
    lokasjon: $("#vf_lokasjon").value,
    halvfabrikat: $("#vf_halvfabrikat").checked,
    utelatKostverdi: $$(".vf_utelat:checked").map((x) => x.value),
    kategori: $("#vf_kategori").value,
    hs6: hs6Inn,
    opprinnelse: oprInn,
    nettovekt: Number($("#vf_nettovekt").value) || null,
  };
  // Strukturen blir ståande som han er — han blir ikkje redigert herfrå.
  if (gammal.bestarAv) vare.bestarAv = gammal.bestarAv;
  if (gammal.strukturvare) vare.strukturvare = true;

  const type = $("#vf_faktortype").value;
  const innkjop = {
    artnr: nr,
    innkjopspris: Number($("#vf_innpris").value) || 0,
    valuta: $("#vf_valuta").value.trim() || "NOK",
    kurs: Number($("#vf_kurs").value) || 1,
  };
  const faktor = Number($("#vf_faktor").value) || 0;
  // Skrevet sum er ein kostpris, så ho må vere eit tal over null. Ein strukturvare
  // får kostprisen frå delane, så der kan ho ikkje setjast.
  if (type === "skrevet" && !(faktor > 0)) { melding("Skriv inn kostprisen for skrevet sum.", "warn"); return; }
  // Ikkje `gammal.bestarAv`: ein tom liste er sann i JavaScript, og då blir eit
  // varekort som er tekne ut av strukturlista feilakta som struktur.
  if (type === "skrevet" && vindexErStrukturvare(gammal)) {
    melding("En strukturvare får kostprisen fra delene. Skrevet sum kan ikke settes her.", "warn");
    return;
  }
  if (type) innkjop.kostfaktor = { type, verdi: faktor };

  if (VINDEX_DEMOMODUS) {
    const rad = { artnr: nr, ...vare };
    const j = lagerdata.varer.findIndex((v) => String(v.artnr) === nr);
    if (j >= 0) lagerdata.varer[j] = rad; else lagerdata.varer.push(rad);
    lagerdata.innkjop[nr] = innkjop;
    lukkModal(); teiknLagerside();
    melding("Lagret (demomodus — ingenting er skrevet til databasen).");
    return;
  }

  try {
    // To skrivingar, to samlingar. Varekortet først: får vi ikkje lov til å
    // skrive innkjøpslina, skal varen likevel finnast.
    await fb.setDoc(fb.vareDoc(nr), vare, { merge: true });
    // merge beheld felt som ikkje står i objektet. Valet «følg artikkelgruppen»
    // skal ta bort ein gammal skrevet sum, så då må feltet slettast.
    await fb.setDoc(fb.innkjopDoc(nr), type ? innkjop : { ...innkjop, kostfaktor: fb.deleteField() },
      { merge: true });
    await lastLager();
    lukkModal(); teiknLagerside();
    melding(`Artikkel ${nr} er lagret.`);
  } catch (e) {
    melding("Fikk ikke lagret: " + (e && e.message ? e.message : e), "warn");
  }
}

// ---------------------------------------------------------------------------
// Telling
// ---------------------------------------------------------------------------
// Ei telling blir ikkje lagra som «no er saldoen 480». Ho blir lagra som
// differansen mot det vi trudde, slik ein rettar i eit rekneskap: den gamle
// linja står, og rettinga står ved sida av. Då kan nokon seinare sjå at det
// forsvann 20 stk mellom to tellingar, og ikkje berre at talet er eit anna.
// ---------------------------------------------------------------------------

function opneTelling() {
  opneModal("Registrer telling", `
    <div class="feltrutenett">
      ${felt("tf_artnr", "Artikkelnummer", "")}
      ${felt("tf_lokasjon", "Lokasjon", "")}
      ${felt("tf_antall", "Talt antall", "", 'type="number" step="0.01"')}
    </div>
    <div id="tf_svar" class="notice mt-2 hidden"></div>
  `, `<button class="btn" id="tf_lagre">Lagre telling</button>
      <button class="btn btn-ghost" id="tf_avbryt">Avbryt</button>`);

  // Lokasjonen er den som står på varekortet, med mindre du skriv ein annan.
  // Tom lokasjon var tidlegare «heile lageret», og då blei differansen ført på
  // «uten lokasjon». Tom er no berre ei lokasjon, og den er ikkje ein snarveg.
  const finn = (nr) => lagerdata.varer.find((v) => String(v.artnr) === String(nr)) || {};
  const lokasjonFor = () =>
    $("#tf_lokasjon").value.trim() || finn($("#tf_artnr").value.trim()).lokasjon || "";
  const feilLokasjon = () => {
    const heime = finn($("#tf_artnr").value.trim()).lokasjon || "";
    const lok = lokasjonFor();
    return heime && lok !== heime
      ? `Artikkelen står på ${heime}. Endre lokasjonen på varekortet før du teller den et annet sted.`
      : "";
  };
  const registrert = (nr, lok) => vindexSaldoPerLokasjon(lagerdata.poster, nr)[lok] || 0;

  const vis = () => {
    const nr = $("#tf_artnr").value.trim();
    const boks = $("#tf_svar");
    if (!nr) { boks.classList.add("hidden"); return; }
    const fra = registrert(nr, lokasjonFor());
    const til = Number($("#tf_antall").value) || 0;
    const diff = til - fra;
    const feil = feilLokasjon();
    boks.classList.remove("hidden");
    boks.innerHTML = feil ? vindexT(feil)
      : `Registrert nå: <strong>${tal(fra)}</strong>. Talt: <strong>${tal(til)}</strong>. ` +
        (diff === 0 ? "Ingen differanse — det blir ingen bevegelse."
          : `Det blir ført en bevegelse på <strong>${diff > 0 ? "+" : ""}${tal(diff)}</strong>.`);
  };
  $("#tf_artnr").addEventListener("input", () => {
    const heime = finn($("#tf_artnr").value.trim()).lokasjon;
    if (heime && !$("#tf_lokasjon").value.trim()) $("#tf_lokasjon").value = heime;
  });
  ["tf_artnr", "tf_lokasjon", "tf_antall"].forEach((id) => $("#" + id).addEventListener("input", vis));

  $("#tf_avbryt").addEventListener("click", lukkModal);
  $("#tf_lagre").addEventListener("click", async () => {
    const nr = $("#tf_artnr").value.trim();
    const lok = lokasjonFor();
    if (!nr) { melding("Artikkelnummer må fylles ut.", "warn"); return; }
    const feil = feilLokasjon();
    if (feil) { melding(feil, "warn"); return; }
    const fra = registrert(nr, lok);
    const diff = (Number($("#tf_antall").value) || 0) - fra;
    if (!diff) { lukkModal(); melding("Ingen differanse — ingenting å føre."); return; }
    const post = {
      artnr: nr, lokasjon: lok, antall: diff, type: "telling",
      tid: new Date().toISOString(), ref: "Telling " + new Date().toISOString().slice(0, 10),
    };
    if (VINDEX_DEMOMODUS) {
      lagerdata.poster.push({ id: "t" + Date.now(), ...post });
      await fyllTommeVarekortSikkert([nr]);
      lukkModal(); teiknLagerside(); melding("Ført (demomodus).");
      return;
    }
    try {
      await fb.addDoc(fb.lagerpostCol(), post);
      await lastLager();
      const kort = await fyllTommeVarekortSikkert([nr]);
      lukkModal(); teiknLagerside();
      melding(`Ført ${diff > 0 ? "+" : ""}${tal(diff)} på ${nr}.` + (kort.feil ? ` Varekortet fikk ikkje lokasjon: ${kort.feil}` : ""), kort.feil ? "warn" : "good");
    } catch (e) {
      melding("Fikk ikke ført tellingen: " + (e && e.message ? e.message : e), "warn");
    }
  });
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------
// 788 artiklar skal ikkje skrivast inn for hand, og PDF-en frå Bravo kan ikkje
// lesast pålitleg — kolonnane i ein PDF er teikna, ikkje lagra. Men alt som
// kan visast kan markerast og kopierast, og det som blir kopiert frå eit
// rekneark har kolonnane i behald. Difor tek importen imot lim-inn.
//
// Dialogen viser kva den trur kolonnane er, og lèt deg rette det. Ei feiltolka
// kolonne er verre enn ei utolka: saldo lagt inn som kostpris ser ikkje gale
// ut før nokon lurer på kvifor lageret er verdt fire millionar for mykje.
// ---------------------------------------------------------------------------

let importtekst = "", importkolonnar = null;

function opneImport() {
  opneModal("Importer fra regneark", `
    <p class="lead">Marker listen i Bravo eller Excel, kopier, og lim inn her. Første linje bør
      være overskriftene.</p>
    <div class="field"><label for="imp_tekst">Limt inn</label>
      <textarea id="imp_tekst" style="min-height:140px;font-family:monospace;font-size:12px"
        placeholder="Artikkelnr&#9;Benevning&#9;Lokasjon&#9;Saldo&#9;Kostpris">${vindexT(importtekst)}</textarea></div>
    <div id="imp_fasit"></div>
  `, `<button class="btn" id="imp_lagre" disabled>Legg inn</button>
      <button class="btn btn-ghost" id="imp_avbryt">Avbryt</button>`);

  $("#imp_avbryt").addEventListener("click", () => { importtekst = ""; importkolonnar = null; lukkModal(); });
  $("#imp_tekst").addEventListener("input", () => {
    importtekst = $("#imp_tekst").value;
    importkolonnar = null;
    teiknImportfasit();
  });
  $("#imp_lagre").addEventListener("click", kjorImport);
  if (importtekst) teiknImportfasit();
}

function teiknImportfasit() {
  const boks = $("#imp_fasit");
  if (!boks) return;
  if (!importtekst.trim()) { boks.innerHTML = ""; $("#imp_lagre").disabled = true; return; }

  const { rader } = vindexLesTabell(importtekst);
  const r = vindexImportrader(importtekst, importkolonnar);
  importkolonnar = r.kolonnar;
  const val = ["", "artnr", "benevning", "gruppe", "enhet", "lokasjon", "saldo",
    "kostpris", "veilPris", "leverandor", "innkjopspris", "valuta"];
  const namn = {
    "": "— hopp over —", artnr: "Artikkelnummer", benevning: "Benevning", gruppe: "Artikkelgruppe",
    enhet: "Enhet", lokasjon: "Lokasjon", saldo: "Saldo", kostpris: "Kostpris (fra Bravo)",
    veilPris: "Veiledende pris", leverandor: "Leverandør", innkjopspris: "Innkjøpspris", valuta: "Valuta",
  };

  const manglar = !r.kolonnar.includes("artnr") || !r.kolonnar.includes("benevning");
  boks.innerHTML = `
    <h3 class="mt-2">Kolonnene</h3>
    <div class="feltrutenett">
      ${(rader[0] || []).map((h, j) => `<div class="field">
        <label for="imp_k${j}">${vindexT(h || "kolonne " + (j + 1))}</label>
        <select id="imp_k${j}" data-kol="${j}">
          ${val.map((v) => `<option value="${v}"${r.kolonnar[j] === v ? " selected" : ""}>${namn[v]}</option>`).join("")}
        </select></div>`).join("")}
    </div>
    ${manglar ? `<div class="notice notice-warn mt-2">Artikkelnummer og benevning må være valgt.</div>` : ""}
    <h3 class="mt-2">Slik blir det</h3>
    <p class="hint"><strong>${tal(r.varer.length)} artikler leses inn</strong>${
      r.hoppa.length
        ? ` · ${r.hoppa.length} linjer hoppes over · <strong>til sammen ${tal(r.varer.length + r.hoppa.length)}</strong>`
        : ""}.
      ${r.hoppa.length
        ? `Regnestykket skal gå opp mot det du limte inn. Gjør det ikke det, er det noe her som
           ikke er lest — åpne listen under for å se nøyaktig hvilke linjer det gjelder og hvorfor.`
        : ""}</p>
    ${r.varer.length ? `<table class="tabell">
      <thead><tr><th>Artnr</th><th>Benevning</th><th>Lagervare</th><th class="hgr">Saldo</th>
        <th class="hgr">Innkjøp</th></tr></thead>
      <tbody>${r.varer.slice(0, 6).map((rad) => {
        const d = vindexDelImportrad(rad);
        return `<tr><td><code>${vindexT(d.vare.artnr)}</code></td><td>${vindexT(d.vare.benevning)}</td>
          <td>${d.vare.lagervare ? "ja" : "nei"}</td>
          <td class="hgr">${d.post ? tal(d.post.antall) : ""}</td>
          <td class="hgr">${d.innkjop.innkjopspris || d.innkjop.bravoKostpris
            ? kroner(d.innkjop.innkjopspris || d.innkjop.bravoKostpris) : ""}</td></tr>`;
      }).join("")}</tbody></table>
      ${r.varer.length > 6 ? `<p class="hint">… og ${tal(r.varer.length - 6)} til.</p>` : ""}` : ""}
    ${r.hoppa.length ? `<details class="mt-2"><summary>Linjer som hoppes over</summary>
      <ul class="hint">${r.hoppa.slice(0, 40).map((h) => `<li>Linje ${h.linje}: ${vindexT(h.tekst)}${
        h.grunn ? ` — <em>${vindexT(h.grunn)}</em>` : ""}</li>`).join("")}${
        r.hoppa.length > 40 ? `<li>… og ${r.hoppa.length - 40} til</li>` : ""}</ul>
      </details>` : ""}
    <p class="hint mt-2">Innkjøpstallene havner i en egen samling som bare hovedkontoret kan lese.
      Varekortet — det selgerne ser — får aldri med seg en innkjøpspris.</p>`;

  $$("#imp_fasit [data-kol]").forEach((s) =>
    s.addEventListener("change", () => {
      importkolonnar = importkolonnar.slice();
      importkolonnar[Number(s.dataset.kol)] = s.value;
      teiknImportfasit();
    })
  );
  $("#imp_lagre").disabled = manglar || !r.varer.length;
}

async function kjorImport() {
  const r = vindexImportrader(importtekst, importkolonnar);
  if (!r.varer.length) return;
  const knapp = $("#imp_lagre");
  knapp.disabled = true;

  // Ein artikkel skal ha opningstellinga si ÉIN gong. Ein andre import skal
  // ikkje leggje heile beholdninga oppå den som alt låg der.
  //
  // Men vilkåret er «har alt ei opningstelling», ikkje «har rørsler». Det stod
  // det siste, og det er ein annan ting: blir ein ordre stadfesta før
  // varelista er importert, får artikkelen eit uttak — og då ville importen
  // hoppa over opningsbeholdninga hans. Artikkelen ville stått igjen med
  // berre minusen, og lageret ville vore for lågt akkurat på dei varene som
  // faktisk er i bruk.
  const tid = new Date().toISOString();
  const ref = "Import " + tid.slice(0, 10);
  const harOpning = new Set(
    lagerdata.poster
      .filter((pp) => pp.opning === true || /^Import /.test(String(pp.ref || "")))
      .map((pp) => String(pp.artnr))
  );
  const delte = r.varer.map(vindexDelImportrad).map((d) => {
    const nyPost = d.post && !harOpning.has(d.vare.artnr);
    if (nyPost) harOpning.add(d.vare.artnr);
    return { ...d, post: nyPost ? { ...d.post, tid, ref, opning: true } : null };
  });

  if (VINDEX_DEMOMODUS) {
    delte.forEach((d) => {
      const j = lagerdata.varer.findIndex((v) => String(v.artnr) === d.vare.artnr);
      // Same som merge i Firestore-grenen under: det importen ikkje set, står att.
      if (j >= 0) lagerdata.varer[j] = { ...lagerdata.varer[j], ...d.vare }; else lagerdata.varer.push(d.vare);
      lagerdata.innkjop[d.vare.artnr] = { ...(lagerdata.innkjop[d.vare.artnr] || {}), ...d.innkjop };
      if (d.post) lagerdata.poster.push({ id: "i" + d.vare.artnr, ...d.post });
    });
    importtekst = ""; importkolonnar = null;
    lukkModal(); teiknLagerside();
    melding(`Leste inn ${delte.length} artikler (demomodus).`);
    return;
  }

  // 788 artiklar blir til godt over tusen skrivingar. Ei og ei ville teke
  // minutt; samla i bolkar tek det sekund. Firestore tek 500 operasjonar per
  // bolk, så vi held oss godt under — då er det plass til varekortet,
  // innkjøpslina og opningstellinga for same artikkelen i same bolken.
  const PER_BOLK = 150;
  let inn = 0, feila = 0, sisteFeil = "";

  for (let i = 0; i < delte.length; i += PER_BOLK) {
    const bolk = delte.slice(i, i + PER_BOLK);
    const batch = fb.writeBatch(fb.db);
    bolk.forEach((d) => {
      batch.set(fb.vareDoc(d.vare.artnr), d.vare, { merge: true });
      batch.set(fb.innkjopDoc(d.vare.artnr), d.innkjop, { merge: true });
      if (d.post) batch.set(fb.doc(fb.lagerpostCol()), d.post);
    });
    try {
      // Ein bolk går heilt gjennom eller ikkje i det heile. Stoppar det
      // midtvegs, er det ingen halve artiklar — varekortet og innkjøpslina
      // høyrer saman, og ein vare utan innkjøpsline ville stått med strek.
      await batch.commit();
      inn += bolk.length;
      knapp.textContent = `Legger inn … ${inn} av ${delte.length}`;
    } catch (e) {
      feila += bolk.length;
      sisteFeil = e && e.message ? e.message : String(e);
    }
  }
  importtekst = ""; importkolonnar = null;
  await lastLager();
  lukkModal(); teiknLagerside();
  if (feila) melding(`La inn ${inn} artikler. ${feila} feilet — siste feil: ${sisteFeil}`, "warn");
  else melding(`La inn ${inn} artikler.`);
}

// ---------------------------------------------------------------------------
// Innkjøpsordrar
// ---------------------------------------------------------------------------
// Leverandøren har sine eigne artikkelnummer — 7522 heiter «1515» hos dei — og
// bestillinga blir lesen av nokon i andre enden som berre kjenner sitt eige.
// Difor står begge på lina.
//
// Bestilt og bekrefta er to felt. Leverandøren sender ein proformafaktura med
// det han faktisk kan levere, og det er ikkje alltid det vi bad om. Skriv vi
// over det opphavlege, finst det ikkje lenger noko å samanlikne med.
// ---------------------------------------------------------------------------

function polinje(l, i, valuta) {
  const vare = lagerdata.varer.find((v) => String(v.artnr) === String(l.artnr));
  return `<tr data-linje="${i}">
    <td><input data-f="artnr" value="${vindexT(l.artnr || "")}" style="width:7em"></td>
    <td><span class="hint">${vindexT(vare ? vare.benevning : "ukjent artikkel")}</span></td>
    <td><input data-f="deiraArtnr" value="${vindexT(l.deiraArtnr || "")}" style="width:7em"></td>
    <td><input data-f="bestilt" type="number" value="${l.bestilt || 0}" style="width:6em"></td>
    <td><input data-f="bekrefta" type="number" value="${l.bekrefta == null ? "" : l.bekrefta}"
      placeholder="—" style="width:6em"></td>
    <td><input data-f="enhetspris" type="number" step="0.0001" value="${l.enhetspris || 0}" style="width:7em"></td>
    <td><input data-f="levDato" type="date" value="${l.levDato || ""}"></td>
    <td><input data-f="motteke" type="number" value="${l.motteke || 0}" style="width:6em"></td>
    <td><button class="btn btn-ghost btn-sm" data-slett="${i}">✕</button></td>
  </tr>`;
}

function opnePo(b) {
  const ny = !b;
  const po = b ? JSON.parse(JSON.stringify(b)) : {
    nr: String(Math.max(0, ...lagerdata.bestillingar.map((x) => Number(x.nr) || 0)) + 1),
    leverandor: "", valuta: "CNY", kurs: ((lagerdata.arskurs || {}).CNY || {}).kurs || 1, sendt: "", lokasjon: "", linjer: [],
  };
  if (!po.linjer.length) po.linjer.push({ artnr: "", bestilt: 0, enhetspris: 0 });

  const teikn = () => {
    const status = vindexPostatus(po);
    const verdi = vindexPoverdi(po);
    opneModal(ny ? "Ny innkjøpsordre" : `Innkjøpsordre PO-${po.nr}`, `
      <div class="feltrutenett">
        ${felt("pf_nr", "Ordrenummer", po.nr, ny ? "" : "disabled")}
        ${felt("pf_lev", "Leverandør", po.leverandor)}
        ${felt("pf_valuta", "Valuta", po.valuta)}
        ${felt("pf_kurs", "Kurs", po.kurs, 'type="number" step="0.0001"')}
        <div class="field"><label>&nbsp;</label>
          <button class="btn btn-ghost btn-sm" type="button" id="pf_hentkurs">Hent dagens kurs</button></div>
        ${felt("pf_sendt", "Sendt", po.sendt, 'type="date"')}
        ${felt("pf_lokasjon", "Mottas på", po.lokasjon)}
      </div>
      <div id="pf_kurssvar" class="notice mt-1 hidden"></div>
      <p class="hint">Kursen gjelder <strong>denne ordren</strong> og blir stående — en ordre
        skal regnes med kursen den ble gjort til, ikke med dagens. Hent dagens kurs når du
        oppretter ordren, eller skriv den av fakturaen.</p>
      <p class="hint">Status: <strong>${vindexT(status)}</strong> — regnet av linjene, ikke lagret.</p>

      <h3 class="mt-2">Linjer</h3>
      <div style="overflow-x:auto">
      <table class="tabell">
        <thead><tr><th>Artnr</th><th>Vare</th><th>Deres nr</th><th>Bestilt</th><th>Bekreftet</th>
          <th>Enhetspris</th><th>Leveres</th><th class="hgr">Mottatt</th><th></th></tr></thead>
        <tbody id="pfLinjer">${po.linjer.map((l, i) => polinje(l, i, po.valuta)).join("")}</tbody>
      </table></div>
      <div class="knapperad mt-1">
        <button class="btn btn-ghost btn-sm" id="pf_nyLinje">Legg til linje</button>
      </div>
      <p class="hint mt-1">Bekreftet er det leverandøren sier han kan levere — ofte et annet tall
        enn det vi bestilte. Står feltet tomt, gjelder det bestilte. Hver linje har sin egen
        leveringsdato, for på en container kommer sjelden alt samtidig.</p>
      <div class="notice notice-warn mt-1"><strong>«Mottatt» skrevet inn her fører ingenting på
        lager.</strong> Feltet er for ordrer som kom inn før systemet ble tatt i bruk — varene er
        allerede talt med i åpningsbeholdningen, og å registrere ankomst på dem ville lagt dem inn
        en gang til. Kommer varene <em>nå</em>, bruk <strong>Registrer ankomst</strong>; den fører
        bevegelsene.</div>
      <div class="notice mt-2">Ordreverdi: <strong>${tal(verdi.iValuta, 2)} ${vindexT(po.valuta)}</strong>
        · ${kroner(verdi.iKroner)}</div>
    `, `${ny ? "" : `<button class="btn btn-ghost" id="pf_prisar">Bruk prisene som innkjøpspris</button>
        <button class="btn btn-ghost" id="pf_ankomst">Registrer ankomst</button>`}
        <button class="btn" id="pf_lagre">Lagre</button>
        <button class="btn btn-ghost" id="pf_avbryt">Avbryt</button>`);

    kopleKurshenting("pf", "innkjøpsordren");

    const les = () => {
      po.nr = String($("#pf_nr").value || "").trim();
      po.leverandor = $("#pf_lev").value.trim();
      po.valuta = $("#pf_valuta").value.trim() || "NOK";
      po.kurs = Number($("#pf_kurs").value) || 1;
      po.sendt = $("#pf_sendt").value;
      po.lokasjon = $("#pf_lokasjon").value.trim();
      $$("#pfLinjer tr[data-linje]").forEach((tr) => {
        const l = po.linjer[Number(tr.dataset.linje)];
        if (!l) return;
        tr.querySelectorAll("[data-f]").forEach((i) => {
          const f = i.dataset.f;
          if (f === "bekrefta") l[f] = i.value === "" ? null : Number(i.value);
          else if (f === "bestilt" || f === "enhetspris" || f === "motteke") l[f] = Number(i.value) || 0;
          else l[f] = i.value.trim();
        });
      });
    };

    $$("#pfLinjer [data-f]").forEach((i) => i.addEventListener("change", () => { les(); teikn(); }));
    $$("#pfLinjer [data-slett]").forEach((k) =>
      k.addEventListener("click", () => { les(); po.linjer.splice(Number(k.dataset.slett), 1); teikn(); })
    );
    $("#pf_nyLinje").addEventListener("click", () => {
      les(); po.linjer.push({ artnr: "", bestilt: 0, enhetspris: 0 }); teikn();
    });
    $("#pf_avbryt").addEventListener("click", lukkModal);
    $("#pf_lagre").addEventListener("click", () => { les(); lagrePo(po); });
    if (!ny) {
      $("#pf_ankomst").addEventListener("click", () => { les(); opneAnkomst(po); });
      $("#pf_prisar").addEventListener("click", () => { les(); brukPoprisar(po); });
    }
  };
  teikn();
}

async function lagrePo(po) {
  if (!po.nr) { melding("Ordrenummer må fylles ut.", "warn"); return; }
  po.linjer = po.linjer.filter((l) => l.artnr);
  const ukjende = po.linjer.filter((l) => !lagerdata.varer.some((v) => String(v.artnr) === String(l.artnr)));
  if (ukjende.length) {
    melding(`Fant ikke artikkel ${ukjende.map((l) => l.artnr).join(", ")} i registeret.`, "warn");
    return;
  }
  const { nr, ...resten } = po;
  if (VINDEX_DEMOMODUS) {
    const j = lagerdata.bestillingar.findIndex((b) => String(b.nr) === String(nr));
    if (j >= 0) lagerdata.bestillingar[j] = { nr, ...resten }; else lagerdata.bestillingar.push({ nr, ...resten });
    lukkModal(); teiknLagerside(); melding("Lagret (demomodus).");
    return;
  }
  try {
    await fb.setDoc(fb.bestillingDoc(nr), resten, { merge: true });
    await lastLager(); lukkModal(); teiknLagerside();
    melding(`PO-${nr} er lagret.`);
  } catch (e) {
    melding("Fikk ikke lagret: " + (e && e.message ? e.message : e), "warn");
  }
}

/**
 * Ankomst.
 *
 * Det som kjem inn blir ei lagerrørsle med referanse tilbake til ordren, og
 * ikkje ei endring av eit tal. Restansen blir ståande på lina, slik at ein
 * delleveranse ser ut som ein delleveranse og ikkje som ein feil.
 */
function opneAnkomst(po) {
  const rest = vindexPorestanse(po);
  opneModal(`Ankomst på PO-${po.nr}`, `
    <p class="lead">Før inn det som faktisk kom. Resten blir stående som restanse.</p>
    <table class="tabell">
      <thead><tr><th>Artnr</th><th>Vare</th><th class="hgr">Bekreftet</th><th class="hgr">Mottatt før</th>
        <th class="hgr">Restanse</th><th>Kommer nå</th></tr></thead>
      <tbody>${rest.map((l, i) => {
        const vare = lagerdata.varer.find((v) => String(v.artnr) === String(l.artnr)) || {};
        return `<tr><td><code>${vindexT(l.artnr)}</code></td><td>${vindexT(vare.benevning || "")}</td>
          <td class="hgr">${tal(l.bekrefta)}</td><td class="hgr">${tal(l.motteke)}</td>
          <td class="hgr">${tal(l.restar)}</td>
          <td><input data-ank="${vindexT(l.artnr)}" type="number" value="${l.restar}" style="width:7em"></td></tr>`;
      }).join("")}</tbody>
    </table>
    <p class="hint mt-1">Mottaket føres på <strong>${vindexT(po.lokasjon || "uten lokasjon")}</strong>
      med referanse PO-${vindexT(po.nr)}. Bevegelsen kan ikke endres etterpå — en feil rettes med
      en ny linje, slik man retter i et regnskap.</p>
  `, `<button class="btn" id="ank_lagre">Før inn</button>
      <button class="btn btn-ghost" id="ank_avbryt">Avbryt</button>`);

  $("#ank_avbryt").addEventListener("click", lukkModal);
  $("#ank_lagre").addEventListener("click", async () => {
    const mottak = {};
    $$("[data-ank]").forEach((i) => { const n = Number(i.value) || 0; if (n) mottak[i.dataset.ank] = n; });
    const postar = vindexAnkomstpostar(po, mottak, new Date().toISOString());
    if (!postar.length) { melding("Ingenting ført.", "warn"); return; }

    // Rørslene først, så ordren. Stoppar det mellom, står varene på lager og
    // ordren viser restanse — eit avvik nokon kan sjå og rette. Motsett veg
    // ville ordren vore gjort opp utan at varene fanst.
    const oppdaterte = po.linjer.map((l) =>
      mottak[l.artnr] ? { ...l, motteke: (l.motteke || 0) + mottak[l.artnr] } : l
    );
    if (VINDEX_DEMOMODUS) {
      postar.forEach((p, i) => lagerdata.poster.push({ id: "a" + Date.now() + i, ...p }));
      await fyllTommeVarekortSikkert(postar.map((p) => p.artnr));
      // `po` er ein kopi — dialogen jobbar på ein klone så avbryt faktisk
      // avbryt. Skriv vi berre til kopien, ser mottaket riktig ut i dialogen
      // og er borte så snart den blir lukka.
      po.linjer = oppdaterte;
      const j = lagerdata.bestillingar.findIndex((x) => String(x.nr) === String(po.nr));
      if (j >= 0) lagerdata.bestillingar[j] = { ...lagerdata.bestillingar[j], linjer: oppdaterte };
      lukkModal(); teiknLagerside(); melding("Ført (demomodus).");
      return;
    }
    try {
      for (const p of postar) await fb.addDoc(fb.lagerpostCol(), p);
      await fb.setDoc(fb.bestillingDoc(po.nr), { linjer: oppdaterte }, { merge: true });
      await lastLager();
      const kort = await fyllTommeVarekortSikkert(postar.map((p) => p.artnr));
      lukkModal(); teiknLagerside();
      melding(`Førte inn ${postar.length} ${postar.length === 1 ? "linje" : "linjer"} på PO-${po.nr}.` + (kort.feil ? ` Varekortene fikk ikkje lokasjon: ${kort.feil}` : ""), kort.feil ? "warn" : "good");
    } catch (e) {
      melding("Fikk ikke ført ankomsten: " + (e && e.message ? e.message : e), "warn");
    }
  });
}

// ---------------------------------------------------------------------------
// Kostfaktor per artikkelgruppe
// ---------------------------------------------------------------------------
// Utgangspunktet blir sett for heile gruppa, og kan overstyrast på enkelt-
// artikkelen. Gruppene blir ikkje skrivne inn — dei blir lesne ut av
// registeret, så lista er alltid dei gruppene som faktisk finst.
// ---------------------------------------------------------------------------

function gruppeliste() {
  const tal = {};
  lagerdata.varer.forEach((v) => {
    const g = String(v.gruppe == null ? "" : v.gruppe);
    if (!g) return;
    tal[g] = (tal[g] || 0) + 1;
  });
  return Object.keys(tal)
    .sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b))
    .map((g) => ({ gruppe: g, artiklar: tal[g] }));
}

function faktorfelt(id, f) {
  const type = (f || {}).type || "";
  return `<td><select id="${id}_type">
      <option value=""${type ? "" : " selected"}>Ikke satt</option>
      <option value="prosent"${type === "prosent" ? " selected" : ""}>Prosent</option>
      <option value="kroner"${type === "kroner" ? " selected" : ""}>Kroner</option>
    </select></td>
    <td><input id="${id}_verdi" type="number" step="0.01" style="width:6em"
      value="${(f || {}).verdi == null ? "" : f.verdi}"></td>`;
}

function opneGruppefaktorar() {
  const grupper = gruppeliste();
  opneModal("Kostfaktor per artikkelgruppe", `
    <p class="lead">Påslaget som gjelder for hele gruppen. En enkelt artikkel kan overstyre det
      på varekortet sitt — og null der er et valg, ikke «ikke satt»: en vare uten påslag finnes.</p>
    <table class="tabell">
      <thead><tr><th>Gruppe</th><th class="hgr">Artikler</th><th>Type</th><th>Påslag</th></tr></thead>
      <tbody>
        <tr><td><strong>Standard</strong><br><span class="hint">gjelder gruppene uten eget påslag</span></td>
          <td class="hgr"></td>${faktorfelt("gf_std", lagerdata.standard)}</tr>
        ${grupper.map((g) => `<tr>
          <td>${vindexT(g.gruppe)}</td><td class="hgr">${tal(g.artiklar)}</td>
          ${faktorfelt("gf_" + g.gruppe.replace(/[^0-9A-Za-z]/g, "_"), lagerdata.grupper[g.gruppe])}
        </tr>`).join("")}
      </tbody>
    </table>
    ${!grupper.length ? `<div class="notice mt-2">Ingen artikkelgrupper i registeret ennå.
      De kommer av seg selv når du importerer varelisten.</div>` : ""}
    <p class="hint mt-2">Dette lagres sammen med innkjøpsprisene, i en samling bare hovedkontoret
      kan lese. Påslaget forteller hva vi tjener, og er like følsomt som prisen selv.</p>
  `, `<button class="btn" id="gf_lagre">Lagre</button>
      <button class="btn btn-ghost" id="gf_avbryt">Avbryt</button>`);

  $("#gf_avbryt").addEventListener("click", lukkModal);
  $("#gf_lagre").addEventListener("click", async () => {
    const les = (id) => {
      const type = $("#" + id + "_type").value;
      if (!type) return null;
      return { type, verdi: Number($("#" + id + "_verdi").value) || 0 };
    };
    const grupperUt = {};
    grupper.forEach((g) => {
      const f = les("gf_" + g.gruppe.replace(/[^0-9A-Za-z]/g, "_"));
      if (f) grupperUt[g.gruppe] = f;
    });
    const pakke = { grupper: grupperUt, standard: les("gf_std") || VINDEX_KOSTFAKTOR_STANDARD };

    if (VINDEX_DEMOMODUS) {
      lagerdata.grupper = pakke.grupper;
      lagerdata.standard = pakke.standard;
      lukkModal(); teiknLagerside(); melding("Lagret (demomodus).");
      return;
    }
    try {
      await fb.setDoc(fb.innkjopDoc(VINDEX_KOSTFAKTORDOK), pakke);
      await lastLager(); lukkModal(); teiknLagerside();
      melding("Kostfaktorene er lagret.");
    } catch (e) {
      melding("Fikk ikke lagret: " + (e && e.message ? e.message : e), "warn");
    }
  });
}

/**
 * Sett einingsprisane på ordren som innkjøpspris på artiklane.
 *
 * Etter importen frå Bravo står innkjøpsprisen som Bravos KOSTPRIS — altså
 * innkjøpsprisen med påslaget alt inni, i kroner, uten valuta. Det er det
 * beste vi hadde, og varekortet seier frå om det.
 *
 * Innkjøpsordren er den einaste staden den verkelege prisen står: 25,23 CNY
 * hos leverandøren, med kursen som gjaldt. Herifrå kan kjeda reknast slik ho
 * er meint — pris, kurs, påslag, kostpris — i staden for å byrje midt i.
 */
async function brukPoprisar(po) {
  const linjer = (po.linjer || []).filter((l) => l.artnr && l.enhetspris);
  if (!linjer.length) {
    melding("Ingen linjer med både artikkelnummer og enhetspris.", "warn");
    return;
  }
  const namn = {};
  lagerdata.varer.forEach((v) => (namn[String(v.artnr)] = v.benevning || ""));

  opneModal("Bruk prisene som innkjøpspris", `
    <p class="lead">Enhetsprisene på PO-${vindexT(po.nr)} blir innkjøpsprisen på disse artiklene,
      med valuta ${vindexT(po.valuta)} og kurs ${tal(po.kurs, 4)}.</p>
    <table class="tabell">
      <thead><tr><th>Artnr</th><th>Vare</th><th class="hgr">Står i dag</th>
        <th class="hgr">Blir</th></tr></thead>
      <tbody>${linjer.map((l) => {
        const no = lagerdata.innkjop[String(l.artnr)] || {};
        return `<tr>
          <td><code>${vindexT(l.artnr)}</code></td>
          <td>${vindexT(namn[String(l.artnr)] || "ukjent artikkel")}</td>
          <td class="hgr">${no.innkjopspris
            ? `${tal(no.innkjopspris, 2)} ${vindexT(no.valuta || "NOK")}${
                no.kjelde === "bravo" ? ' <span class="hint">(fra Bravo)</span>' : ""}`
            : '<span class="hint">—</span>'}</td>
          <td class="hgr"><strong>${tal(l.enhetspris, 4)} ${vindexT(po.valuta)}</strong></td>
        </tr>`;
      }).join("")}</tbody>
    </table>
    <p class="hint mt-2">Kostfaktoren blir stående som den er — den er et påslag på toppen, og
      hører til artikkelen, ikke til ordren. Veiledende pris og beholdning røres ikke.</p>
  `, `<button class="btn" id="pp_ja">Skriv inn på ${linjer.length} artikler</button>
      <button class="btn btn-ghost" id="pp_nei">Avbryt</button>`);

  $("#pp_nei").addEventListener("click", () => opnePo(po));
  $("#pp_ja").addEventListener("click", async () => {
    let inn = 0, feila = 0, sisteFeil = "";
    for (const l of linjer) {
      const data = {
        artnr: String(l.artnr),
        innkjopspris: Number(l.enhetspris) || 0,
        valuta: po.valuta || "NOK",
        kurs: Number(po.kurs) || 1,
        kjelde: "innkjop",
        kjeldeRef: "PO-" + po.nr,
      };
      try {
        if (VINDEX_DEMOMODUS) {
          lagerdata.innkjop[String(l.artnr)] = { ...(lagerdata.innkjop[String(l.artnr)] || {}), ...data };
        } else {
          await fb.setDoc(fb.innkjopDoc(String(l.artnr)), data, { merge: true });
        }
        inn++;
      } catch (e) {
        feila++;
        sisteFeil = e && e.message ? e.message : String(e);
      }
    }
    if (!VINDEX_DEMOMODUS) await lastLager();
    lukkModal();
    teiknLagerside();
    if (feila) melding(`Skrev ${inn}. ${feila} feilet — siste feil: ${sisteFeil}`, "warn");
    else melding(`Innkjøpsprisen er satt på ${inn} ${inn === 1 ? "artikkel" : "artikler"} fra PO-${po.nr}.`);
  });
}

// ---------------------------------------------------------------------------
// Strukturvarer
// ---------------------------------------------------------------------------

/** Dei same artiklane som oppslag på artnr. */
function varekart() {
  return Object.fromEntries(lagerdata.varer.map((x) => [String(x.artnr), x]));
}

/**
 * Produksjon: ferdigvara går inn, og delane går ut. Salget trekkjer berre
 * ferdigvara, så det er her delane forsvinn frå lageret.
 */
function kopleProduksjon(v) {
  const teikn = () => {
    const n = Number($("#pr_antall").value) || 0;
    const kart = varekart();
    const delar = (kart[String(v.artnr)] || {}).bestarAv || [];
    const r = vindexProduksjonsrorsler(kart, lagerdata.poster, v.artnr, n);
    const rader = delar.map((d) => {
      const trengs = Math.round((parseFloat(d.antall) || 0) * n * 10000) / 10000;
      const har = vindexLagersaldo(lagerdata.poster, d.artnr);
      return `<tr><td><code>${vindexT(d.artnr)}</code></td>
        <td>${vindexT((kart[String(d.artnr)] || {}).benevning || "")}</td>
        <td class="hgr">${tal(trengs, trengs % 1 ? 2 : 0)}</td>
        <td class="hgr">${tal(har, har % 1 ? 2 : 0)}</td>
        <td>${trengs > har ? '<span class="tag tag-bad">mangler</span>' : ""}</td></tr>`;
    }).join("");
    $("#pr_fasit").innerHTML = r.feil
      ? `<div class="notice notice-warn mt-1">${vindexT(r.feil)}</div>`
      : `<table class="tabell mt-1">
          <thead><tr><th>Artnr</th><th>Del</th><th class="hgr">Trengs</th>
            <th class="hgr">På lager</th><th></th></tr></thead>
          <tbody>${rader}</tbody></table>
          ${r.mangel.length
            ? `<div class="notice notice-warn mt-1">Det mangler deler på lageret. Produksjonen kan
                 føres likevel, og da går saldoen under null til noen har talt opp.</div>`
            : ""}`;
    $("#pr_lagre").disabled = Boolean(r.feil);
  };
  $("#pr_antall").addEventListener("input", teikn);
  $("#pr_lagre").addEventListener("click", () => kjorProduksjon(v));
  teikn();
}

async function kjorProduksjon(v) {
  const n = Number($("#pr_antall").value) || 0;
  const r = vindexProduksjonsrorsler(varekart(), lagerdata.poster, v.artnr, n);
  if (r.feil) { melding(r.feil, "warn"); return; }

  if (VINDEX_DEMOMODUS) {
    r.rorsler.forEach((x, i) => lagerdata.poster.push({ id: "p" + Date.now() + i, ...x }));
    await fyllTommeVarekortSikkert(r.rorsler.map((x) => x.artnr));
    lukkModal(); teiknLagerside();
    melding(`${tal(n)} ${v.artnr} er laga (demomodus).`);
    return;
  }
  // Ferdigvara og delar i same skriving: anten går det heile, eller ingenting.
  const batch = fb.writeBatch(fb.db);
  r.rorsler.forEach((x) => batch.set(fb.doc(fb.lagerpostCol()), x));
  try {
    await batch.commit();
    await lastLager();
    await fyllTommeVarekortSikkert(r.rorsler.map((x) => x.artnr));
    lukkModal(); teiknLagerside();
    melding(`${tal(n)} ${v.artnr} er laga, og delene er tatt ut av lageret.`);
  } catch (e) {
    melding("Fikk ikke ført produksjonen: " + (e && e.message ? e.message : e), "warn");
  }
}

/** Stykklista på varekortet, med det delene koster NÅ. */
function strukturvising(v) {
  const kart = {};
  lagerdata.varer.forEach((x) => (kart[String(x.artnr)] = { ...x, kostpris: kostprisFor(x.artnr) }));
  const rekna = vindexStrukturKostpris(String(v.artnr), kart, (a) => kostprisFor(a));
  const namn = (a) => (kart[String(a)] || {}).benevning || "";

  return `
    <h3 class="mt-2">Består av</h3>
    <table class="tabell">
      <thead><tr><th>Artnr</th><th>Vare</th><th class="hgr">Antall</th>
        <th class="hgr">Kostpris nå</th><th class="hgr">Sum</th></tr></thead>
      <tbody>${(rekna.delar || []).map((d) => `<tr>
        <td><code>${vindexT(d.artnr)}</code></td>
        <td>${namn(d.artnr) ? vindexT(namn(d.artnr)) : '<span class="hint">ikke i registeret</span>'}</td>
        <td class="hgr">${tal(d.antall, d.antall % 1 ? 2 : 0)}</td>
        <td class="hgr">${d.kostpris ? kroner(d.kostpris) : '<span class="hint">—</span>'}</td>
        <td class="hgr">${kroner(d.sum)}</td>
      </tr>`).join("")}</tbody>
    </table>
    <div class="notice mt-1">Delene koster <strong>${kroner(rekna.kostpris)}</strong> til sammen i dag.
      ${rekna.ring ? "<strong>Advarsel: strukturen inneholder seg selv.</strong>" : ""}</div>
    <p class="hint">Kostprisen på en strukturvare lagres ikke — den regnes av delene hver gang. Et
      frosset tall her ville sagt at en ferdigvare koster det samme i fjor som i år.</p>
    <h3 class="mt-2">Før inn produksjon</h3>
    <p class="hint">Når ferdigvara er laga, går delene ut av lageret og ferdigvara inn. Ved salg
      blir det bare ferdigvara som trekkes.</p>
    <div class="feltrutenett">
      <div class="field"><label for="pr_antall">Antall laget</label>
        <input id="pr_antall" type="number" min="1" step="1" inputmode="numeric" value="1"></div>
    </div>
    <div id="pr_fasit"></div>
    <button class="btn mt-1" id="pr_lagre" type="button">Før inn produksjon</button>`;
}

let strukturtekst = "";

function opneStrukturimport() {
  opneModal("Importer strukturer", `
    <p class="lead">Lim inn strukturutskriften fra Bravo. Flere strukturer i samme innliming er
      greit — overskriften <code>Strukturnr: 3149, Robotklipperhus</code> starter en ny.</p>
    <div class="field"><label for="st_tekst">Limt inn</label>
      <textarea id="st_tekst" style="min-height:130px;font-family:monospace;font-size:12px"
        placeholder="Strukturnr: 3149, Robotklipperhus&#10;  3030  Arbeidskost  180.0000  8.3000  1494.0000">${vindexT(strukturtekst)}</textarea></div>
    <div id="st_fasit"></div>
  `, `<button class="btn" id="st_lagre" disabled>Legg inn</button>
      <button class="btn btn-ghost" id="st_avbryt">Avbryt</button>`);

  $("#st_avbryt").addEventListener("click", () => { strukturtekst = ""; lukkModal(); });
  $("#st_tekst").addEventListener("input", () => {
    strukturtekst = $("#st_tekst").value;
    teiknStrukturfasit();
  });
  $("#st_lagre").addEventListener("click", kjorStrukturimport);
  if (strukturtekst) teiknStrukturfasit();
}

let strukturfasit = null;

function teiknStrukturfasit() {
  const boks = $("#st_fasit");
  if (!boks) return;
  if (!strukturtekst.trim()) { boks.innerHTML = ""; $("#st_lagre").disabled = true; return; }

  const r = vindexStrukturrader(strukturtekst);
  strukturfasit = r;
  const finst = (a) => lagerdata.varer.some((v) => String(v.artnr) === String(a));
  const ukjende = new Set();
  r.strukturar.forEach((st) => {
    if (!finst(st.artnr)) ukjende.add(st.artnr);
    st.delar.forEach((d) => { if (!finst(d.artnr)) ukjende.add(d.artnr); });
  });
  const avvik = r.strukturar.filter((st) => st.stemmer === false);
  const fjern = vindexStrukturFjernes(lagerdata.varer, r.strukturar, lagerdata.poster, kostprisFor);
  // Det som blei vist for sletting. Innlimingen samanliknar med dette, sjå kjorStrukturimport.
  r.vistSlettes = fjern.slettes.slice();
  const utanKost = fjern.nullstilles.filter((n) => !(n.kostpris > 0));
  const blokkert = Boolean(lagerdata.feil || lagerdata.kostdataFeil);
  const ugyldige = vindexUgyldigeStrukturar(r.strukturar);

  boks.innerHTML = `
    <p class="hint mt-2"><strong>${tal(r.strukturar.length)}
      ${r.strukturar.length === 1 ? "struktur" : "strukturer"} leses inn</strong>${
      r.hoppa.length ? ` · ${r.hoppa.length} linjer hoppes over` : ""}.</p>
    ${avvik.length
      ? `<div class="notice notice-warn mt-1"><strong>${avvik.length}
           ${avvik.length === 1 ? "struktur går" : "strukturer går"} ikke opp</strong> mot totalen
           som står i utskriften. Enten er noe lest feil, eller så er kostprisene endret siden
           utskriften ble laget. Se hvilke under — stykklisten legges inn uansett, for antallene
           er det som betyr noe; kostprisen regner vi selv av delene.</div>`
      : `<div class="notice notice-good mt-1">Alle strukturene går opp mot totalen i utskriften.</div>`}
    ${ukjende.size
      ? `<div class="notice notice-warn mt-1"><strong>${ukjende.size} artikkelnumre finnes ikke i
           registeret:</strong> ${vindexT([...ukjende].slice(0, 15).join(", "))}${
             ukjende.size > 15 ? " …" : ""}. Stykklisten lagres likevel, men de delene teller ikke
           med i kostprisen før varekortet er på plass.</div>`
      : ""}
    ${fjern.slettes.length
      ? `<div class="notice notice-warn mt-1"><strong>${fjern.slettes.length} varekort slettes</strong>
           fordi de er strukturer i dag, men ikke står i lista:
           <code>${vindexT(fjern.slettes.slice(0, 30).join(", "))}</code>${
             fjern.slettes.length > 30 ? " …" : ""}. Sletting kan ikke angres.</div>`
      : ""}
    ${fjern.nullstilles.length
      ? `<div class="notice notice-warn mt-1"><strong>${fjern.nullstilles.length} varekort har lager</strong>
           og blir ikke slettet. De er ikke lenger strukturer: stykklisten tas bort, og kostprisen settes
           til det delene koster i dag (fast kostpris), så lagerverdien ikke faller:
           <code>${vindexT(fjern.nullstilles.map((n) => n.artnr).join(", "))}</code>.</div>`
      : ""}
    ${utanKost.length
      ? `<div class="notice notice-warn mt-1"><strong>${utanKost.length} av dem får kostpris 0</strong>,
           fordi delene ikke har innkjøpspris. Sett kostprisen på varekortet etterpå:
           <code>${vindexT(utanKost.map((n) => n.artnr).join(", "))}</code>.</div>`
      : ""}
    ${fjern.bunde.length
      ? `<div class="notice notice-warn mt-1">${fjern.bunde.length} står igjen som de er, fordi lageret og
           reservasjonene ligger på delene: <code>${vindexT(fjern.bunde.join(", "))}</code>.</div>`
      : ""}
    ${fjern.beholdes.length
      ? `<div class="notice notice-warn mt-1">${fjern.beholdes.length} av disse blir stående, fordi de
           er del av en struktur som blir stående: <code>${vindexT(fjern.beholdes.join(", "))}</code>.</div>`
      : ""}
    ${r.strukturar.map((st) => `
      <h3 class="mt-2">${vindexT(st.artnr)} · ${vindexT(st.benevning)}
        ${finst(st.artnr) ? "" : '<span class="tag tag-bad">ikke i registeret</span>'}</h3>
      <table class="tabell">
        <thead><tr><th>Artnr</th><th>Vare</th><th class="hgr">Antall</th>
          <th class="hgr">Kostpris</th><th class="hgr">Sum</th><th></th></tr></thead>
        <tbody>${st.delar.map((d) => `<tr>
          <td><code>${vindexT(d.artnr)}</code></td>
          <td>${vindexT(d.benevning)}</td>
          <td class="hgr">${tal(d.antall, d.antall % 1 ? 4 : 0)}</td>
          <td class="hgr">${d.kostpris == null ? "" : tal(d.kostpris, 4)}</td>
          <td class="hgr">${d.sum == null ? "" : tal(d.sum, 4)}</td>
          <td>${d.opsjon ? '<span class="tag">opsjon, ikke med</span>' : ""}${d.stemmer === false ? '<span class="tag tag-bad">går ikke opp</span>' : ""}</td>
        </tr>`).join("")}</tbody>
      </table>
      <p class="hint">Summen av linjene: <strong>${tal(st.rekna, 4)}</strong>${
        st.oppgitt == null ? "" : ` · står i utskriften: <strong>${tal(st.oppgitt, 4)}</strong>`}
        ${st.stemmer === false ? ' <span class="tag tag-bad">avvik</span>'
          : st.stemmer === true ? ' <span class="tag tag-good">stemmer</span>' : ""}</p>
    `).join("")}`;

  if (ugyldige.length) {
    boks.innerHTML = `<div class="notice notice-warn mt-2"><strong>${ugyldige.length}
      ${ugyldige.length === 1 ? "struktur har" : "strukturer har"} et artikkelnummer som ikke går an:</strong>
      <code>${vindexT(ugyldige.map((st) => st.artnr).join(", "))}</code>. Innlegging er stoppet til
      utskriften er lest riktig. Lim inn på nytt, eller si fra.</div>` + boks.innerHTML;
  }
  if (blokkert) {
    boks.innerHTML = `<div class="notice notice-warn mt-2">Varelisten er ikke fullt lastet. Last siden på nytt
      før du legger inn strukturer, ellers blir kostprisene feil.</div>` + boks.innerHTML;
  }
  const grunnlagOk = Boolean(r.strukturar.length) && !ugyldige.length && !blokkert;
  // Mange slettingar må stadfestast med talet. Ei halv liste skal ikkje kunne slette resten
  // av varelista med eitt klikk.
  const antallSlett = fjern.slettes.length;
  if (vindexKrevStadfesting(antallSlett)) {
    boks.innerHTML = `<div class="notice notice-warn mt-2"><strong>Denne innlimingen sletter ${antallSlett}
      varekort.</strong> Er det ei komplett liste fra Bravo? Skriv inn tallet ${antallSlett} under for å bekrefte.</div>
      <div class="field mt-1"><label for="st_bekreft">Skriv inn ${antallSlett}</label>
      <input id="st_bekreft" type="text" inputmode="numeric" autocomplete="off"></div>` + boks.innerHTML;
    const felt = $("#st_bekreft");
    felt.addEventListener("input", () => {
      $("#st_lagre").disabled = !grunnlagOk || !vindexSlettingStadfestast(antallSlett, felt.value);
    });
  }
  $("#st_lagre").disabled = !grunnlagOk || !vindexSlettingStadfestast(antallSlett, "");
  $("#st_lagre").textContent = `Legg inn ${r.strukturar.length} ${
    r.strukturar.length === 1 ? "struktur" : "strukturer"}${
    fjern.slettes.length ? ` og slett ${fjern.slettes.length} varekort` : ""}${
    fjern.nullstilles.length ? `, ${fjern.nullstilles.length} blir vanlige varer` : ""}`;
}

async function kjorStrukturimport() {
  const r = strukturfasit;
  if (!r || !r.strukturar.length) return;
  if (vindexUgyldigeStrukturar(r.strukturar).length) return;
  const knapp = $("#st_lagre");
  knapp.disabled = true;
  // Stadfestinga blir lesen med éin gong, før første await. Då må det som er skrive vere for
  // lista som blei klikka, og ikkje for ei lista som er lima inn medan lagerdata blir lasta.
  const stadfestKlikk = $("#st_bekreft") ? $("#st_bekreft").value : "";
  // Lagerdata kan vere gamle: nokon kan ha ført ei rørsle eller ein reservasjon sidan sida
  // blei lasta. Då må slettinga reknast på det som står no, og ikkje på det forhåndsvisninga
  // viste. Vi les på nytt, og stoppar om det dukkar opp sletting som ikkje var vist.
  if (!VINDEX_DEMOMODUS) await lastLager();
  if (lagerdata.feil || lagerdata.kostdataFeil) {
    knapp.disabled = false;
    melding("Varelisten er ikke fullt lastet. Last siden på nytt før du legger inn strukturer.", "warn");
    teiknStrukturfasit();
    return;
  }
  // Rekna før innlegginga, så ein kan stoppe før noko er skrive. Rekna på nytt etter, rett
  // før sletting (sjå under).
  let fjern = vindexStrukturFjernes(lagerdata.varer, r.strukturar, lagerdata.poster, kostprisFor);
  const nyeSletter = fjern.slettes.filter((a) => !(r.vistSlettes || []).includes(a));
  if (nyeSletter.length) {
    knapp.disabled = false;
    melding(`Lagerdata har endret seg siden lista ble lest inn: ${nyeSletter.length} varekort skulle ikke slettes da du så forhåndsvisningen (${nyeSletter.slice(0, 10).join(", ")}). Se over lista på nytt.`, "warn");
    teiknStrukturfasit();
    return;
  }

  // Stadfestinga må stemme med det som faktisk skal slettast.
  if (!vindexSlettingStadfestast(fjern.slettes.length, stadfestKlikk)) {
    knapp.disabled = false;
    melding(`Skriv inn ${fjern.slettes.length} for å bekrefte sletting av ${fjern.slettes.length} varekort.`, "warn");
    teiknStrukturfasit();
    return;
  }

  let inn = 0, feila = 0, sisteFeil = "";
  for (const st of r.strukturar) {
    const vare = vindexStrukturTilVare(st);
    try {
      if (VINDEX_DEMOMODUS) {
        const j = lagerdata.varer.findIndex((v) => String(v.artnr) === vare.artnr);
        if (j >= 0) lagerdata.varer[j] = { ...lagerdata.varer[j], bestarAv: vare.bestarAv, strukturvare: true };
        else lagerdata.varer.push({ artnr: vare.artnr, benevning: st.benevning, bestarAv: vare.bestarAv, strukturvare: true, lagervare: true });
      } else {
        // merge: varekortet finst frå før med benevning, gruppe og enhet. Vi
        // legg berre stykklista på det — resten skal stå som det står.
        await fb.setDoc(fb.vareDoc(vare.artnr), { bestarAv: vare.bestarAv, strukturvare: true }, { merge: true });
      }
      inn++;
      knapp.textContent = `Legger inn … ${inn} av ${r.strukturar.length}`;
    } catch (e) {
      feila++;
      sisteFeil = e && e.message ? e.message : String(e);
    }
  }

  // Innlegginga tek nokre sekund, og i løpet av dei kan nokon ha ført ei rørsle. Derfor blir
  // slettinga rekna på nytt rett før ho skal skrivast, og den blir berre gjord om det som er
  // i basen no, er det same som blei vist. Stoppar det her, er strukturane lagt inn, men
  // ingenting er slett. Ei ny innliming gjer resten.
  if (!feila) {
    if (!VINDEX_DEMOMODUS) await lastLager();
    if (!VINDEX_DEMOMODUS && (lagerdata.feil || lagerdata.kostdataFeil)) {
      feila++;
      sisteFeil = "varelisten kunne ikke lastes på nytt før opprydding";
    } else {
      fjern = vindexStrukturFjernes(lagerdata.varer, r.strukturar, lagerdata.poster, kostprisFor);
      const nye = fjern.slettes.filter((a) => !(r.vistSlettes || []).includes(a));
      if (nye.length) {
        feila++;
        sisteFeil = `lagerdata har endret seg: ${nye.length} varekort skulle ikke slettes da du så forhåndsvisningen (${nye.slice(0, 10).join(", ")})`;
      }
      else if (!vindexSlettingStadfestast(fjern.slettes.length, stadfestKlikk)) {
        feila++;
        sisteFeil = `stadfestinga passer ikke: ${fjern.slettes.length} varekort skal slettes nå. Last siden og les lista inn på nytt`;
      }
    }
  }

  // Slettinga og opprydninga kjem etter innlegginga, og berre når alt gjekk inn. Feilar
  // ho halvvegs, står det ingen halv struktur att, og ei ny innliming gjer det som mangla.
  // Varekort med lager blir ikkje sletta: dei mister strukturen, og kostprisen blir sett
  // som fast kostpris (skrevet sum) på innkjøpslinja. Varekortet sjølv skal ikkje ha kostpris.
  let sletta = 0, nullstilt = 0, ryddet = false;
  if (!feila && (fjern.slettes.length || fjern.nullstilles.length)) {
    try {
      if (VINDEX_DEMOMODUS) {
        const bort = new Set(fjern.slettes);
        const nulla = new Set(fjern.nullstilles.map((n) => n.artnr));
        lagerdata.varer = lagerdata.varer
          .filter((v) => !bort.has(String(v.artnr)))
          .map((v) => nulla.has(String(v.artnr)) ? { ...v, strukturvare: false, bestarAv: [] } : v);
        // Også 0 blir skrive: då blir resultatet det same som forhåndsvisninga sa.
        fjern.nullstilles.forEach((n) => {
          lagerdata.innkjop[n.artnr] = { ...(lagerdata.innkjop[n.artnr] || {}), artnr: n.artnr,
            kostfaktor: { type: "skrevet", verdi: n.kostpris } };
        });
      } else {
        // Batchen har grense på 500 skrivingar. Eit varekort og innkjøpslinja hans hører
        // saman, og blir aldri delt over to batchar.
        const einingar = [
          ...fjern.slettes.map((artnr) => [(b) => b.delete(fb.vareDoc(artnr))]),
          ...fjern.nullstilles.map((n) => [
            (b) => b.set(fb.vareDoc(n.artnr), { strukturvare: false, bestarAv: [] }, { merge: true }),
            (b) => b.set(fb.innkjopDoc(n.artnr),
              { artnr: n.artnr, kostfaktor: { type: "skrevet", verdi: n.kostpris } }, { merge: true }),
          ]),
        ];
        for (const batchar of vindexDelOpp(einingar, 400)) {
          const batch = fb.writeBatch(fb.db);
          batchar.forEach((f) => f(batch));
          await batch.commit();
        }
      }
      sletta = fjern.slettes.length;
      nullstilt = fjern.nullstilles.length;
      ryddet = true;
    } catch (e) {
      feila++;
      sisteFeil = "opprydding av varekort: " + (e && e.message ? e.message : String(e));
    }
  }

  if (!VINDEX_DEMOMODUS) await lastLager();
  strukturtekst = "";
  strukturfasit = null;
  lukkModal();
  teiknLagerside();
  if (feila) {
    const ikkeRydda = (fjern.slettes.length || fjern.nullstilles.length) && !ryddet
      ? " Opprydninga er ikke ferdig; kjør innlimingen på nytt." : "";
    melding(`La inn ${inn}. ${feila} feilet — siste feil: ${sisteFeil}.${ikkeRydda}`, "warn");
  } else {
    melding(`La inn stykklisten på ${inn} ${inn === 1 ? "struktur" : "strukturer"}${
      sletta ? `, og slettet ${sletta} varekort som ikke står i lista` : ""}${
      nullstilt ? `. ${nullstilt} varekort med lager står igjen som vanlige varer` : ""}${
      fjern.bunde.length ? `. ${fjern.bunde.length} står igjen som de er, fordi lageret ligg på delene` : ""}.`);
  }
}

// -- Lokasjonar ---------------------------------------------------------------
//
// Lokasjonen står på varekortet, éin per artikkel. Lista kjem frå telleutskrifta
// i Bravo og blir limt inn her. Ingenting blir oppretta: ukjende artiklar blir
// hoppa over, og ein artikkel som står to stader stoppar heile innlimingen.

let lokasjontekst = "";

/** Lokasjonane som står på varekorta, til forslag når ein skriv lokasjon. */

/** Tittelen på utskrifta og nedlastinga. For beholdninga står dei valde lokasjonane med. */
function lagertittel() {
  const navn = (FANER.find((f) => f.id === fane) || {}).navn || "Lager";
  if (fane !== "beholdning" || beholdval.lokasjonar === null) return navn;
  const valde = beholdval.lokasjonar.map((l) => l || "uten lokasjon");
  return valde.length ? `${navn}: ${valde.join(", ")}` : navn;
}

function opneLokasjonimport() {
  opneModal("Importer lokasjoner", `
    <p class="lead">Lim inn lokasjonslista fra telleutskriften i Bravo: én linje per artikkel,
      med lokasjonen først og artikkelnummeret ved siden av. Det går like bra med
      <code>lokasjon;artikkelnr</code> fra et regneark. Overskrifter og sidefot hoppes over.</p>
    <div class="field"><label for="lok_tekst">Limt inn</label>
      <textarea id="lok_tekst" style="min-height:130px;font-family:monospace;font-size:12px"
        placeholder="2box      3256    Firkantskive …">${vindexT(lokasjontekst)}</textarea></div>
    <div id="lok_fasit"></div>
  `, `<button class="btn" id="lok_lagre" disabled>Legg inn</button>
      <button class="btn btn-ghost" id="lok_avbryt">Avbryt</button>`);

  $("#lok_avbryt").addEventListener("click", () => { lokasjontekst = ""; lukkModal(); });
  $("#lok_tekst").addEventListener("input", () => {
    lokasjontekst = $("#lok_tekst").value;
    teiknLokasjonfasit();
  });
  $("#lok_lagre").addEventListener("click", kjorLokasjonimport);
  if (lokasjontekst) teiknLokasjonfasit();
}

/** Lista slik ho står no, og planen for kva ho vil gjere mot varekorta. */
function lokasjonsplan() {
  const les = vindexLesLokasjonar(lokasjontekst);
  const varekart = {};
  lagerdata.varer.forEach((v) => (varekart[v.artnr] = v));
  return { les, plan: vindexPlanLokasjonsimport(varekart, les.rader, lagerdata.poster) };
}

const liste = (a, n = 8) => a.slice(0, n).map((x) => vindexT(x)).join(", ") + (a.length > n ? " …" : "");

function teiknLokasjonfasit() {
  const el = $("#lok_fasit");
  const knapp = $("#lok_lagre");
  if (!lokasjontekst.trim()) { el.innerHTML = ""; knapp.disabled = true; return; }
  const { les, plan } = lokasjonsplan();
  const stoppar = les.feil.length + les.dublettar.length;
  knapp.disabled = Boolean(stoppar) || !plan.sett.length;
  el.innerHTML = `
    <div class="notice ${stoppar ? "notice-warn" : "notice-good"} mt-2">
      ${tal(les.rader.length)} artikler i lista. ${plan.sett.length
        ? `<strong>${tal(plan.sett.length)} får ny lokasjon.</strong>`
        : "Ingen får ny lokasjon."}
      ${plan.uendra ? `${tal(plan.uendra)} står allerede riktig.` : ""}
      ${plan.ukjende.length ? `${tal(plan.ukjende.length)} finnes ikke i varekortregisteret og hoppes over: ${liste(plan.ukjende)}.` : ""}
    </div>
    ${plan.annan.length ? `<div class="notice notice-warn mt-1">${tal(plan.annan.length)} artikler har beholdning
      registrert på en annen lokasjon enn den nye. Beholdningen står der til en flytting er ført: ${liste(plan.annan)}.</div>` : ""}
    ${plan.ikkjeMed.length ? `<div class="notice notice-warn mt-1">${tal(plan.ikkjeMed.length)} lagervarer har en lokasjon
      i systemet, men står ikke i lista. De blir stående: ${liste(plan.ikkjeMed)}.</div>` : ""}
    ${les.feil.length ? `<div class="notice notice-warn mt-1">Disse linjene kan ikke tolkes. Rett dem eller slett dem før du legger inn:
      <ul>${les.feil.slice(0, 6).map((f) => `<li>linje ${f.linje}: <code>${vindexT(f.tekst)}</code></li>`).join("")}</ul></div>` : ""}
    ${les.dublettar.length ? `<div class="notice notice-warn mt-1">Disse artiklene står på flere lokasjoner. En artikkel skal ha én:
      <ul>${les.dublettar.slice(0, 6).map((d) => `<li><code>${vindexT(d.artnr)}</code>: ${d.lokasjonar.map((x) => vindexT(x)).join(" og ")}</li>`).join("")}</ul></div>` : ""}
    ${plan.sett.length ? `<table class="tabell mt-2"><thead><tr><th>Artnr</th><th>Før</th><th>Ny lokasjon</th></tr></thead>
      <tbody>${plan.sett.slice(0, 12).map((s) => `<tr><td><code>${vindexT(s.artnr)}</code></td>
        <td>${vindexT(s.fra || "uten lokasjon")}</td><td>${vindexT(s.til)}</td></tr>`).join("")}</tbody></table>
      ${plan.sett.length > 12 ? `<p class="hint">… og ${tal(plan.sett.length - 12)} til.</p>` : ""}` : ""}`;
}

async function kjorLokasjonimport() {
  const { les, plan } = lokasjonsplan();
  if (les.feil.length || les.dublettar.length || !plan.sett.length) return;
  const knapp = $("#lok_lagre");
  knapp.disabled = true;

  let inn = 0;
  try {
    if (VINDEX_DEMOMODUS) {
      plan.sett.forEach((s) => {
        const j = lagerdata.varer.findIndex((v) => String(v.artnr) === s.artnr);
        if (j >= 0) lagerdata.varer[j] = { ...lagerdata.varer[j], lokasjon: s.til };
        inn++;
      });
    } else {
      // Éi skriving per 400 artiklar. Feilar det midt i, står dei som kom før på
      // lokasjonen sin, og resten kan limast inn på nytt.
      for (let i = 0; i < plan.sett.length; i += 400) {
        const bolk = plan.sett.slice(i, i + 400);
        const batch = fb.writeBatch(fb.db);
        bolk.forEach((s) => batch.set(fb.vareDoc(s.artnr), { lokasjon: s.til }, { merge: true }));
        await batch.commit();
        inn += bolk.length;
        knapp.textContent = `Legger inn … ${inn} av ${plan.sett.length}`;
      }
      await lastLager();
    }
  } catch (e) {
    melding(`La inn ${inn} av ${plan.sett.length}. Resten feilet: ${e && e.message ? e.message : e}`, "warn");
    knapp.disabled = false;
    knapp.textContent = "Legg inn";
    return;
  }
  lokasjontekst = "";
  lukkModal();
  teiknLagerside();
  melding(`Lokasjonen er satt på ${tal(inn)} artikler.`);
}
