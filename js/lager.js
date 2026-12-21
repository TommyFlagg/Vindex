// ============================================================================
// VINDEX — LAGER, INNKJØP OG KOSTPRIS
// ----------------------------------------------------------------------------
// Dette er reknestykka bak varelageret. Ingenting her rører DOM eller Firestore
// — alt kan testast, og både hovudkontoret og lageret bruker dei same tala.
//
// Systemet erstattar tre ting Bravo blir brukt til i dag:
//
//   Kva har vi        lagersaldo per artikkel og lokasjon
//   Kva kostar det    innkjøpspris → valuta → kostfaktor → kostpris
//   Kva er på veg     innkjøpsordrar med ankomst per linje
//
// Ein ting går igjen i alle tre: tal som blir rekna ut, ikkje lagra. Ein saldo
// som ligg i eit felt kan berre svare på kva vi har no. Ein saldo som er summen
// av rørslene kan svare på kva vi hadde i fjor — og det er det revisor spør om.
// ============================================================================

// ---------------------------------------------------------------------------
// Kostfaktor
// ---------------------------------------------------------------------------
// Påslaget frå innkjøpspris til kostpris. Det dekkjer frakt inn, toll,
// svinn og alt anna som gjer at ei vare kostar meir enn fakturaen frå Kina.
//
// Den kan setjast tre stader, og den mest spesifikke vinn:
//
//   1. på artikkelen      «denne eine varen har ein annan sats»
//   2. på artikkelgruppa   «alle pappesker har same sats»
//   3. standard            «elles brukar vi dette»
//
// Grunnen til at gruppa finst er praktisk: 788 artiklar er for mange å setje
// ein sats på kvar for seg, men sytten grupper er overkommeleg. Ein set gruppa
// først, og justerer dei få som stikk seg ut.
//
// Faktoren kan vere prosent eller kroner. «12 % påslag» og «fem kroner i
// frakt per stk» er to ulike ting, og begge finst.
//
// Og så er det skrevet sum: kostprisen sjølv, skriven inn på artikkelen. Den er
// ikkje eit påslag, og ho gjeld berre éin artikkel — ei gruppe kan ikkje setje
// kostprisen for alle artiklane i gruppa.
const VINDEX_KOSTFAKTOR_STANDARD = { type: "prosent", verdi: 0 };

/**
 * Finn faktoren som gjeld for ein artikkel.
 *
 * Returnerer alltid ein faktor — og seier kvar den kom frå, slik at
 * grensesnittet kan vise «arva frå gruppe 15» i staden for berre eit tal.
 */
function vindexKostfaktor(artikkel, grupper, standard) {
  const eigen = (artikkel || {}).kostfaktor;
  if (vindexGyldigFaktor(eigen)) return { ...eigen, kjelde: "artikkel" };

  const gruppe = (grupper || {})[String((artikkel || {}).gruppe)];
  if (vindexGyldigFaktor(gruppe) && gruppe.type !== "skrevet") return { ...gruppe, kjelde: "gruppe" };

  const std = vindexGyldigFaktor(standard) ? standard : VINDEX_KOSTFAKTOR_STANDARD;
  return { ...std, kjelde: "standard" };
}

/** Ein faktor er gyldig når den har ein type og eit tal. Null er eit tal. */
function vindexGyldigFaktor(f) {
  return (
    f &&
    (f.type === "prosent" || f.type === "kroner" || f.type === "skrevet") &&
    f.verdi !== null &&
    f.verdi !== undefined &&
    f.verdi !== "" &&
    !isNaN(parseFloat(f.verdi))
  );
}

/**
 * Kursen som galdt for ei valuta på ein dato.
 *
 * `logg` er historikka over årskursen: éi linje per endring, med `til` (den nye
 * kursen) og `tid` (når ho blei lagra). Svaret er den siste endringa som var
 * gjort innan datoen. Finst ingen, er svaret null — då var det ingen kurs enno.
 */
function vindexKursPaaDato(logg, valuta, dato) {
  const t = new Date(dato).getTime();
  if (!isFinite(t)) return null;
  const v = String(valuta || "").toUpperCase();
  const treff = (logg || [])
    .filter((x) => String(x.valuta || "").toUpperCase() === v)
    .filter((x) => new Date(x.tid).getTime() <= t)
    .sort((a, b) => new Date(b.tid) - new Date(a.tid));
  return treff.length ? parseFloat(treff[0].til) || null : null;
}

/**
 * Kostpris frå innkjøpspris.
 *
 * Kjeda er: pris hos leverandøren → valutakurs → påslag → kostpris.
 *
 * Alle ledda blir returnerte, ikkje berre svaret. Står det berre «33,00» i
 * basen, kan ingen om eit år svare på om prisen steig fordi yuanen styrkte seg
 * eller fordi leverandøren sette opp prisen. Det er skilnaden på eit tal og
 * eit rekneskap.
 */
function vindexKostpris(innkjop = {}, faktor, arskurs) {
  // Feltet heiter `innkjopspris` i basen. Det stod `pris` her ein gong, og
  // det var ingen som merka det: dialogen rekna rett fordi han bygde sitt
  // eige objekt, medan lista viste strek fordi ho las dokumentet slik det
  // faktisk er lagra. Eitt namn, éin stad.
  const pris = parseFloat(innkjop.innkjopspris) || 0;
  // Kurs 1 når varen er kjøpt i kroner. Ein manglande kurs skal ikkje bli null
  // — då ville alt vore gratis.
  // Årskursen frå hovudkontoret går framfor artikkelen sin eigen kurs. Den
  // kursen er ein gammal kopi frå innkjøpet, og skal ikkje gjelde når det finst
  // ein årskurs for valutaen.
  const valuta = innkjop.valuta || "NOK";
  const felles = valuta !== "NOK" && parseFloat(arskurs) > 0;
  const kurs = felles
    ? parseFloat(arskurs)
    : innkjop.kurs === undefined || innkjop.kurs === null || innkjop.kurs === ""
    ? 1
    : parseFloat(innkjop.kurs) || 0;
  const iKroner = pris * kurs;

  const f = vindexGyldigFaktor(faktor) ? faktor : VINDEX_KOSTFAKTOR_STANDARD;
  const verdi = parseFloat(f.verdi) || 0;
  // Ved skrevet sum er kostprisen det talet står for. Innkjøpsprisen og kursen
  // står då att som forklaring, og påslaget er det som skil dei to.
  const skrevet = f.type === "skrevet";
  const paaslag = f.type === "kroner" ? verdi
    : skrevet ? verdi - iKroner
    : (iKroner * verdi) / 100;
  const kost = skrevet ? verdi : iKroner + paaslag;

  return {
    pris,
    valuta: innkjop.valuta || "NOK",
    kurs,
    iKroner: Math.round(iKroner * 10000) / 10000,
    faktor: f,
    paaslag: Math.round(paaslag * 10000) / 10000,
    kostpris: Math.round(kost * 10000) / 10000,
  };
}

// ---------------------------------------------------------------------------
// Lagersaldo
// ---------------------------------------------------------------------------
// Saldoen blir aldri lagra. Den er summen av rørslene.
//
// Det kostar litt meir å rekne ut, og det gir tre ting tilbake:
//
//   Historikk    «kor mange hadde vi 31.12» er same spørsmål som «kva er
//                summen fram til 31.12». Eit saldofelt kan ikkje svare.
//   Sporing      kvar einaste endring har tid, type og referanse. Er saldoen
//                feil, ser ein kvar den gjekk feil.
//   Tryggleik    to ordrar som blir stadfesta samtidig kan ikkje overskrive
//                kvarandre, fordi begge legg til ei linje i staden for å
//                skrive over eit tal.

/** Rørsletypar. Teiknet ligg i antalet, ikkje i typen. */
const VINDEX_LAGERTYPAR = [
  { id: "innkjop", navn: "Mottatt fra leverandør" },
  { id: "ordre", navn: "Plukket til ordre" },
  { id: "telling", navn: "Korrigert etter telling" },
  { id: "produksjon", navn: "Brukt i produksjon" },
  { id: "retur", navn: "Returnert" },
  { id: "svinn", navn: "Svinn eller kassasjon" },
];

/**
 * Saldo for ein artikkel, eventuelt på éi lokasjon og fram til ein dato.
 *
 * Utan dato er det saldoen no. Med dato er det saldoen den dagen — og det er
 * den same funksjonen, fordi det er det same spørsmålet.
 */
// ===========================================================================
// VALUTAKURS
// ---------------------------------------------------------------------------
// Kursen stod som eit tal nokon hadde skrive inn ein gong. Den rører seg, og
// ein kostpris rekna med fjorårets kurs er feil utan å sjå feil ut.
//
// Kjelda er Norges Bank si opne kursteneste. Den krev ingen nøkkel og ingen
// konto. Svaret blir lese av KOLONNENAMN og ikkje av plassering, fordi eit
// format som endrar rekkjefølgje er noko ein oppdagar i produksjon.
//
// To ting er verdt å vite om svaret:
//
//   Nokre valutaer blir noterte per 100 einingar — hundre yen, ikkje éin. Det
//   står i feltet UNIT_MULT, og blir rekna om her. Utan det ville ein kostpris
//   blitt hundre gonger for høg, og det er ikkje ein feil som ropar.
//
//   Kursen er frå SISTE BANKDAG. Er det laurdag, er det fredagens kurs. Datoen
//   følgjer med, så den som godkjenner ser kva han godkjenner.
// ===========================================================================

const vindexKursadresse = (valuta) =>
  "https://data.norges-bank.no/api/data/EXR/B." +
  encodeURIComponent(String(valuta || "").trim().toUpperCase()) +
  ".NOK.SP?lastNObservations=1&format=csv";

/**
 * Les kurssvaret frå Norges Bank.
 *
 * Returnerer `{ kurs, dato, raa, per }` eller null. `raa` er talet slik det
 * stod, `per` er kor mange einingar det gjeld — begge blir viste, så den som
 * godkjenner kan sjå at omrekninga er rett.
 */
function vindexLesKursSvar(tekst) {
  const linjer = String(tekst || "").split(/\r?\n/).filter((l) => l.trim());
  if (linjer.length < 2) return null;
  const skilje = (linjer[0].match(/;/g) || []).length >= (linjer[0].match(/,/g) || []).length ? ";" : ",";
  const del = (l) => l.split(skilje).map((c) => c.trim().replace(/^"|"$/g, ""));
  const hovud = del(linjer[0]).map((c) => c.toUpperCase());
  const kol = (namn) => hovud.indexOf(namn);
  const iVerdi = kol("OBS_VALUE");
  const iDato = kol("TIME_PERIOD");
  if (iVerdi < 0) return null;
  const rad = del(linjer[linjer.length - 1]);
  const raa = parseFloat(String(rad[iVerdi] || "").replace(",", "."));
  if (!isFinite(raa) || raa <= 0) return null;
  const iMult = kol("UNIT_MULT");
  const mult = iMult >= 0 ? parseInt(rad[iMult], 10) || 0 : 0;
  const per = Math.pow(10, mult);
  // 143,92 delt på hundre blir 1,4391999999999998 i flyttal. Det talet blir
  // lagra, vist og gonga med 790 innkjøpsprisar, så det skal ikkje få lov til
  // å oppstå: åtte desimalar er meir enn nokon valutakurs treng.
  const kurs = Number((raa / per).toFixed(8));
  return { kurs, raa, per, dato: iDato >= 0 ? rad[iDato] || "" : "" };
}

/**
 * Er den nye kursen til å tru på?
 *
 * Ein kurs som har flytta seg meir enn halvparten sidan sist er anten ei
 * verdshending eller ein lesefeil, og i begge tilfelle skal eit menneske sjå
 * på den før kostprisen på 790 artiklar blir rekna om.
 */
function vindexKursrimeleg(ny, gammal) {
  const g = parseFloat(gammal) || 0;
  const n = parseFloat(ny) || 0;
  if (!n) return false;
  if (!g) return true;
  return n / g >= 0.5 && n / g <= 2;
}

/**
 * Tellelista: ein artikkel per lokasjon, klar til å skrivast ut og gåast med.
 *
 * Ei varetelling går fysisk: ein går langs hyllene og tel. Difor er lista
 * sortert på LOKASJON først og artikkelnummer etterpå — det er den rekkjefølgja
 * føtene går i, ikkje den registeret står i.
 *
 * Artiklar med saldo null blir med når ein tel ein heil lokasjon. Ei vare som
 * systemet trur er tom, men som står på hylla, er nettopp det ei telling skal
 * finne — og den blir aldri funnen om linja ikkje står der.
 */
function vindexTelleliste(varer, poster, val = {}) {
  // Ingen liste i det heile = alt. Ei TOM liste = ingenting. Det er to ulike
  // ting: den som har huka av alle hakene vekk har bedt om ingen linjer, og
  // skal ikkje få heile registeret i fanget.
  const valde = Array.isArray(val.lokasjonar) ? new Set(val.lokasjonar) : null;
  const rader = [];
  Object.values(varer || {}).forEach((v) => {
    if (!v || v.lagervare === false) return;
    const per = vindexSaldoPerLokasjon(poster, v.artnr);
    // Ein artikkel utan ei einaste rørsle står likevel på lokasjonen sin på
    // varekortet. Utan den ville han ikkje vere å finne når ein tel den staden.
    vindexStader(v, per).forEach((lok) => {
      if (valde && !valde.has(lok)) return;
      rader.push({
        artnr: v.artnr,
        benevning: v.benevning || "",
        enhet: v.enhet || "stk",
        lokasjon: lok,
        forventa: per[lok] || 0,
        // Halvfabrikat blir talt i to: helfabrikat og halvfabrikat. Summen er heile antalet.
        halvfabrikat: Boolean(v.halvfabrikat && (v.bestarAv || []).length),
      });
    });
  });
  return rader.sort((a, b) =>
    String(a.lokasjon).localeCompare(String(b.lokasjon), "nb")
    || String(a.artnr).localeCompare(String(b.artnr), "nb", { numeric: true }));
}

/**
 * Rørslene ei telling skal føre.
 *
 * Differansen, ikkje det talde talet. Lagerrekneskapen er ei rekkje hendingar
 * — «det kom 500 inn», «det gjekk 120 ut» — og ei telling er ei hending av
 * same slag: «det var tolv fleire enn vi trudde». Førte vi det talde talet,
 * ville historikken slutta å stemme med seg sjølv.
 *
 * Linjer som ikkje er fylte ut blir hoppa over. Ei tom rute tyder «ikkje talt»,
 * ikkje «talt til null» — og skilnaden er heile lageret på ein artikkel.
 */
function vindexTellerorsler(rader, talte, val = {}) {
  const tid = val.tid || new Date().toISOString();
  const ref = val.ref || "Varetelling";
  const ut = [];
  (rader || []).forEach((r) => {
    const nokkel = `${r.artnr}|${r.lokasjon}`;
    // Talte er alltid heile antalet. For halvfabrikat er det summen av helf. og halv.
    // (skriv inn i telleskjemaet, som set summen på nøkkelen). Opplasting gir same total.
    const skrive = (talte || {})[nokkel];
    if (skrive === undefined || skrive === null || skrive === "") return;
    const talt = parseFloat(skrive);
    if (!isFinite(talt)) return;
    const diff = talt - (parseFloat(r.forventa) || 0);
    if (!diff) return;
    ut.push({
      artnr: String(r.artnr),
      lokasjon: r.lokasjon || "",
      antall: diff,
      type: "telling",
      ref,
      tid,
    });
  });
  return ut;
}

/**
 * Telleliste frå eit regneark, limt inn som tekst. Tabulator eller semikolon mellom kolonnene.
 *
 * Overskrifta er valfri. Finst ho, blir kolonnene funne på namnet (art, lokasjon, antall).
 * Finst ho ikkje, er rekkjefølgja artikkelnummer, lokasjon, antall. Har linja berre to felt,
 * er det artikkelnummer og antall, og lokasjonen blir den som står på varekortet.
 *
 * Same artikkel og lokasjon fleire gonger blir lagt saman, for telleren kan ha fleire ark.
 * Systemet tolkar etter beste evne. Det som ikkje kan tolkast, blir lista opp, og ingen
 * tal blir ført før nokon har sett over dei.
 *
 * Returnerer { summer: { "artnr|lokasjon": talt }, antallLinjer, ukjende: [artnr], feil: [{ linje }] }.
 */
function vindexLesTelleliste(tekst, varer, poster) {
  const linjer = String(tekst || "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const del = (l) => (l.includes("\t") ? l.split("\t") : l.split(";")).map((c) => c.trim());
  const norm = (s) => String(s).toLowerCase().replace(/[^a-zæøå0-9]/g, "");
  const kjende = new Map((varer || []).map((v) => [String(v.artnr), v]));
  const lokNamn = new Map();
  vindexLokasjonsliste(Object.fromEntries((varer || []).map((v) => [v.artnr, v])), poster || [])
    .forEach((s) => lokNamn.set(String(s.lokasjon).toLowerCase(), s.lokasjon));

  const forste = linjer.length ? del(linjer[0]).map(norm) : [];
  const finn = (...navn) => forste.findIndex((c) => navn.some((n) => c === n || c.startsWith(n)));
  const ia = finn("artnr", "art", "vindexart");
  const il = finn("lokasjon", "lok");
  const ian = finn("antall", "talt");
  const harOverskrift = ia >= 0 || ian >= 0;
  const start = harOverskrift ? 1 : 0;

  const summer = {};
  const ukjende = new Set();
  const feil = [];
  let antallLinjer = 0;
  linjer.slice(start).forEach((linje) => {
    const c = del(linje);
    let cA = 0, cL = 1, cN = 2;
    if (harOverskrift) {
      cA = Math.max(ia, 0);
      cL = il;
      cN = ian >= 0 ? ian : 2;
    } else if (c.length === 2) {
      cL = null;
      cN = 1;
    }
    const artnr = String(c[cA] || "").replace(/\s+/g, "");
    const antall = parseFloat(String(c[cN] ?? "").replace(/\s/g, "").replace(",", "."));
    if (!artnr || !isFinite(antall)) { feil.push({ linje }); return; }
    const v = kjende.get(artnr);
    if (!v) { ukjende.add(artnr); return; }
    const rått = cL === null || cL === undefined ? "" : String(c[cL] || "").trim();
    const lok = rått ? (lokNamn.get(rått.toLowerCase()) || rått) : (v.lokasjon || "");
    const nokkel = `${artnr}|${lok}`;
    summer[nokkel] = (summer[nokkel] || 0) + antall;
    antallLinjer += 1;
  });
  return { summer, antallLinjer, ukjende: [...ukjende], feil };
}

/**
 * Kva lokasjon beholdninga til ein artikkel står på, når han står på éin stad. «» tyder
 * «uten lokasjon». Null om det ikkje finst beholdning, eller om han står på fleire stader.
 */
function vindexEinLokasjon(per) {
  const ikkjeNull = Object.keys(per || {}).filter((k) => per[k]);
  return ikkjeNull.length === 1 ? ikkjeNull[0] : null;
}

/** Lokasjonane som finst, med kor mange artiklar som står på kvar. */
function vindexLokasjonsliste(varer, poster, { beholdning = false, medStruktur = false } = {}) {
  const tel = {};
  Object.values(varer || {}).forEach((v) => {
    if (!v || v.lagervare === false) return;
    // Strukturvarer blir ikkje lista i beholdninga med mindre medStruktur er valt. Då telst
    // dei ikkje, slik at talet ved lokasjonen er det same som det som står i lista.
    if (beholdning && !medStruktur && vindexErStrukturvare(v)) return;
    const per = vindexSaldoPerLokasjon(poster, v.artnr);
    vindexStader(v, per).forEach((lok) => {
      // I beholdninga er «uten lokasjon» berre artiklar som faktisk har saldo utan lokasjon.
      // Ein artikkel med null og utan lokasjon på varekortet står ingen stad.
      if (beholdning && lok === "" && !per[""]) return;
      tel[lok] = (tel[lok] || 0) + 1;
    });
  });
  return Object.keys(tel)
    .sort((a, b) => String(a).localeCompare(String(b), "nb"))
    .map((lokasjon) => ({ lokasjon, artiklar: tel[lokasjon] }));
}

// ===========================================================================
// LOKASJON PÅ VAREKORTET
// ---------------------------------------------------------------------------
// Vindex har eitt hovudlager, og kvar artikkel står på éin lokasjon i det:
// hylla eller plassen han ligg på. Lokasjonen står på varekortet. Ei rørsle
// får lokasjonen då ho blir ført, og tek han med seg — ei gamal rørsle endrar
// seg ikkje sjølv om varekortet blir flytta.
//
// Varekortlokasjonen gjeld òg for ein artikkel utan rørsler. Ein artikkel som
// aldri har vore rørt, men som står i Seksjoner, skal finnast i tellelista for
// Seksjoner — og det kan ikkje rørslene seie, for det er ingen.
// ===========================================================================

/**
 * Lokasjonane ein artikkel står på: dei der det finst rørsler, og lokasjonen
 * på varekortet. Ingen av delane gir «uten lokasjon», som er teksten "".
 *
 * `per` er vindexSaldoPerLokasjon for artikkelen. Kallaren har han alt, og
 * då blir han ikkje rekna ut to gonger.
 */
function vindexStader(vare, per) {
  // Ein stad der summen er null, er ikkje ein stad artikkelen står på. Det er
  // det som står att etter ei telling eller eit uttak, og det skal ikkje halde
  // ei linje levande i tellelista. Det same gjer vindexSnapshotPostar.
  const stader = Object.keys(per || {}).filter((lok) => per[lok]);
  const hjem = (vare || {}).lokasjon || "";
  if (hjem && !stader.includes(hjem)) stader.push(hjem);
  if (!stader.length) stader.push("");
  return stader;
}

/**
 * Kva lokasjon lika varer i same artikkelgruppe står på. Brukt når ein artikkel skal
 * plasserast. Berre varer med lokasjon på varekortet blir talde, og artikkelen sjølv
 * blir ikkje rekna med. Det blir gitt eit forslag berre når ein lokasjon er meir enn
 * halvparten av dei som har ein lokasjon. Elles er det berre opplysning.
 * Gir {lokasjon, antal, totalt, forslag}, eller null når ingen i gruppa har lokasjon.
 */
function vindexTypiskLokasjon(varer, gruppe, utanArtnr = null) {
  if (gruppe === undefined || gruppe === null || String(gruppe) === "") return null;
  const tel = {};
  let totalt = 0;
  (varer || []).forEach((v) => {
    if (!v || String(v.gruppe || "") !== String(gruppe)) return;
    if (utanArtnr !== null && String(v.artnr) === String(utanArtnr)) return;
    if (!v.lokasjon) return;
    tel[v.lokasjon] = (tel[v.lokasjon] || 0) + 1;
    totalt++;
  });
  const topp = Object.keys(tel).sort((a, b) => tel[b] - tel[a] || a.localeCompare(b, "nb"))[0];
  if (!topp) return null;
  const antal = tel[topp];
  return { lokasjon: topp, antal, totalt, forslag: antal * 2 > totalt };
}

/**
 * Beholdninga per lokasjon, éi linje per artikkel og lokasjon. Det er denne
 * lista som blir skriven ut eller lasta ned.
 *
 * `val.lokasjonar` avgrensar til dei valde. null er alle, og ei tom liste er
 * ingen — same semantikk som tellelista. Den som har huka av alle hakene vekk
 * har bedt om ingen linjer, ikkje om heile lageret.
 *
 * Artiklar utan lokasjon og utan beholdning blir ikkje med. Dei har ingenting
 * å seie i ei beholdning. Dei står i tellelista, der nokon skal leite etter dei.
 */
function vindexBeholdningsliste(varer, poster, val = {}) {
  const valde = Array.isArray(val.lokasjonar) ? new Set(val.lokasjonar) : null;
  const rader = [];
  Object.values(varer || {}).forEach((v) => {
    if (!v || v.lagervare === false) return;
    // Strukturvarer blir berre lista når medStruktur er valt. Elles står verdien deira i
    // éi linje per lokasjon, sjå vindexStrukturSummer.
    const struktur = vindexErStrukturvare(v);
    if (struktur && !val.medStruktur) return;
    const per = vindexSaldoPerLokasjon(poster, v.artnr);
    const kostpris = vindexKostprisNaa(varer, v);
    const fradrag = vindexHalvFradrag(varer, v, per);
    vindexStader(v, per).forEach((lok) => {
      const saldo = per[lok] || 0;
      if (!lok && !saldo) return;
      if (valde && !valde.has(lok)) return;
      rader.push({
        artnr: v.artnr,
        benevning: v.benevning || "",
        lokasjon: lok,
        saldo,
        kostpris,
        kostverdi: saldo * kostpris - (fradrag[lok] || 0),
        salgsverdi: saldo * (parseFloat(v.veilPris) || 0),
        struktur,
      });
    });
  });
  // «Uten lokasjon» heilt nedst, elles i same rekkjefølgje som tellelista.
  return rader.sort((a, b) =>
    (a.lokasjon === "") - (b.lokasjon === "")
    || String(a.lokasjon).localeCompare(String(b.lokasjon), "nb")
    || String(a.artnr).localeCompare(String(b.artnr), "nb", { numeric: true }));
}

/**
 * Verdien av strukturvarene per lokasjon. Dei blir ikkje lista, men dei skal
 * med i summen, elles gir ei utskrift for éin lokasjon ikkje same tal som
 * lagerverdien for den lokasjonen. Ei ferdigvare som står på lager, er ein del
 * av verdien — og delane er ikkje lenger på lager, så dei blir ikkje talt to gonger.
 */
function vindexStrukturSummer(varer, poster, val = {}) {
  const valde = Array.isArray(val.lokasjonar) ? new Set(val.lokasjonar) : null;
  const ut = {};
  Object.values(varer || {}).forEach((v) => {
    if (!v || v.lagervare === false || !vindexErStrukturvare(v)) return;
    const per = vindexSaldoPerLokasjon(poster, v.artnr);
    const kostpris = vindexKostprisNaa(varer, v);
    const fradrag = vindexHalvFradrag(varer, v, per);
    Object.entries(per).forEach(([lok, saldo]) => {
      if (!saldo) return;
      if (valde && !valde.has(lok)) return;
      const s = (ut[lok] = ut[lok] || { lokasjon: lok, antall: 0, kostverdi: 0, salgsverdi: 0 });
      s.antall += 1;
      s.kostverdi += saldo * kostpris - (fradrag[lok] || 0);
      s.salgsverdi += saldo * (parseFloat(v.veilPris) || 0);
    });
  });
  return Object.values(ut).sort((a, b) =>
    (a.lokasjon === "") - (b.lokasjon === "")
    || String(a.lokasjon).localeCompare(String(b.lokasjon), "nb"));
}

// Linjer i ei kopi frå telleutskrifta som ikkje er artiklar: overskrifter,
// sidefot og «Lager: 1 Vindex».
const VINDEX_LOKASJON_HOPP = /opptellingsunderlag|^listenr\b|^side \d+ av \d+|^vindex as$|^lager:|^lokasjon\b/i;

/**
 * Lokasjonslista: éi linje per artikkel, med lokasjonen først.
 *
 * Tek både «lokasjon;artikkelnr» frå eit regneark, og ein kopi frå
 * telleutskrifta frå Bravo, der kolonnene er skilde med to eller fleire
 * mellomrom. Då står «Lager 1» med eitt mellomrom, og det er rett.
 *
 * Ei linje som ikkje let seg tolke blir ståande som feil. Ein artikkel som står
 * to gonger blir ståande som dublett. Då skal ingenting leggast inn før lista
 * er retta: «1 lokasjon pr vare» er ein regel, ikkje eit framlegg.
 */
function vindexLesLokasjonar(tekst) {
  const rader = [], feil = [], sett = {}, dublettar = {};
  String(tekst || "").split(/\r?\n/).forEach((linje, i) => {
    const r = linje.trim();
    if (!r || VINDEX_LOKASJON_HOPP.test(r)) return;
    const deler = r.includes(";") ? r.split(";") : r.split(/\s{2,}/);
    const lokasjon = (deler[0] || "").trim();
    const artnr = (deler[1] || "").trim();
    // Ei benevning som går over på ny linje i PDF-en står att åleine, innrykt.
    if (deler.length < 2 && /^\s{10,}\S/.test(linje)) return;
    if (!lokasjon || !/^[0-9A-Za-zÆØÅæøå][0-9A-Za-zÆØÅæøå.\-]*$/.test(artnr)) {
      feil.push({ linje: i + 1, tekst: r.slice(0, 90) });
      return;
    }
    if (sett[artnr] !== undefined) {
      dublettar[artnr] = dublettar[artnr] || [sett[artnr]];
      dublettar[artnr].push(lokasjon);
      return;
    }
    sett[artnr] = lokasjon;
    rader.push({ artnr, lokasjon, linje: i + 1 });
  });
  return {
    rader,
    feil,
    dublettar: Object.entries(dublettar).map(([artnr, lokasjonar]) => ({ artnr, lokasjonar })),
  };
}

/**
 * Kva ein lokasjonsimport vil gjere mot varekorta.
 *
 * `sett` er dei som får ny lokasjon, `uendra` er dei som allereie står rett, og
 * `ukjende` er artiklar som ikkje finst i varekortregisteret. Dei blir ikkje
 * oppretta: ein import skal ikkje lage varekort av ei liste frå lageret.
 *
 * `annan` er dei som har beholdning registrert på ein annan lokasjon enn den
 * nye. Beholdninga står der til ei flytting er ført, og den som importerer
 * skal vite det før han trykker.
 *
 * `ikkjeMed` er lagervarer som står på ein lokasjon i systemet, men ikkje i
 * lista. Dei blir ståande som dei er, og det er verdt å sjå på kvar for seg.
 */
function vindexPlanLokasjonsimport(varer, rader, poster) {
  const ut = { sett: [], uendra: 0, ukjende: [], annan: [], ikkjeMed: [] };
  const i = new Set((rader || []).map((r) => String(r.artnr)));
  (rader || []).forEach((r) => {
    const v = (varer || {})[r.artnr];
    if (!v) { ut.ukjende.push(r.artnr); return; }
    if ((v.lokasjon || "") === r.lokasjon) { ut.uendra++; return; }
    ut.sett.push({ artnr: r.artnr, fra: v.lokasjon || "", til: r.lokasjon });
    const per = vindexSaldoPerLokasjon(poster, r.artnr);
    if (Object.keys(per).some((lok) => lok !== r.lokasjon && per[lok])) ut.annan.push(r.artnr);
  });
  ut.ikkjeMed = Object.values(varer || {})
    .filter((v) => v && v.lagervare !== false && v.lokasjon && !i.has(String(v.artnr)))
    .map((v) => String(v.artnr));
  return ut;
}

// ===========================================================================
// SALDOGRUNNLAG
// ---------------------------------------------------------------------------
// Saldoen er summen av rørslene. Det skal den halde fram med å vere — men å
// lese KVAR rørsle kvar gong nokon opnar lageret blir tyngre for kvar dag som
// går, fordi rørslene aldri blir færre. Med tjue tusen rørsler er éi
// sidelasting tjue tusen dokument, og sida blir treig på ein måte folk gir
// opp på.
//
// Difor dette: ein sum fram til eit tidspunkt, lagra som eitt dokument, pluss
// rørslene som har kome etterpå. Summen er ein SNARVEG og ikkje ei sanning —
// den kan byggjast opp att frå rørslene når som helst, og den blir det, med
// jamne mellomrom.
//
// Saldoen blir rekna av nøyaktig same funksjon som før. Summen blir gjort om
// til vanlege rørsler før den går inn, så ingenting nedanfor veit at den
// finst.
// ===========================================================================

/**
 * Summen fram til no, som rørsler saldo- og reservasjonsfunksjonane kan lese rett av.
 *
 * Reservasjonane er med som netto per artikkel. Ein frigjeving er ein motpost, så det
 * som står open etter ei frigjeving er det som er att av reservasjonane.
 */
function vindexSnapshotPostar(snapshot) {
  const s = (snapshot || {}).saldo || {};
  const r = (snapshot || {}).reservert || {};
  const tid = (snapshot || {}).tid || "";
  const ut = [];
  Object.keys(s).forEach((artnr) => {
    const perLok = s[artnr] || {};
    Object.keys(perLok).forEach((lok) => {
      const antall = parseFloat(perLok[lok]) || 0;
      if (!antall) return;
      ut.push({ artnr, lokasjon: lok === "_" ? "" : lok, antall, type: "grunnlag", tid });
    });
  });
  Object.keys(r).forEach((artnr) => {
    const antall = parseFloat(r[artnr]) || 0;
    if (!antall) return;
    // fraGrunnlag: ei summering, ikkje ei hending. Bevegelseslista skal ikkje vise han.
    ut.push({ artnr, lokasjon: "", antall, type: VINDEX_RESERVERT, tid, fraGrunnlag: true });
  });
  return ut;
}

/**
 * Bygg eit nytt saldogrunnlag av alle rørslene.
 *
 * Saldoen og reservasjonane blir haldne kvar for seg. Tidlegare var reservasjonane
 * utelatne med vilje, men då blei opne reservasjonar borte ved neste sidelasting, og
 * vindexReservert gav null for dei. Netto reservasjon er det som står open, så det er
 * dette som må med.
 */
function vindexByggSnapshot(poster, tid) {
  const saldo = {};
  const reservert = {};
  (poster || []).forEach((p) => {
    const artnr = String(p.artnr || "");
    if (!artnr) return;
    const antall = parseFloat(p.antall) || 0;
    if (!vindexFlyttarVarer(p)) {
      reservert[artnr] = (reservert[artnr] || 0) + antall;
      return;
    }
    const lok = p.lokasjon || "_";
    saldo[artnr] = saldo[artnr] || {};
    saldo[artnr][lok] = (saldo[artnr][lok] || 0) + antall;
  });
  // Nullrader er støy i eit dokument som skal lesast ved kvar sidelasting.
  Object.keys(saldo).forEach((artnr) => {
    Object.keys(saldo[artnr]).forEach((lok) => {
      if (!saldo[artnr][lok]) delete saldo[artnr][lok];
    });
    if (!Object.keys(saldo[artnr]).length) delete saldo[artnr];
  });
  Object.keys(reservert).forEach((artnr) => {
    if (!reservert[artnr]) delete reservert[artnr];
  });
  return { tid: tid || new Date().toISOString(), saldo, reservert };
}

/**
 * Deler skrivingar i batchar som ikkje er større enn `maks`, men som aldri deler ei
 * eining. Ei eining er det som må skrivast saman, til dømes eit varekort og innkjøpslinja
 * til det. Blir ho delt, kan ein batch lukke varekortet utan kostprisen.
 */
function vindexDelOpp(einingar, maks = 400) {
  const ut = [];
  let no = [];
  einingar.forEach((e) => {
    if (e.length > maks) throw new Error("vindexDelOpp: ei eining er større enn ein batch");
    if (no.length + e.length > maks) { ut.push(no); no = []; }
    no.push(...e);
  });
  if (no.length) ut.push(no);
  return ut;
}

// ===========================================================================
// RESERVASJON
// ---------------------------------------------------------------------------
// Ein stadfesta ordre og ein utlevert ordre er to ulike ting for lageret. Før
// var dei det same: seljaren trykte bekreft, og varene forsvann frå saldoen
// same dag — sjølv om dei stod på hylla i tre veker til.
//
// Nå skriv bekreftinga ein RESERVASJON. Den endrar ikkje saldoen, men den
// seier kva som er lova bort, så ingen sel det same to gonger. Når
// ordrekontoret set «klar», blir reservasjonen frigjeven og varene faktisk
// førte ut.
//
// Reservasjonen er ei vanleg rørsle i same samlinga — den blir aldri sletta,
// berre motposta, slik ein rettar i eit rekneskap.
// ===========================================================================

const VINDEX_RESERVERT = "reservert";

/** Ei rørsle som faktisk flyttar varer. Ein reservasjon gjer ikkje det. */
const vindexFlyttarVarer = (p) => (p || {}).type !== VINDEX_RESERVERT;

function vindexLagersaldo(poster, artnr, val = {}) {
  const til = val.til ? new Date(val.til).getTime() : null;
  return (poster || [])
    .filter(vindexFlyttarVarer)
    .filter((p) => String(p.artnr) === String(artnr))
    .filter((p) => !val.lokasjon || p.lokasjon === val.lokasjon)
    .filter((p) => {
      if (til === null) return true;
      const t = p.tid ? new Date(p.tid).getTime() : 0;
      return t <= til;
    })
    .reduce((n, p) => n + (parseFloat(p.antall) || 0), 0);
}

/**
 * Kor mykje som er lova bort, men ikkje henta.
 *
 * Reservasjonane er negative som alle uttak. Her blir dei snudde, fordi
 * «reservert: 12» les seg og «reservert: −12» gjer det ikkje.
 */
function vindexReservert(poster, artnr) {
  return -(poster || [])
    .filter((p) => !vindexFlyttarVarer(p))
    .filter((p) => String(p.artnr) === String(artnr))
    .reduce((n, p) => n + (parseFloat(p.antall) || 0), 0);
}

/** Det som faktisk kan seljast: det som står på hylla minus det som er lova bort. */
const vindexTilgjengeleg = (poster, artnr) =>
  vindexLagersaldo(poster, artnr) - vindexReservert(poster, artnr);

/**
 * Eit minstetal det går an å byrje med.
 *
 * Vindex har ikkje forbrukshistorikk i dette systemet enno, så eit minstetal
 * rekna av forbruk per veke finst det ikkje grunnlag for. Det som FINST er kva
 * dei faktisk vel å halde på lager, og det er ikkje eit dårleg utgangspunkt:
 * ein femdel av det er omtrent det ein tek ut mellom to bestillingar når ein
 * bestiller 10–15 gonger i året.
 *
 * Tala blir runda til noko ein kan seie høgt. «Bestill meir når vi er under
 * 250» er ein beskjed; «under 254» er ein utrekning ingen stolar på.
 *
 * Dette er eit forslag, ikkje ei sanning. Kvar artikkel kan overstyrast, og
 * tomt felt tyder at artikkelen ikkje skal varslast i det heile.
 */
function vindexMinstelagerforslag(saldo) {
  const s = Math.max(0, parseFloat(saldo) || 0);
  if (!s) return 0;
  const raa = s * 0.2;
  if (s < 10) return Math.max(1, Math.round(raa));
  if (raa < 10) return Math.max(2, Math.round(raa));
  if (raa < 100) return Math.round(raa / 5) * 5;
  if (raa < 1000) return Math.round(raa / 10) * 10;
  return Math.round(raa / 50) * 50;
}

/**
 * Artiklane som har gått under minstetalet sitt.
 *
 * Det tilgjengelege tel, ikkje saldoen: er halve hylla reservert til ein ordre
 * som ikkje er henta, er varen i praksis tom. Det er nettopp då ein vil vite
 * det — ikkje når hylla er tom og ordren står og ventar.
 */
function vindexLaagtLager(varer, poster) {
  return Object.values(varer || {})
    .filter((v) => v && v.lagervare !== false && (parseFloat(v.minste) || 0) > 0)
    .map((v) => {
      const minste = parseFloat(v.minste) || 0;
      const saldo = vindexLagersaldo(poster, v.artnr);
      const reservert = vindexReservert(poster, v.artnr);
      return { artnr: v.artnr, benevning: v.benevning || "", minste, saldo, reservert,
               tilgjengeleg: saldo - reservert };
    })
    .filter((r) => r.tilgjengeleg < r.minste)
    .sort((a, b) => a.tilgjengeleg / a.minste - b.tilgjengeleg / b.minste);
}

/**
 * Saldo per lokasjon for ein artikkel.
 *
 * Lokasjonen ligg på rørsla og ikkje på artikkelen. I dag har kvar artikkel
 * berre éin stad å vere — eg har sjekka alle 788 — men det er ei eigenskap ved
 * dagens data, ikkje ved verda. Ligg A08-profilen både på Stavik og i Lager 3
 * ein dag, handterer dette det utan at noko må byggjast om.
 */
function vindexSaldoPerLokasjon(poster, artnr, val = {}) {
  const ut = {};
  (poster || [])
    .filter(vindexFlyttarVarer)
    .filter((p) => String(p.artnr) === String(artnr))
    .forEach((p) => {
      const lok = p.lokasjon || "";
      ut[lok] = (ut[lok] || 0) + (parseFloat(p.antall) || 0);
    });
  return ut;
}

// ---------------------------------------------------------------------------
// Strukturvarer
// ---------------------------------------------------------------------------
// Ei strukturvare er sett saman av andre artiklar, og kostprisen følgjer av
// delane. Robotklipperhuset (3149) har femten komponentar, og den første er
// arbeid: 180 minutt à 8,30 = 1 494 av 2 154 kroner. Sytti prosent av
// kostprisen er tid, ikkje materiale.
//
// Det gjer «kva kostar det å lage» til ei levande utrekning i staden for eit
// tal nokon skreiv inn ein gong og gløymde.
//
// Og det er nettopp difor kostprisen må frysast på ordrelinja når ordren blir
// stadfesta. Går A08-profilen opp fordi yuanen styrkte seg, går
// robotklipperhuset opp — òg bakover i tid, om ingen har fryst det. Då ville
// fjorårets dekningsbidrag endra seg kvar gong nokon oppdaterte ein
// innkjøpspris. Strukturen er levande; historikken er det ikkje.

/**
 * Kostpris for ei vare, med delane under.
 *
 * `kostprisFor(artnr)` gir kostprisen for ein enkeltartikkel. Er varen sett
 * saman, blir delane summerte — og ein del kan sjølv vere samansett.
 *
 * Djupna er avgrensa og vi held styr på kva vi har vore innom. Ei vare som
 * inneheld seg sjølv, direkte eller gjennom tre ledd, ville elles gått i ring
 * til nettlesaren gav opp.
 */
function vindexStrukturKostpris(artnr, varer, kostprisFor, sett = [], medUtelat = false) {
  const vare = (varer || {})[String(artnr)];
  const eiga = kostprisFor ? parseFloat(kostprisFor(artnr)) || 0 : 0;

  if (!vare || !(vare.bestarAv || []).length)
    return { artnr, kostpris: eiga, delar: [], samansett: false };

  if (sett.includes(String(artnr)))
    return { artnr, kostpris: 0, delar: [], samansett: true, ring: true };

  const vidare = sett.concat([String(artnr)]);
  // Halvfabrikat-verdien (medUtelat) reknar utan dei underartiklane som er tekne ut av kostverdien.
  // Helfabrikat-verdien og beholdninga reknar alltid med heile strukturen.
  const utelatt = medUtelat && vare.halvfabrikat ? (vare.utelatKostverdi || []).map(String) : [];
  const delar = vare.bestarAv.map((d) => {
    const under = vindexStrukturKostpris(d.artnr, varer, kostprisFor, vidare, medUtelat);
    const antall = parseFloat(d.antall) || 0;
    const ut = utelatt.includes(String(d.artnr));
    return {
      artnr: d.artnr,
      antall,
      kostpris: under.kostpris,
      sum: ut ? 0 : Math.round(antall * under.kostpris * 10000) / 10000,
      utelatt: ut,
      delar: under.delar,
      ring: under.ring || false,
    };
  });

  return {
    artnr,
    kostpris: Math.round(delar.reduce((n, d) => n + d.sum, 0) * 10000) / 10000,
    delar,
    samansett: true,
    ring: delar.some((d) => d.ring),
  };
}

// ---------------------------------------------------------------------------
// Lagerverdi
// ---------------------------------------------------------------------------

/**
 * Ei strukturvare er merkt av importen. Då gjeld det òg når stykklista er tom,
 * til dømes når alle delane er opsjonar.
 */
function vindexErStrukturvare(v) {
  return Boolean(v && (v.strukturvare || (v.bestarAv || []).length));
}

/**
 * Har varen lager eller lova bort lager? Då kan varekortet ikkje slettast, sjølv om
 * det ikkje står i strukturlista. Rørsler på andre artiklar tel ikkje.
 */
function vindexHarLager(poster, artnr) {
  return Math.abs(vindexLagersaldo(poster, artnr)) > 1e-9
    || Math.abs(vindexReservert(poster, artnr)) > 1e-9;
}

/**
 * Står det rørsler på varekortet, eller under det, i den delen av stykklista som
 * vindexOrdrerorsler trekkjer?
 *
 * Ein samansett vare som ikkje er lagervare, har ingen beholdning sjølv. Salet trekkjer
 * delane eit ledd ned, og då kan rørslene ligge på eit mellomledd. Eit mellomledd som
 * òg er samansett og ikkje lagervare, kan ha rørsler under seg. Ein lagervare står sjølv
 * for rørslene sine og går ikkje vidare.
 */
function vindexRorslerNedover(poster, varer, artnr, sett = []) {
  const k = String(artnr);
  if (sett.includes(k)) return false;
  if (vindexHarLager(poster, k)) return true;
  const v = (varer || {})[k];
  if (!v || v.lagervare !== false || !(v.bestarAv || []).length) return false;
  const vidare = sett.concat([k]);
  return v.bestarAv.some((d) => vindexRorslerNedover(poster, varer, d.artnr, vidare));
}

/**
 * Alt som ligg under ein av `startar`, i stykklista, til alle ledd. Stykklista til ein
 * vare som står att, peikar på delane sine. Dei kan då ikkje bli sletta.
 */
function vindexUnderVern(varer, startar) {
  const ut = new Set();
  const stakk = startar.map(String);
  while (stakk.length) {
    const a = stakk.pop();
    if (ut.has(a)) continue;
    ut.add(a);
    const v = (varer || {})[a];
    ((v && v.bestarAv) || []).forEach((d) => stakk.push(String(d.artnr)));
  }
  return ut;
}

/**
 * Strukturene som ikkje står i lista som skal inn no. Dei blir handterte på fire måtar:
 *
 *   beholdes:    er del i ein av dei nye strukturene, eller ligg under ein som blir
 *                ståande. Stykklista til den treng dei, så dei står som dei gjer.
 *   bunde:       samansett vare som ikkje er lagervare, og som har rørsler på seg sjølv
 *                eller under seg. Han står som han er, og stykklista hans står att.
 *                Elles blir frigjeving og uttak postert på feil artikkel.
 *   nullstilles: lagervare med lager eller reservasjon. Dei blir ikkje sletta. Dei blir
 *                tekne ut av strukturlista og står att som vanlege varekort. Kostprisen
 *                blir sett som fast kostpris (skrevet sum) til det delane kostar no, så
 *                lagerverdien ikkje fell til null. Kva ei del kostar, står i `kostprisFor`,
 *                same kjelde som resten av lista.
 *   slettes:     ingen lager og ikkje del i noko nytt. Dei blir sletta som varekort.
 *
 * `poster` er heile lagerjournalen, og `kostprisFor(artnr)` gir kostprisen for ein
 * enkeltartikkel. Begge må givast inn. Manglar lagerjournalen, ville alle varekort
 * sett ut som tomme, og då ville lager bli sletta.
 */
function vindexStrukturFjernes(varer, nye, poster, kostprisFor) {
  if (!Array.isArray(poster)) throw new Error("vindexStrukturFjernes: lagerpostane manglar");
  if (typeof kostprisFor !== "function") throw new Error("vindexStrukturFjernes: kostprisFor manglar");
  const nyeSett = new Set(nye.map((st) => String(st.artnr)));
  const delar = new Set(nye.flatMap((st) => st.delar.map((d) => String(d.artnr))));
  const kart = {};
  varer.forEach((v) => (kart[String(v.artnr)] = v));
  const bort = varer.filter((v) => vindexErStrukturvare(v) && !nyeSett.has(String(v.artnr)));
  // Samansette varer som ikkje er lagervare, og som har rørsler på seg sjølv eller under seg.
  const bundeSett = new Set(bort
    .filter((v) => v.lagervare === false && !delar.has(String(v.artnr))
      && vindexRorslerNedover(poster, kart, v.artnr))
    .map((v) => String(v.artnr)));
  // Alt som ligg under ein som står att, må òg stå att.
  const vern = vindexUnderVern(kart, [...delar, ...bundeSett]);
  const ut = { slettes: [], beholdes: [], nullstilles: [], bunde: [] };
  bort.forEach((v) => {
    const artnr = String(v.artnr);
    if (bundeSett.has(artnr)) ut.bunde.push(artnr);
    else if (delar.has(artnr) || vern.has(artnr)) ut.beholdes.push(artnr);
    else if (vindexHarLager(poster, artnr)) {
      const kostpris = vindexStrukturKostpris(artnr, kart, kostprisFor).kostpris;
      ut.nullstilles.push({ artnr, kostpris: Math.round(kostpris * 10000) / 10000 });
    } else ut.slettes.push(artnr);
  });
  return ut;
}

/** Slettingar over dette talet må stadfestast med talet før innlimingen. */
const VINDEX_GRENSE_STADFESTING = 10;

/** Krev denne innlimingen at brukaren skriv inn talet på slettingane? */
function vindexKrevStadfesting(antall) {
  return antall > VINDEX_GRENSE_STADFESTING;
}

/**
 * Stemmer stadfestinga? Under grensa treng ingen stadfesting. Over den må brukaren skrive
 * inn det nøyaktige talet på varekort som skal slettast, og ikkje berre klikke. Ei halv
 * liste med éin struktur skal ikkje kunne slette resten av varelista med eitt klikk.
 */
function vindexSlettingStadfestast(antall, skrevet) {
  if (!vindexKrevStadfesting(antall)) return true;
  return String(skrevet || "").trim() === String(antall);
}

/**
 * Strukturer med eit artikkelnummer som ikkje kan vere eit varekort-ID. Firestore
 * tek ikkje imot «.» eller «..» som dokument-ID, så dei må stoppe innlegginga.
 */
function vindexUgyldigeStrukturar(strukturar) {
  return strukturar.filter((st) => !/^[0-9A-Za-zÆØÅæøå][0-9A-Za-zÆØÅæøå\-]*$/.test(String(st.artnr)));
}

/**
 * Kostpris per stk. Ein strukturvare har ingen eigen kostpris: han er summen
 * av delane slik dei kostar no.
 */
function vindexKostprisNaa(varer, v) {
  if (!(v.bestarAv || []).length) return parseFloat(v.kostpris) || 0;
  return vindexStrukturKostpris(String(v.artnr), varer,
    (a) => ((varer || {})[String(a)] || {}).kostpris).kostpris;
}

/**
 * Halvfabrikat. Den siste telte halv-mengda held seg til neste telling. Salg trekkjer
 * helf. først, og halv. berre når helf. er tomt. Med total under null er halv. null, og
 * det som står att, er helf. (negativ beholdning er lov). Ingen telling gir halv. null,
 * så då blir alt verdsett til full kostpris.
 */
function vindexHalvFordeling(total, sistTeltHalv) {
  const t = Number(total) || 0;
  const h = Math.max(0, Math.min(Number(sistTeltHalv) || 0, t));
  return { halv: h, helf: t - h };
}

/**
 * Fradraget i kostverdien for halvfabrikat: halv-mengda gonger kostprisen til den
 * underartikkelen som er teke ut av kostverdien. Gir fordelinga per lokasjon, i same
 * forhold som saldoen. Summen blir då den same uansett kva lokasjon halva står på.
 * Tomt for artiklar som ikkje er halvfabrikat, og når ingen halv er telt.
 */
function vindexHalvFradrag(varer, v, per) {
  const ut = {};
  if (!v || !v.halvfabrikat || !(v.bestarAv || []).length) return ut;
  const totalt = Object.values(per || {}).reduce((n, x) => n + (Number(x) || 0), 0);
  const { halv } = vindexHalvFordeling(totalt, (v.halvTalt || {}).antall);
  if (!halv || !(totalt > 0)) return ut;
  const full = vindexKostprisNaa(varer, v);
  const kostHalv = vindexStrukturKostpris(String(v.artnr), varer,
    (a) => ((varer || {})[String(a)] || {}).kostpris, [], true).kostpris;
  const fradrag = halv * (full - kostHalv);
  Object.entries(per).forEach(([lok, x]) => {
    if (x) ut[lok] = fradrag * (x / totalt);
  });
  return ut;
}

/**
 * Lagerverdien, gruppert på lokasjon.
 *
 * Same tal som Bravo-rapporten: kostverdi og salgsverdi per lokasjon, og ein
 * total nedst. To ting blir haldne utanfor, og begge følgjer av rapporten
 * slik den er i dag:
 *
 *   Varer som ikkje er lagervare. 363 av 788 artiklar er arbeid, frakt og
 *   montering — dei har kostpris, men skal aldri ha saldo.
 *
 *   Strukturvarer blir tekne med, til kostpris rekna av delane. Delane går ut av
 *   lageret når ferdigvara blir laga (sjå vindexProduksjonsrorsler), og då flyttar
 *   verdien seg frå delane til ferdigvara. Ingen av dei blir talt to gonger.
 */
function vindexLagerverdi(varer, poster, val = {}) {
  const lokasjonar = {};
  let kostverdi = 0;
  let salgsverdi = 0;

  Object.values(varer || {}).forEach((v) => {
    if (v.lagervare === false) return;
    if (val.gruppe && String(v.gruppe) !== String(val.gruppe)) return;

    const perLok = vindexSaldoPerLokasjon(poster, v.artnr);
    const fradrag = vindexHalvFradrag(varer, v, perLok);
    Object.entries(perLok).forEach(([lok, saldo]) => {
      if (val.lokasjon && lok !== val.lokasjon) return;
      if (!saldo) return;
      const kost = saldo * vindexKostprisNaa(varer, v) - (fradrag[lok] || 0);
      const salg = saldo * (parseFloat(v.veilPris) || 0);
      const rad = (lokasjonar[lok] = lokasjonar[lok] || { lokasjon: lok, linjer: [], kostverdi: 0, salgsverdi: 0 });
      rad.linjer.push({ artnr: v.artnr, benevning: v.benevning, saldo, kostverdi: kost, salgsverdi: salg });
      rad.kostverdi += kost;
      rad.salgsverdi += salg;
      kostverdi += kost;
      salgsverdi += salg;
    });
  });

  return {
    lokasjonar: Object.values(lokasjonar).sort((a, b) => a.lokasjon.localeCompare(b.lokasjon, "nb")),
    kostverdi: Math.round(kostverdi * 100) / 100,
    salgsverdi: Math.round(salgsverdi * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Innkjøpsordrar
// ---------------------------------------------------------------------------
// Ein PO har fleire linjer, og kvar linje kan ha si eiga leveringsdato — på
// PO 68 kom stolpeprofilen i august og resten i september. Difor blir ankomst
// meldt per linje, ikkje per bestilling. Elles kan ikkje det som kom i august
// leggjast på lager før september.

const VINDEX_PO_STATUS = [
  { id: "utkast", navn: "Utkast", open: true },
  { id: "sendt", navn: "Sendt til leverandør", open: true },
  { id: "underveis", navn: "Underveis", open: true },
  { id: "delvis", navn: "Delvis mottatt", open: true },
  { id: "mottatt", navn: "Mottatt", open: false },
  { id: "avlyst", navn: "Avlyst", open: false },
];

/**
 * Kva status ein bestilling har, ut frå linjene.
 *
 * Statusen blir rekna og ikkje sett. Ein status nokon må hugse å endre, er ein
 * status som blir ståande feil.
 */
function vindexPostatus(bestilling) {
  if (!bestilling) return "utkast";
  if (bestilling.avlyst) return "avlyst";
  if (!bestilling.sendt) return "utkast";

  const linjer = bestilling.linjer || [];
  if (!linjer.length) return "sendt";
  const mottekne = linjer.filter((l) => (parseFloat(l.motteke) || 0) > 0);
  if (!mottekne.length) return "sendt";
  const alle = linjer.every((l) => (parseFloat(l.motteke) || 0) >= (parseFloat(l.bekrefta ?? l.bestilt) || 0));
  return alle ? "mottatt" : "delvis";
}

/**
 * Kva som står att på ein bestilling.
 *
 * Bestilt er det vi bad om. Bekrefta er det leverandøren sa han sender — det
 * kjem med proformafakturaen, og er ofte eit anna tal. Motteke er det som
 * faktisk kom.
 *
 * Alle tre blir tekne vare på. Skriv ein over det opphavlege, mistar ein
 * svaret på om vi bestilte for lite eller om dei sende for lite — og det er
 * verdt å vite neste gong ein forhandlar.
 */
function vindexPorestanse(bestilling) {
  return (((bestilling || {}).linjer) || []).map((l) => {
    const bestilt = parseFloat(l.bestilt) || 0;
    const bekrefta = l.bekrefta === undefined || l.bekrefta === null || l.bekrefta === ""
      ? bestilt
      : parseFloat(l.bekrefta) || 0;
    const motteke = parseFloat(l.motteke) || 0;
    return { ...l, bestilt, bekrefta, motteke, restar: Math.max(0, bekrefta - motteke) };
  });
}

/** Verdien av ein bestilling, i leverandøren si valuta og i kroner. */
function vindexPoverdi(bestilling) {
  const linjer = vindexPorestanse(bestilling);
  const iValuta = linjer.reduce((n, l) => n + l.bekrefta * (parseFloat(l.enhetspris) || 0), 0);
  const kurs = parseFloat((bestilling || {}).kurs) || 1;
  return {
    valuta: (bestilling || {}).valuta || "NOK",
    kurs,
    iValuta: Math.round(iValuta * 100) / 100,
    iKroner: Math.round(iValuta * kurs * 100) / 100,
  };
}

/**
 * Lagerpostane ein ankomst skal lage.
 *
 * Ein ankomst er ikkje ei endring av eit tal — den er nye linjer i loggen, ei
 * per artikkel som kom. Referansen peikar tilbake på bestillinga, så saldoen
 * alltid kan forklarast.
 */
function vindexAnkomstpostar(bestilling, mottak = {}, tid) {
  const naa = tid || new Date().toISOString();
  return Object.entries(mottak)
    .map(([artnr, antall]) => ({ artnr, antall: parseFloat(antall) || 0 }))
    .filter((m) => m.antall > 0)
    .map((m) => ({
      artnr: m.artnr,
      lokasjon: (bestilling || {}).lokasjon || "",
      antall: m.antall,
      type: "innkjop",
      ref: "PO-" + ((bestilling || {}).nr || "?"),
      tid: naa,
    }));
}

// ===========================================================================
// IMPORT FRÅ REKNEARK
// ---------------------------------------------------------------------------
// 788 artiklar skal ikkje skrivast inn for hand. Bravo skriv ut PDF, og ein
// PDF kan ikkje lesast pålitleg — vi prøvde, og 141 av 164 rader stemte ikkje
// når kostpris × saldo blei samanlikna med kostverdien på same rad. Kolonnane
// i ein PDF er teikna, ikkje lagra; det som ser ut som ei tabell er posisjonar
// på eit ark.
//
// Men alt som kan visast i Bravo kan markerast og kopierast, og det som blir
// kopiert frå eit rekneark er tabulatordelt tekst med kolonnane intakte. Difor
// tek importen imot lim-inn og ikkje ei fil: det finst alltid, uansett om
// eksportknappen gjer det.
// ===========================================================================

/**
 * Norsk tal frå eit rekneark: mellomrom som tusenskilje, komma som desimal.
 *
 * «3 766 437,45» og «1 234.56» og «-12» skal alle bli tal. Hardt mellomrom
 * (U+00A0) er det Excel faktisk limer inn, og det ser ut som eit mellomrom
 * utan å vere det — utan den i lista blir kvar einaste sum NaN.
 */
function vindexTal(verdi) {
  if (typeof verdi === "number") return verdi;
  if (verdi == null) return 0;
  const reint = String(verdi)
    .replace(/[\s  ]/g, "")
    .replace(/[^0-9,.\-]/g, "")
    .replace(/\.(?=\d{3}\b)/g, "")   // 1.234 er tusen, ikkje 1,234
    .replace(",", ".");
  const t = parseFloat(reint);
  return Number.isFinite(t) ? t : 0;
}

/** Kolonnenamn vi kjenner igjen, og kva dei heiter hos oss. */
const VINDEX_IMPORTKOLONNAR = [
  { felt: "artnr", ord: ["artikkelnr", "artikkelnummer", "artnr", "varenr", "artikkel"] },
  { felt: "benevning", ord: ["benevning", "betegnelse", "beskrivelse", "navn", "varetekst"] },
  { felt: "gruppe", ord: ["artikkelgruppe", "varegruppe", "gruppe"] },
  { felt: "enhet", ord: ["enhet", "benevn", "eining"] },
  { felt: "lokasjon", ord: ["lokasjon", "lager", "plassering", "hylle"] },
  { felt: "saldo", ord: ["saldo", "beholdning", "antall", "lagerantall"] },
  { felt: "kostpris", ord: ["kostpris", "kost", "snittpris"] },
  { felt: "kostverdi", ord: ["kostverdi", "lagerverdi"] },
  { felt: "veilPris", ord: ["salgspris", "utpris", "veil", "veiledende", "pris"] },
  { felt: "salgsverdi", ord: ["salgsverdi"] },
  { felt: "leverandor", ord: ["leverandor", "leverandør", "lev"] },
  { felt: "innkjopspris", ord: ["innkjopspris", "innkjøpspris", "innpris", "kjopspris"] },
  { felt: "valuta", ord: ["valuta"] },
];

/** Same ord uavhengig av store bokstavar, punktum og mellomrom. */
function vindexNormaliser(ord) {
  return String(ord || "").toLowerCase().replace(/[\s.\-_]/g, "").replace(/ø/g, "o").replace(/æ/g, "a").replace(/å/g, "a");
}

/**
 * Gjett kva kvar kolonne er.
 *
 * Gissinga er eit framlegg, ikkje ein konklusjon — importdialogen viser kva
 * den kom fram til og lèt deg rette det. Ein feiltolka kolonne er verre enn
 * ein utolka: «saldo» lagt inn som «kostpris» ser ikkje gale ut før nokon
 * lurer på kvifor lageret er verdt fire millionar for mykje.
 */
function vindexTolkKolonnar(overskrifter) {
  const brukt = [];
  return (overskrifter || []).map((h) => {
    const n = vindexNormaliser(h);
    if (!n) return "";
    // Lengste treff vinn: «salgsverdi» skal ikkje bli «pris» fordi «pris»
    // tilfeldigvis er kortare og står først i lista.
    let best = "", lengd = 0;
    VINDEX_IMPORTKOLONNAR.forEach((k) => {
      if (brukt.includes(k.felt)) return;
      k.ord.forEach((o) => {
        if (n.includes(vindexNormaliser(o)) && o.length > lengd) { best = k.felt; lengd = o.length; }
      });
    });
    if (best) brukt.push(best);
    return best;
  });
}

/**
 * Del opp limt tekst i rader og kolonnar.
 *
 * Tabulator først, deretter semikolon, deretter komma. Rekkefølgja er ikkje
 * tilfeldig: eit norsk rekneark skriv «1 234,56», så komma er det siste vi
 * vil dele på. Eit felt i hermeteikn kan innehalde skiljeteiknet.
 */
function vindexLesTabell(tekst) {
  const linjer = String(tekst || "").replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "");
  if (!linjer.length) return { skiljeteikn: "", rader: [] };
  const skiljeteikn = linjer[0].includes("\t") ? "\t" : linjer[0].includes(";") ? ";" : ",";
  const rader = linjer.map((l) => vindexDelLinje(l, skiljeteikn));
  return { skiljeteikn, rader };
}

function vindexDelLinje(linje, skiljeteikn) {
  const ut = [];
  let felt = "", iHermeteikn = false;
  for (let i = 0; i < linje.length; i++) {
    const t = linje[i];
    if (t === '"') {
      if (iHermeteikn && linje[i + 1] === '"') { felt += '"'; i++; }
      else iHermeteikn = !iHermeteikn;
    } else if (t === skiljeteikn && !iHermeteikn) { ut.push(felt.trim()); felt = ""; }
    else felt += t;
  }
  ut.push(felt.trim());
  return ut;
}

/**
 * Gjer rådene om til noko som kan lagrast.
 *
 * Kvar rad blir til TO dokument, og det er heile poenget: varekortet, som
 * seljaren får lese, og innkjøpslina, som berre hovudkontoret ser. Dei har
 * same artikkelnummer og ligg i kvar si samling, fordi Firestore-reglar
 * verkar på dokument og ikkje på felt.
 *
 * Rader utan artikkelnummer blir lagde til side i staden for å bli tvinga
 * gjennom. Ein PDF-kopi har sidetal, overskrifter og sumlinjer i seg, og dei
 * skal synast i dialogen som «hoppa over», ikkje bli artikkel nummer 789.
 */
function vindexImportrader(tekst, kolonnar) {
  const { rader } = vindexLesTabell(tekst);
  if (!rader.length) return { varer: [], hoppa: [], kolonnar: [] };

  const kol = kolonnar && kolonnar.length ? kolonnar : vindexTolkKolonnar(rader[0]);
  // Har vi tolka overskriftsrada, er ho ikkje ei datarad.
  const medOverskrift = !kolonnar || !kolonnar.length
    ? true
    : vindexTolkKolonnar(rader[0]).filter(Boolean).length >= 2;
  const data = medOverskrift ? rader.slice(1) : rader;

  const varer = [], hoppa = [];
  const TAL = ["saldo", "kostpris", "kostverdi", "veilPris", "salgsverdi", "innkjopspris"];

  data.forEach((rad, i) => {
    const r = {};
    kol.forEach((felt, j) => { if (felt) r[felt] = rad[j]; });
    const artnr = String(r.artnr || "").trim();
    // Eit artikkelnummer er tal eller tal-og-bokstav. «Side 4 av 41» er det
    // ikkje, og heller ikkje ei tom rad mellom to grupper.
    //
    // Grunnen blir teken vare på. «Hoppa over» utan grunn er ikkje ei
    // opplysning — då står ein att med to tal som ikkje går opp og ingen måte
    // å sjå kvifor. Eit varenummer utan benevning er ei tom rad i det gamle
    // systemet, eit hol i nummerrekkja, og det skal seiast med ord.
    // Mønsteret tillét mellomrom ein gong, og då gjekk «Side 4 av 41» gjennom
    // som eit artikkelnummer. Rada blei stoppa likevel — ho hadde inga
    // benevning — men ho blei stoppa med feil grunn, og ei feil grunngiving er
    // verre enn inga: den sender deg til å leite etter eit hol i Bravo som
    // ikkje finst.
    //
    // Eit artikkelnummer har ikkje mellomrom i seg. 7522 og 9100L har det
    // ikkje, og ei sidetalslinje har det alltid.
    const gyldigNr = artnr && /^[0-9A-Za-zÆØÅæøå][0-9A-Za-zÆØÅæøå\-.]{0,19}$/.test(artnr);
    if (!gyldigNr || !r.benevning) {
      if (rad.join("").trim()) {
        hoppa.push({
          linje: i + (medOverskrift ? 2 : 1),
          tekst: rad.join(" · ").slice(0, 90),
          grunn: !gyldigNr
            ? "ikke et artikkelnummer"
            : "artikkelnummer uten benevning — tom rad i det gamle systemet",
        });
      }
      return;
    }
    TAL.forEach((f) => { if (r[f] !== undefined) r[f] = vindexTal(r[f]); });
    varer.push({ ...r, artnr });
  });

  return { varer, hoppa, kolonnar: kol };
}

/**
 * Del ei importrad i varekort og innkjøpsline.
 *
 * Det som kan sjåast av ein seljar til venstre, det som ikkje kan det til
 * høgre. Skiljet står her, éin stad, slik at det ikkje kan gløymast på ein av
 * dei stadane som skriv til databasen.
 */
function vindexDelImportrad(rad) {
  const vare = {
    artnr: rad.artnr,
    benevning: rad.benevning || "",
    gruppe: rad.gruppe || "",
    enhet: rad.enhet || "stk",
    veilPris: rad.veilPris || 0,
    // Ein artikkel utan lokasjon OG utan saldo er arbeid, frakt eller
    // montering. 363 av dei 788 er det. Dei skal ikkje ut i ei plukkliste og
    // ikkje teljast med i lagerverdien.
    lagervare: Boolean(rad.lokasjon) || Number(rad.saldo) !== 0,
  };
  // Lokasjonen på varekortet er éin per artikkel. Ein import utan lokasjonskolonne
  // skal ikkje nulle han ut, så feltet blir berre sett når det er noko å setje.
  if (rad.lokasjon) vare.lokasjon = rad.lokasjon;
  // Lagerlista frå Bravo har KOSTPRIS, ikkje innkjøpspris — kostpris er
  // innkjøpsprisen med påslaget alt inni. Vi har ikkje noko anna, og utan
  // fallback ville alle 788 artiklane stått med strek i kostpriskolonna
  // rett etter ein vellukka import.
  //
  // Så vi set kostprisen som innkjøpspris med kostfaktor null: talet blir
  // det same som Bravo viser, og det er sant fram til nokon legg inn den
  // verkelege innkjøpsprisen. At det kom den vegen står på dokumentet, så
  // ingen forvekslar det med ein pris frå ein leverandør.
  const fraaBravo = !rad.innkjopspris && !!rad.kostpris;
  const innkjop = {
    artnr: rad.artnr,
    innkjopspris: rad.innkjopspris || rad.kostpris || 0,
    // Ein kostpris frå Bravo er alt i kroner. Ei valuta på den ville gitt
    // ein kurs å gange med, og då blei talet eit heilt anna.
    valuta: fraaBravo ? "NOK" : (rad.valuta || "NOK"),
    kurs: fraaBravo ? 1 : undefined,
    kjelde: fraaBravo ? "bravo" : "innkjop",
    bravoKostpris: rad.kostpris || 0,
  };
  if (innkjop.kurs === undefined) delete innkjop.kurs;
  const post = rad.lokasjon || rad.saldo
    ? { artnr: rad.artnr, lokasjon: rad.lokasjon || "", antall: rad.saldo || 0, type: "telling" }
    : null;
  return { vare, innkjop, post };
}

// ===========================================================================
// ORDRE TREKKER FRÅ LAGERET
// ---------------------------------------------------------------------------
// Dette er funksjonen Bravo gjer i dag: ein stadfesta ordre skal ta varene ut
// av beholdninga.
//
// To ting gjer det vanskelegare enn det høyrest ut som:
//
//   Ein ordre kan bli endra.  Blir den lagra på nytt med ni stolpar i staden
//   for sju, skal det trekkast to til — ikkje ni til. Difor hugsar ordren kva
//   den alt har trekt, og vi fører differansen. Nøyaktig som ei telling.
//
//   Ein ordre kan bli redusert.  Fem stolpar færre er ei rørsle på +5, ikkje
//   ei sletting av den gamle linja. Rørsler blir aldri sletta; ein feil blir
//   retta med ei ny linje, slik ein rettar i eit rekneskap.
// ===========================================================================

/**
 * Kva som skal førast for denne ordren no.
 *
 * `linjer` er delelista slik ho står (kvar med `kode` og `antall`), `alt` er
 * det ordren har trekt frå før, og `varer` er varekortet — brukt til å finne
 * lokasjonen og til å la arbeid, frakt og montering vere i fred.
 *
 * Returnerer rørslene som skal skrivast, og det nye reknestykket som skal
 * lagrast på ordren.
 */
function vindexOrdrerorsler(linjer, alt = {}, varer = {}, val = {}) {
  // Same artikkel kan stå på fleire linjer — ni stolpar delt på to hjørne og
  // sju ende er framleis éin artikkel.
  const onskt = {};
  (linjer || []).forEach((l) => {
    const kode = String(l.kode || "").trim();
    const antall = parseFloat(l.antall) || 0;
    if (!kode || !antall) return;
    const vare = varer[kode];
    // Arbeid, frakt og montering har kostpris, men ingen beholdning. Å trekkje
    // 180 minutt frå eit lager som ikkje finst gir berre støy. Ein samansett vare
    // som ikkje er lagervare, er same artikkel som delane, berre målt annleis, og
    // då er det delane som går ut.
    if (vare && vare.lagervare === false && !(vare.bestarAv || []).length) return;
    onskt[kode] = (onskt[kode] || 0) + antall;
  });

  const rorsler = [];
  const tid = val.tid || new Date().toISOString();
  const ref = val.ref || "";
  // Både det som er nytt og det som er borte. Står ein artikkel i `alt` men
  // ikkje i `onskt`, er han teken av ordren og skal tilbake på lager.
  const kodar = [...new Set([...Object.keys(onskt), ...Object.keys(alt || {})])];

  kodar.forEach((kode) => {
    const skalHaTrekt = onskt[kode] || 0;
    const harTrekt = parseFloat((alt || {})[kode]) || 0;
    const diff = skalHaTrekt - harTrekt;
    if (!diff) return;
    const vare = varer[kode] || {};
    // Ein samansett vare som ikkje er lagervare, har ingen beholdning sjølv.
    // Stykklista seier kor mykje av kvar del som går med til éi eining, og det
    // er delane som blir trekte. 3010 er terrasseplank i m², og 3310 er den
    // same planken i lm: salet av 3010 trekkjer 3310.
    const trekk = vare.lagervare === false && (vare.bestarAv || []).length
      ? vare.bestarAv.map((d) => ({
        artnr: String(d.artnr),
        antall: -Math.round(diff * (parseFloat(d.antall) || 0) * 10000) / 10000,
      }))
      : [{ artnr: kode, antall: -diff }];
    trekk.forEach((t) => rorsler.push({
      artnr: t.artnr,
      // Lokasjonen står på varekortet. Er den ikkje kjend, blir rørsla ståande
      // utan — og då synest det i beholdninga at nokon må seie kvar den kom
      // frå. Det er betre enn å gjette på eit lager.
      lokasjon: (varer[t.artnr] || {}).lokasjon || "",
      antall: t.antall,
      // Bekreftinga skriv ein reservasjon, utleveringa skriv eit uttak. Same
      // reknestykket, to ulike rørsletypar.
      type: val.type || "ordre",
      ref,
      ordreId: val.ordreId || "",
      tid,
    }));
  });

  return { rorsler, trekt: onskt };
}

// ===========================================================================
// PRODUKSJON
// ---------------------------------------------------------------------------
// Strukturvarer blir laga på lager før dei blir selde. Ved produksjon går delane
// ut og ferdigvara inn. Ved salg blir berre ferdigvara trekt, og då røyrer ikkje
// salget delane.
//
// Delane er sjølve lagerartiklane. Er ein del ein strukturvare sjølv, må han
// lagast først, på si eiga produksjonsordre. Difor er det ikkje rekursivt her.
//
// Mangel blir meldt, ikkje blokkert. Det som er laga, er laga, og lageret skal
// vise det. Saldoen kan då gå under null til nokon har telt opp.
// ===========================================================================

/**
 * Rørslene for ein produksjonsordre på `antall` ferdige av `artnr`.
 * `poster` er lagerrørslene, brukt til å sjå at delane finst.
 */
function vindexProduksjonsrorsler(varer, poster, artnr, antall, val = {}) {
  const vare = (varer || {})[String(artnr)];
  const n = parseFloat(antall) || 0;
  const ut = { rorsler: [], mangel: [], feil: null };
  if (!vare || !(vare.bestarAv || []).length) {
    ut.feil = "Varen har ingen stykkliste, så den kan ikke lages på lager.";
    return ut;
  }
  if (vare.lagervare === false) {
    ut.feil = "Varen er ikke lagervare. Salget trekker delene direkte, så det er ingenting å lage på lager.";
    return ut;
  }
  if (!(n > 0)) {
    ut.feil = "Antallet må være større enn null.";
    return ut;
  }
  const tid = val.tid || new Date().toISOString();
  const ref = val.ref || "Produksjon " + tid.slice(0, 10);

  ut.rorsler.push({
    artnr: String(artnr), lokasjon: val.lokasjon || vare.lokasjon || "",
    antall: n, type: "produksjon", ref, tid,
  });
  vare.bestarAv.forEach((d) => {
    const del = (varer || {})[String(d.artnr)] || {};
    const trengs = Math.round((parseFloat(d.antall) || 0) * n * 10000) / 10000;
    const har = vindexLagersaldo(poster, d.artnr);
    if (har < trengs) ut.mangel.push({ artnr: String(d.artnr), trengs, har });
    ut.rorsler.push({
      artnr: String(d.artnr), lokasjon: del.lokasjon || "",
      antall: -trengs, type: "produksjon", ref, tid,
    });
  });
  return ut;
}

// ===========================================================================
// STRUKTURVARER — STYKKLISTA
// ---------------------------------------------------------------------------
// Lagerverdi-rapporten har ingen stykklistekolonne, så importen av varelista
// fekk aldri vite kva ein samansett vare består av. Strukturutskrifta har det,
// og ho har same eigenskapen som lagerlista: ho kontrollerer seg sjølv.
//
//     antall x kostpris = sum          på kvar komponentline
//     summen av linjene = totalen      som står nedst i strukturen
//
// Begge blir rekna, og begge blir viste. Ei stykkliste som er lesen feil gir
// feil kostpris på ei ferdigvare, og det er eit tal nokon prisar etter.
// ===========================================================================

/**
 * Tal frå strukturutskrifta.
 *
 * Her er formatet blanda med vilje: komponentane står med punktum som desimal
 * («43.4497»), medan totalen står med komma («2154,1737»). Begge finst i same
 * dokument, så regelen må vere eintydig: det SISTE skiljeteiknet er desimalen,
 * og mellomrom er tusenskilje.
 *
 * Eg brukte ikkje vindexTal her. Den gjettar at eit punktum følgt av tre
 * siffer er eit tusenskilje — rett for «1.234», gale for «43.449».
 */
function vindexStrukturtal(verdi) {
  if (typeof verdi === "number") return verdi;
  const raa = String(verdi == null ? "" : verdi).replace(/[\s ]/g, "");
  if (!raa) return null;
  const sisteKomma = raa.lastIndexOf(",");
  const sistePunkt = raa.lastIndexOf(".");
  let reint;
  if (sisteKomma > sistePunkt) {
    reint = raa.replace(/\./g, "").replace(",", ".");
  } else if (sistePunkt > -1) {
    reint = raa.replace(/,/g, "");
  } else {
    reint = raa;
  }
  const t = parseFloat(reint);
  return Number.isFinite(t) ? t : null;
}

const VINDEX_STRUKTUR_HOVUD = /^\s*Strukturnr\.?\s*:?\s*([0-9A-Za-zÆØÅæøå\-]+)\s*,?\s*(.*)$/i;
const VINDEX_STRUKTUR_TOTAL = /^\s*Total\s+Kostpris.*?:?\s*([\d\s.,]+)\s*$/i;
// Den nye utskrifta skriv totalen som «Materialkostnader».
const VINDEX_STRUKTUR_MATERIAL = /^\s*Materialkostnader\s+([\d\s.,]+)\s*$/i;
// Sidefoten «15.09.2026 19:31 Side 4 av 717» ser ut som ei komponentlinje, men er det ikkje.
const VINDEX_STRUKTUR_SIDE = /\bSide \d+ av \d+\s*$/;

/**
 * Les strukturutskrifta.
 *
 * Komponentlinene blir lesne BAKFRÅ: dei tre siste orda er antall, kostpris og
 * sum, det første er artikkelnummeret, og alt imellom er benevninga. Det er
 * den einaste måten som held når benevninga inneheld mellomrom — og det gjer
 * ho alltid («A27 U Profil 26x24 for panel»).
 */
function vindexStrukturrader(tekst) {
  const linjer = String(tekst || "").replace(/\r\n?/g, "\n").split("\n");
  const strukturar = [];
  const hoppa = [];
  let no_ = null;

  const lukk = () => {
    if (!no_) return;
    // Opsjonslinjer er valfrie, så dei er ikkje med i summen. Bravo tek med éin av
    // dei i totalen når fleire er merkte, og vi veit ikkje kva for éin.
    no_.rekna = Math.round(no_.delar.reduce((s, d) => s + (d.opsjon ? 0 : d.sum || 0), 0) * 10000) / 10000;
    strukturar.push(no_);
    no_ = null;
  };

  linjer.forEach((raa, i) => {
    // Mellomrom og tabulatorar frå PDF-kopiering blir eitt mellomrom, så mønstera treff.
    const linje = raa.replace(/\s+/g, " ").trim();
    if (!linje.trim()) return;

    const hovud = linje.match(VINDEX_STRUKTUR_HOVUD);
    if (hovud) {
      lukk();
      no_ = { artnr: hovud[1].trim(), benevning: (hovud[2] || "").trim(), delar: [], oppgitt: null };
      return;
    }

    const total = linje.match(VINDEX_STRUKTUR_TOTAL);
    if (total && no_) {
      no_.oppgitt = vindexStrukturtal(total[1]);
      lukk();
      return;
    }

    if (!no_) return;
    if (VINDEX_STRUKTUR_SIDE.test(linje)) return;

    const material = linje.match(VINDEX_STRUKTUR_MATERIAL);
    if (material) {
      if (no_.oppgitt == null) no_.oppgitt = vindexStrukturtal(material[1]);
      return;
    }

    const bitar = linje.trim().split(/\s+/);
    // Ei komponentlinje tek med artikkelnummeret først. Det andre er etikettar
    // («Lønnskostnad»), «INGEN Ikke valgt», og parentesane rundt understrukturar.
    // Ingen av dei er data, så dei blir ikkje meldt som hoppa over.
    if (!/^[0-9]/.test(bitar[0])) return;
    // Datoen i sidefoten («04.12.2026 14:20 Side 1 av 689») er ikkje ein artikkel.
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(bitar[0])) return;
    // «4503, Stakitt …» er ei oppramsing i «Brukes av art.nr.», og «1 stk.
    // Strukturen understrukturer» er ei forklaring. Ingen av dei er komponentar.
    if (bitar[0].endsWith(",") || /Strukturen\s+understrukturer/.test(linje)) return;

    // Opsjonslinjene har eit flagg til slutt: «… 17.6432 1». Flagget er ikkje ein pris.
    let opsjon = false;
    if (bitar.length > 2 && /^\d$/.test(bitar[bitar.length - 1]) && /\.\d+$/.test(bitar[bitar.length - 2])) {
      opsjon = true;
      bitar.pop();
    }

    // Understrukturar har ei stjerne etter antalet («1.0000*»). Stjerna er ikkje tal.
    // Bakfrå: sum, kostpris, antall — så mange av dei som faktisk er tal.
    const tal = [];
    let j = bitar.length - 1;
    while (j > 0 && tal.length < 3 && /^[\d.,]+\*?$/.test(bitar[j])) {
      tal.unshift(vindexStrukturtal(bitar[j].replace("*", "")));
      j--;
    }
    if (!tal.length) {
      hoppa.push({ linje: i + 1, tekst: linje.trim().slice(0, 80) });
      return;
    }

    const [antall, kostpris, sum] =
      tal.length >= 3 ? tal : tal.length === 2 ? [tal[0], tal[1], null] : [tal[0], null, null];

    no_.delar.push({
      artnr: bitar[0],
      benevning: bitar.slice(1, j + 1).join(" "),
      antall,
      kostpris,
      // Står ikkje summen der, reknar vi han — men berre når vi har begge ledda.
      sum: sum != null ? sum : kostpris != null ? Math.round(antall * kostpris * 10000) / 10000 : null,
      // Går lina opp? Ei line som ikkje gjer det er lesen feil, eller så er
      // kostprisen endra sidan utskrifta blei laga.
      stemmer: sum == null || kostpris == null
        ? null
        : Math.abs(antall * kostpris - sum) <= Math.max(0.005, Math.abs(sum) * 0.0005),
      opsjon,
    });
  });

  lukk();

  strukturar.forEach((st) => {
    st.stemmer = st.oppgitt == null
      ? null
      : Math.abs(st.rekna - st.oppgitt) <= Math.max(0.01, Math.abs(st.oppgitt) * 0.0005);
  });

  return { strukturar, hoppa };
}

/**
 * Same del på fleire linjer i ei struktur blir éi linje med summert antal. Bravo
 * summerer linjene i totalen, så kostprisen og lagertrekket blir det same, men
 * stykklista blir lettare å lese.
 */
function vindexSlaaSammen(delar) {
  const sum = new Map();
  for (const d of delar) {
    const artnr = String(d.artnr);
    sum.set(artnr, (sum.get(artnr) || 0) + Number(d.antall));
  }
  return [...sum].map(([artnr, antall]) => ({ artnr, antall: Math.round(antall * 10000) / 10000 }));
}

/** Det som skal lagrast på varekortet. Berre artnr og antal — kostprisen blir rekna. */
function vindexStrukturTilVare(struktur) {
  return {
    artnr: struktur.artnr,
    strukturvare: true,
    // Kostprisen blir ikkje lagra. Den er summen av delane, og delane har sine
    // eigne innkjøpsprisar som endrar seg. Eit frose tal her ville sagt at ei
    // ferdigvare kostar det same i fjor som i år.
    // Opsjonar blir ikkje lagde inn før nokon har valt dei.
    bestarAv: vindexSlaaSammen(
      struktur.delar.filter((d) => d.artnr && d.antall && !d.opsjon)
    ),
  };
}

// ===========================================================================
// Tollopplysningar og transportvekt
// ---------------------------------------------------------------------------
// HS6, opprinnelse og kategori ligg på kvar artikkel. Kjelda er Magnus sin
// Excel-fil, fanen «VinPro importutkast». Nettovekt blir registrert på artikkelen
// per salgsenhet, og bruttovekta kjem ved pakking. Ein artikkel med opprinnelse
// «NO/CN» må få valt landet på ordrelinja før tollopplysningane kan reknast.
//
// Dette er rekneregler og inndatakontroll. Kva HS-nummer som er rett, må Tolletaten
// eller Bring stadfeste. Det blir aldri gjetta her.
// ===========================================================================

/** Kategoriane frå Excel-fila, i same skrivemåte. */
const VINDEX_KATEGORIAR = ["Salgsvare", "Produksjon", "Pris/justering", "Emballasje", "Tjeneste", "Annet", "Intern"];

/** Dei seks første sifra i HS-nummeret. Transportøren og tollen treng ikkje meir. */
function vindexHS6(hs8) {
  const siffer = String(hs8 ?? "").replace(/\D/g, "");
  return siffer.length >= 6 ? siffer.slice(0, 6) : "";
}

const vindexRund3 = (n) => Math.round(n * 1000) / 1000;

/** Artiklane som kart, uansett om varelista er ei liste eller eit objekt. */
function vindexVarekart(varer) {
  return Array.isArray(varer)
    ? Object.fromEntries(varer.map((v) => [String(v.artnr), v]))
    : (varer || {});
}

/**
 * Tollrader for ei ordre: linjene grupperte på HS6 og opprinnelse.
 *
 * Ei linje som ikkje kan teljast, blir ikkje hoppa over stille. Ho kjem i `mangler`
 * med grunnen. Ein sending med vekt som ser rett ut men manglar ei linje, er verre
 * enn ein sending som blir stoppa.
 */
function vindexTollRader(linjer, varer) {
  const vk = vindexVarekart(varer);
  const grupper = {};
  const mangler = [];
  (linjer || []).forEach((l) => {
    const artnr = String(l.kode ?? l.artnr ?? "");
    const antall = parseFloat(l.antall) || 0;
    if (!antall) return;
    const v = vk[artnr];
    if (!v) { mangler.push({ artnr, benevning: "", arsak: "finst ikkje i varelista" }); return; }
    const benevning = v.benevning || "";
    const hs6 = vindexHS6(v.hs6);
    const opr = String(v.opprinnelse || "").trim().toUpperCase();
    const nettovekt = parseFloat(v.nettovekt);
    if (!hs6) { mangler.push({ artnr, benevning, arsak: "mangler HS6" }); return; }
    if (!opr) { mangler.push({ artnr, benevning, arsak: "mangler opprinnelse" }); return; }
    if (opr.includes("/")) { mangler.push({ artnr, benevning, arsak: `velg opprinnelse (${opr}) på ordrelinja` }); return; }
    if (!(nettovekt > 0)) { mangler.push({ artnr, benevning, arsak: "mangler nettovekt" }); return; }
    const nokkel = `${hs6}|${opr}`;
    const g = grupper[nokkel] = grupper[nokkel] || { hs6, opprinnelse: opr, nettovekt: 0, vareverdi: 0, artiklar: [] };
    g.nettovekt += antall * nettovekt;
    g.vareverdi += parseFloat(l.vareverdi) || 0;
    if (!g.artiklar.includes(artnr)) g.artiklar.push(artnr);
  });
  const rader = Object.values(grupper).map((g) => ({
    ...g,
    nettovekt: vindexRund3(g.nettovekt),
    vareverdi: Math.round(g.vareverdi * 10000) / 10000,
  }));
  return { rader, mangler };
}

/**
 * Fordeler bruttovekta på tollradene. Emballasjen (brutto minus netto) blir fordelt etter
 * nettovekt, så ei rad med dobbel nettovekt får dobbel emballasje. Summen blir alltid lik
 * bruttovekta, sidan siste rad tek det som er att etter avrundinga.
 *
 * Om fordelinga godtek transportøren ved blanda paller, må sjekkast mot Brings krav.
 */
function vindexFordelBrutto(rader, brutto) {
  const b = parseFloat(brutto) || 0;
  if (!rader || !rader.length) return { rader: [], feil: "Ingen tollrader å fordele på." };
  const netto = rader.reduce((n, r) => n + r.nettovekt, 0);
  if (!(netto > 0)) return { rader: rader.map((r) => ({ ...r, bruttovekt: 0 })), feil: "Nettovekta er null." };
  if (b < netto) {
    return {
      rader: rader.map((r) => ({ ...r, bruttovekt: 0 })),
      feil: `Bruttovekta (${vindexRund3(b)} kg) er mindre enn nettovekta (${vindexRund3(netto)} kg).`,
    };
  }
  const emballasje = b - netto;
  let sum = 0;
  const ut = rader.map((r, i) => {
    const bv = i === rader.length - 1
      ? vindexRund3(b - sum)
      : vindexRund3(r.nettovekt + (emballasje * r.nettovekt) / netto);
    sum += bv;
    return { ...r, bruttovekt: bv };
  });
  return { rader: ut, feil: null };
}

// -- Import fra VinPro-fanen i Magnus sin Excel -----------------------------------
// Limt inn som tekst, med tabulator mellom kolonnene (slik Excel kopierer). Kolonnene blir
// funne på overskrifta. Manglar overskrifta, blir rekkjefølgja i fanen brukt.

const VINDEX_VINPRO_KOLONNAR = [
  "Vindex art.nr.", "Varenavn", "Salgsenhet", "Type", "HS6", "OPPRINNELSE ISO2",
  "Importklar HS+land?", "Nettovekt (valgfri)", "Vektmodell (valgfri)", "Tollvarebeskrivelse (forslag)",
];

/** Tekst frå Excel om til rader. Kvar rad får `feil` når noko ikkje kan brukast. */
function vindexLesVinpro(tekst) {
  const linjer = String(tekst || "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!linjer.length) return [];
  const del = (l) => (l.includes("\t") ? l.split("\t") : l.split(";")).map((c) => c.trim());
  // Overskrifta blir kjend att sjølv om mellomrom, punktum eller store/små bokstavar er
  // ulike (til dømes «Vindexart.nr.»). Kvar kjend overskrift blir sett til sitt eige namn.
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9æøå]/g, "");
  const kanonisk = (c) => VINDEX_VINPRO_KOLONNAR.find((k) => norm(k) === norm(c)) || c;
  let kol = VINDEX_VINPRO_KOLONNAR;
  let start = 0;
  const forste = del(linjer[0]);
  if (forste.some((c) => norm(c) === norm("Vindex art.nr."))) {
    kol = forste.map(kanonisk);
    start = 1;
  }
  const pos = (navn) => kol.indexOf(navn);
  return linjer.slice(start).map((linje) => {
    const c = del(linje);
    const felt = (navn) => (pos(navn) >= 0 ? (c[pos(navn)] ?? "") : "");
    const artnr = felt("Vindex art.nr.").replace(/\s+/g, "");
    const rad = {
      artnr,
      benevning: felt("Varenavn"),
      enhet: felt("Salgsenhet"),
      kategori: felt("Type"),
      hs6: felt("HS6").replace(/\s+/g, ""),
      opprinnelse: felt("OPPRINNELSE ISO2").toUpperCase(),
      importklar: felt("Importklar HS+land?"),
      nettovekt: felt("Nettovekt (valgfri)").replace(",", "."),
      vektmodell: felt("Vektmodell (valgfri)"),
      tollbeskrivelse: felt("Tollvarebeskrivelse (forslag)"),
    };
    const feil = [];
    if (!artnr) feil.push("manglar artikkelnummer");
    if (rad.kategori && !VINDEX_KATEGORIAR.includes(rad.kategori)) feil.push(`ukjend type «${rad.kategori}»`);
    if (rad.hs6 && !/^\d{6}$/.test(rad.hs6)) feil.push("HS6 må ha seks siffer");
    if (rad.opprinnelse && !/^[A-Z]{2}(\/[A-Z]{2})?$/.test(rad.opprinnelse)) feil.push("opprinnelse må vere landkode, til dømes NO eller NO/CN");
    if (rad.nettovekt !== "" && !(parseFloat(rad.nettovekt) >= 0)) feil.push("nettovekta er ikkje eit tal");
    return { ...rad, nettovekt: rad.nettovekt === "" ? null : parseFloat(rad.nettovekt), feil };
  });
}

/**
 * Førehandsvisninga av importen. Ingen data blir skrivne her.
 *
 * Felt som er tomme i Excel, blir ikkje overskrivne. Ein nettovekt som er skriven inn
 * i Vindex, blir då ståande, sjølv om Excel-fila ikkje har tal for han.
 */
function vindexForhandsvisImport(rader, varer) {
  const vk = vindexVarekart(varer);
  const endringar = [];
  const feil = [];
  const ukjende = [];
  const sett = new Set();
  (rader || []).forEach((r) => {
    if (!r.artnr) return;
    if (sett.has(r.artnr)) { feil.push({ artnr: r.artnr, feil: ["står to gonger i limt tekst"] }); return; }
    sett.add(r.artnr);
    if (r.feil && r.feil.length) { feil.push({ artnr: r.artnr, feil: r.feil }); return; }
    const v = vk[r.artnr];
    if (!v) { ukjende.push({ artnr: r.artnr, benevning: r.benevning }); return; }
    const nye = {
      kategori: r.kategori,
      hs6: r.hs6,
      opprinnelse: r.opprinnelse,
      nettovekt: r.nettovekt,
      vektmodell: r.vektmodell,
      tollbeskrivelse: r.tollbeskrivelse,
    };
    const endra = {};
    Object.entries(nye).forEach(([felt, ny]) => {
      if (ny === "" || ny === null || ny === undefined) return;
      const gammal = v[felt] ?? "";
      if (String(gammal) !== String(ny)) endra[felt] = { fra: gammal, til: ny };
    });
    if (Object.keys(endra).length) endringar.push({ artnr: r.artnr, benevning: v.benevning || "", endra });
  });
  const utanFil = Object.keys(vk)
    .filter((a) => !sett.has(a))
    .map((a) => ({ artnr: a, benevning: (vk[a] || {}).benevning || "" }));
  return { endringar, feil, ukjende, utanFil };
}

/**
 * Alt som trengst for tollutskrifta av ei ordre: varelinjene med HS6, opprinnelse og nettovekt,
 * tollradene og manglane. `valg` er opprinnelsen som er valt på ordrelinja for artiklar med
 * «NO/CN». Vanleg utskrift av ordra blir ikkje endra av dette.
 */
function vindexTollUtskrift(linjer, varer, valg = {}) {
  const vk = { ...vindexVarekart(varer) };
  Object.entries(valg || {}).forEach(([artnr, opr]) => {
    if (vk[artnr]) vk[artnr] = { ...vk[artnr], opprinnelse: String(opr).toUpperCase() };
  });
  const varelinjer = (linjer || [])
    .filter((l) => (parseFloat(l.antall) || 0) > 0)
    .map((l) => {
      const artnr = String(l.kode ?? l.artnr ?? "");
      const v = vk[artnr] || {};
      const antall = parseFloat(l.antall) || 0;
      return {
        artnr,
        navn: l.navn || v.benevning || "",
        antall,
        hs6: vindexHS6(v.hs6),
        opprinnelse: String(v.opprinnelse || "").toUpperCase(),
        nettovekt: vindexRund3(antall * (parseFloat(v.nettovekt) || 0)),
        vareverdi: Math.round((parseFloat(l.pris) || 0) * antall * 10000) / 10000,
      };
    });
  const { rader, mangler } = vindexTollRader(linjer, vk);
  return {
    linjer: varelinjer,
    rader,
    mangler,
    netto: vindexRund3(rader.reduce((n, r) => n + r.nettovekt, 0)),
    vareverdi: Math.round(varelinjer.reduce((n, l) => n + l.vareverdi, 0) * 10000) / 10000,
  };
}

// ===========================================================================
// Lister for lokasjon, enhet og artikkelgruppe
// ---------------------------------------------------------------------------
// Listene ligg i settings/lister. Er dokumentet ikkje laga enno, blir standardlista
// her brukt. Artiklar utan lokasjon forblir utan lokasjon: ingen blir sett automatisk.
// Berre admin legg til nye verdiar.
// ===========================================================================

const VINDEX_LISTER_STANDARD = {
  lokasjoner: ["1a2", "2box", "Embalasje", "Lager", "Lager 1", "Lager 2", "Lager 3",
    "Lager inne", "Lager ute", "Seksjoner", "Stavik", "Vindex inne", "Vindex ute"],
  enheter: ["STK", "M", "M2", "SET", "MM", "MIN"],
  grupper: [
    { nr: "1", navn: "Vindex-Gjerde" },
    { nr: "2", navn: "Vindex Sprosser" },
    { nr: "3", navn: "Vindex-Skodder" },
    { nr: "4", navn: "Terrassegulv" },
    { nr: "5", navn: "Varmepumpehus" },
    { nr: "6", navn: "Belysning" },
    { nr: "7", navn: "Espalier" },
    { nr: "8", navn: "Tjenester" },
    { nr: "9", navn: "Konteinere" },
    { nr: "10", navn: "Monteringsmateriell Diverse" },
    { nr: "13", navn: "Seksjonsgjerde" },
    { nr: "14", navn: "Glass VGB" },
    { nr: "15", navn: "Emballasje" },
    { nr: "16", navn: "Ekstern Produksjon" },
    { nr: "17", navn: "Skruer og fitting" },
    { nr: "81", navn: "Selgermontert" },
    { nr: "AVRUND", navn: "Øresavrunding" },
  ],
};

/** Listene som gjeld: det som er lagra, eller standardlista der dokumentet manglar. */
function vindexListerMed(lagret) {
  const l = lagret || {};
  return {
    lokasjoner: Array.isArray(l.lokasjoner) ? l.lokasjoner : VINDEX_LISTER_STANDARD.lokasjoner,
    enheter: Array.isArray(l.enheter) ? l.enheter : VINDEX_LISTER_STANDARD.enheter,
    grupper: Array.isArray(l.grupper) ? l.grupper : VINDEX_LISTER_STANDARD.grupper,
  };
}

/**
 * Legg til ein verdi i ei liste. Tomme verdiar og verdiar som finst frå før (utan omsyn til
 * store og små bokstavar) blir avviste, så lista ikkje får to skrivemåtar av same verdi.
 */
function vindexLeggTil(liste, verdi) {
  const ny = String(verdi ?? "").trim();
  if (!ny) return { liste, feil: "Skriv inn ein verdi." };
  if ((liste || []).some((x) => String(x).trim().toLowerCase() === ny.toLowerCase())) {
    return { liste, feil: `«${ny}» finst allereie.` };
  }
  return { liste: [...(liste || []), ny], feil: null };
}
