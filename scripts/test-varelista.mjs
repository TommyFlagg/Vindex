// Tester for søk på leverandør i varelista. Køyr: node scripts/test-varelista.mjs
import fs from "node:fs";
import vm from "node:vm";
const kjelde = fs.readFileSync("js/lagerside.js", "utf8");
const a = kjelde.indexOf("function trefflista()");
const b = kjelde.indexOf("\n}\n", a) + 3;
const ctx = { sok: "", berreLagervarer: false, lokfilter: "", lagerdata: { varer: [
  { artnr: "1001", benevning: "Skrue 4x40", leverandor: "Stavik Trevare" },
  { artnr: "1002", benevning: "Plate", leverandor: "Annen leverandør" },
  { artnr: "1003", benevning: "Trebjelke Stavik", leverandor: "" },
  { artnr: "1004", benevning: "Lim", lagervare: false, leverandor: "Stavik Trevare" },
] } };
vm.runInNewContext(kjelde.slice(a, b) + ";this.trefflista = trefflista;", ctx);
const finn = (t) => { ctx.sok = t; return ctx.trefflista().map((v) => v.artnr).join(","); };
const r1 = finn("stavik"), r2 = finn("1002"), r3 = finn("lim");
console.log("søk 'stavik' →", r1, "(forventa 1001,1003,1004: treff på leverandør og benevning)");
console.log("søk '1002' →", r2, "(forventa 1002)");
console.log("søk 'lim' →", r3, "(forventa 1004: ikkje-lagervare blir funnen)");
const ok = r1 === "1001,1003,1004" && r2 === "1002" && r3 === "1004";
console.log(ok ? "OK" : "FEIL");
process.exit(ok ? 0 : 1);
