import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, signOut, sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential, updatePassword, GoogleAuthProvider, signInWithPopup, reauthenticateWithPopup, deleteUser } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, increment, query, where, getDocs } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// بيانات مشروع Firebase (cashier-app-dc260)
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
auth.languageCode = "ar";
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

const $ = id => document.getElementById(id);
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const egp = n => Number(n || 0).toLocaleString("ar-EG", { maximumFractionDigits: 2 }) + " ج.م";
const today = () => new Date().toLocaleDateString("en-CA");
const month = () => today().slice(0, 7);
const norm = t => String(t ?? "").toLowerCase().replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

// ---------- مفاتيح التخزين المحلي لوضع الضيف ----------
const LS = {
  mode: "cashier_guest_mode",
  products: "cashier_guest_products",
  sales: "cashier_guest_sales",
  purchases: "cashier_guest_purchases",
  data: "cashier_guest_data",
  passkey: "cashier_passkey_info"
};
const loadLS = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const saveLS = (k, val) => { try { localStorage.setItem(k, JSON.stringify(val)); } catch { toast("مساحة التخزين على الجهاز ممتلئة"); } };
const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let uid = null, isGuest = false, screenLocked = false, products = [], sales = [], purchases = [], cart = [], data = null, editing = null, timer, unsubs = [];
const userRef = () => doc(db, "users", uid);
const col = name => collection(db, "users", uid, name);
const toast = t => { $("toast").textContent = t; clearTimeout(timer); timer = setTimeout(() => $("toast").textContent = "", 3500); };
const fail = () => toast("حصلت مشكلة في الحفظ، راجع الاتصال وقواعد Firebase");
const clearListeners = () => { unsubs.forEach(fn => fn()); unsubs = []; };

// تحويل أي سجل بيع (فاتورة جديدة أو عملية بيع قديمة) إلى عناصر موحدة
const saleItems = s => Array.isArray(s.items)
  ? s.items
  : [{ pid: s.pid, name: s.name, price: +s.price || 0, cost: +s.cost || 0, qty: 1 }];

const saleTotals = s => {
  if (typeof s.total === "number") {
    return {
      total: s.total,
      cost: +s.totalCost || 0,
      profit: typeof s.profit === "number" ? s.profit : s.total - (+s.totalCost || 0)
    };
  }
  const items = saleItems(s);
  const total = items.reduce((t, i) => t + i.price * i.qty, 0);
  const cost = items.reduce((t, i) => t + i.cost * i.qty, 0);
  return { total, cost, profit: total - cost };
};

// ---------- رسائل أخطاء Firebase ----------
const authErrorMsg = code => ({
  "auth/email-already-in-use": "الإيميل ده عليه حساب بالفعل",
  "auth/invalid-credential": "الإيميل أو الباسورد غلط",
  "auth/user-not-found": "الحساب ده مش موجود، اضغط إنشاء حساب",
  "auth/wrong-password": "الباسورد غلط",
  "auth/invalid-email": "صيغة الإيميل مش صحيحة",
  "auth/weak-password": "الباسورد لازم يكون 6 حروف أو أرقام على الأقل",
  "auth/too-many-requests": "محاولات كتير غلط، استنى شوية وجرّب تاني",
  "auth/operation-not-allowed": "فعّل Email/Password من Firebase Authentication",
  "auth/unauthorized-domain": "ضيف دومين الموقع في Authorized domains جوه Firebase",
  "auth/popup-closed-by-user": "تم إغلاق نافذة تسجيل الدخول بجوجل",
  "auth/popup-blocked": "المتصفح منع فتح نافذة جوجل — اسمح بالنوافذ المنبثقة وجرّب تاني",
  "auth/account-exists-with-different-credential": "الإيميل ده مسجل بطريقة دخول تانية (جرب الإيميل والباسورد)",
  "auth/network-request-failed": "مفيش اتصال بالنت"
}[code] || "معرفتش أكمل العملية: " + code);

// ---------- التبديل بين الدخول وإنشاء الحساب والدخول كضيف ----------
function showAuthView(view) {
  $("loginView").hidden = view !== "login";
  $("signupView").hidden = view !== "signup";
  if ($("forgotView")) $("forgotView").hidden = view !== "forgot";
  $("loginMsg").textContent = "";
  $("signupMsg").textContent = "";
  if ($("forgotMsg")) {
    $("forgotMsg").textContent = "";
    $("forgotMsg").classList.remove("ok");
  }
  updatePasskeyUI();
}

$("goSignup").onclick = () => showAuthView("signup");
$("goLogin").onclick = () => showAuthView("login");
if ($("goForgot")) $("goForgot").onclick = () => {
  if ($("forgotEmail")) $("forgotEmail").value = $("email").value.trim();
  showAuthView("forgot");
};
if ($("backToLogin")) $("backToLogin").onclick = () => showAuthView("login");

// تسجيل الدخول بحساب Google
async function loginWithGoogle(msgId) {
  const msg = $(msgId) || $("loginMsg");
  msg.textContent = "لحظة...";
  try {
    localStorage.removeItem(LS.mode);
    isGuest = false;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const cred = await signInWithPopup(auth, provider);
    const user = cred.user;
    await setDoc(doc(db, "users", user.uid), {
      username: user.displayName || user.email?.split("@")[0] || "مستخدم",
      email: user.email || ""
    }, { merge: true }).catch(() => {});
    msg.textContent = "";
  } catch (err) {
    msg.textContent = authErrorMsg(err.code);
  }
}
if ($("googleBtn")) $("googleBtn").onclick = () => loginWithGoogle("loginMsg");
if ($("googleBtnSignup")) $("googleBtnSignup").onclick = () => loginWithGoogle("signupMsg");

// استعادة كلمة المرور عبر رابط البريد الإلكتروني من Firebase
if ($("forgotForm")) $("forgotForm").onsubmit = async e => {
  e.preventDefault();
  const email = $("forgotEmail").value.trim();
  $("forgotMsg").classList.remove("ok");
  $("forgotMsg").textContent = "جاري الإرسال...";
  try {
    await sendPasswordResetEmail(auth, email);
    $("forgotMsg").classList.add("ok");
    $("forgotMsg").textContent = "لو الإيميل مسجّل بالباسورد، هيوصلك رابط التغيير خلال دقيقة (راجع Spam/Junk، وحسابات Google بتغير باسوردها من جوجل نفسه).";
  } catch (err) {
    $("forgotMsg").textContent = authErrorMsg(err.code);
  }
};

function enterGuestMode() {
  screenLocked = false;
  clearListeners();
  isGuest = true;
  uid = "guest_local";
  localStorage.setItem(LS.mode, "1");
  products = loadLS(LS.products, []);
  sales = loadLS(LS.sales, []);
  purchases = loadLS(LS.purchases, []);
  data = loadLS(LS.data, { theme: "light", months: {} });
  document.documentElement.dataset.theme = data.theme || "light";

  $("auth").hidden = true;
  $("app").hidden = false;
  $("who").textContent = "الحساب: ضيف (محلي على الجهاز)";
  $("sync").textContent = "📱 محفوظ محلياً على جهازك";
  if ($("changePassForm")) $("changePassForm").hidden = true;
  if ($("deleteAccountBtn")) $("deleteAccountBtn").hidden = true;
  show("sell");
  updatePasskeyUI();
  render();
}

$("guestBtn").onclick = enterGuestMode;

$("loginForm").onsubmit = async e => {
  e.preventDefault();
  $("loginMsg").textContent = "لحظة...";
  try {
    localStorage.removeItem(LS.mode);
    isGuest = false;
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value);
    $("loginMsg").textContent = "";
    $("pass").value = "";
  } catch (err) {
    $("loginMsg").textContent = authErrorMsg(err.code);
  }
};

$("signupForm").onsubmit = async e => {
  e.preventDefault();
  const username = $("regName").value.trim();
  const email = $("regEmail").value.trim();
  const pass = $("regPass").value;
  const passConfirm = $("regPassConfirm").value;
  if (pass !== passConfirm) {
    $("signupMsg").textContent = "كلمتا المرور غير متطابقتين";
    return;
  }
  if (username.length < 2) {
    $("signupMsg").textContent = "اكتب اسم مستخدم من حرفين على الأقل";
    return;
  }
  $("signupMsg").textContent = "جاري إنشاء الحساب...";
  try {
    localStorage.removeItem(LS.mode);
    isGuest = false;
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: username });
    await setDoc(doc(db, "users", cred.user.uid), { username, email }, { merge: true }).catch(() => {});
    $("signupMsg").textContent = "";
    $("signupForm").reset();
  } catch (err) {
    $("signupMsg").textContent = authErrorMsg(err.code);
  }
};

onAuthStateChanged(auth, user => {
  if (!user) {
    if (localStorage.getItem(LS.mode) === "1") {
      enterGuestMode();
      return;
    }
    clearListeners();
    isGuest = false;
    screenLocked = false;
    uid = null; products = []; sales = []; purchases = []; cart = []; data = null;
    $("auth").hidden = false;
    $("app").hidden = true;
    showAuthView("login");
    return;
  }

  localStorage.removeItem(LS.mode);
  isGuest = false;
  clearListeners();
  $("auth").hidden = true;
  $("app").hidden = false;
  uid = user.uid;

  const updateWho = () => {
    const label = data?.username || user.displayName;
    $("who").textContent = label ? `الحساب: ${label} (${user.email})` : `الحساب: ${user.email}`;
  };
  updateWho();
  const usesPassword = user.providerData.some(p => p.providerId === "password");
  if ($("changePassForm")) $("changePassForm").hidden = !usesPassword;
  if ($("deleteAccountBtn")) $("deleteAccountBtn").hidden = false;

  unsubs.push(
    onSnapshot(col("products"), { includeMetadataChanges: true }, s => {
      products = s.docs.map(d => ({ id: d.id, ...d.data() }));
      $("sync").textContent = s.metadata.hasPendingWrites
        ? "⏳ مستني المزامنة"
        : s.metadata.fromCache
          ? "📴 بيانات من الجهاز"
          : "✅ محفوظ على السحابة";
      render();
    }, fail),

    onSnapshot(query(col("sales"), where("day", ">=", month() + "-01")), s => {
      sales = s.docs.map(d => ({ id: d.id, ...d.data() }));
      render();
    }, fail),

    onSnapshot(query(col("purchases"), where("day", ">=", month() + "-01")), s => {
      purchases = s.docs.map(d => ({ id: d.id, ...d.data() }));
      render();
    }, fail),

    onSnapshot(userRef(), { includeMetadataChanges: true }, s => {
      if (!s.exists() && s.metadata.fromCache) return;
      data = s.data() || {};
      document.documentElement.dataset.theme = data.theme || "light";
      updateWho();
      render();
    }, fail)
  );

  show("sell");
  updatePasskeyUI();
});

$("logout").onclick = async () => {
  screenLocked = false;
  clearListeners();
  if (isGuest) {
    localStorage.removeItem(LS.mode);
    isGuest = false;
    uid = null; cart = [];
    $("app").hidden = true;
    $("auth").hidden = false;
    showAuthView("login");
    toast("تم الخروج — بيانات الضيف لسه محفوظة على جهازك");
    return;
  }
  await signOut(auth);
  location.reload();
};

// ---------- عرض الصفحات ----------
const statusBadge = qty => qty <= 0
  ? `<span class="badge out">خلص</span>`
  : qty < 10
    ? `<span class="badge low">قرب يخلص (${qty})</span>`
    : `<span class="badge ok">متوفر (${qty})</span>`;

function renderResults() {
  const raw = $("q").value;
  const q = norm(raw);
  const exact = products.find(p => norm(p.code) === q && q !== "");

  if (exact) {
    $("pricePreview").hidden = false;
    $("pricePreview").innerHTML = `<span>${esc(exact.name)} — السعر: <b>${egp(exact.price)}</b></span>${statusBadge(exact.qty)}`;
  } else {
    $("pricePreview").hidden = true;
  }

  if (!q) {
    $("results").hidden = true;
    $("results").innerHTML = "";
    return;
  }

  $("results").hidden = false;
  const list = products.filter(p => norm(p.name).includes(q) || norm(p.code).includes(q));
  $("results").innerHTML = list.map(p => {
    const inCart = cart.find(c => c.pid === p.id)?.qty || 0;
    const avail = p.qty - inCart;
    return `<div class="row ${p.qty <= 0 ? "out" : p.qty < 10 ? "low" : ""}">
      <span><b>${esc(p.name)}</b><small>كود: <bdi>${esc(p.code)}</bdi> | متبقي بالمخزون: ${p.qty}${inCart ? ` (في الفاتورة: ${inCart})` : ""}</small></span>
      <b>${egp(p.price)}</b>
      <button type="button" data-add="${p.id}" ${avail <= 0 ? "disabled" : ""}>${avail <= 0 ? "خلص" : "+ للفاتورة"}</button>
    </div>`;
  }).join("") || `<p class="muted">مفيش منتج بالاسم أو الكود ده. ضيفه من صفحة المنتجات.</p>`;
}

function renderCart() {
  const total = cart.reduce((t, i) => t + i.price * i.qty, 0);
  const count = cart.reduce((t, i) => t + i.qty, 0);
  $("cartTotal").textContent = egp(total);
  $("cartDate").textContent = today();
  $("cartCount").textContent = `${count.toLocaleString("ar-EG")} قطعة`;
  $("checkoutBtn").disabled = cart.length === 0;
  $("clearCart").hidden = cart.length === 0;

  if (!cart.length) {
    $("cartItems").innerHTML = `<div class="receipt-empty">الفاتورة فاضية<br><small>اكتب كود المنتج أو اضغط «+ للفاتورة» لإضافة الأصناف</small></div>`;
    return;
  }

  $("cartItems").innerHTML = cart.map(item => `
    <div class="receipt-item">
      <div class="ri-top">
        <b>${esc(item.name)}</b>
        <strong class="ri-sum">${egp(item.price * item.qty)}</strong>
      </div>
      <div class="ri-bottom">
        <small>${item.qty} × ${egp(item.price)}</small>
        <div class="ri-actions">
          <div class="qty-ctrl">
            <button type="button" class="alt" data-dec="${item.pid}">-</button>
            <span>${item.qty}</span>
            <button type="button" class="alt" data-inc="${item.pid}">+</button>
          </div>
          <button type="button" class="alt danger-outline ri-del" data-rm="${item.pid}" title="حذف">✕</button>
        </div>
      </div>
    </div>
  `).join("");
}

function render() {
  renderResults();
  renderCart();

  $("list").innerHTML = products.map(p => {
    const buy = +p.buyPrice || 0;
    const unitProfit = (+p.price || 0) - buy;
    return `<div class="row ${p.qty <= 0 ? "out" : p.qty < 10 ? "low" : ""}">
      <span>
        <b>${esc(p.name)}</b>
        <small>كود: <bdi>${esc(p.code)}</bdi> | شراء: ${egp(buy)} | بيع: ${egp(p.price)} | مكسب القطعة: ${egp(unitProfit)} | المخزون: ${p.qty}</small>
      </span>
      <b>${egp(p.price)}</b>
      <button type="button" class="alt" data-edit="${p.id}">تعديل</button>
      <button type="button" class="alt danger-outline" data-del="${p.id}">حذف</button>
    </div>`;
  }).join("") || `<p class="muted">لسه مفيش منتجات. ضيف أول منتج من فوق.</p>`;

  const out = products.filter(p => p.qty <= 0), low = products.filter(p => p.qty > 0 && p.qty < 10);
  $("alerts").innerHTML = (out.length ? `<div class="warn out">⛔ خلص: ${out.map(p => esc(p.name)).join("، ")}</div>` : "")
    + (low.length ? `<div class="warn">⚠️ قرب يخلص: ${low.map(p => `${esc(p.name)} (${p.qty})`).join("، ")}</div>` : "");

  const pulled = {};
  const monthSales = sales.filter(s => (s.day || "").startsWith(month()));
  monthSales.forEach(s => {
    saleItems(s).forEach(i => {
      pulled[i.pid] ??= { name: i.name, qty: 0, sum: 0 };
      pulled[i.pid].qty += i.qty;
      pulled[i.pid].sum += i.price * i.qty;
    });
  });

  const monthPurchases = purchases.filter(p => (p.day || "").startsWith(month()));
  const sortedPurchases = [...monthPurchases].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const purTodayTotal = monthPurchases.filter(p => p.day === today()).reduce((t, p) => t + (+p.cost || 0), 0);
  const purMonthTotal = monthPurchases.reduce((t, p) => t + (+p.cost || 0), 0);

  $("statsContent").innerHTML = `
    <div class="box">
      <h2 class="section-title">المنتجات اللي اتسحبت من المخزن (الشهر ده)</h2>
      <div class="list-stack">
      ${Object.entries(pulled).map(([id, x]) => {
        const prod = products.find(p => p.id === id);
        const badge = prod ? statusBadge(prod.qty) : `<span class="badge out">محذوف</span>`;
        return `<div class="row">
          <span><b>${esc(x.name)}</b><small>اتسحب: ${x.qty} قطعة | القيمة: ${egp(x.sum)}</small></span>
          ${badge}
        </div>`;
      }).join("") || `<p class="muted">لسه مفيش منتجات اتسحبت الشهر ده.</p>`}
      </div>
    </div>

    <div class="box">
      <h2 class="section-title">سجل البضاعة اللي اشتريتها</h2>
      <p class="muted" style="margin-bottom:8px">إجمالي النهارده: <b>${egp(purTodayTotal)}</b> — إجمالي الشهر: <b>${egp(purMonthTotal)}</b></p>
      <div class="list-stack">
        ${sortedPurchases.map(p => `<div class="row">
          <span><b>${esc(p.name)}</b><small>الكمية: ${p.qty} | التاريخ: ${esc(p.day)}</small></span>
          <b>${egp(p.cost)}</b>
          <button type="button" class="alt danger-outline" data-delpur="${p.id}">حذف</button>
        </div>`).join("") || `<p class="muted">لسه مسجّلتش مشتريات بضاعة.</p>`}
      </div>
    </div>

    <div class="box">
      <h2 class="section-title">نواقص المخزون</h2>
      <p class="muted">قرب يخلص (أقل من 10): ${low.length ? low.map(p => `${esc(p.name)} (${p.qty})`).join("، ") : "مفيش"}</p>
      <p class="muted" style="margin-top:6px">خلص تماماً: ${out.length ? out.map(p => esc(p.name)).join("، ") : "مفيش"}</p>
    </div>
  `;

  const todaySales = monthSales.filter(s => s.day === today());
  const todayRev = todaySales.reduce((t, s) => t + saleTotals(s).total, 0);
  const todayCost = todaySales.reduce((t, s) => t + saleTotals(s).cost, 0);
  const todayProfit = todaySales.reduce((t, s) => t + saleTotals(s).profit, 0);

  const monthRev = monthSales.reduce((t, s) => t + saleTotals(s).total, 0);
  const monthInvoiceProfit = monthSales.reduce((t, s) => t + saleTotals(s).profit, 0);
  const m = data?.months?.[month()];
  const monthBoughtTotal = (m?.bought || 0) + purMonthTotal;
  const netMonth = monthRev - monthBoughtTotal;

  $("summary").innerHTML = `
    <div class="kpi-grid">
      <div class="kpi profit"><small>مكسب النهارده (من الفواتير)</small><strong>${egp(todayProfit)}</strong></div>
      <div class="kpi"><small>مبيعات النهارده (${todaySales.length} فاتورة)</small><strong>${egp(todayRev)}</strong></div>
      <div class="kpi cost"><small>تكلفة المباع النهارده</small><strong>${egp(todayCost)}</strong></div>
      <div class="kpi cost"><small>مشتريات بضاعة النهارده</small><strong>${egp(purTodayTotal)}</strong></div>
    </div>
    <div class="box">
      <h2 class="section-title">ملخص حسابات الشهر (${month()})</h2>
      ${m ? `
        <p>إجمالي مبيعات الشهر: <b>${egp(monthRev)}</b></p>
        <p>مكاسب الفواتير (بيع - شراء القطع): <b>${egp(monthInvoiceProfit)}</b></p>
        <p>مشتريات الشهر المسجلة (البداية): <b>${egp(m.bought)}</b></p>
        <p>مشتريات إضافية من صفحة الإحصائيات: <b>${egp(purMonthTotal)}</b></p>
        <p>الصافي (المبيعات - كل المشتريات): <b>${egp(netMonth)}</b></p>
        <p>هدف المكسب الشهري: <b>${egp(m.target)}</b></p>
        <p style="margin-top:6px;font-weight:800">${m.target - monthInvoiceProfit > 0 ? "فاضلك " + egp(m.target - monthInvoiceProfit) + " على الهدف" : "🎉 وصلت للهدف"}</p>
      ` : `<p class="muted">مبيعات الشهر: <b>${egp(monthRev)}</b> — اضغط الزرار بالأسفل واكتب اشتريت بضاعة الشهر ده بكام وهدف المكسب.</p>`}
    </div>
  `;
}

// ---------- التنقل وقفل الحسابات ----------
const hash = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid + t)))].map(b => b.toString(16).padStart(2, "0")).join("");
function show(page) {
  document.querySelectorAll("main>section").forEach(s => s.classList.toggle("on", s.id === page));
  document.querySelectorAll("[data-p]").forEach(b => b.classList.toggle("on", b.dataset.p === page));
}
function welcome() {
  const m = data?.months?.[month()];
  $("bought").value = m?.bought ?? "";
  $("target").value = m?.target ?? "";
  $("welcome").showModal();
}
function openMoney() {
  show("money");
  if (!data?.months?.[month()]) welcome();
}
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
  const entry = { bought: +$("bought").value, target: +$("target").value };
  if (isGuest) {
    data = { ...data, months: { ...(data?.months || {}), [month()]: entry } };
    saveLS(LS.data, data);
    render();
  } else {
    setDoc(userRef(), { months: { [month()]: entry } }, { merge: true }).catch(fail);
  }
  toast("اتحفظت بيانات الشهر");
};
$("editMoney").onclick = welcome;

// ---------- إدارة المنتجات ----------
$("pForm").onsubmit = e => {
  e.preventDefault();
  const p = {
    code: $("code").value.trim(),
    name: $("name").value.trim(),
    buyPrice: +$("buyPrice").value,
    price: +$("price").value,
    qty: +$("qty").value
  };
  if (products.some(x => x.code === p.code && x.id !== editing)) return toast("الكود ده متسجل لمنتج تاني");
  if (isGuest) {
    if (editing) products = products.map(x => x.id === editing ? { id: editing, ...p } : x);
    else products.push({ id: genId(), ...p });
    saveLS(LS.products, products);
    render();
  } else {
    setDoc(editing ? doc(col("products"), editing) : doc(col("products")), p).catch(fail);
  }
  $("pForm").reset();
  toast("اتحفظ المنتج");
};
$("pForm").onreset = () => { editing = null; $("save").textContent = "إضافة المنتج"; };

// ---------- سجل المشتريات في صفحة الإحصائيات ----------
$("purchaseForm").onsubmit = e => {
  e.preventDefault();
  const item = {
    name: $("purName").value.trim(),
    qty: +$("purQty").value,
    cost: +$("purCost").value,
    day: today(),
    createdAt: Date.now()
  };
  if (isGuest) {
    purchases.push({ id: genId(), ...item });
    saveLS(LS.purchases, purchases);
    render();
  } else {
    setDoc(doc(col("purchases")), item).catch(fail);
  }
  $("purchaseForm").reset();
  toast("اتسجلت المشتريات");
};

// ---------- نقطة البيع (الفاتورة والطباعة) ----------
$("q").oninput = renderResults;

function addToCart(p) {
  if (!p) return toast("المنتج مش موجود");
  const existing = cart.find(c => c.pid === p.id);
  const currentQty = existing ? existing.qty : 0;
  if (currentQty + 1 > p.qty) return toast(`الكمية المتاحة من ${p.name} هي ${p.qty} فقط`);
  if (existing) existing.qty++;
  else cart.push({ pid: p.id, name: p.name, code: p.code, price: +p.price || 0, cost: +p.buyPrice || 0, qty: 1 });
  toast(`اتضاف ${p.name} (${egp(p.price)})`);
  render();
}

$("codeLookupForm").onsubmit = e => {
  e.preventDefault();
  const q = norm($("q").value);
  if (!q) return;
  const match = products.find(p => norm(p.code) === q) || products.find(p => norm(p.name).includes(q));
  if (!match) return toast("مفيش منتج بالكود أو الاسم ده");
  addToCart(match);
  $("q").value = "";
  renderResults();
};

$("clearCart").onclick = () => {
  if (confirm("تفريغ الفاتورة الحالية؟")) { cart = []; render(); }
};

function showReceipt(inv) {
  $("receiptPrint").innerHTML = `
    <h3>🧾 اشتريها</h3>
    <div class="r-meta">
      فاتورة رقم: #${esc(inv.invoiceNo)}<br>
      التاريخ: ${esc(inv.day)} — ${new Date(inv.createdAt).toLocaleTimeString("ar-EG")}
    </div>
    <table>
      <thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
      <tbody>
        ${inv.items.map(i => `<tr>
          <td>${esc(i.name)}</td>
          <td>${i.qty}</td>
          <td>${egp(i.price)}</td>
          <td>${egp(i.price * i.qty)}</td>
        </tr>`).join("")}
      </tbody>
    </table>
    <div class="r-total"><span>الإجمالي</span><span>${egp(inv.total)}</span></div>
    <p class="r-thanks">شكراً لتسوقكم معنا</p>
  `;
  $("receiptDialog").showModal();
}

$("checkoutBtn").onclick = () => {
  if (!cart.length) return;
  const items = cart.map(i => ({ ...i }));
  const total = items.reduce((t, i) => t + i.price * i.qty, 0);
  const totalCost = items.reduce((t, i) => t + i.cost * i.qty, 0);
  const profit = total - totalCost;
  const invoiceNo = String(Date.now()).slice(-6);
  const inv = { invoiceNo, items, total, totalCost, profit, day: today(), createdAt: Date.now() };

  if (isGuest) {
    items.forEach(i => {
      const prod = products.find(p => p.id === i.pid);
      if (prod) prod.qty -= i.qty;
    });
    sales.push({ id: genId(), ...inv });
    saveLS(LS.products, products);
    saveLS(LS.sales, sales);
  } else {
    const batch = writeBatch(db);
    items.forEach(i => batch.update(doc(col("products"), i.pid), { qty: increment(-i.qty) }));
    batch.set(doc(col("sales")), inv);
    batch.commit().catch(fail);
  }

  cart = [];
  render();
  showReceipt(inv);
  toast(`تم حفظ الفاتورة — الإجمالي: ${egp(total)}`);
};

$("printReceipt").onclick = () => window.print();
$("closeReceipt").onclick = () => $("receiptDialog").close();

// ---------- أحداث الأزرار العامة ----------
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const { p: page, add, inc, dec, rm, edit, del, delpur, scan } = b.dataset;
  const find = id => products.find(x => x.id === id);

  if (page) go(page);
  if (add) addToCart(find(add));
  if (inc) addToCart(find(inc));
  if (dec) {
    const item = cart.find(c => c.pid === dec);
    if (item) { item.qty--; if (item.qty <= 0) cart = cart.filter(c => c.pid !== dec); render(); }
  }
  if (rm) { cart = cart.filter(c => c.pid !== rm); render(); }
  if (del && confirm("تحذف المنتج؟")) {
    if (isGuest) { products = products.filter(x => x.id !== del); saveLS(LS.products, products); render(); }
    else deleteDoc(doc(col("products"), del)).catch(fail);
  }
  if (delpur && confirm("تحذف سجل الشراء ده؟")) {
    if (isGuest) { purchases = purchases.filter(x => x.id !== delpur); saveLS(LS.purchases, purchases); render(); }
    else deleteDoc(doc(col("purchases"), delpur)).catch(fail);
  }
  if (edit) {
    const x = find(edit);
    if (!x) return;
    $("code").value = x.code;
    $("name").value = x.name;
    $("buyPrice").value = x.buyPrice ?? 0;
    $("price").value = x.price;
    $("qty").value = x.qty;
    editing = edit;
    $("save").textContent = "حفظ التعديل";
    scrollTo(0, 0);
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
$("theme").onclick = () => {
  const next = data?.theme === "dark" ? "light" : "dark";
  if (isGuest) {
    data = { ...data, theme: next };
    document.documentElement.dataset.theme = next;
    saveLS(LS.data, data);
  } else {
    setDoc(userRef(), { theme: next }, { merge: true }).catch(fail);
  }
};
$("pinForm").onsubmit = async e => {
  e.preventDefault();
  if (!data) return toast("لحظة، البيانات لسه بتتحمل");
  if (data.pinHash && await hash($("oldPin").value) !== data.pinHash) return toast("الباسورد الحالي غلط");
  const pinHash = $("newPin").value ? await hash($("newPin").value) : "";
  if (isGuest) {
    data = { ...data, pinHash };
    saveLS(LS.data, data);
  } else {
    setDoc(userRef(), { pinHash }, { merge: true }).catch(fail);
  }
  $("pinForm").reset();
  toast(pinHash ? "اتحفظ الباسورد" : "اتلغى الباسورد");
};
const makeBackupJson = () => JSON.stringify({
  app: "اشتريها",
  version: "2.0.0",
  exportedAt: new Date().toISOString(),
  products,
  salesThisMonth: sales,
  purchasesThisMonth: purchases,
  months: data?.months || {}
}, null, 2);

$("backup").onclick = () => {
  const blob = new Blob([makeBackupJson()], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cashier-backup-${today()}.json`;
  a.click();
  toast("تم تنزيل النسخة الاحتياطية");
};

$("shareBackup").onclick = async () => {
  const text = makeBackupJson();
  const filename = `cashier-backup-${today()}.json`;
  const file = new File([text], filename, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: "نسخة احتياطية - اشتريها",
        text: `نسخة احتياطية من بيانات الكاشير بتاريخ ${today()}`,
        files: [file]
      });
      toast("تمت المشاركة بنجاح");
      return;
    }
    if (navigator.share) {
      await navigator.share({
        title: "نسخة احتياطية - اشتريها",
        text
      });
      toast("تمت المشاركة بنجاح");
      return;
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
  }
  // لو الجهاز مش بيدعم المشاركة المباشرة: انسخ النص ونزّل الملف
  try { await navigator.clipboard.writeText(text); } catch {}
  $("backup").click();
  toast("جهازك لا يدعم المشاركة المباشرة — تم تنزيل الملف ونسخ البيانات");
};

// ---------- تغيير كلمة مرور الحساب ----------
if ($("changePassForm")) $("changePassForm").onsubmit = async e => {
  e.preventDefault();
  if (isGuest) return toast("تغيير باسورد الحساب متاح فقط عند تسجيل الدخول بحساب بريد إلكتروني");
  const user = auth.currentUser;
  if (!user || !user.email) return toast("سجّل دخولك الأول");
  const curPass = $("curAcctPass").value;
  const newPass = $("newAcctPass").value;
  const newPassConfirm = $("newAcctPassConfirm").value;
  if (newPass !== newPassConfirm) {
    return toast("الباسورد الجديد وتأكيده غير متطابقين");
  }
  try {
    const cred = EmailAuthProvider.credential(user.email, curPass);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPass);
    $("changePassForm").reset();
    toast("تم تغيير باسورد الحساب بنجاح");
  } catch (err) {
    toast(authErrorMsg(err.code));
  }
};

// ---------- مفاتيح المرور المتعددة (Passkeys - WebAuthn) ----------
const toB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const hasPasskeySupport = () => !!(window.isSecureContext && window.PublicKeyCredential && navigator.credentials);
const passkeyRp = () => {
  const host = location.hostname;
  return (host && host !== "" && !host.includes(":")) ? { name: "اشتريها", id: host } : { name: "اشتريها" };
};

// تحميل قائمة الـ Passkeys مع تحويل أي Passkey قديمة (مفردة) تلقائياً
function loadPasskeys() {
  const raw = loadLS(LS.passkey, null);
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (raw && raw.id) {
    const migrated = [{
      id: raw.id,
      name: raw.name || "Passkey قديمة",
      mode: raw.mode || "firebase",
      account: raw.label || raw.account || "وضع الضيف",
      createdAt: raw.createdAt || today()
    }];
    saveLS(LS.passkey, migrated);
    return migrated;
  }
  return [];
}

function savePasskeys(list) {
  saveLS(LS.passkey, list);
}

function updatePasskeyUI() {
  const list = loadPasskeys();
  const supported = hasPasskeySupport();
  if ($("passkeyLoginBtn")) $("passkeyLoginBtn").hidden = !(screenLocked && list.length > 0 && supported);
  if (!$("passkeyStatus")) return;

  if (!window.isSecureContext) {
    $("passkeyStatus").textContent = "Passkey بيشتغل فقط على رابط https:// (زي رابط GitHub Pages).";
    $("enablePasskeyBtn").disabled = true;
    if ($("lockWithPasskeyBtn")) $("lockWithPasskeyBtn").hidden = true;
    if ($("passkeyList")) $("passkeyList").innerHTML = "";
    return;
  }
  if (!supported) {
    $("passkeyStatus").textContent = "المتصفح أو الجهاز الحالي لا يدعم Passkey.";
    $("enablePasskeyBtn").disabled = true;
    if ($("lockWithPasskeyBtn")) $("lockWithPasskeyBtn").hidden = true;
    if ($("passkeyList")) $("passkeyList").innerHTML = "";
    return;
  }

  $("enablePasskeyBtn").disabled = false;
  if (list.length) {
    $("passkeyStatus").textContent = `✅ مسجّل ${list.length.toLocaleString("ar-EG")} مفتاح مرور على هذا الجهاز:`;
    if ($("lockWithPasskeyBtn")) $("lockWithPasskeyBtn").hidden = false;
  } else {
    $("passkeyStatus").textContent = "لا يوجد Passkey مسجّل حالياً على هذا الجهاز.";
    if ($("lockWithPasskeyBtn")) $("lockWithPasskeyBtn").hidden = true;
  }

  if ($("passkeyList")) {
    $("passkeyList").innerHTML = list.map((pk, idx) => `
      <div class="passkey-item">
        <div class="passkey-item-info">
          <b>🔑 ${esc(pk.name)}</b>
          <small>${esc(pk.account || "وضع الضيف")} • ${esc(pk.createdAt || "")}</small>
        </div>
        <div class="passkey-item-actions">
          <button type="button" class="alt" data-pk-rename="${idx}">تعديل الاسم</button>
          <button type="button" class="alt danger-outline" data-pk-del="${idx}">حذف</button>
        </div>
      </div>
    `).join("");
  }
}

document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.pkRename !== undefined) {
    const idx = +b.dataset.pkRename;
    const list = loadPasskeys();
    const pk = list[idx];
    if (!pk) return;
    const next = prompt("اكتب الاسم الجديد للـ Passkey:", pk.name);
    if (!next || !next.trim()) return;
    pk.name = next.trim().slice(0, 40);
    savePasskeys(list);
    updatePasskeyUI();
    toast("تم تعديل اسم الـ Passkey");
  }
  if (b.dataset.pkDel !== undefined) {
    const idx = +b.dataset.pkDel;
    const list = loadPasskeys();
    const pk = list[idx];
    if (!pk || !confirm(`تحذف مفتاح المرور «${pk.name}» من هذا الجهاز؟`)) return;
    list.splice(idx, 1);
    savePasskeys(list);
    updatePasskeyUI();
    toast("تم حذف الـ Passkey");
  }
});

if ($("enablePasskeyBtn")) $("enablePasskeyBtn").onclick = async () => {
  if (!window.isSecureContext) return toast("افتح الموقع من https://eyadhegazi70.github.io/eshtreha/ لتفعيل Passkey");
  if (!hasPasskeySupport()) return toast("الجهاز أو المتصفح لا يدعم Passkey");

  let pkName = ($("passkeyNameInput")?.value || "").trim();
  if (!pkName) {
    const asked = prompt("تحب تسمّي الـ Passkey دي إيه؟\n(مثال: آيفون إياد / لابتوب المحل / بصمة الكاشير)");
    if (asked === null) return;
    pkName = asked.trim();
  }
  if (!pkName) return toast("من فضلك اكتب اسم للـ Passkey الأول");
  pkName = pkName.slice(0, 40);

  try {
    const existing = loadPasskeys();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    // user.id مختلف لكل Passkey حتى يسمح المتصفح بتسجيل أكثر من واحدة لنفس الحساب
    const userId = crypto.getRandomValues(new Uint8Array(32));
    const acctLabel = auth.currentUser?.email || "guest@cashier.local";
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: passkeyRp(),
        user: {
          id: userId,
          name: acctLabel,
          displayName: `${pkName} - ${data?.username || auth.currentUser?.displayName || "اشتريها"}`
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 }
        ],
        excludeCredentials: existing.map(p => ({ id: fromB64(p.id), type: "public-key" })),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "preferred"
        },
        timeout: 60000,
        attestation: "none"
      }
    });

    existing.push({
      id: toB64(cred.rawId),
      name: pkName,
      mode: isGuest ? "guest" : "firebase",
      account: auth.currentUser?.email || "وضع الضيف",
      createdAt: today()
    });
    savePasskeys(existing);
    if ($("passkeyNameInput")) $("passkeyNameInput").value = "";
    updatePasskeyUI();
    toast(`✅ تم تسجيل Passkey باسم «${pkName}» بنجاح`);
  } catch (err) {
    if (err?.name === "InvalidStateError") {
      toast("مفتاح المرور ده مسجّل بالفعل على نفس الجهاز");
    } else if (err?.name === "NotAllowedError") {
      toast("تم إلغاء إعداد Passkey أو المتصفح لم يسمح به");
    } else if (err?.name === "SecurityError") {
      toast("افتح الموقع من https://eyadhegazi70.github.io/eshtreha/ لتفعيل Passkey");
    } else {
      toast("تعذّر تفعيل Passkey: " + (err?.message || err?.name || ""));
    }
  }
};

if ($("lockWithPasskeyBtn")) $("lockWithPasskeyBtn").onclick = () => {
  if (!loadPasskeys().length) return toast("أضف Passkey الأول");
  screenLocked = true;
  $("app").hidden = true;
  $("auth").hidden = false;
  showAuthView("login");
  toast("🔒 تم قفل الشاشة — اضغط «فتح القفل بـ Passkey» للرجوع لحسابك");
};

if ($("passkeyLoginBtn")) $("passkeyLoginBtn").onclick = async () => {
  const list = loadPasskeys();
  if (!list.length) {
    $("loginMsg").textContent = "لسه مسجّلتش Passkey على الجهاز ده — سجّل دخول بحسابك الأول وبعدين أضف Passkey من الإعدادات.";
    return;
  }
  if (!hasPasskeySupport()) return toast("افتح الموقع من https:// لتشغيل Passkey");
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const rp = passkeyRp();
    const opts = {
      challenge,
      allowCredentials: list.map(p => ({ id: fromB64(p.id), type: "public-key" })),
      userVerification: "preferred",
      timeout: 60000
    };
    if (rp.id) opts.rpId = rp.id;
    const assertion = await navigator.credentials.get({ publicKey: opts });
    const usedId = toB64(assertion.rawId);
    const matched = list.find(p => p.id === usedId) || list[0];

    if (auth.currentUser) {
      screenLocked = false;
      $("auth").hidden = true;
      $("app").hidden = false;
      updatePasskeyUI();
      toast(`✅ تم الفتح باستخدام «${matched.name}»`);
    } else if (matched.mode === "guest") {
      screenLocked = false;
      enterGuestMode();
      toast(`✅ تم الفتح باستخدام «${matched.name}» (وضع الضيف)`);
    } else {
      $("loginMsg").textContent = `تم التحقق باستخدام «${matched.name}» ✅ — سجّل دخول مرة واحدة بحسابك (${matched.account}) عشان Firebase يحمّل بياناتك، وبعدها استخدم «قفل الشاشة الآن» للفتح السريع.`;
    }
  } catch (err) {
    if (err?.name === "NotAllowedError") {
      toast("تم إلغاء التحقق بـ Passkey");
    } else {
      toast("فشل التحقق بـ Passkey: " + (err?.message || err?.name || ""));
    }
  }
};

// ---------- مسح كل ذاكرة التطبيق ----------
async function wipeAllData() {
  if (isGuest) {
    localStorage.removeItem(LS.products);
    localStorage.removeItem(LS.sales);
    localStorage.removeItem(LS.purchases);
    localStorage.removeItem(LS.data);
    products = []; sales = []; purchases = []; cart = [];
    data = { theme: data?.theme || "light", months: {} };
    saveLS(LS.data, data);
    render();
    toast("تم مسح كل ذاكرة التطبيق المحلية");
  } else if (uid) {
    const batch = writeBatch(db);
    for (const name of ["products", "sales", "purchases"]) {
      const snap = await getDocs(col(name));
      snap.docs.forEach(d => batch.delete(d.ref));
    }
    batch.set(userRef(), { months: {}, pinHash: "", theme: data?.theme || "light" }, { merge: true });
    await batch.commit();
    cart = [];
    render();
    toast("تم مسح كل بيانات التطبيق بنجاح");
  }
}

$("clearAllData").onclick = async () => {
  if (!$("confirmDeleteDialog")) {
    const answer = prompt("تحذير: ده هيمسح كل المنتجات والفواتير والمشتريات نهائياً.\nاكتب كلمة «مسح» للتأكيد:");
    if (answer?.trim() === "مسح") {
      try { await wipeAllData(); } catch (err) { toast(err?.code ? authErrorMsg(err.code) : "حصلت مشكلة أثناء المسح"); }
    } else if (answer !== null) {
      toast("اكتب كلمة «مسح» بشكل صحيح للتأكيد");
    }
    return;
  }
  $("deletePassInput").value = "";
  if (isGuest) {
    $("confirmDeleteHint").textContent = data?.pinHash
      ? "اكتب باسورد الحسابات لتأكيد مسح كل البيانات المحلية."
      : "اكتب كلمة «مسح» لتأكيد حذف كل بيانات الضيف المحلية.";
    $("confirmDeleteLabel").firstChild.textContent = data?.pinHash ? "باسورد الحسابات " : "اكتب كلمة: مسح ";
    $("deletePassInput").type = data?.pinHash ? "password" : "text";
    $("deletePassInput").placeholder = data?.pinHash ? "اكتب باسورد الحسابات" : "مسح";
  } else if (auth.currentUser?.providerData.some(p => p.providerId === "password")) {
    $("confirmDeleteHint").textContent = "اكتب باسورد حسابك لتأكيد مسح جميع المنتجات والفواتير والمشتريات نهائياً.";
    $("confirmDeleteLabel").firstChild.textContent = "كلمة مرور الحساب ";
    $("deletePassInput").type = "password";
    $("deletePassInput").placeholder = "اكتب الباسورد للتأكيد";
  } else {
    $("confirmDeleteHint").textContent = "أنت مسجّل بحساب Google. اكتب كلمة «مسح» لتأكيد حذف جميع البيانات نهائياً.";
    $("confirmDeleteLabel").firstChild.textContent = "اكتب كلمة: مسح ";
    $("deletePassInput").type = "text";
    $("deletePassInput").placeholder = "مسح";
  }
  $("confirmDeleteDialog").returnValue = "";
  $("confirmDeleteDialog").showModal();
};

if ($("confirmDeleteDialog")) $("confirmDeleteDialog").onclose = async () => {
  if ($("confirmDeleteDialog").returnValue !== "confirm") return;
  const val = $("deletePassInput").value;
  try {
    if (isGuest) {
      if (data?.pinHash) {
        if (await hash(val) !== data.pinHash) return toast("الباسورد غلط — لم يتم مسح البيانات");
      } else if (val.trim() !== "مسح") {
        return toast("اكتب كلمة «مسح» بشكل صحيح للتأكيد");
      }
      localStorage.removeItem(LS.products);
      localStorage.removeItem(LS.sales);
      localStorage.removeItem(LS.purchases);
      localStorage.removeItem(LS.data);
      products = []; sales = []; purchases = []; cart = [];
      data = { theme: data?.theme || "light", months: {} };
      saveLS(LS.data, data);
      render();
      toast("تم مسح كل ذاكرة التطبيق المحلية");
    } else if (uid && auth.currentUser?.email) {
      const usesPassword = auth.currentUser.providerData.some(p => p.providerId === "password");
      if (usesPassword) {
        const cred = EmailAuthProvider.credential(auth.currentUser.email, val);
        await reauthenticateWithCredential(auth.currentUser, cred);
      } else if (val.trim() !== "مسح") {
        return toast("اكتب كلمة «مسح» بشكل صحيح للتأكيد");
      }
      const batch = writeBatch(db);
      for (const name of ["products", "sales", "purchases"]) {
        const snap = await getDocs(col(name));
        snap.docs.forEach(d => batch.delete(d.ref));
      }
      batch.set(userRef(), { months: {}, pinHash: "", theme: data?.theme || "light" }, { merge: true });
      await batch.commit();
      cart = [];
      render();
      toast("تم مسح كل بيانات التطبيق بنجاح");
    }
  } catch (err) {
    toast(err?.code ? authErrorMsg(err.code) : "الباسورد غلط — لم يتم مسح البيانات");
  }
};

// ---------- حذف الحساب نهائياً (Auth + Firestore) ----------
if ($("deleteAccountBtn")) $("deleteAccountBtn").onclick = () => {
  const user = auth.currentUser;
  if (isGuest || !user) return toast("ميزة حذف الحساب متاحة فقط للحسابات المسجلة");
  const usesPassword = user.providerData.some(p => p.providerId === "password");
  $("deleteAccountInput").value = "";
  if (usesPassword) {
    $("deleteAccountHint").textContent = "اكتب كلمة مرور حسابك لتأكيد حذف الحساب وجميع بياناته نهائياً. لا يمكن التراجع عن هذه الخطوة.";
    $("deleteAccountLabel").firstChild.textContent = "كلمة مرور الحساب ";
    $("deleteAccountInput").type = "password";
    $("deleteAccountInput").placeholder = "اكتب الباسورد للتأكيد";
  } else {
    $("deleteAccountHint").textContent = "أنت مسجّل بحساب Google. اكتب كلمة «حذف» لتأكيد حذف الحساب وجميع بياناته نهائياً (ستُفتح نافذة Google للتحقق).";
    $("deleteAccountLabel").firstChild.textContent = "اكتب كلمة: حذف ";
    $("deleteAccountInput").type = "text";
    $("deleteAccountInput").placeholder = "حذف";
  }
  $("deleteAccountDialog").returnValue = "";
  $("deleteAccountDialog").showModal();
};

if ($("deleteAccountDialog")) $("deleteAccountDialog").onclose = async () => {
  if ($("deleteAccountDialog").returnValue !== "confirm") return;
  const user = auth.currentUser;
  if (!user) return;
  const val = $("deleteAccountInput").value;
  const usesPassword = user.providerData.some(p => p.providerId === "password");
  try {
    if (usesPassword) {
      if (!user.email) return toast("لا يوجد بريد إلكتروني مرتبط بهذا الحساب");
      const cred = EmailAuthProvider.credential(user.email, val);
      await reauthenticateWithCredential(user, cred);
    } else {
      if (val.trim() !== "حذف") return toast("اكتب كلمة «حذف» بشكل صحيح للتأكيد");
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await reauthenticateWithPopup(user, provider);
    }

    toast("جاري حذف بياناتك وحسابك...");
    // 1. احذف كل مستندات المستخدم من Firestore قبل حذف الحساب
    const batch = writeBatch(db);
    for (const name of ["products", "sales", "purchases"]) {
      const snap = await getDocs(col(name));
      snap.docs.forEach(d => batch.delete(d.ref));
    }
    batch.delete(userRef());
    await batch.commit();

    // 2. احذف الحساب نفسه من Firebase Authentication
    clearListeners();
    await deleteUser(user);

    // 3. امسح أي Passkey محفوظ محلياً لهذا الحساب
    localStorage.removeItem(LS.passkey);
    localStorage.removeItem(LS.mode);
    uid = null; products = []; sales = []; purchases = []; cart = []; data = null;
    $("app").hidden = true;
    $("auth").hidden = false;
    showAuthView("login");
    toast("تم حذف حسابك وجميع بياناتك نهائياً");
  } catch (err) {
    toast(err?.code === "auth/requires-recent-login"
      ? "سجّل خروج وادخل تاني ثم جرّب حذف الحساب"
      : err?.code ? authErrorMsg(err.code) : "فشل حذف الحساب — تأكد من الباسورد وحاول تاني");
  }
};

// Update version string in backup JSON
updatePasskeyUI();

// ---------- فاحص التحديثات التلقائي (Auto-Update لموقع اشتريها) ----------
let initialSiteSig = null;
let updateDetected = false;
let updateDismissed = false;

async function fetchSiteSignature() {
  const bust = Date.now();
  const [hRes, jRes, cRes] = await Promise.all([
    fetch(`./index.html?v=${bust}`, { cache: "no-store" }),
    fetch(`./script.js?v=${bust}`, { cache: "no-store" }),
    fetch(`./style.css?v=${bust}`, { cache: "no-store" })
  ]);
  const parts = await Promise.all([
    hRes.ok ? hRes.text() : "",
    jRes.ok ? jRes.text() : "",
    cRes.ok ? cRes.text() : ""
  ]);
  const combined = parts.join("\n---\n");
  // بصمة خفيفة وسريعة للمحتوى (len + checksum)
  let hashVal = 0;
  for (let i = 0; i < combined.length; i++) {
    hashVal = ((hashVal << 5) - hashVal + combined.charCodeAt(i)) | 0;
  }
  return `${combined.length}:${hashVal}`;
}

function reloadForUpdate() {
  const url = new URL(location.href);
  url.searchParams.set("u", String(Date.now()));
  location.replace(url.toString());
}

function isBusyWithWork() {
  if (cart.length > 0) return true;
  if (document.querySelector("dialog[open]")) return true;
  return false;
}

async function checkForSiteUpdate() {
  if (!/^https?:$/.test(location.protocol) || updateDetected || !navigator.onLine) return;
  try {
    const sig = await fetchSiteSignature();
    if (!initialSiteSig) {
      initialSiteSig = sig;
      return;
    }
    if (sig !== initialSiteSig) {
      updateDetected = true;
      if (!isBusyWithWork()) {
        toast("🔄 في تحديث جديد لموقع اشتريها — جاري التحديث تلقائياً...");
        setTimeout(reloadForUpdate, 1500);
      } else if (!updateDismissed && $("updateBanner")) {
        $("updateBanner").hidden = false;
      }
    }
  } catch {
    // تجاهل أي انقطاع مؤقت في الاتصال
  }
}

if ($("applyUpdateBtn")) $("applyUpdateBtn").onclick = reloadForUpdate;
if ($("dismissUpdateBtn")) $("dismissUpdateBtn").onclick = () => {
  updateDismissed = true;
  if ($("updateBanner")) $("updateBanner").hidden = true;
};

if (/^https?:$/.test(location.protocol)) {
  // احفظ البصمة الحالية بعد تحميل الصفحة
  checkForSiteUpdate();
  // افحص كل 60 ثانية
  setInterval(checkForSiteUpdate, 60 * 1000);
  // افحص كمان لما ترجع تفتح تبويب المتصفح
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForSiteUpdate();
  });
}
