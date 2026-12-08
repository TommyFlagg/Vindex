// Tester for hvilke varekort som blir sletta når ei ny strukturliste blir lagt inn.
// Køyr: node scripts/test-struktur-slett.mjs
import fs from "node:fs";
import vm from "node:vm";

const kjelde = fs.readFileSync("js/lager.js", "utf8").replace(/^export /gm, "");
const { fjernes, erStruktur, lesStruktur, ugyldige, tilVare } = vm.runInNewContext(
  kjelde + ";({ fjernes: vindexStrukturFjernes, erStruktur: vindexErStrukturvare, lesStruktur: vindexStrukturrader, ugyldige: vindexUgyldigeStrukturar, tilVare: vindexStrukturTilVare })",
  { console }
);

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

console.log(`\n${ok} testar OK` + (feil ? `, ${feil} FEILA` : ", ingen feil"));
process.exit(feil ? 1 : 0);
