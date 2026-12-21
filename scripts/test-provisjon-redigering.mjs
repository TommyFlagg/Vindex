// Tester for skjemaet som set provisjonssatsane. Køyr: node scripts/test-provisjon-redigering.mjs
// Krev ikkje data/-mappa: fixturen ligg her i fila.
import fs from "node:fs";
import vm from "node:vm";
const R = process.cwd();
const les = (f) => fs.readFileSync(R + "/" + f, "utf8").replace(/^export /gm, "");
const kjelde = ["js/datafyll.js", "js/provisjon.js"].map(les).join("\n;\n") + `
;({ g: (n) => eval(n) })`;
const ctx = vm.runInNewContext(kjelde, { console });
const G = (n) => ctx.g(n);

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const a = JSON.stringify(fekk), b = JSON.stringify(venta);
  if (a === b) ok++;
  else { feil++; console.log("FEIL:", namn, "\n  fekk:", a, "\n  venta:", b); }
};

// Fixture: to grupper, same form som den lagra tabellen. Verdiane i gjerde følgjer
// selvstendigFaktor 1,275 innanfor 0,5 prosentpoeng, slik det er i det ekte arket.
const fixture = () => ({
  kjelde: "test",
  trinn: [0, 5, 10, 15, 20, 25, 30, 35],
  selvstendigFaktor: 1.275,
  grupper: {
    gjerde: {
      navn: "Gjerde",
      ansatt: [22.25, 21.32, 20.29, 19.13, 17.83, 16.35, null, null],
      selvstendig: [28.35, 27.19, 25.87, 24.39, 22.72, 20.85, null, null],
    },
    ledlys: {
      navn: "Ledlys",
      ansatt: [32, null, null, null, null, null, null, null],
      selvstendig: [40.8, null, null, null, null, null, null, null],
    },
  },
});
const kontroll = (t) => G("vindexKontrollSatsar")(t);
const finnes = (t, tekstdel) => kontroll(t).some((x) => x.tekst.includes(tekstdel));

// -- vindexLesSats: det brukaren skriv i feltet ----------------------------
p("komma gir desimaltal", G("vindexLesSats")("25,96"), { verdi: 25.96 });
p("punktum går òg", G("vindexLesSats")("25.5"), { verdi: 25.5 });
p("tomt er null, ikkje 0", G("vindexLesSats")("  "), { verdi: null });
p("heile tal", G("vindexLesSats")("32"), { verdi: 32 });
p("null-verdi frå før blir tomt", G("vindexLesSats")(null), { verdi: null });
p("0 er gyldig", G("vindexLesSats")("0"), { verdi: 0 });
p("100 er gyldig", G("vindexLesSats")("100"), { verdi: 100 });
p("100,01 er over 100", G("vindexLesSats")("100,01").feil !== undefined, true);
p("tre desimalar er feil", G("vindexLesSats")("12,345").feil !== undefined, true);
p("to desimalar er gyldig", G("vindexLesSats")("0,50"), { verdi: 0.5 });
p("bokstavar gir feil", G("vindexLesSats")("abc").feil !== undefined, true);
p("fleire komma gir feil", G("vindexLesSats")("25,9,6").feil !== undefined, true);
p("minus gir feil", G("vindexLesSats")("-5").feil !== undefined, true);
p("1.5.5 gir feil", G("vindexLesSats")("1.5.5").feil !== undefined, true);
p("vitskapleg notasjon gir feil", G("vindexLesSats")("1e3").feil !== undefined, true);

// -- vindexKontrollSatsar -------------------------------------------------
p("god tabell gir ingen funn", kontroll(fixture()), []);

let t = fixture(); t.grupper.gjerde.ansatt = t.grupper.gjerde.ansatt.slice(0, 5);
p("for få felt er feil", kontroll(t).map((x) => x.type), ["feil"]);

t = fixture(); t.grupper.gjerde.ansatt[2] = 150;
p("over 100 er feil", kontroll(t).some((x) => x.type === "feil"), true);

t = fixture(); t.grupper.gjerde.ansatt[3] = 21.5;
p("satsen som stig er advarsel", finnes(t, "21,5 på 15 % er høyere enn 20,29 på forrige"), true);

t = fixture(); t.grupper.gjerde.ansatt = [22.25, null, 20.29, 19.13, 17.83, 16.35, null, null];
p("tom rute midt i rekkja gir éin advarsel", kontroll(t).filter((x) => x.tekst.includes("tom rute")).length, 1);
p("advarselen nemner riktig trinn (5 %)", finnes(t, "tom rute på 5 %"), true);
p("…og ikkje trinnet etter (10 %)", finnes(t, "tom rute på 10 %"), false);

t = fixture(); t.grupper.gjerde.ansatt[0] = null;
p("tom rute på 0 % før utfylt rute er advarsel", finnes(t, "tom rute på 0 %"), true);

t = fixture(); t.grupper.gjerde.ansatt[6] = null; t.grupper.gjerde.ansatt[7] = null;
p("tomme ruter etter siste utfylte er vanlege", finnes(t, "tom rute"), false);

t = fixture(); t.grupper.gjerde.selvstendig[0] = 20;
p("selvstendig under tilsett er advarsel", finnes(t, "under ansatt"), true);

t = fixture(); t.grupper.gjerde.selvstendig[0] = 38.35;
p("selvstendig som ikkje er tilsett × faktor er advarsel", finnes(t, "avviker fra ansatt"), true);

t = fixture(); t.selvstendigFaktor = undefined; t.grupper.gjerde.selvstendig[0] = 38.35;
p("utan faktor blir ikkje faktor-sjekken køyrd", finnes(t, "avviker"), false);

t = fixture(); t.trinn = [0, 10, 5, 15, 20, 25, 30, 35];
p("trinn som ikkje stig er feil", kontroll(t).some((x) => x.type === "feil"), true);

t = fixture(); t.selvstendigFaktor = "1,275";
p("faktor som tekst med komma gir ingen falske funn", kontroll(t), []);

t = fixture(); t.grupper.ledlys.ansatt[1] = null; t.grupper.ledlys.selvstendig[1] = 30;
p("selvstendig utan tilsett er advarsel", finnes(t, "står uten ansatt"), true);

// -- vindexKanonisk og vindexLikTabell: er tabellen den same? ---------------
const a1 = { trinn: [0, 5], grupper: { g: { navn: "G", ansatt: [1, null] } } };
const a2 = { grupper: { g: { ansatt: [1, null], navn: "G" } }, trinn: [0, 5] };
p("same innhald, ulik nøkkelrekkjefølgje, er lik", G("vindexLikTabell")(a1, a2), true);
const a3 = JSON.parse(JSON.stringify(a1)); a3.grupper.g.ansatt[0] = 1.01;
p("ein ulik verdi gjer ulik tabell", G("vindexLikTabell")(a1, a3), false);
const a4 = JSON.parse(JSON.stringify(a1)); a4.endraAvNavn = "Nokon";
p("nytt felt gjer ulik tabell", G("vindexLikTabell")(a1, a4), false);

// -- vindexSatsOppdatering: berre dei endra radene, punktnotasjon -------------
const endra = { gjerde: { ansatt: [22, 21, 20, 19, 18, 16, null, null] } };
const oppd = G("vindexSatsOppdatering")(endra, "Magnus Farstad", "2026-12-16T10:00:00.000Z");
p("berre endra rad og sporet er med", Object.keys(oppd).sort(), [
  "tabell.endraAvNavn", "tabell.endraTid", "tabell.grupper.gjerde.ansatt",
]);
p("sporet blir skrive", [oppd["tabell.endraAvNavn"], oppd["tabell.endraTid"]], ["Magnus Farstad", "2026-12-16T10:00:00.000Z"]);
p("ureinte rad (selvstendig) blir ikkje skriven", "tabell.grupper.gjerde.selvstendig" in oppd, false);
p("trinn og utanProvisjon blir ikkje skrivne", Object.keys(oppd).some((k) => /trinn|utanProvisjon|kjelde/.test(k)), false);
endra.gjerde.ansatt[0] = 999;
p("skrivinga er kopi, ikkje lenka til skjemaet", oppd["tabell.grupper.gjerde.ansatt"][0], 22);

let punktum = false;
try { G("vindexSatsOppdatering")({ "gj.v2": { ansatt: [1] } }, "x", "t"); } catch (e) { punktum = /Ugyldig varegruppe-id/.test(e.message); }
p("gruppe-id med punktum blir avvist", punktum, true);

// -- vindexSatsTabellMed: same endring i minnet ----------------------------------
const orig = fixture();
const ny = G("vindexSatsTabellMed")(orig, { gjerde: { ansatt: [22, 21, 20, 19, 18, 16, null, null] } }, "Magnus", "2026-12-16T10:00:00.000Z");
p("endra rad er oppdatert", ny.grupper.gjerde.ansatt[4], 18);
p("ureinte rad i same gruppe er lik", ny.grupper.gjerde.selvstendig, orig.grupper.gjerde.selvstendig);
p("ureinte gruppe er lik", ny.grupper.ledlys, orig.grupper.ledlys);
p("originalen er ikkje endra", orig.grupper.gjerde.ansatt[4], 17.83);
p("sporet er med", [ny.endraAvNavn, ny.endraTid], ["Magnus", "2026-12-16T10:00:00.000Z"]);

// -- Same endring slår gjennom i satsoppslaget ---------------------------------
G("vindexSettProvisjon")({ tabell: ny, utanProvisjon: ["1234"] });
p("ny sats for gjerde 20 % (ansatt) er 18", G("vindexProvisjonssats")("gjerde", 20, false).prosent, 18);
p("ledlys er uendra etter lagring", G("vindexProvisjonssats")("ledlys", 0, false).prosent, 32);

// Regresjon: utanProvisjon må ikkje tømast når lista blir gitt som kopi
p("utanProvisjon er med etter oppdatering", [...G("VINDEX_UTAN_PROVISJON")], ["1234"]);

// Rabattmatrisa er lineær mellom trinna. Fixturen er sett inn på nytt her,
// slik at tala under er dei opphavlege (10 % = 20,29, 15 % = 19,13).
G("vindexSettProvisjon")({ tabell: fixture(), utanProvisjon: ["1234"] });
p("12 % gjerde ansatt: 19,83", G("vindexProvisjonssats")("gjerde", 12, false).prosent, 19.83);
p("12 % gjerde: trinn er den faktiske rabatten", G("vindexProvisjonssats")("gjerde", 12, false).trinn, 12);
p("12,5 % gjerde ansatt: midt mellom 20,29 og 19,13", G("vindexProvisjonssats")("gjerde", 12.5, false).prosent, 19.71);
p("17 % gjerde ansatt: 18,61", G("vindexProvisjonssats")("gjerde", 17, false).prosent, 18.61);
p("nøyaktig trinn 20 % gir 17,83", G("vindexProvisjonssats")("gjerde", 20, false).prosent, 17.83);
p("27,5 % gjerde: mangler sats over 25 %-trinnet", G("vindexProvisjonssats")("gjerde", 27.5, false), null);

// -- Klemming, hol og avrunding i rabattmatrisa -----------------------------
G("vindexSettProvisjon")({ tabell: fixture(), utanProvisjon: ["1234"] });
// Negativ rabatt ekstrapolerer ikkje: den blir klemt til nedste trinn
p("gjerde -5 %: nedste trinn, 22,25", G("vindexProvisjonssats")("gjerde", -5, false).prosent, 22.25);
p("gjerde -5 %: trinn er 0", G("vindexProvisjonssats")("gjerde", -5, false).trinn, 0);
p("gjerde 0 %: 22,25", G("vindexProvisjonssats")("gjerde", 0, false).prosent, 22.25);
// Over øvste trinn: null prosent og overTabellen
p("gjerde 36 %: over tabellen", G("vindexProvisjonssats")("gjerde", 36, false).overTabellen, true);
p("gjerde 2,5 %: 21,79 (halv opp)", G("vindexProvisjonssats")("gjerde", 2.5, false).prosent, 21.79);
// Eit tomt trinn midt i rekkja gir «mangler sats» for intervalla som går inn i det
const hol = fixture();
hol.grupper.gjerde.ansatt[1] = null;
G("vindexSettProvisjon")({ tabell: hol, utanProvisjon: ["1234"] });
p("hol 3 %: mangler sats", G("vindexProvisjonssats")("gjerde", 3, false), null);
p("hol 12 %: 19,83 (mellom 10 og 15)", G("vindexProvisjonssats")("gjerde", 12, false).prosent, 19.83);
// Ledlys har berre 0-trinnet i arket: ein rabatt mellom 0 og 5 har ingen sats
G("vindexSettProvisjon")({ tabell: fixture(), utanProvisjon: ["1234"] });
p("ledlys 3 %: mangler sats (avgjerd for Magnus)", G("vindexProvisjonssats")("ledlys", 3, false), null);

console.log(`\n${ok} testar OK${feil ? `, ${feil} FEIL` : ", ingen feil"}`);
process.exit(feil ? 1 : 0);
