// Tester for hvilke varekort som blir sletta når ei ny strukturliste blir lagt inn.
// Køyr: node scripts/test-struktur-slett.mjs
import fs from "node:fs";
import vm from "node:vm";

const kjelde = fs.readFileSync("js/lager.js", "utf8").replace(/^export /gm, "");
const { fjernes, erStruktur } = vm.runInNewContext(
  kjelde + ";({ fjernes: vindexStrukturFjernes, erStruktur: vindexErStrukturvare })",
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

console.log(`\n${ok} testar OK` + (feil ? `, ${feil} FEILA` : ", ingen feil"));
process.exit(feil ? 1 : 0);
