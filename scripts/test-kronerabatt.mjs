// Tester for rabatt over heile tilbodet. Køyr: node scripts/test-kronerabatt.mjs
// Ei kronesum over tilbodet blir fordelt på linjene innanfor grensene deira.
// Linjer med eigen rabatt beheld han, og ei lagra sum som er lik det prosentane
// gir, er ingen overstyring. Då skal fordelinga ikkje endrast.
import fs from "node:fs";
import vm from "node:vm";
const kjelde = fs.readFileSync(process.cwd() + "/js/oppfolging.js", "utf8").replace(/^export /gm, "");

// Grensene per artikkel. A toler 35 %, B 25 %, C ingenting (stolpefot).
const MAKS = { A: 35, B: 25, C: 0 };
const ctx = vm.runInNewContext(
  kjelde + "\n;({ fd: fordelKronerabatt, rt: vindexRegnTilbod })",
  {
    console, Math, Number, String, Object, Array, JSON, parseFloat, isFinite, Set, Map, Date,
    VINDEX_MONTERING: {},
    vindexMaksRabatt: (kode) => (kode in MAKS ? MAKS[kode] : 100),
  }
);

let ok = 0, feil = 0;
const p = (namn, fekk, venta) => {
  const a = JSON.stringify(fekk), b = JSON.stringify(venta);
  if (a === b) ok++;
  else { feil++; console.log("FEIL:", namn, "\n  fekk:", a, "\n  venta:", b); }
};

// --- fordelKronerabatt isolert -------------------------------------------
const linjer = (...rader) => rader.map(([sum, maksRabatt]) => ({ sum, maksRabatt }));
const kronerPaaLinjer = (ls) => ls.map((l) => l.rabattKr);

{
  const ls = linjer([1000, 35], [500, 0], [1000, 25]);
  ctx.fd(ls, 300);
  p("300 kr fordelt etter toleranse", kronerPaaLinjer(ls), [175, 0, 125]);
  p("stolpefot får null", ls[1].rabattKr, 0);
  p("prosent per linje følgjer kronene", ls[0].rabattProsent, 17.5);
}
{
  const ls = linjer([1000, 35], [500, 0], [1000, 25]);
  p("full utnytting returnerer summen", ctx.fd(ls, 600), 600);
  p("full utnytting gir 350 + 0 + 250", kronerPaaLinjer(ls), [350, 0, 250]);
}
{
  const ls = linjer([1000, 35], [1000, 25]);
  ctx.fd(ls, 1);
  p("1 krone går til første linje med rom", kronerPaaLinjer(ls), [1, 0]);
  const ls2 = linjer([333, 35], [777, 25], [1234, 30]);
  const gitt = ctx.fd(ls2, 500);
  const sum = ls2.reduce((n, l) => n + l.rabattKr, 0);
  p("summen av linjene er lik det som er gitt", sum, gitt);
  p("gitt er kronerabatten når den får plass", gitt, 500);
  p("ingen linje går over sin toleranse", ls2.every((l) => l.rabattKr <= Math.round((l.sum * l.maksRabatt) / 100)), true);
}
{
  const ls = linjer([0, 35], [1000, 0]);
  p("null kroner gir null", ctx.fd(ls, 0), 0);
  const ls2 = linjer([0, 35], [1000, 0]);
  p("ingen linje har rom: ingen rabatt", ctx.fd(ls2, 50), 0);
}
{
  // Eigen rabatt blir ståande; kronene som er att går til dei andre linjene.
  const ls = [
    { sum: 1000, maksRabatt: 35, eigenRabatt: true, rabattKr: 100 },
    { sum: 1000, maksRabatt: 25, eigenRabatt: false },
  ];
  p("eigen linje beheld sin rabatt, resten får det som er att", ctx.fd(ls, 300), 300);
  p("eigen linje: 100 kr", ls[0].rabattKr, 100);
  p("andre linje: 200 kr", ls[1].rabattKr, 200);
  const ls2 = [
    { sum: 1000, maksRabatt: 35, eigenRabatt: true, rabattKr: 400 },
    { sum: 1000, maksRabatt: 25, eigenRabatt: false },
  ];
  p("eigen rabatt større enn kronesummen: den vinn", ctx.fd(ls2, 300), 400);
  p("andre linje får ingenting", ls2[1].rabattKr, 0);
}

// --- vindexRegnTilbod: lagra tilbod og overstyring ------------------------
const linje = (kode, sum, rabatt) => ({ navn: kode, kode, antall: 1, enhetspris: sum, rabatt });
const tilbod = (extra) => ({
  linjer: [linje("A", 1000), linje("B", 1000)],
  montering: {},
  frakt: {},
  ...extra,
});
const rabattPaaLinjer = (r) => r.linjer.map((l) => l.rabattKr);

{
  // Prosentrabatt 20 %. Lagra sum er 400 kr, og den må ikkje gjere om fordelinga.
  const forst = ctx.rt(tilbod({ rabattProsent: 20 }));
  p("prosent 20 %: 200 og 200 kr", rabattPaaLinjer(forst), [200, 200]);
  p("prosent 20 %: totalt 400 kr", forst.rabattKr, 400);
  const lagra = ctx.rt(tilbod({ rabattProsent: 20, rabattKr: forst.rabattKr }));
  p("lagra sum = prosent: fordelinga står", rabattPaaLinjer(lagra), [200, 200]);
  p("lagra sum = prosent: ingen avkorting", lagra.rabattAvkorta, false);
}
{
  // Kronerabatt er ein overstyring: 300 kr over to linjer med ulik toleranse.
  const r = ctx.rt(tilbod({ rabattKr: 300 }));
  p("overstyring 300 kr: fordelt etter toleranse", rabattPaaLinjer(r), [175, 125]);
  p("overstyring 300 kr: totalt 300", r.rabattKr, 300);
  p("overstyring 300 kr: etter rabatt 1700", r.etterRabatt, 1700);
}
{
  // Linje A har eigen rabatt 10 %. Kronene som er att, går til B.
  const r = ctx.rt({
    linjer: [linje("A", 1000, "10"), linje("B", 1000, "")],
    montering: {}, frakt: {}, rabattKr: 300,
  });
  p("eigen 10 % på A beheld 100 kr", r.linjer[0].rabattKr, 100);
  p("B får resten: 200 kr", r.linjer[1].rabattKr, 200);
  p("totalt 300 kr", r.rabattKr, 300);
}
{
  // Eigen rabatt 40 % blir avgrensa til 35 %, og den vinn over ei mindre kronesum.
  const r = ctx.rt({
    linjer: [linje("A", 1000, "40"), linje("B", 1000, "")],
    montering: {}, frakt: {}, rabattKr: 300,
  });
  p("eigen rabatt over kronesummen: A får 350", r.linjer[0].rabattKr, 350);
  p("eigen rabatt over kronesummen: B får 0", r.linjer[1].rabattKr, 0);
  p("eigen rabatt over kronesummen: totalt 350", r.rabattKr, 350);
}
{
  // Kronesum over det som grensene tillet: avkortes, og det blir sagt frå.
  const r = ctx.rt(tilbod({ rabattKr: 1000 }));
  p("over grensa: totalt 600", r.rabattKr, 600);
  p("over grensa: avkorta", r.rabattAvkorta, true);
}
{
  // Stolpefot (C) toler ingenting, og får ikkje kronerabatt.
  const r = ctx.rt({
    linjer: [linje("C", 1000, ""), linje("A", 1000, "")],
    montering: {}, frakt: {}, rabattKr: 100,
  });
  p("stolpefot får 0 kr", r.linjer[0].rabattKr, 0);
  p("A får 100 kr", r.linjer[1].rabattKr, 100);
}

// --- lagra tilbod og kronesum skriven inn -------------------------------
{
  // Lagra prosent-tilbod utan kronesum skriven inn: prosenten gjeld, også
  // om den gamle summa står att i rabattKr.
  const r = ctx.rt(tilbod({ rabattProsent: 15, rabattKr: 200, rabattKrOverstyring: null }));
  p("lagra prosent 15 med gammal sum: 150 og 150", rabattPaaLinjer(r), [150, 150]);
  p("lagra prosent 15: totalt 300", r.rabattKr, 300);
}
{
  // Mengda er endra sidan sist: prosenten gjeld på den nye summen.
  const r = ctx.rt({
    linjer: [{ navn: "A", kode: "A", antall: 2, enhetspris: 1000 }, linje("B", 1000)],
    montering: {}, frakt: {}, rabattProsent: 10, rabattKr: 200, rabattKrOverstyring: null,
  });
  p("mengd endra, lagra sum: 200 og 100", rabattPaaLinjer(r), [200, 100]);
}
{
  // Kronesum skriven inn er ein overstyring, også når prosenten er endra.
  // 250 kr over 15 % (300 kr): fordelt etter toleranse, med restkrona til A.
  const r = ctx.rt(tilbod({ rabattProsent: 15, rabattKrOverstyring: 250 }));
  p("kronesum 250 skriven inn: 146 og 104", rabattPaaLinjer(r), [146, 104]);
  // Kronesum lik prosenten gir ingen overstyring.
  const lik = ctx.rt(tilbod({ rabattProsent: 15, rabattKrOverstyring: 300 }));
  p("kronesum lik prosenten: prosenten står", rabattPaaLinjer(lik), [150, 150]);
}
{
  // Under ein krone er ingen overstyring.
  const r = ctx.rt(tilbod({ rabattProsent: 10, rabattKrOverstyring: 0.4 }));
  p("0,4 kr: prosenten står", rabattPaaLinjer(r), [100, 100]);
}

// --- melding når eigen rabatt gir meir enn kronesummen ---------------------
{
  const r = ctx.rt({
    linjer: [linje("A", 1000, "20"), linje("B", 1000, "")],
    montering: {}, frakt: {}, rabattKrOverstyring: 100,
  });
  p("eigen rabatt over kronesummen: flagg", r.rabattMeirEnnKr, true);
  p("eigen rabatt over kronesummen: skrivne kroner", r.rabattKrOnska, 100);
  p("eigen rabatt over kronesummen: totalt 200", r.rabattKr, 200);
}
{
  const r = ctx.rt(tilbod({ rabattKrOverstyring: 300 }));
  p("ingen eigen rabatt: ingen melding", r.rabattMeirEnnKr, false);
}

// --- avtalt pris: differansen er rabatten, eller påslaget ------------------
{
  // 2000 veiledende, avtalt 1500: 500 kr fordelt etter toleranse (350 og 250 gir 292 og 208)
  const r = ctx.rt(tilbod({ fastpris: 1500 }));
  p("avtalt 1500: totalt 500 kr", r.rabattKr, 500);
  p("avtalt 1500: fordelt 292 og 208", rabattPaaLinjer(r), [292, 208]);
  p("avtalt 1500: prosjekt 1500", r.prosjekt, 1500);
  p("avtalt 1500: ikkje avkorta", r.fastprisOverGrensa, false);
  p("avtalt 1500: ingen påslag", r.paslag, 0);
}
{
  // 2000 veiledende, avtalt 2400: påslag 400, fordelt etter summen, satsen er 0 %
  const r = ctx.rt(tilbod({ fastpris: 2400 }));
  p("påslag: -200 og -200 kr", rabattPaaLinjer(r), [-200, -200]);
  p("påslag: satsen er 0 %", r.linjer.map((l) => l.rabattProsent), [0, 0]);
  p("påslag: 400 kr", r.paslag, 400);
  p("påslag: prosjekt 2400", r.prosjekt, 2400);
}
{
  // Ein avtalt pris som krev meir enn grensene, blir flagga
  const r = ctx.rt(tilbod({ fastpris: 500 }));
  p("over grensa: flagga", r.fastprisOverGrensa, true);
}
{
  // Avtalt pris går framfor kronesummen
  const r = ctx.rt(tilbod({ fastpris: 1500, rabattKrOverstyring: 100 }));
  p("avtalt pris går framfor kronesum: 500", r.rabattKr, 500);
}

console.log(`${ok} testar OK${feil ? ", " + feil + " FEIL" : ", ingen feil"}`);
process.exit(feil ? 1 : 0);
