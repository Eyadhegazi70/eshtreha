import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc, writeBatch, increment, query, where } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// ضع بيانات مشروعك هنا (Firebase Console > Project settings > Your apps)
const firebaseConfig = {
  apiKey: "AIzaSyD1NAA2GQE0PpkVRIRyOiNeOOzY4FpvssI",
  authDomain: "cashier-app-dc260.firebaseapp.com",
  projectId: "cashier-app-dc260",
  storageBucket: "cashier-app-dc260.firebasestorage.app",
  messagingSenderId: "864890938535",
  appId: "1:864890938535:web:46b3b73334aca559c6e782",
  measurementId: "G-GNZ57S3FY8"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const egp = n => Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 }) + " ج.م";
const today = () => new Date().toLocaleDateString("en-CA");
const month = () => today().slice(0, 7);
const norm = t => String(t).toLowerCase().replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

let uid, products = [], sales = [], data = null, editing = null, timer;
const userRef = () => doc(db, "users", uid);
const col = name => collection(db, "users", uid, name);
const toast = t => { $("toast").textContent = t; clearTimeout(timer); timer = setTimeout(() => $("toast").textContent = "", 3500); };
const fail = () => toast("حصلت مشكلة في الحفظ، راجع الاتصال وقواعد Firebase");

// ---------- الحسابات ----------
$("authForm").onsubmit = async e => {
  e.preventDefault();
  const fn = e.submitter.value === "up" ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
  $("authMsg").textContent = "لحظة...";
  try { await fn(auth, $("email").value, $("pass").value); $("authMsg").textContent = ""; }
  catch (err) {
    $("authMsg").textContent = {
      "auth/email-already-in-use": "الإيميل ده عليه حساب بالفعل",
      "auth/invalid-credential": "الإيميل أو الباسورد غلط",
      "auth/network-request-failed": "مفيش اتصال بالنت"
    }[err.code] || "معرفتش أدخل: " + err.code;
  }
};

onAuthStateChanged(auth, user => {
  $("auth").hidden = !!user;
  $("app").hidden = !user;
  if (!user) return;
  uid = user.uid;
  $("who").textContent = "الحساب: " + user.email;
  onSnapshot(col("products"), { includeMetadataChanges: true }, s => {
    products = s.docs.map(d => ({ id: d.id, ...d.data() }));
    $("sync").textContent = s.metadata.hasPendingWrites ? "⏳ مستني المزامنة" : s.metadata.fromCache ? "📴 بيانات من الجهاز" : "✅ محفوظ على السحابة";
    render();
  }, fail);
  onSnapshot(query(col("sales"), where("day", ">=", month() + "-01")), s => {
    sales = s.docs.map(d => d.data());
    render();
  }, fail);
  onSnapshot(userRef(), { includeMetadataChanges: true }, s => {
    if (!s.exists() && s.metadata.fromCache) return;
    data = s.data() || {};
    document.documentElement.dataset.theme = data.theme || "light";
    render();
  }, fail);
  show("sell");
});
$("logout").onclick = async () => { await signOut(auth); location.reload(); };

// ---------- العرض ----------
const row = (p, buttons) => `<div class="row ${p.qty <= 0 ? "out" : p.qty < 10 ? "low" : ""}">
  <span><b>${esc(p.name)}</b><small>كود: <bdi>${esc(p.code)}</bdi> | المخزون: ${p.qty}</small></span><b>${egp(p.price)}</b>${buttons}</div>`;

function renderResults() {
  const q = norm($("q").value);
  $("results").innerHTML = products.filter(p => norm(p.name).includes(q) || norm(p.code).includes(q))
    .map(p => row(p, `<button data-sell="${p.id}" ${p.qty <= 0 ? "disabled" : ""}>${p.qty <= 0 ? "خلص" : "بيع"}</button>`))
    .join("") || "<p>مفيش منتج بالاسم أو الكود ده. ضيفه من صفحة المنتجات.</p>";
}

function render() {
  renderResults();
  $("list").innerHTML = products.map(p => row(p, `<button class="alt" data-edit="${p.id}">تعديل</button><button class="alt" data-del="${p.id}">حذف</button>`)).join("") || "<p>لسه مفيش منتجات. ضيف أول منتج من فوق.</p>";

  const out = products.filter(p => p.qty <= 0), low = products.filter(p => p.qty > 0 && p.qty < 10);
  $("alerts").innerHTML = (out.length ? `<div class="warn out">⛔ خلص: ${out.map(p => esc(p.name)).join("، ")}</div>` : "")
    + (low.length ? `<div class="warn">⚠️ قرب يخلص: ${low.map(p => `${esc(p.name)} (${p.qty})`).join("، ")}</div>` : "");

  const day = sales.filter(s => s.day === today()), per = {};
  day.forEach(s => { per[s.pid] ??= { name: s.name, n: 0, sum: 0 }; per[s.pid].n++; per[s.pid].sum += s.price; });
  const total = arr => arr.reduce((t, s) => t + s.price, 0);
  const names = arr => arr.map(p => `<li>${esc(p.name)}: باقي ${p.qty}</li>`).join("") || "<li>مفيش</li>";
  $("stats").innerHTML = `<div class="box"><h2>النهارده</h2><p>اتباع ${day.length} قطعة بقيمة <b>${egp(total(day))}</b></p></div>
    <div class="box"><h2>اللي نقص من المخزون النهارده</h2>${Object.entries(per).map(([id, x]) => `<div class="row"><span><b>${esc(x.name)}</b><small>اتباع ${x.n} | باقي ${products.find(p => p.id === id)?.qty ?? "محذوف"}</small></span><b>${egp(x.sum)}</b></div>`).join("") || "<p>لسه مفيش بيع النهارده.</p>"}</div>
    <div class="box"><h2>قرب يخلص (أقل من 10)</h2><ul>${names(low)}</ul><h2>خلص</h2><ul>${names(out)}</ul></div>`;

  const m = data?.months?.[month()], revenue = total(sales.filter(s => s.day.startsWith(month())));
  if (!m) { $("summary").innerHTML = `<p>مبيعات الشهر: ${egp(revenue)}. اكتب المشتريات والهدف علشان أحسب المكسب.</p>`; return; }
  const net = revenue - m.bought, left = m.target - net;
  $("summary").innerHTML = `<h2>حسابات الشهر</h2><p>المبيعات: <b>${egp(revenue)}</b><br>المشتريات: <b>${egp(m.bought)}</b><br>المكسب (المبيعات ناقص المشتريات): <b>${egp(net)}</b><br>الهدف: <b>${egp(m.target)}</b></p><p>${left > 0 ? "فاضلك " + egp(left) + " على الهدف" : "🎉 وصلت للهدف"}</p>`;
}

// ---------- التنقل وقفل الحسابات ----------
const hash = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid + t)))].map(b => b.toString(16).padStart(2, "0")).join("");
function show(page) {
  document.querySelectorAll("main>section").forEach(s => s.classList.toggle("on", s.id === page));
  document.querySelectorAll("[data-p]").forEach(b => b.classList.toggle("on", b.dataset.p === page));
}
function welcome() {
  const m = data.months?.[month()];
  $("bought").value = m?.bought ?? "";
  $("target").value = m?.target ?? "";
  $("welcome").showModal();
}
function openMoney() { show("money"); welcome(); }
function go(page) {
  if (page !== "money") return show(page);
  if (!data) return toast("لحظة، البيانات لسه بتتحمل");
  if (!data.pinHash) return openMoney();
  $("pin").value = ""; $("lock").returnValue = ""; $("lock").showModal();
}
$("lock").onclose = async () => {
  if ($("lock").returnValue !== "ok") return;
  if (await hash($("pin").value) === data.pinHash) openMoney(); else toast("الباسورد غلط");
};
$("moneyForm").onsubmit = e => {
  if (e.submitter?.value === "skip") return;
  setDoc(userRef(), { months: { [month()]: { bought: +$("bought").value, target: +$("target").value } } }, { merge: true }).catch(fail);
};
$("editMoney").onclick = welcome;

// ---------- المنتجات والبيع ----------
$("q").oninput = renderResults;
$("pForm").onsubmit = e => {
  e.preventDefault();
  const p = { code: $("code").value.trim(), name: $("name").value.trim(), price: +$("price").value, qty: +$("qty").value };
  if (products.some(x => x.code === p.code && x.id !== editing)) return toast("الكود ده متسجل لمنتج تاني");
  setDoc(editing ? doc(col("products"), editing) : doc(col("products")), p).catch(fail);
  $("pForm").reset();
  toast("اتحفظ المنتج");
};
$("pForm").onreset = () => { editing = null; $("save").textContent = "إضافة المنتج"; };

function sell(p) {
  if (p.qty <= 0 || !confirm(`تأكيد بيع قطعة من ${p.name} بسعر ${egp(p.price)}؟`)) return;
  const left = p.qty - 1, batch = writeBatch(db);
  batch.update(doc(col("products"), p.id), { qty: increment(-1) });
  batch.set(doc(col("sales")), { pid: p.id, name: p.name, price: p.price, day: today() });
  batch.commit().catch(fail);
  toast(left === 0 ? `⛔ ${p.name} خلص` : left < 10 ? `⚠️ ${p.name} قرب يخلص، باقي ${left}` : "تم البيع");
}

document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const { p: page, sell: sid, edit, del, scan } = b.dataset;
  const find = id => products.find(x => x.id === id);
  if (page) go(page);
  if (sid) sell(find(sid));
  if (del && confirm("تحذف المنتج؟")) deleteDoc(doc(col("products"), del)).catch(fail);
  if (edit) {
    const x = find(edit);
    ["code", "name", "price", "qty"].forEach(k => $(k).value = x[k]);
    editing = edit; $("save").textContent = "حفظ التعديل"; scrollTo(0, 0);
  }
  if (scan) openCamera(scan);
});

// ---------- الكاميرا ----------
let cam;
async function openCamera(target) {
  $("camera").showModal();
  try {
    const c = cam = new Html5Qrcode("reader");
    await c.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 240, height: 130 } }, text => {
      if (cam !== c) return;
      $(target).value = text.trim();
      $("camera").close();
      renderResults();
    });
    if (cam !== c) await c.stop();
  } catch {
    $("camera").close();
    toast("الكاميرا مفتحتش. اسمح بالإذن وافتح الموقع من https");
  }
}
$("camera").onclose = async () => {
  const c = cam; cam = null;
  try { await c?.stop(); c?.clear(); } catch {}
};
$("closeCam").onclick = () => $("camera").close();

// ---------- الإعدادات ----------
$("theme").onclick = () => setDoc(userRef(), { theme: data?.theme === "dark" ? "light" : "dark" }, { merge: true }).catch(fail);
$("pinForm").onsubmit = async e => {
  e.preventDefault();
  if (!data) return toast("لحظة، البيانات لسه بتتحمل");
  if (data.pinHash && await hash($("oldPin").value) !== data.pinHash) return toast("الباسورد الحالي غلط");
  const pinHash = $("newPin").value ? await hash($("newPin").value) : "";
  setDoc(userRef(), { pinHash }, { merge: true }).catch(fail);
  $("pinForm").reset();
  toast(pinHash ? "اتحفظ الباسورد" : "اتلغى الباسورد");
};
$("backup").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ products, salesThisMonth: sales, months: data?.months }, null, 2)], { type: "application/json" }));
  a.download = `backup-${today()}.json`;
  a.click();
};