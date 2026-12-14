// Tester for tollopplysningar og transportvekt (js/lager.js, slutten av fila).
// Køyr: node scripts/test-toll.mjs
import fs from "node:fs";
import vm from "node:vm";

const kjelde = fs.readFileSync("js/lager.js", "utf8").replace(/^export /gm, "");
const { hs6, rader, fordel, lesVinpro, forhandsvis, utskrift, lister, leggTil, STANDARD } = vm.runInNewContext(
  kjelde + ";({ hs6: vindexHS6, rader: vindexTollRader, fordel: vindexFordelBrutto, lesVinpro: vindexLesVinpro, forhandsvis: vindexForhandsvisImport, utskrift: vindexTollUtskrift, lister: vindexListerMed, leggTil: vindexLeggTil, STANDARD: VINDEX_LISTER_STANDARD })",
  { console }
);

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const rett = JSON.stringify(fekk) === JSON.stringify(venta);
  if (rett) ok++; else { feil++; console.log(`  ✗ ${namn}: fekk ${JSON.stringify(fekk)}, venta ${JSON.stringify(venta)}`); }
};

const OVERSKRIFT = "Vindex art.nr.\tVarenavn\tSalgsenhet\tType\tHS6\tOPPRINNELSE ISO2\tImportklar HS+land?\tNettovekt (valgfri)\tVektmodell (valgfri)\tTollvarebeskrivelse (forslag)";

const varer = [
  { artnr: "7359", benevning: "A01 stolpefot", hs6: "731815", opprinnelse: "NO", nettovekt: 3.5 },
  { artnr: "9210", benevning: "Std VBA A14", hs6: "392590", opprinnelse: "NO", nettovekt: 12 },
  { artnr: "4409", benevning: "LED", hs6: "", opprinnelse: "CN", nettovekt: 0.4 },
  { artnr: "5000", benevning: "Rekkverk lm", hs6: "392590", opprinnelse: "", nettovekt: 4 },
  { artnr: "7215", benevning: "Alu-H", hs6: "760429", opprinnelse: "NO/CN", nettovekt: 1.2 },
  { artnr: "6000", benevning: "Kabel", hs6: "854449", opprinnelse: "CN" },
];

console.log("HS6");
{
  p("8 sifer gir dei seks første", hs6("73181500"), "731815");
  p("med punktum blir det same", hs6("7318.15.00"), "731815");
  p("for kort gir tom", hs6("7318"), "");
  p("tom gir tom", hs6(""), "");
}

console.log("TOLLRADER");
{
  const r = rader([{ kode: "7359", antall: 18 }, { kode: "9210", antall: 17 }], varer);
  p("to HS6 gir to rader", r.rader.length, 2);
  const stolper = r.rader.find((x) => x.hs6 === "731815");
  p("stolper: 18 × 3,5 kg", stolper.nettovekt, 63);
  p("stolper: opprinnelse NO", stolper.opprinnelse, "NO");
  const rekkverk = r.rader.find((x) => x.hs6 === "392590");
  p("rekkverk: 17 × 12 kg", rekkverk.nettovekt, 204);
  p("ingen mangler for gyldige linjer", r.mangler, []);
}
{
  const r = rader([
    { kode: "4409", antall: 10 }, { kode: "9999", antall: 1 }, { kode: "5000", antall: 2 },
    { kode: "7215", antall: 3 }, { kode: "6000", antall: 1 },
  ], varer);
  p("ingen rader for ufullstendige linjer", r.rader, []);
  p("manglar blir lista med grunn", r.mangler, [
    { artnr: "4409", benevning: "LED", arsak: "mangler HS6" },
    { artnr: "9999", benevning: "", arsak: "finst ikkje i varelista" },
    { artnr: "5000", benevning: "Rekkverk lm", arsak: "mangler opprinnelse" },
    { artnr: "7215", benevning: "Alu-H", arsak: "velg opprinnelse (NO/CN) på ordrelinja" },
    { artnr: "6000", benevning: "Kabel", arsak: "mangler nettovekt" },
  ]);
}
{
  const r = rader([{ kode: "7359", antall: 0 }], varer);
  p("antall 0 blir ikkje talt, og gir ikkje manglar", [r.rader.length, r.mangler.length], [0, 0]);
}
{
  const r = rader([{ kode: "7359", antall: 2, vareverdi: 100 }, { kode: "7359", antall: 3, vareverdi: 150 }], varer);
  p("vareverdi blir summert per HS6 og opprinnelse", r.rader[0].vareverdi, 250);
  p("same artikkel to linjer gir éin artikkel i lista", r.rader[0].artiklar, ["7359"]);
}
{
  const v2 = [...varer, { artnr: "7360", benevning: "A02", hs6: "731815", opprinnelse: "CN", nettovekt: 3.5 }];
  const r = rader([{ kode: "7359", antall: 1 }, { kode: "7360", antall: 1 }], v2);
  p("same HS6 med ulik opprinnelse blir to rader", r.rader.length, 2);
}

console.log("FORDELING AV BRUTTOVEKT");
{
  const rr = rader([{ kode: "7359", antall: 18 }, { kode: "9210", antall: 17 }], varer).rader;
  const f = fordel(rr, 520);
  p("ingen feil når brutto er større enn netto", f.feil, null);
  const sum = f.rader.reduce((n, x) => n + x.bruttovekt, 0);
  p("summen av brutto er lik brutto", Math.round(sum * 1000) / 1000, 520);
  const stolper = f.rader.find((x) => x.hs6 === "731815");
  p("stolper får sin del av emballasjen etter nettovekt", stolper.bruttovekt, 122.697);
}
{
  const f = fordel([{ nettovekt: 10 }, { nettovekt: 10 }, { nettovekt: 10 }], 100);
  const sum = f.rader.reduce((n, x) => n + x.bruttovekt, 0);
  p("tre like rader: summen er nøyaktig 100", Math.round(sum * 1000) / 1000, 100);
  p("tre like rader: 33,333 eller 33,334", f.rader.map((x) => x.bruttovekt), [33.333, 33.333, 33.334]);
}
{
  const f = fordel([{ nettovekt: 50 }], 40);
  p("brutto mindre enn netto gir feil", f.feil !== null, true);
  p("…og ingen bruttovekt blir sett", f.rader[0].bruttovekt, 0);
}
{
  p("ingen rader gir feil", fordel([], 100).feil !== null, true);
}

console.log("LESING AV VINPRO-FANEN");
{
  const r = lesVinpro([
    OVERSKRIFT,
    "7359\tA01 stolpefot\tSTK\tSalgsvare\t731815\tNO\tKLAR\t\tKg per stk\tGalvanisert stålfot",
    "7215\tAlu-H\tM\tSalgsvare\t760429\tNO/CN\tOPPRINNELSE MANGLER\t\tKg per m\tProfil av aluminium",
    "9210\tStd VBA\tSTK\tUkjend\t39259000\tNO\tKLAR\t12,5\t\t",
  ].join("\n"));
  p("tre rader etter overskrifta", r.length, 3);
  p("kolonnene blir funne på overskrifta", [r[0].artnr, r[0].hs6, r[0].opprinnelse, r[0].kategori], ["7359", "731815", "NO", "Salgsvare"]);
  p("NO/CN blir godtatt, og valgt på ordrelinja", r[1].feil, []);
  p("ukjend type og HS6 med åtte siffer gir feil", r[2].feil, ["ukjend type «Ukjend»", "HS6 må ha seks siffer"]);
  p("desimalkomma i nettovekt blir tall", r[2].nettovekt, 12.5);
  p("tom nettovekt blir null, ikkje tall", r[0].nettovekt, null);
}
{
  const r = lesVinpro("7359;A01;STK;Salgsvare;731815;NO;KLAR;;Kg per stk;Stålfot");
  p("semikolon fungerer uten overskrift", [r[0].artnr, r[0].hs6], ["7359", "731815"]);
}
{
  p("tom tekst gir ingen rader", lesVinpro("   \n  "), []);
}
{
  // Excel-fila har «Vindexart.nr.» (utan mellomrom). Overskrifta skal gjenkjennast,
  // og ikkje bli lesen som ei vare med type «Type».
  const r = lesVinpro(OVERSKRIFT.replace("Vindex art.nr.", "Vindexart.nr.") + "\n" + "7359\tA01\tSTK\tSalgsvare\t731815\tNO\tKLAR\t\t\t");
  p("overskrift med «Vindexart.nr.» blir gjenkjend", r.length, 1);
  p("… og kolonnene blir funne", [r[0].artnr, r[0].hs6, r[0].opprinnelse, r[0].feil], ["7359", "731815", "NO", []]);
}

console.log("FORHÅNDSVISNING (SKRIV INGENTING)");
{
  const r0 = lesVinpro([
    OVERSKRIFT,
    "7359\tA01\tSTK\tSalgsvare\t731815\tNO\tKLAR\t\t\t",
    "7999\tUkjend\tSTK\tSalgsvare\t731815\tNO\tKLAR\t\t\t",
    "7359\tA01 igjen\tSTK\tSalgsvare\t731815\tNO\tKLAR\t\t\t",
  ].join("\n"));
  const f = forhandsvis(r0, varer);
  const e = f.endringar.find((x) => x.artnr === "7359");
  p("7359 får ny kategori, og ingen andre felt", e.endra, { kategori: { fra: "", til: "Salgsvare" } });
  p("HS6 og opprinnelse er like, og blir ikkje tatt med", "hs6" in e.endra, false);
  p("ukjend artikkel blir vist", f.ukjende, [{ artnr: "7999", benevning: "Ukjend" }]);
  p("dobbel artikkel blir stoppa", f.feil.map((x) => x.artnr), ["7359"]);
  p("artiklar som ikkje er i fila blir lista, i artikkelnummer-rekkjefølgje", f.utanFil.map((x) => x.artnr), ["4409", "5000", "6000", "7215", "9210"]);
}
{
  // Tom verdi i fila skal ikkje slette det som står i Vindex.
  const r0 = lesVinpro([OVERSKRIFT, "7359\tA01\tSTK\tSalgsvare\t731815\tNO\tKLAR\t\t\t"].join("\n"));
  const f = forhandsvis(r0, varer);
  p("nettovekt som står i Vindex blir ikkje tatt bort", "nettovekt" in f.endringar.find((x) => x.artnr === "7359").endra, false);
}

console.log("UTSKRIFT AV TOLLOPPLYSNINGAR");
{
  const v = [
    { artnr: "7359", benevning: "A01 stolpefot", hs6: "731815", opprinnelse: "NO", nettovekt: 3.5 },
    { artnr: "7215", benevning: "Alu-H", hs6: "760429", opprinnelse: "NO/CN", nettovekt: 1.2 },
    { artnr: "6000", benevning: "Kabel", hs6: "854449", opprinnelse: "CN" },
  ];
  const linjer = [
    { kode: "7359", antall: 2, pris: 100, navn: "A01 stolpefot" },
    { kode: "7215", antall: 3, pris: 50, navn: "Alu-H" },
  ];
  const u0 = utskrift(linjer, v, {});
  p("NO/CN uten valg gir mangel", u0.mangler.map((m) => m.arsak), ["velg opprinnelse (NO/CN) på ordrelinja"]);
  const u1 = utskrift(linjer, v, { "7215": "CN" });
  p("valt CN fjernar mangelen", u1.mangler, []);
  p("valt CN gir tollrad på HS6 og CN", u1.rader.map((r) => `${r.hs6}|${r.opprinnelse}`).sort(), ["731815|NO", "760429|CN"]);
  p("nettovekt: 2×3,5 + 3×1,2 = 10,6", u1.netto, 10.6);
  p("vareverdi: 200 + 150 = 350", u1.vareverdi, 350);
  p("varelinjene har HS6 og opprinnelse", u1.linjer.map((l) => [l.artnr, l.hs6, l.opprinnelse]), [["7359", "731815", "NO"], ["7215", "760429", "CN"]]);
  const u2 = utskrift([{ kode: "6000", antall: 1, pris: 10 }], v, {});
  p("manglande nettovekt blir vist på utskrifta", u2.mangler.map((m) => m.arsak), ["mangler nettovekt"]);
  const u3 = utskrift([{ kode: "7359", antall: 1, pris: 10 }], v, { "7359": "CN" });
  p("valt land overstyrer landet som står i fila", u3.linjer[0].opprinnelse, "CN");
}

console.log("LISTER: LOKASJON, ENHET OG GRUPPE");
{
  const std = lister(null);
  p("uten lagra liste brukes standardlista", std.lokasjoner.length, 13);
  p("«Embalasje» står på lokasjonslista", std.lokasjoner.includes("Embalasje"), true);
  p("«Emballasje» står ikkje på lista", std.lokasjoner.includes("Emballasje"), false);
  p("enhetene er STK, M, M2, SET, MM, MIN", std.enheter, ["STK", "M", "M2", "SET", "MM", "MIN"]);
  p("grupper har nummer og navn", std.grupper[0], { nr: "1", navn: "Vindex-Gjerde" });
  const lagra = lister({ lokasjoner: ["Lager 1"], enheter: ["STK"], grupper: [{ nr: "1", navn: "Gjerde" }] });
  p("lagra liste erstattar standardlista", lagra.lokasjoner, ["Lager 1"]);
  p("manglande felt i lagra dokument gir standard", lister({ lokasjoner: ["X"] }).enheter, STANDARD.enheter);
  p("tomt dokument gir standard", lister({}).grupper.length, STANDARD.grupper.length);
  p("ny verdi blir lagt til", leggTil(["Lager 1"], "Lager 4").liste, ["Lager 1", "Lager 4"]);
  p("ny verdi blir trimma", leggTil(["Lager 1"], "  Lager 4  ").liste, ["Lager 1", "Lager 4"]);
  p("tom verdi blir avvist", leggTil(["Lager 1"], "   ").feil !== null, true);
  p("dobbel verdi utan omsyn til store bokstavar blir avvist", leggTil(["Lager 1"], "lager 1").feil !== null, true);
  p("avvist verdi endrar ikkje lista", leggTil(["Lager 1"], "lager 1").liste, ["Lager 1"]);
}

console.log(`\n${ok} testar OK` + (feil ? `, ${feil} FEILA` : ", ingen feil"));
process.exit(feil ? 1 : 0);
