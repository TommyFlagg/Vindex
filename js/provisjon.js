// ============================================================================
// VINDEX — PROVISJON
// ----------------------------------------------------------------------------
// Kva eit sal gir seljaren, vist på kundekortet — men berre for den seljaren
// det gjeld.
//
// KVEN SER DEN:
//   • Seljaren som eig leadet. Ingen andre.
//   • Ikkje daglig leder, ikkje hovudkontoret, ikkje lageret.
//   • Ikkje i tilbodet kunden får, ikkje i e-postar, ikkje i nokon rapport
//     eller statistikk. `no-print` gjer at den heller ikkje blir med når
//     seljaren skriv ut kundekortet.
//
// Dette er ikkje eit reint utsjånadsval. Provisjon er ei sak mellom selskapet
// og den enkelte, og det er lett å lekke den ved eit uhell — ein utskrift, ein
// skjermdeling på eit møte.
//
// ----------------------------------------------------------------------------
// SATSEN FØLGJER RABATTEN, OG DET ER HEILE POENGET
//
// Provisjonen er ikkje ein fast prosent. Den fell med kvar rabatt seljaren gir,
// fordi rabatten blir teken frå det same dekningsbidraget som provisjonen. Gir
// du 20 % på sprosser, fell satsen frå 25,96 til 22,44 — og den blir rekna av
// ein lågare sum òg. Rabatt kostar dermed to gonger.
//
// Difor blir provisjonen rekna per linje og ikkje på totalen: rabatten er gitt
// per linje, med si eiga grense, og ei totalrekning ville brukt ein sats som
// ikkje gjeld for nokon av dei.
// ============================================================================

/**
 * Provisjonstabellen, «Provisjon selgere 2024» side 2 (Randi Farstad).
 *
 * Radene er rabatten som er gitt; kolonnane er om seljaren er tilsett eller
 * sjølvstendig. Selvstendig-kolonnen er eit fast påslag på tilsett-kolonnen i
 * heile tabellen, kontrollert på alle radene. Faktoren er lagra saman med
 * satsane (`selvstendigFaktor`) som ein sperre mot skrivefeil, ikkje som ein
 * utrekning — og som satsane sjølve ligg han ikkje i denne fila.
 *
 * `null` tyder at ruta står tom i arket. Det er ikkje det same som null
 * prosent, og blir difor vist som «mangler sats» i staden for som 0 kr.
 *
 *  ⚠️  Skodder og lufteskodde er ikkje i sortimentet i verktøyet. Dei ligg her
 *     fordi dei står i arket, ikkje fordi noko brukar dei.
 */
const VINDEX_PROVISJONSTABELL = { trinn: [], grupper: {} };

/**
 * Artiklar det ikkje er provisjon på.
 *
 * Glassklemmer, stålfot, porthengsler, låser og frakt. Dei tre første er
 * gjennomgåande ting utan dekningsbidrag å dele; frakt er ein utlagd kostnad.
 * Merk at desse ikkje er dei same som artiklane utan rabatt — stålfot og
 * hengsler er med i begge, men glassklemmer og låser toler rabatt utan å gi
 * provisjon.
 */
const VINDEX_UTAN_PROVISJON = [];

/**
 * Kva provisjonsgruppe ein artikkel høyrer til.
 *
 * «Gjerde» og «Seksjoner» i arket er ikkje to varegrupper — det er to måtar å
 * levere den same varen på, og dei har same listepris:
 *
 *   Seksjoner  Standard mål, ferdig kappa, på lager. Kunden tilpassar sjølv,
 *              og vi berre plukkar og sender. Difor kan rabatten gå til 35 %.
 *   Gjerde     Spesial, produsert etter mål. Kø og tid i produksjonen gjer
 *              dei dyrare å klargjere, og rabatten stoppar på 25 %.
 *
 * Satsen er den same på dei seks første trinna. Det er same vare til same
 * listepris, og provisjonen skal ikkje sprette fordi seljaren tok den eine
 * eller den andre. Skilnaden ligg i taket: standard kan halde fram til 35 %,
 * spesialen kan ikkje.
 *
 * Skiljet ligg altså i utføringa på linja, ikkje i varegruppa — den same
 * plassen som alt avgjer rabattgrensa. `utforing` er "maal" for produsert og
 * ein standardlengd ("std-1800") for lagervare.
 *
 * Dei tomme rutene på 30 og 35 % i gjerde-kolonnen er ikkje hol — dei er
 * uråd å nå. Rabattgrensa kappar ei produsert linje på 25 % før satsen blir
 * slått opp, så ein spesial kan aldri hamne der.
 */
function vindexProvisjonsgruppe(kode, gruppe, utforing) {
  if (VINDEX_UTAN_PROVISJON.includes(String(kode))) return "utan";

  // Varegruppa står i prislista, ikkje på tilbodslinja — linja ber berre
  // artikkelnummeret. Slår vi ikkje opp her, blir alt uklassifisert, og alt
  // uklassifisert blir null provisjon. Det var akkurat det som skjedde.
  const frLista = typeof vindexPrislinje === "function" ? vindexPrislinje(kode) : null;
  const g = String(gruppe || (frLista || {}).gruppe || "");
  if (!g) return null;

  if (/sprosse/i.test(g)) return "sprosser";
  // Skodder har eigen kolonne i provisjonsarket, og ein eigen merknad: satsen
  // er ikkje heilt rett på alle storleikar, fordi kostprisdelen varierer.
  if (/skodde/i.test(g)) return "skodder";
  if (/terrassegulv|terrasse/i.test(g)) return "terrassegulv";
  if (/lys|strøm|strom/i.test(g)) return "ledlys";
  if (/varmepumpe/i.test(g)) return "varmepumpehus";
  if (/rekkverk|gjerde|levegg|stakitt|kystvegg|port|stolpe|glass|tillegg|veggfeste/i.test(g)) {
    // Standardseksjon frå hylla, eller produsert etter mål?
    const produsert =
      typeof VINDEX_PRODUSERTE_GRUPPER !== "undefined" && VINDEX_PRODUSERTE_GRUPPER.includes(g);
    if (produsert && utforing && utforing !== "maal") return "seksjonar";
    return "gjerde";
  }
  return null;
}

/**
 * Satsen for ei gruppe ved ein gitt rabatt.
 *
 * Over 35 % er det ingen provisjon. Det er ein regel og ikkje eit hol i
 * tabellen: rabatten har då ete opp det som skulle delast. Difor kjem det
 * tilbake som null prosent med ei grunngjeving, og ikkje som «mangler sats» —
 * seljaren skal sjå at det er avgjort, ikkje at det er uavklart.
 */
function vindexProvisjonssats(gruppeId, rabattProsent, sjolvstendig) {
  const g = VINDEX_PROVISJONSTABELL.grupper[gruppeId];
  if (!g) return null;

  const trinn = VINDEX_PROVISJONSTABELL.trinn;
  // Under nedste trinn finst ingen sats. Negativ rabatt (påslag, eller ein
  // feil skriven rabatt) blir klemt opp til nedste trinn, i staden for at
  // lineæren ekstrapolerer til ein høgare sats.
  const rabatt = Math.max(trinn[0], Number(rabattProsent) || 0);
  const siste = trinn[trinn.length - 1];
  if (rabatt > siste) return { prosent: 0, trinn: null, overTabellen: true, grense: siste };

  // Satsen er lineær mellom trinna, og trinna er sette i admin per 5 %. Ein
  // rabatt på 12 % gir ein sats mellom 10 %- og 15 %-trinnet. 12,5 % gir satsen
  // midt mellom dei. Trinnet er den faktiske rabatten, ikkje steget under.
  const rad = sjolvstendig ? g.selvstendig : g.ansatt;
  let i = 0;
  for (let n = 0; n < trinn.length; n++) if (trinn[n] <= rabatt) i = n;
  const nedre = rad[i];
  if (nedre === null || nedre === undefined) return null;
  const faktisk = Math.round(rabatt * 100) / 100;
  if (trinn[i] === rabatt || i === trinn.length - 1) return { prosent: nedre, trinn: faktisk };
  const øvre = rad[i + 1];
  if (øvre === null || øvre === undefined) return null;
  if (!(trinn[i + 1] > trinn[i])) return null;
  const andel = (rabatt - trinn[i]) / (trinn[i + 1] - trinn[i]);
  const prosent = Math.round((nedre + (øvre - nedre) * andel) * 100) / 100;
  return { prosent, trinn: faktisk };
}

/** Er denne seljaren sjølvstendig? Forhandlarar er det; eigne seljarar ikkje. */
const vindexErSjolvstendig = (seljar) => !!seljar && seljar.type === "forhandler";

/**
 * Kva eit tilbod gir i provisjon.
 *
 * Rekna per linje, av linjesummen etter rabatt. Linjer utan sats blir ikkje
 * rekna som null kroner — dei blir talde opp for seg, slik at seljaren ser at
 * det manglar noko i staden for å tru at varen ikkje gir noko.
 */
function vindexProvisjon(rekna, seljar) {
  if (!rekna) return null;
  const sjolvstendig = vindexErSjolvstendig(seljar);

  const linjer = (rekna.linjer || []).map((l) => {
    const gruppeId = vindexProvisjonsgruppe(l.kode, l.gruppe, l.utforing);
    const netto = Math.round((l.sum || 0) - (l.rabattKr || 0));

    // Tre utfall, og skilnaden mellom dei er heile poenget:
    //   «utan»  — unnateke med vilje, og skal vere null.
    //   null    — vi veit ikkje kva dette er. Ei fritt skriven linje utan
    //             artikkelnummer hamnar her, og då skal seljaren sjå at
    //             linja ikkje er rekna, ikkje tru at den ikkje gir noko.
    //   elles   — vi har ei gruppe og slår opp satsen.
    if (gruppeId === "utan")
      return { ...l, netto, gruppeId: "utan", utanProvisjon: true, sum: 0 };
    if (!gruppeId) return { ...l, netto, gruppeId: null, ukjent: true, sum: 0 };

    const sats = vindexProvisjonssats(gruppeId, l.rabattProsent, sjolvstendig);
    if (!sats) return { ...l, netto, gruppeId, manglarSats: true, sum: 0 };
    if (sats.overTabellen)
      return {
        ...l,
        netto,
        gruppeId,
        gruppenavn: VINDEX_PROVISJONSTABELL.grupper[gruppeId].navn,
        overTabellen: true,
        grense: sats.grense,
        prosent: 0,
        sum: 0,
      };
    return {
      ...l,
      netto,
      gruppeId,
      gruppenavn: VINDEX_PROVISJONSTABELL.grupper[gruppeId].navn,
      prosent: sats.prosent,
      trinn: sats.trinn,
      sum: Math.round((netto * sats.prosent) / 100),
    };
  });

  const grunnlag = {
    // Frakt og montering er ikkje med. Frakt er ein utlagd kostnad, og
    // monteringa har ikkje eige regelverk i arket.
    materiell: linjer.reduce((n, l) => n + (l.utanProvisjon ? 0 : l.netto), 0),
    utanProvisjon: linjer.reduce((n, l) => n + (l.utanProvisjon ? l.netto : 0), 0),
    frakt: (rekna.frakt || {}).sum || 0,
    montering: (rekna.montering || {}).sum || 0,
  };
  grunnlag.total = grunnlag.materiell + grunnlag.utanProvisjon + grunnlag.frakt + grunnlag.montering;

  const urekna = linjer.filter((l) => l.manglarSats || l.ukjent);
  const overTabellen = linjer.filter((l) => l.overTabellen);
  return {
    grunnlag,
    linjer,
    sjolvstendig,
    manglarSats: urekna.length,
    manglarGrunnlag: urekna.reduce((n, l) => n + l.netto, 0),
    ukjente: linjer.filter((l) => l.ukjent).length,
    overTabellen: overTabellen.length,
    overTabellenGrunnlag: overTabellen.reduce((n, l) => n + l.netto, 0),
    sum: linjer.reduce((n, l) => n + l.sum, 0),
  };
}

/** Står vi utan satsar i det heile? Då skal ruta ikkje love eit tal. */
function vindexHarProvisjonssatsar() {
  return Object.keys(VINDEX_PROVISJONSTABELL.grupper || {}).length > 0;
}

/** Satsane kjem frå Firestore etter innlogging. Sjå js/datalast.js. */
function vindexSettProvisjon(d) {
  if (!d) return false;
  vindexFyllObjekt(VINDEX_PROVISJONSTABELL, d.tabell || { trinn: [], grupper: {} });
  vindexFyllListe(VINDEX_UTAN_PROVISJON, d.utanProvisjon);
  return vindexHarProvisjonssatsar();
}

/**
 * Provisjon på eit sprossetilbod.
 *
 * Sprosser går ikkje gjennom delelista — dei har sitt eige måleskjema og sitt
 * eige tilbod — og ville difor falle heilt utanfor provisjonen om vi berre såg
 * på tilbodslinjene. Det ville vore ei stille feilkjelde på den varegruppa som
 * har den høgaste satsen i heile arket.
 *
 * Sprossetilbodet har ikkje rabattfelt, så satsen er listepris-raden. Frakta
 * er ikkje med: den lagra summen inkluderer den, så vi reknar om frå radene.
 */
function vindexSprosseprovisjon(sprossetilbod, seljar) {
  if (!sprossetilbod || !(sprossetilbod.rader || []).length) return null;
  if (typeof vindexSprossesum !== "function") return null;
  const r = vindexSprossesum(sprossetilbod.rader, {
    rabatt: sprossetilbod.rabatt,
    utanFrakt: sprossetilbod.utanFrakt,
  });
  if (!r || !r.netto) return null;

  // Rabatten stod hardkoda som 0 her. Då rekna verktøyet full provisjon på eit
  // tilbod som var gitt med rabatt — akkurat den feilen seljaren merkar først
  // når lønna kjem. Frakta er ikkje med i grunnlaget: den er ein kostnad vi
  // har hatt, ikkje ei vare med margin i.
  const rabatt = Math.max(0, parseFloat(sprossetilbod.rabatt) || 0);
  const sats = vindexProvisjonssats("sprosser", rabatt, vindexErSjolvstendig(seljar));
  if (!sats) return { netto: r.netto, rabatt, manglarSats: true, sum: 0 };
  return {
    netto: r.netto,
    rabatt,
    prosent: sats.prosent,
    trinn: sats.trinn,
    overTabellen: !!sats.overTabellen,
    stk: r.stk,
    sum: Math.round((r.netto * sats.prosent) / 100),
  };
}

// ----------------------------------------------------------------------------
// REDIGERING AV SATSANE FRÅ SKJEMAET
// ----------------------------------------------------------------------------
// Daglig leiar skriv satsane inn i eit skjema i staden for å laste opp ei JSON-
// fil. Skjemaet tek imot norsk desimalkomma («25,96»). Tomt felt er null, altså
// «mangler sats», og ikkje 0 kr. Meldingane til brukaren er på bokmål, som resten
// av admin.

/**
 * Les teksten frå eitt talfelt. Gir {verdi} (tal, eller null for tomt), elles {feil}.
 * Høgst to desimalar, sidan arket har det og satsane skal kunne lesast att.
 */
function vindexLesSats(tekst) {
  const t = String(tekst === null || tekst === undefined ? "" : tekst).trim().replace(",", ".");
  if (t === "") return { verdi: null };
  if (!/^\d+(\.\d+)?$/.test(t)) return { feil: "Skriv et tall, for eksempel 25,96." };
  const [, desimalar = ""] = t.split(".");
  if (desimalar.length > 2) return { feil: "Bruk høyst to desimaler." };
  const n = parseFloat(t);
  if (n > 100) return { feil: "Prosenten kan ikke være over 100." };
  return { verdi: n };
}

/**
 * Kontrollerer satsane før dei blir lagra.
 *
 * «feil» stoppar lagringa: feil talet på felt, verdiar som ikkje er prosent,
 * trinn som ikkje stig. «advarsel» blir vist, men stoppar ikkje:
 *   - satsen skal falle når rabatten aukar, og ein høgare verdi enn den før er mistenkjeleg
 *   - tom rute før siste utfylte rute (òg på 0 %, ikkje berre midt i rekkja)
 *   - selvstendig under tilsett, og selvstendig som ikkje er tilsett × selvstendigFaktor
 *     (± 0,5 prosentpoeng, slik arket er prenta i dag)
 */
function vindexKontrollSatsar(tabell) {
  const ut = [];
  const trinn = (tabell && tabell.trinn) || [];
  const faktor = tabell ? parseFloat(String(tabell.selvstendigFaktor).replace(",", ".")) : NaN;
  const nk = (v) => String(v).replace(".", ",");
  const tr = (type, gruppe, tekst) => ({ type, gruppe, tekst });
  const gyldig = (v) => typeof v === "number" && isFinite(v) && v >= 0 && v <= 100;
  const tom = (v) => v === null || v === undefined;

  trinn.forEach((x, i) => {
    if (typeof x !== "number" || (i > 0 && !(x > trinn[i - 1])))
      ut.push(tr("feil", null, "Rabatttrinnene må være tall som øker, for eksempel 0, 5, 10 …"));
  });

  const grupper = (tabell && tabell.grupper) || {};
  Object.keys(grupper).forEach((id) => {
    const g = grupper[id] || {};
    const navn = g.navn || id;
    const rader = { ansatt: g.ansatt || [], selvstendig: g.selvstendig || [] };

    ["ansatt", "selvstendig"].forEach((type) => {
      const rad = rader[type];
      const etikett = `${navn}, ${type}`;
      if (rad.length !== trinn.length) {
        ut.push(tr("feil", id, `${etikett}: ${rad.length} felt, men ${trinn.length} trinn.`));
        return;
      }
      let ugyldig = false;
      rad.forEach((v, i) => {
        if (!tom(v) && !gyldig(v)) {
          ut.push(tr("feil", id, `${etikett}: ${nk(v)} på ${nk(trinn[i])} % er ikke en prosent.`));
          ugyldig = true;
        }
      });
      if (ugyldig) return;

      // Siste utfylte rute. Tomme ruter etter den er vanlege (satsen går ikkje lenger).
      let siste = -1;
      rad.forEach((v, i) => { if (!tom(v)) siste = i; });
      let forrige = null;
      let varsletTom = false;
      rad.forEach((v, i) => {
        if (tom(v)) {
          if (i < siste && !varsletTom) {
            varsletTom = true;
            ut.push(tr("advarsel", id, `${etikett}: tom rute på ${nk(trinn[i])} % før siste utfylte rute.`));
          }
          return;
        }
        if (forrige !== null && v > forrige.verdi)
          ut.push(tr("advarsel", id, `${etikett}: ${nk(v)} på ${nk(trinn[i])} % er høyere enn ${nk(forrige.verdi)} på forrige utfylte trinn. Satsen skal falle med rabatten.`));
        forrige = { verdi: v };
      });
    });

    const a = rader.ansatt, s = rader.selvstendig;
    if (a.length === trinn.length && s.length === trinn.length)
      trinn.forEach((t, i) => {
        if (gyldig(s[i]) && tom(a[i]))
          ut.push(tr("advarsel", id, `${navn}: selvstendig (${nk(s[i])}) på ${nk(t)} % står uten ansatt.`));
        if (!gyldig(a[i]) || !gyldig(s[i])) return;
        if (s[i] < a[i])
          ut.push(tr("advarsel", id, `${navn}: selvstendig (${nk(s[i])}) er under ansatt (${nk(a[i])}) på ${nk(t)} %.`));
        if (isFinite(faktor)) {
          const venta = Math.round(a[i] * faktor * 100) / 100;
          if (Math.abs(s[i] - venta) > 0.5)
            ut.push(tr("advarsel", id, `${navn}: selvstendig (${nk(s[i])}) på ${nk(t)} % avviker fra ansatt (${nk(a[i])}) × ${nk(faktor)} = ${nk(venta)}.`));
        }
      });
  });
  return ut;
}

/** Same JSON, med sorterte nøklar og null for undefined. Brukt til å samanlikne tabellar. */
function vindexKanonisk(x) {
  if (Array.isArray(x)) return x.map(vindexKanonisk);
  if (x && typeof x === "object") {
    const ut = {};
    Object.keys(x).sort().forEach((k) => { ut[k] = vindexKanonisk(x[k]); });
    return ut;
  }
  return x === undefined ? null : x;
}

/** Er to tabellar like, uavhengig av rekkjefølgja på nøklane? */
function vindexLikTabell(a, b) {
  return JSON.stringify(vindexKanonisk(a)) === JSON.stringify(vindexKanonisk(b));
}

/**
 * Det som blir skrive til prisdata/provisjon: berre dei radene som er endra, med
 * punktnotasjon. updateDoc feilar om dokumentet er borte, så det blir ikkje laga
 * eit ufullstendig dokument. Trinn, utanProvisjon og urørte rader blir ikkje røyrte.
 *
 * `endringar` er {gruppeId: {ansatt?: [...], selvstendig?: [...]}}, berre med dei
 * radtypane som faktisk er endra.
 */
function vindexSatsOppdatering(endringar, av, tid) {
  const ut = {};
  Object.keys(endringar || {}).forEach((id) => {
    // Id-en blir del av ein punktnotasjon-sti. Punktum, hakeparentes og stjerne gir feil felt.
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error(`Ugyldig varegruppe-id: ${id}`);
    ["ansatt", "selvstendig"].forEach((type) => {
      if (endringar[id][type]) ut[`tabell.grupper.${id}.${type}`] = endringar[id][type].slice();
    });
  });
  ut["tabell.endraTid"] = tid;
  ut["tabell.endraAvNavn"] = av;
  return ut;
}

/**
 * Same endring som vindexSatsOppdatering, på ein kopi av tabellen. Brukt etter
 * lagring, og i demoen. Originalen blir ikkje endra.
 */
function vindexSatsTabellMed(tabell, endringar, av, tid) {
  const ny = JSON.parse(JSON.stringify(tabell));
  ny.grupper = ny.grupper || {};
  Object.keys(endringar || {}).forEach((id) => {
    const g = Object.assign({}, ny.grupper[id] || {});
    ["ansatt", "selvstendig"].forEach((type) => {
      if (endringar[id][type]) g[type] = endringar[id][type].slice();
    });
    ny.grupper[id] = g;
  });
  ny.endraTid = tid;
  ny.endraAvNavn = av;
  return ny;
}
