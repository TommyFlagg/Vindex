// Tester for forslaget om lokasjon fra lik artikkelgruppe. Køyr: node scripts/test-typisk-lokasjon.mjs
import fs from "node:fs";
import vm from "node:vm";
const kjelde = fs.readFileSync(process.cwd() + "/js/lager.js", "utf8").replace(/^export /gm, "");
const ctx = vm.runInNewContext(kjelde + "\n;({ t: vindexTypiskLokasjon })", { console, Math, Number, String, Object, Array, JSON, parseFloat, isFinite, Set, Map, Date });
const t = ctx.t;

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const a = JSON.stringify(fekk), b = JSON.stringify(venta);
  if (a === b) ok++;
  else { feil++; console.log("FEIL:", namn, "\n  fekk:", a, "\n  venta:", b); }
};

const varer = [
  { artnr: "1", gruppe: "1", lokasjon: "Lager 3" },
  { artnr: "2", gruppe: "1", lokasjon: "Lager 3" },
  { artnr: "3", gruppe: "1", lokasjon: "Lager 3" },
  { artnr: "4", gruppe: "1", lokasjon: "Seksjoner" },
  { artnr: "5", gruppe: "1" },
  { artnr: "6", gruppe: "2", lokasjon: "Stavik" },
];

p("flertal over halvparten gir forslag", t(varer, "1"), { lokasjon: "Lager 3", antal: 3, totalt: 4, forslag: true });
p("artikkelen sjølv blir ikkje rekna", t(varer, "1", "1"), { lokasjon: "Lager 3", antal: 2, totalt: 3, forslag: true });
p("varer utan lokasjon blir ikkje talde", t(varer, "1").totalt, 4);
p("annan gruppe blir ikkje rekna", t(varer, "2"), { lokasjon: "Stavik", antal: 1, totalt: 1, forslag: true });
p("ukjend gruppe gir null", t(varer, "9"), null);
p("tom gruppe gir null", t(varer, ""), null);
p("gruppe som tal og tekst er det same", t(varer, 1).lokasjon, "Lager 3");

// Uavgjort: opplysning, ikkje forslag
const likt = [
  { artnr: "a", gruppe: "5", lokasjon: "Lager 1" },
  { artnr: "b", gruppe: "5", lokasjon: "Lager 2" },
];
p("uavgjort gir ikkje forslag", t(likt, "5").forslag, false);
p("uavgjort gir eit av dei, alfabetisk", t(likt, "5").lokasjon, "Lager 1");

// Akkurat halvparten er ikkje over halvparten
const halvt = [
  { artnr: "c", gruppe: "6", lokasjon: "Lager 3" },
  { artnr: "d", gruppe: "6", lokasjon: "Lager 3" },
  { artnr: "e", gruppe: "6", lokasjon: "Seksjoner" },
  { artnr: "f", gruppe: "6", lokasjon: "Seksjoner" },
];
p("nøyaktig halvparten gir ikkje forslag", t(halvt, "6").forslag, false);

console.log(`\n${ok} testar OK${feil ? `, ${feil} FEIL` : ", ingen feil"}`);
process.exit(feil ? 1 : 0);
