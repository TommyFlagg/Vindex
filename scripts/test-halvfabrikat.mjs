// Tester for halvfabrikat i beholdninga. Køyr: node scripts/test-halvfabrikat.mjs
import fs from "node:fs";
import vm from "node:vm";
const kjelde = fs.readFileSync(process.cwd() + "/js/lager.js", "utf8").replace(/^export /gm, "");
const ctx = vm.runInNewContext(kjelde + "\n;({ f: vindexHalvFordeling, fr: vindexHalvFradrag, lv: vindexLagerverdi, bl: vindexBeholdningsliste, ss: vindexStrukturSummer, kn: vindexKostprisNaa })", { console, Math, Number, String, Object, Array, JSON, parseFloat, isFinite, Set, Map, Date });

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const a = JSON.stringify(fekk), b = JSON.stringify(venta);
  if (a === b) ok++;
  else { feil++; console.log("FEIL:", namn, "\n  fekk:", a, "\n  venta:", b); }
};
const nær = (namn, fekk, venta, tol = 0.02) => {
  if (Math.abs(fekk - venta) <= tol) ok++;
  else { feil++; console.log("FEIL:", namn, "\n  fekk:", fekk, "\n  venta:", venta); }
};

// Fordeling mellom helf. og halv.
p("ingen telling: alt er helf.", ctx.f(100, undefined), { halv: 0, helf: 100 });
p("etter telling 50/50", ctx.f(100, 50), { halv: 50, helf: 50 });
p("salg tek helf. først", ctx.f(90, 50), { halv: 50, helf: 40 });
p("helf. tomt, så tek salget halv.", ctx.f(40, 50), { halv: 40, helf: 0 });
p("negativ beholdning: halv. null, helf. negativ", ctx.f(-400, 50), { halv: 0, helf: -400 });
p("produksjon fyller opp til 50/50", ctx.f(100, 50), { halv: 50, helf: 50 });

// Eksempelet frå Magnus: 9001 med 1 hel og 1 halv, 7725 med 70 kr som fråtrekk
const varer = {
  "3225": { artnr: "3225", benevning: "A01 Låseplate", kostpris: 5.93 },
  "4626": { artnr: "4626", benevning: "Skru", kostpris: 0.75 },
  "7551": { artnr: "7551", benevning: "Stolpe", kostpris: 59.42 },
  "7725": { artnr: "7725", benevning: "Sta Pro Std Stolpe", kostpris: 70 },
  "9001": {
    artnr: "9001", benevning: "Std Gjerde Tom stolpe lang", halvfabrikat: true,
    bestarAv: [
      { artnr: "3225", antall: 1 }, { artnr: "4626", antall: 2 },
      { artnr: "7551", antall: 1.85 }, { artnr: "7725", antall: 1 },
    ],
    utelatKostverdi: ["7725"],
  },
};
const poster = [{ artnr: "9001", lokasjon: "Seksjoner", antall: 2, type: "produksjon" }];
const med = (halvTalt) => ({ ...varer, "9001": { ...varer["9001"], halvTalt } });

nær("full kostpris for 1 stk 9001", ctx.kn(varer, varer["9001"]), 187.357);
nær("fradrag 70 kr når 1 halv er telt", Object.values(ctx.fr(med({ antall: 1 }), med({ antall: 1 })["9001"], { Seksjoner: 2 })).reduce((n, x) => n + x, 0), 70);
nær("verdi 2 stk med 1 halv: 304,72 kr", ctx.lv(med({ antall: 1 }), poster).kostverdi, 304.72);
nær("uten telling: full verdi 374,72 kr", ctx.lv(varer, poster).kostverdi, 374.71);

// Beholdningslista og strukturoppsummeringa gir same tal
const bl = ctx.bl(med({ antall: 1 }), poster, { medStruktur: true });
nær("beholdningslista: 9001 på Seksjoner", bl.find((r) => r.artnr === "9001").kostverdi, 304.72);
const ss = ctx.ss(med({ antall: 1 }), poster);
nær("strukturoppsummering på Seksjoner", ss.find((s) => s.lokasjon === "Seksjoner").kostverdi, 304.72);

// Halv-mengda på to lokasjonar: fradraget blir fordelt, summen er den same
const poster2 = [
  { artnr: "9001", lokasjon: "Lager 1", antall: 1, type: "produksjon" },
  { artnr: "9001", lokasjon: "Seksjoner", antall: 1, type: "produksjon" },
];
nær("to lokasjonar: samla verdi", ctx.lv(med({ antall: 1 }), poster2).kostverdi, 304.72);
const bl2 = ctx.bl(med({ antall: 1 }), poster2, { medStruktur: true }).filter((r) => r.artnr === "9001");
nær("to lokasjonar: radene summerer til lagerverdien", bl2.reduce((n, r) => n + r.kostverdi, 0), 304.72);

console.log(`\n${ok} testar OK${feil ? `, ${feil} FEIL` : ", ingen feil"}`);
process.exit(feil ? 1 : 0);
