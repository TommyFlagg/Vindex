// Tester for kronerabatt over heile tilbodet. Køyr: node scripts/test-kronerabatt.mjs
// Kronerabatten skal stå på linjene, avgrensa av kva kvar linje toler, slik at
// summen av linjene er lik det kunden får (og provisjonen blir rekna rett).
import fs from "node:fs";
import vm from "node:vm";
const kjelde = fs.readFileSync(process.cwd() + "/js/oppfolging.js", "utf8").replace(/^export /gm, "");
const ctx = vm.runInNewContext(kjelde + "\n;({ fd: fordelKronerabatt })", { console, Math, Number, String, Object, Array, JSON, parseFloat, isFinite, Set, Map, Date });

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const a = JSON.stringify(fekk), b = JSON.stringify(venta);
  if (a === b) ok++;
  else { feil++; console.log("FEIL:", namn, "\n  fekk:", a, "\n  venta:", b); }
};
const linjer = (...rader) => rader.map(([sum, maksRabatt]) => ({ sum, maksRabatt }));
const kronerPaaLinjer = (ls) => ls.map((l) => l.rabattKr);

// Fordeling etter kva linjene toler: 35 %, 0 % (stolpefot) og 25 %
{
  const ls = linjer([1000, 35], [500, 0], [1000, 25]);
  ctx.fd(ls, 300);
  p("300 kr fordelt etter toleranse", kronerPaaLinjer(ls), [175, 0, 125]);
  p("stolpefot får null", ls[1].rabattKr, 0);
  p("prosent per linje følgjer kronene", ls[0].rabattProsent, 17.5);
}

// Full utnytting: kronene er lik summen av toleransane
{
  const ls = linjer([1000, 35], [500, 0], [1000, 25]);
  ctx.fd(ls, 600);
  p("full utnytting gir 350 + 0 + 250", kronerPaaLinjer(ls), [350, 0, 250]);
}

// Avrunding: restkroner går til linjene med rom igjen, og summen stemmer
{
  const ls = linjer([1000, 35], [1000, 25]);
  ctx.fd(ls, 1);
  p("1 krone går til første linje med rom", kronerPaaLinjer(ls), [1, 0]);
  const ls2 = linjer([333, 35], [777, 25], [1234, 30]);
  ctx.fd(ls2, 500);
  const sum = ls2.reduce((n, l) => n + l.rabattKr, 0);
  p("summen av linjene er lik kronerabatten", sum, 500);
  p("ingen linje går over sin toleranse", ls2.every((l) => l.rabattKr <= Math.round((l.sum * l.maksRabatt) / 100)), true);
}

// Null og tomme linjer
{
  const ls = linjer([0, 35], [1000, 0]);
  ctx.fd(ls, 0);
  p("null kroner gir null", kronerPaaLinjer(ls), [0, 0]);
  const ls2 = linjer([0, 35], [1000, 0]);
  ctx.fd(ls2, 50);
  p("ingen linje har rom: ingen rabatt", kronerPaaLinjer(ls2), [0, 0]);
}

console.log(`${ok} testar OK${feil ? ", " + feil + " FEIL" : ", ingen feil"}`);
process.exit(feil ? 1 : 0);
