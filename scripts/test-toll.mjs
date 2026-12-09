// Tester for tollopplysningar og transportvekt (js/lager.js, slutten av fila).
// Køyr: node scripts/test-toll.mjs
import fs from "node:fs";
import vm from "node:vm";

const kjelde = fs.readFileSync("js/lager.js", "utf8").replace(/^export /gm, "");
const { hs6, rader, fordel } = vm.runInNewContext(
  kjelde + ";({ hs6: vindexHS6, rader: vindexTollRader, fordel: vindexFordelBrutto })",
  { console }
);

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const rett = JSON.stringify(fekk) === JSON.stringify(venta);
  if (rett) ok++; else { feil++; console.log(`  ✗ ${namn}: fekk ${JSON.stringify(fekk)}, venta ${JSON.stringify(venta)}`); }
};

const varer = [
  { artnr: "7359", benevning: "A01 stolpefot", tolltype: "t1", nettovekt: 3.5 },
  { artnr: "9210", benevning: "Std VBA A14", tolltype: "t2", nettovekt: 12 },
  { artnr: "4409", benevning: "LED", nettovekt: 0.4 },                 // mangler tollvaretype
  { artnr: "5000", benevning: "Rekkverk lm", tolltype: "t2", nettovekt: 0 }, // mangler vekt
];
const tolltyper = [
  { id: "t1", beskrivelse: "Stolper", hs8: "73181500" },
  { id: "t2", beskrivelse: "Rekkverk", hs8: "39259000" },
];

console.log("HS-NUMMER");
{
  p("8 sifer gir dei seks første", hs6("73181500"), "731815");
  p("med punktum blir det same", hs6("7318.15.00"), "731815");
  p("for kort gir tom", hs6("7318"), "");
  p("tom gir tom", hs6(""), "");
}

console.log("TOLLRADER");
{
  const r = rader([{ kode: "7359", antall: 18 }, { kode: "9210", antall: 17 }], varer, tolltyper);
  p("to tollvaretyper gir to rader", r.rader.length, 2);
  const stolper = r.rader.find((x) => x.tolltype === "t1");
  p("stolper: 18 × 3,5 kg", stolper.nettovekt, 63);
  p("stolper: HS6 er 731815", stolper.hs6, "731815");
  const rekkverk = r.rader.find((x) => x.tolltype === "t2");
  p("rekkverk: 17 × 12 kg", rekkverk.nettovekt, 204);
  p("ingen mangler for gyldige linjer", r.mangler, []);
}
{
  const r = rader([{ kode: "4409", antall: 10 }, { kode: "9999", antall: 1 }, { kode: "5000", antall: 2 }], varer, tolltyper);
  p("tom rad gir ingen tollrader", r.rader, []);
  p("manglar blir lista med grunn", r.mangler, [
    { artnr: "4409", benevning: "LED", arsak: "mangler tollvaretype" },
    { artnr: "9999", benevning: "", arsak: "finst ikkje i varelista" },
    { artnr: "5000", benevning: "Rekkverk lm", arsak: "mangler nettovekt" },
  ]);
}
{
  const r = rader([{ kode: "7359", antall: 0 }], varer, tolltyper);
  p("antall 0 blir ikkje talt, og gir ikkje manglar", [r.rader.length, r.mangler.length], [0, 0]);
}
{
  const r = rader([{ kode: "7359", antall: 2, vareverdi: 100 }, { kode: "7359", antall: 3, vareverdi: 150 }], varer, tolltyper);
  p("vareverdi blir summert per tollvaretype", r.rader[0].vareverdi, 250);
  p("same artikkel to linjer gir éin artikkel i lista", r.rader[0].artiklar, ["7359"]);
}

console.log("FORDELING AV BRUTTOVEKT");
{
  const rr = rader([{ kode: "7359", antall: 18 }, { kode: "9210", antall: 17 }], varer, tolltyper).rader;
  const f = fordel(rr, 520);
  p("ingen feil når brutto er større enn netto", f.feil, null);
  const sum = f.rader.reduce((n, x) => n + x.bruttovekt, 0);
  p("summen av brutto er lik brutto", Math.round(sum * 1000) / 1000, 520);
  const stolper = f.rader.find((x) => x.tolltype === "t1");
  p("stolper får sin del av emballasjen etter nettovekt", stolper.bruttovekt, 122.697);
}
{
  const rr = [{ tolltype: "a", nettovekt: 10 }, { tolltype: "b", nettovekt: 10 }, { tolltype: "c", nettovekt: 10 }];
  const f = fordel(rr, 100);
  const sum = f.rader.reduce((n, x) => n + x.bruttovekt, 0);
  p("tre like rader: summen er nøyaktig 100", Math.round(sum * 1000) / 1000, 100);
  p("tre like rader: kvar får 33,333 eller 33,334", f.rader.map((x) => x.bruttovekt), [33.333, 33.333, 33.334]);
}
{
  const f = fordel([{ tolltype: "a", nettovekt: 50 }], 40);
  p("brutto mindre enn netto gir feil", f.feil !== null, true);
  p("…og ingen bruttovekt blir sett", f.rader[0].bruttovekt, 0);
}
{
  const f = fordel([], 100);
  p("ingen rader gir feil", f.feil !== null, true);
}

console.log(`\n${ok} testar OK` + (feil ? `, ${feil} FEILA` : ", ingen feil"));
process.exit(feil ? 1 : 0);
