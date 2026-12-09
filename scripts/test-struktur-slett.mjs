// Tester for hvilke varekort som blir sletta når ei ny strukturliste blir lagt inn.
// Køyr: node scripts/test-struktur-slett.mjs
import fs from "node:fs";
import vm from "node:vm";

const kjelde = fs.readFileSync("js/lager.js", "utf8").replace(/^export /gm, "");
const { fjernesRaa, erStruktur, lesStruktur, ugyldige, tilVare, byggSnapshot, postar, reserver, lagersaldo, harLager, delOpp, krevStad, stadfestast } = vm.runInNewContext(
  kjelde + ";({ fjernesRaa: vindexStrukturFjernes, erStruktur: vindexErStrukturvare, lesStruktur: vindexStrukturrader, ugyldige: vindexUgyldigeStrukturar, tilVare: vindexStrukturTilVare, byggSnapshot: vindexByggSnapshot, postar: vindexSnapshotPostar, reserver: vindexReservert, lagersaldo: vindexLagersaldo, harLager: vindexHarLager, delOpp: vindexDelOpp, krevStad: vindexKrevStadfesting, stadfestast: vindexSlettingStadfestast })",
  { console }
);
// Dei eldre testane har ingen lagerpostar og ingen kostpriser: då er det ingen lager å ta vare på.
const fjernes = (varer, nye, poster = [], kostprisFor = () => 0) => fjernesRaa(varer, nye, poster, kostprisFor);

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const rett = JSON.stringify(fekk) === JSON.stringify(venta);
  if (rett) ok++; else { feil++; console.log(`  ✗ ${namn}: fekk ${JSON.stringify(fekk)}, venta ${JSON.stringify(venta)}`); }
};

const struktur = (artnr, delar) => ({ artnr, delar: delar.map((d) => ({ artnr: d })) });

console.log("ERSTATT STRUKTURLISTA");
{
  const varer = [
    { artnr: "3149", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 2 }] },   // står i ny lista: beholdes
    { artnr: "3150", bestarAv: [{ artnr: "3030", antall: 1 }] },                         // fjernet av Magnus: slettes
    { artnr: "3151", strukturvare: true },                                               // flagg uten stykkliste: slettes
    { artnr: "3152", strukturvare: true, bestarAv: [] },                                 // alle delane er opsjonar: slettes
    { artnr: "3030", lagervare: true },                                                  // vanleg vare: ikkje struktur
    { artnr: "3160", bestarAv: [], strukturvare: false },                                // tom, ikkje struktur
    { artnr: 3170, strukturvare: true },                                                 // tal, ikkje tekst: slettes
  ];
  const ny = [struktur("3149", ["3030"])];
  const r = fjernes(varer, ny);
  p("slettes: ikkje-nye strukturar, utan dei som står i ny lista", r.slettes, ["3150", "3151", "3152", "3170"]);
  p("beholdes: ingen her", r.beholdes, []);
}

console.log("DEL I NY STRUKTUR BLIR STÅANDE");
{
  const varer = [
    { artnr: "4001", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 1 }] },   // gammal struktur som no er del i ny
    { artnr: "4002", strukturvare: true },                                               // gammal struktur, ikkje brukt
  ];
  const ny = [struktur("5000", ["4001", "3030"])];
  const r = fjernes(varer, ny);
  p("4001 blir ståande fordi ny struktur 5000 bruker han", r.beholdes, ["4001"]);
  p("4002 blir sletta", r.slettes, ["4002"]);
}

console.log("TOM LISTE");
{
  const varer = [{ artnr: "3150", strukturvare: true }, { artnr: "3030" }];
  const r = fjernes(varer, []);
  p("utan ny liste blir alle strukturar slettes", r.slettes, ["3150"]);
}

console.log("ERSTATT-SJEKK AV FLAGG");
{
  p("flagg alene gjer ein struktur", erStruktur({ strukturvare: true }), true);
  p("stykkliste alene gjer ein struktur", erStruktur({ bestarAv: [{ artnr: "1", antall: 1 }] }), true);
  p("ingen av delane gjer det ikkje", erStruktur({}), false);
}

console.log("SIDEFOT FRÅ PDF-KOPIERING");
{
  // Sidefoten må ikkje bli ei komponentlinje, uansett kva mellomrom PDF-en gir.
  for (const [namn, foot] of [
    ["vanleg", "04.12.2026 14:20 Side 1 av 689"],
    ["tabulator", "04.12.2026\t14:20\tSide 1 av\t689"],
    ["dobbel mellomrom", "04.12.2026  14:20  Side 1 av  689"],
    ["NBSP", "04.12.2026 14:20 Side 1 av 689"],
  ]) {
    const r = lesStruktur(`Strukturnr: 3149, Robotklipperhus\n3030 Arbeidskost Pris per minutt 180.0000 8.3000 1494.0000\n${foot}\n`);
    p(`${namn}: sidefoten blir ikkje del`, r.strukturar[0].delar.map((d) => d.artnr), ["3030"]);
  }
  const hovud = lesStruktur("Strukturnr:\t3149,\tRobotklipperhus\n3030 Arbeidskost 180.0000 8.3000 1494.0000\n");
  p("overskrift med tabulator gir rett artnr", hovud.strukturar[0].artnr, "3149");
}

console.log("UGYLDIGE ARTIKKELNUMMER");
{
  p("«.» er ugyldig", ugyldige([{ artnr: "." }]).length, 1);
  p("«..» er ugyldig", ugyldige([{ artnr: ".." }]).length, 1);
  p("tom er ugyldig", ugyldige([{ artnr: "" }]).length, 1);
  p("3149 er gyldig", ugyldige([{ artnr: "3149" }]).length, 0);
  p("A27 er gyldig", ugyldige([{ artnr: "A27" }]).length, 0);
}

console.log("SAMME DEL FLERE GANGER");
{
  const s = {
    artnr: "7300",
    delar: [
      { artnr: "3030", antall: 15 },
      { artnr: "3141", antall: 0.78 },
      { artnr: "3141", antall: 1.46 },
      { artnr: "3141", antall: 0.5, opsjon: true },   // opsjon blir ikkje lagt inn
    ],
  };
  const v = tilVare(s);
  p("3141 blir éi linje med summert antal", v.bestarAv, [{ artnr: "3030", antall: 15 }, { artnr: "3141", antall: 2.24 }]);
  p("delane blir ikkje endra når dei er ulike", tilVare({ artnr: "1", delar: [{ artnr: "2", antall: 1 }, { artnr: "3", antall: 2 }] }).bestarAv,
    [{ artnr: "2", antall: 1 }, { artnr: "3", antall: 2 }]);
  p("flyttal blir avrunda, ingen 2,2399999", tilVare({ artnr: "1", delar: [{ artnr: "2", antall: 0.1 }, { artnr: "2", antall: 0.2 }] }).bestarAv,
    [{ artnr: "2", antall: 0.3 }]);
}

console.log("LAGER SKAL IKKJE SLETTAST");
{
  const varer = [
    { artnr: "9100L", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 2 }] },   // har lager: nullstilles
    { artnr: "9101L", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 1 }] },   // berre reservert: nullstilles
    { artnr: "9102", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 1 }] },    // inn og ut igjen: null, slettes
    { artnr: "9103", strukturvare: true },                                               // lager på annan artikkel tel ikkje
    { artnr: "3030", lagervare: true, kostpris: 10 },
  ];
  const poster = [
    { artnr: "9100L", antall: 3, lokasjon: "A1" },
    { artnr: "9101L", antall: -1, type: "reservert" },
    { artnr: "9102", antall: 4 },
    { artnr: "9102", antall: -4 },
    { artnr: "3030", antall: 50 },
  ];
  const r = fjernes(varer, [], poster);
  p("9100L med lager blir ikkje sletta", r.slettes.includes("9100L"), false);
  p("9100L og 9101L blir nullstilt", r.nullstilles.map((n) => n.artnr), ["9100L", "9101L"]);
  p("9102 utan saldo og 9103 utan lager blir sletta", r.slettes, ["9102", "9103"]);
  p("nullstilt varekort er ikkje struktur lenger", erStruktur({ strukturvare: false, bestarAv: [] }), false);
}

console.log("KOSTPRISEN BLIR SATT FAST");
{
  // Kostprisen til delane kjem frå innkjøpet (kostprisFor), ikkje frå varekortet.
  const innkjop = { "3030": 10, "3031": 4 };
  const varer = [
    { artnr: "9110", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 2 }, { artnr: "3031", antall: 0.5 }] },
    { artnr: "3030" },
    { artnr: "3031" },
  ];
  const r = fjernes(varer, [], [{ artnr: "9110", antall: 1 }], (a) => innkjop[String(a)] || 0);
  p("9110 får fast kostpris 2·10 + 0,5·4 = 22", r.nullstilles, [{ artnr: "9110", kostpris: 22 }]);
  p("ingen del har kostpris: 0", fjernes(varer, [], [{ artnr: "9110", antall: 1 }]).nullstilles, [{ artnr: "9110", kostpris: 0 }]);
}

console.log("STRUKTUR MED LAGER SOM ER DEL I NY STRUKTUR");
{
  const varer = [{ artnr: "4003", strukturvare: true, bestarAv: [{ artnr: "3030", antall: 1 }] }];
  const poster = [{ artnr: "4003", antall: 5 }];
  const r = fjernes(varer, [struktur("5000", ["4003"])], poster);
  p("4003 blir ståande som del", r.beholdes, ["4003"]);
  p("…og blir ikkje nullstilt", r.nullstilles, []);
  p("…og ikkje sletta", r.slettes, []);
}

console.log("MANGLANDE LAGERJOURNAL OG KOSTPRIS");
{
  const kasta = (f) => { try { f(); return false; } catch { return true; } };
  p("utan lagerpostar stoppar funksjonen", kasta(() => fjernesRaa([{ artnr: "1", strukturvare: true }], [], undefined, () => 0)), true);
  p("utan kostprisFor stoppar funksjonen", kasta(() => fjernesRaa([{ artnr: "1", strukturvare: true }], [], [], undefined)), true);
}

console.log("SNAPSHOT BEVARAR RESERVASJONAR");
{
  const poster = [
    { artnr: "4003", antall: 1, tid: "2026-10-01T10:00:00Z" },
    { artnr: "4003", antall: -1, tid: "2026-10-02T10:00:00Z" },
    { artnr: "4003", antall: -2, type: "reservert", tid: "2026-10-20T10:00:00Z" },   // open før snapshot
    { artnr: "5000", antall: 4, tid: "2026-10-03T10:00:00Z" },
  ];
  const snap = byggSnapshot(poster, "2026-11-01T00:00:00Z");
  const etter = [...postar(snap), { artnr: "5000", antall: 1, tid: "2026-11-02T00:00:00Z" }];
  p("reservasjon før snapshot står att i grunnlaget", reserver(etter, "4003"), 2);
  p("saldo etter snapshot er uendra", lagersaldo(etter, "4003"), 0);
  p("4003 har lager sidan reservasjonen er open", harLager(etter, "4003"), true);
  p("snapshot gir same svar som full journal", harLager(etter, "4003"), harLager(poster, "4003"));
  p("saldo på 5000 er frå snapshot og etterpå", lagersaldo(etter, "5000"), 5);
  const frigjort = [...etter, { artnr: "4003", antall: 2, type: "reservert", tid: "2026-11-03T00:00:00Z" }];
  p("frigjeving etter snapshot tek reservasjonen bort", harLager(frigjort, "4003"), false);
  p("…og reservert er null", reserver(frigjort, "4003"), 0);
}

console.log("SAMANSETT VARE UTAN LAGERVARE HAR LAGER PÅ DELANE");
{
  // 3010 blir ikkje rørt, for rørslene står på 3310 (sjå vindexOrdrerorsler).
  const varer = [
    { artnr: "3010", strukturvare: true, lagervare: false, bestarAv: [{ artnr: "3310", antall: 6.55 }] },
    { artnr: "3311", strukturvare: true, lagervare: false, bestarAv: [{ artnr: "3312", antall: 1 }] },   // kjede
    { artnr: "3312", lagervare: true },
    { artnr: "3320", strukturvare: true, lagervare: false, bestarAv: [{ artnr: "3321", antall: 2 }] },   // ingen lager
    { artnr: "3321", lagervare: true },
    { artnr: "3310", lagervare: true },
  ];
  const poster = [
    { artnr: "3310", antall: -78.6, type: "reservert", tid: "2026-12-01T10:00:00Z" },
    { artnr: "3312", antall: -1, type: "reservert", tid: "2026-12-01T10:00:00Z" },
  ];
  const r = fjernes(varer, [], poster);
  p("3010 står urørt (bunde)", r.bunde.includes("3010"), true);
  p("3311 står urørt via kjeda til 3312", r.bunde.includes("3311"), true);
  p("3320 utan lager på delane blir sletta", r.slettes, ["3320"]);
  p("bunde blir ikkje sletta eller nullstilt", [...r.slettes, ...r.nullstilles.map((n) => n.artnr)].some((a) => a === "3010" || a === "3311"), false);
}

console.log("REKNESKAPSRADER FRÅ GRUNNLAGET ER MERKTE");
{
  const snap = byggSnapshot([{ artnr: "4003", antall: -2, type: "reservert" }], "2026-12-01T00:00:00Z");
  const rader = postar(snap);
  p("reservasjonsrada frå grunnlaget er merkt", rader.every((x) => x.type !== "reservert" || x.fraGrunnlag === true), true);
}

console.log("DELAR UNDER EIN BUNDE-VARE BLIR STÅANDE");
{
  // A1 står att, og då må stykklista hans sin struktur P1 òg stå att. Ellers peikar A1 på eit sletta kort.
  const varer = [
    { artnr: "A1", strukturvare: true, lagervare: false, bestarAv: [{ artnr: "P1", antall: 1 }, { artnr: "Q1", antall: 1 }] },
    { artnr: "P1", strukturvare: true, bestarAv: [{ artnr: "R1", antall: 1 }] },
    { artnr: "R1", lagervare: true },
    { artnr: "Q1", lagervare: true },
  ];
  const poster = [{ artnr: "Q1", antall: -1, type: "reservert" }];
  const r = fjernes(varer, [], poster);
  p("A1 står urørt", r.bunde, ["A1"]);
  p("P1 blir ståande, og blir ikkje sletta", r.slettes, []);
  p("P1 står som del av ein vare som blir ståande", r.beholdes, ["P1"]);
}

console.log("RØRSLE I KJEDE: MELLOMLEDDET BLIR STÅANDE");
{
  // Sal av A2 trekkjer Y2 eitt ledd ned. Rørsla landar då på Y2, og Y2 sin stykkliste må stå att.
  const varer = [
    { artnr: "A2", strukturvare: true, lagervare: false, bestarAv: [{ artnr: "Y2", antall: 1 }] },
    { artnr: "Y2", strukturvare: true, lagervare: false, bestarAv: [{ artnr: "Z2", antall: 2 }] },
    { artnr: "Z2", lagervare: true },
  ];
  const poster = [{ artnr: "Y2", antall: -1, type: "reservert" }];
  const r = fjernes(varer, [], poster);
  p("Y2 står urørt, sjølv om han ikkje har lager", r.bunde.includes("Y2"), true);
  p("A2 står urørt via Y2", r.bunde.includes("A2"), true);
  p("ingen blir nullstilt", r.nullstilles, []);
}

console.log("LAGERVARE FALSE MED EIGE LAGER BLIR STÅANDE");
{
  const varer = [{ artnr: "D3", strukturvare: true, lagervare: false }];
  const poster = [{ artnr: "D3", antall: 3 }];
  const r = fjernes(varer, [], poster);
  p("D3 blir ikkje gjort til vanleg vare, han står urørt", r.bunde, ["D3"]);
  p("…og blir ikkje nullstilt", r.nullstilles, []);
}

console.log("STADFESTING AV STORE SLETTINGAR");
{
  p("10 slettingar krev ingen stadfesting", krevStad(10), false);
  p("11 slettingar krev stadfesting", krevStad(11), true);
  p("under grensa går det utan tal", stadfestast(0, ""), true);
  p("10 går utan tal", stadfestast(10, ""), true);
  p("11 utan tal stoppar", stadfestast(11, ""), false);
  p("11 med «11» går", stadfestast(11, "11"), true);
  p("11 med « 11 » går òg", stadfestast(11, " 11 "), true);
  p("11 med «12» stoppar", stadfestast(11, "12"), false);
  p("73 med «7» stoppar", stadfestast(73, "7"), false);
  p("73 med «73» går", stadfestast(73, "73"), true);
}

console.log("BATCHAR SPLITTAR IKKJE EI EINING");
{
  const einingar = Array.from({ length: 300 }, (_, u) => [{ u, k: 0 }, { u, k: 1 }]);
  const batchar = delOpp(einingar, 400);
  p("600 skrivingar i to batchar", batchar.length, 2);
  p("ingen batch er større enn 400", batchar.every((b) => b.length <= 400), true);
  p("kvar eining er heil i éin batch", batchar.every((b) => b.filter((x) => x.k === 0).length === b.filter((x) => x.k === 1).length), true);
  p("ingen skriving blir borte", batchar.flat().length, 600);
  let kasta = false;
  try { delOpp([[1, 2, 3]], 2); } catch { kasta = true; }
  p("ei eining større enn batchen stoppar", kasta, true);
}

console.log(`\n${ok} testar OK` + (feil ? `, ${feil} FEILA` : ", ingen feil"));
process.exit(feil ? 1 : 0);
