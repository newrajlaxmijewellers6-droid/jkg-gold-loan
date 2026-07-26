/* ============================================================
   JKG Finance - Gold Loan Management App
   ============================================================
   SETUP INSTRUCTIONS (one-time):
   1. Go to https://console.firebase.google.com and create a NEW
      Firebase project (e.g. "jkg-gold-loan").
   2. In the project, enable "Realtime Database" (in test mode,
      then set proper security rules later).
   3. Go to Project Settings > General > Your apps > Web app,
      register an app, and copy the firebaseConfig object below.
   4. Replace the placeholder firebaseConfig values below with
      your real project's values.
   5. Upload this app (index.html + app.js) to GitHub Pages or
      any static host, same as your other NRJ apps.
   ============================================================ */

var firebaseConfig = {
  apiKey: "AIzaSyDj1v78TlObyXAcUzQQMx52GyIdLTfXifU",
  authDomain: "jkg-gold-loan.firebaseapp.com",
  databaseURL: "https://jkg-gold-loan-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "jkg-gold-loan",
  storageBucket: "jkg-gold-loan.firebasestorage.app",
  messagingSenderId: "831813891757",
  appId: "1:831813891757:web:4b025fbfb18439b1b57824"
};

firebase.initializeApp(firebaseConfig);
var db = firebase.database();

var SHOP = {
  name: "New Rajlaxmi Jewelers",
  finance: "JKG Finance and Services",
  address: "मुख्य बाजारपेठ, लोहगाव, पुणे - 411047",
  phone: "9322889839",
  license: "पुणे शहर ५/२०२६/०५६२ (वैध: १०/०६/२०२६ ते ३१/०३/२०२७)"
};

var allLoans = {}; // cache of all loans keyed by firebase id
var selectedCloseLoanId = null;
var editingLoanId = null; // set when editing an existing loan instead of creating new

/* ---------- Confirm Modal ---------- */
var pendingConfirmFn = null;
function showConfirm(title, text, onYes) {
  document.getElementById('confirm-modal-title').textContent = title;
  document.getElementById('confirm-modal-text').textContent = text;
  pendingConfirmFn = onYes;
  document.getElementById('confirm-modal').classList.add('show');
}
document.getElementById('confirm-modal-no').addEventListener('click', function () {
  document.getElementById('confirm-modal').classList.remove('show');
  pendingConfirmFn = null;
});
document.getElementById('confirm-modal-yes').addEventListener('click', function () {
  document.getElementById('confirm-modal').classList.remove('show');
  if (pendingConfirmFn) pendingConfirmFn();
  pendingConfirmFn = null;
});

/* ---------- Helpers ---------- */
function toast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show';
  setTimeout(function () { t.className = 'toast'; }, 2800);
}

function todayStr() {
  var d = new Date();
  return d.toISOString().slice(0, 10);
}

function addMonths(dateStr, months) {
  var d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

function fmtDateDMY(iso) {
  if (!iso) return '';
  var p = iso.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function fmtMoney(n) {
  n = Number(n) || 0;
  return '₹' + n.toLocaleString('en-IN');
}

function daysBetween(d1, d2) {
  var a = new Date(d1), b = new Date(d2);
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function numberToWordsIN(num) {
  num = Math.round(Number(num) || 0);
  if (num === 0) return 'शून्य';
  var ones = ['', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ', 'दहा',
    'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस'];
  var tens = ['', '', 'वीस', 'तीस', 'चाळीस', 'पन्नास', 'साठ', 'सत्तर', 'ऐंशी', 'नव्वद'];
  function two(n) {
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
  }
  function three(n) {
    var s = '';
    if (n >= 100) { s += ones[Math.floor(n / 100)] + ' शे '; n = n % 100; }
    if (n > 0) s += two(n);
    return s.trim();
  }
  var crore = Math.floor(num / 10000000); num %= 10000000;
  var lakh = Math.floor(num / 100000); num %= 100000;
  var thousand = Math.floor(num / 1000); num %= 1000;
  var rest = num;
  var parts = [];
  if (crore) parts.push(three(crore) + ' कोटी');
  if (lakh) parts.push(three(lakh) + ' लाख');
  if (thousand) parts.push(three(thousand) + ' हजार');
  if (rest) parts.push(three(rest));
  return parts.join(' ') + ' रुपये मात्र';
}

/* ---------- Navigation ---------- */
document.querySelectorAll('.nav-item').forEach(function (item) {
  item.addEventListener('click', function () {
    document.querySelectorAll('.nav-item').forEach(function (n) { n.classList.remove('active'); });
    document.querySelectorAll('.page').forEach(function (p) { p.classList.remove('active'); });
    item.classList.add('active');
    document.getElementById('page-' + item.dataset.page).classList.add('active');
    if (item.dataset.page === 'records') renderRecordsTable();
    if (item.dataset.page === 'closeloan') renderCloseSearchTable('');
    if (item.dataset.page === 'payment') renderPaySearchTable('');
    if (item.dataset.page === 'ledger') renderLedgerSearchTable('');
    if (item.dataset.page === 'settings') applySettingsToForm();
  });
});

/* ============================================================
   NEW LOAN - Item rows
   ============================================================ */
var nlItemCount = 0;

function nlAddItemRow() {
  nlItemCount++;
  var tbody = document.getElementById('nl-items-body');
  var tr = document.createElement('tr');
  tr.innerHTML =
    '<td style="text-align:center">' + nlItemCount + '</td>' +
    '<td><input type="text" class="it-desc"></td>' +
    '<td><input type="number" class="it-pcs" min="0"></td>' +
    '<td><input type="number" class="it-gross" step="0.01" min="0"></td>' +
    '<td><input type="number" class="it-net" step="0.01" min="0"></td>' +
    '<td><input type="text" class="it-purity" placeholder="22K" value="22K"></td>' +
    '<td><input type="number" class="it-value" min="0"></td>' +
    '<td class="rm">&times;</td>';
  tr.querySelector('.rm').addEventListener('click', function () {
    tr.remove();
    renumberItems();
    recalcValuation();
  });
  tr.querySelector('.it-net').addEventListener('input', function () { autoFillItemValue(tr); recalcValuation(); });
  tr.querySelector('.it-purity').addEventListener('input', function () { autoFillItemValue(tr); recalcValuation(); });
  tr.querySelector('.it-value').addEventListener('input', recalcValuation);
  tbody.appendChild(tr);
}

function renumberItems() {
  var rows = document.querySelectorAll('#nl-items-body tr');
  rows.forEach(function (r, i) {
    r.querySelector('td').textContent = i + 1;
  });
  nlItemCount = rows.length;
}

function collectItems() {
  var rows = document.querySelectorAll('#nl-items-body tr');
  var items = [];
  rows.forEach(function (r) {
    var desc = r.querySelector('.it-desc').value.trim();
    if (!desc) return;
    items.push({
      desc: desc,
      pcs: r.querySelector('.it-pcs').value || '',
      gross: r.querySelector('.it-gross').value || '',
      net: r.querySelector('.it-net').value || '',
      purity: r.querySelector('.it-purity').value || '',
      value: r.querySelector('.it-value').value || ''
    });
  });
  return items;
}

document.getElementById('nl-mobile').addEventListener('input', function () {
  var mobile = this.value.trim();
  var box = document.getElementById('nl-existing-customer-box');
  if (mobile.length !== 10) { box.style.display = 'none'; return; }
  if (editingLoanId) return; // don't show this notice while editing an existing loan

  db.ref('loans').orderByChild('mobile').equalTo(mobile).once('value').then(function (snap) {
    var rows = [];
    snap.forEach(function (child) {
      var d = child.val();
      rows.push(d);
    });
    if (rows.length === 0) { box.style.display = 'none'; return; }

    rows.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var activeLoans = rows.filter(function (r) { return r.status === 'active'; });

    var html = 'ℹ️ <strong>विद्यमान ग्राहक / Existing customer</strong> — ' +
      escapeHtml(rows[0].customerName) + ' &nbsp;|&nbsp; एकूण ' + rows.length + ' कर्ज नोंदी (Total ' + rows.length + ' loan record' + (rows.length > 1 ? 's' : '') + ')<br>';

    if (activeLoans.length > 0) {
      html += '<span style="color:#9C6B00; font-weight:600;">या ग्राहकाचे ' + activeLoans.length + ' सक्रिय कर्ज आधीच आहे (Customer already has ' + activeLoans.length + ' active loan' + (activeLoans.length > 1 ? 's' : '') + '):</span><br>';
      activeLoans.forEach(function (l) {
        html += '&nbsp;&nbsp;• ' + l.receiptNo + ' — ' + fmtDateDMY(l.loanDate) + ' — ' + fmtMoney(l.loanAmount) + '<br>';
      });
      html += '<span style="font-size:11px; opacity:0.8;">(ही फक्त माहितीसाठी आहे — नवीन कर्ज देण्यास हरकत नाही / This is informational only — you can still proceed with a new loan)</span>';
    } else {
      html += '<span style="color:#2E7D32;">✅ सर्व मागील कर्ज बंद आहेत / All previous loans are closed.</span><br>';
      var lastClosed = rows.find(function (r) { return r.status === 'closed'; });
      if (lastClosed) {
        html += 'शेवटचे कर्ज तारीख / Last loan date: ' + fmtDateDMY(lastClosed.loanDate);
      }
    }

    box.style.background = '#EEF3FB';
    box.style.borderColor = '#B9CCE8';
    box.style.color = '#2C4A75';
    box.innerHTML = html;
    box.style.display = 'block';

    // Auto-fill name/address/ID from most recent record if name field is still empty
    if (!document.getElementById('nl-name').value.trim()) {
      document.getElementById('nl-name').value = rows[0].customerName || '';
      document.getElementById('nl-address').value = rows[0].address || '';
      document.getElementById('nl-idtype').value = rows[0].idType || 'Aadhaar';
      document.getElementById('nl-idnumber').value = rows[0].idNumber || '';
    }
  }).catch(function () { box.style.display = 'none'; });
});

document.getElementById('nl-add-item').addEventListener('click', function () { nlAddItemRow(); recalcValuation(); });

/* ============================================================
   GOLD RATE FETCH, VALUATION & LTV CALCULATION
   ============================================================ */
function parsePurityFactor(purityStr) {
  // "22K" -> 22/24, "916" -> 0.916, "24K" -> 1, default 22K = 0.9166
  if (!purityStr) return 22 / 24;
  var s = purityStr.toString().toUpperCase().replace('K', '').trim();
  var n = parseFloat(s);
  if (isNaN(n)) return 22 / 24;
  if (n > 100) return n / 1000;      // e.g. 916 -> 0.916
  if (n <= 24) return n / 24;        // e.g. 22 -> 0.9166
  return 22 / 24;
}

function autoFillItemValue(tr) {
  var rate22k = Number(document.getElementById('nl-gold-rate').value) || 0;
  if (!rate22k) return;
  var net = Number(tr.querySelector('.it-net').value) || 0;
  var purity = tr.querySelector('.it-purity').value;
  var factor = parsePurityFactor(purity);
  var rate24k = rate22k / (22 / 24);
  var value = net * rate24k * factor;
  if (net > 0) {
    tr.querySelector('.it-value').value = Math.round(value);
  }
}

function recalcValuation() {
  var rows = document.querySelectorAll('#nl-items-body tr');
  var totalNet = 0, totalValue = 0;
  rows.forEach(function (r) {
    totalNet += Number(r.querySelector('.it-net').value) || 0;
    totalValue += Number(r.querySelector('.it-value').value) || 0;
  });
  document.getElementById('nl-total-netwt').textContent = totalNet.toFixed(2);
  document.getElementById('nl-valuation').textContent = fmtMoney(totalValue);
  var ltv = Number(document.getElementById('nl-ltv').value) || 65;
  var suggested = Math.round((totalValue * ltv) / 100);
  document.getElementById('nl-suggested-loan').textContent = fmtMoney(suggested);
  window.__nlSuggestedLoan = suggested;
}

document.getElementById('nl-ltv').addEventListener('input', recalcValuation);
document.getElementById('nl-gold-rate').addEventListener('input', function () {
  document.querySelectorAll('#nl-items-body tr').forEach(function (tr) { autoFillItemValue(tr); });
  recalcValuation();
});

document.getElementById('nl-apply-suggested').addEventListener('click', function () {
  if (window.__nlSuggestedLoan) {
    document.getElementById('nl-amount').value = window.__nlSuggestedLoan;
    toast('कर्ज रक्कम भरली / Loan amount filled: ' + fmtMoney(window.__nlSuggestedLoan));
  } else {
    toast('प्रथम दागिन्यांचे वजन व दर भरा / Enter item weight and rate first');
  }
});

function setRateStatus(msg, isError) {
  var el = document.getElementById('nl-rate-status');
  if (el) { el.innerHTML = msg; el.style.color = isError ? '#B3261E' : 'var(--ink-soft)'; }
}

function setDashRateStatus(msg, isError) {
  var el = document.getElementById('dash-rate-status');
  if (el) { el.innerHTML = msg; el.style.color = isError ? '#B3261E' : 'var(--ink-soft)'; }
}

function fetchLiveGoldRate(calledFrom) {
  var isNewLoan = calledFrom === 'newloan';
  var btn = document.getElementById(isNewLoan ? 'nl-fetch-rate' : 'dash-fetch-rate');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Fetching...'; }

  Promise.all([
    fetch('https://api.gold-api.com/price/XAU').then(function (r) { return r.json(); }),
    fetch('https://api.gold-api.com/price/XAG').then(function (r) { return r.json(); }),
    fetch('https://open.er-api.com/v6/latest/USD').then(function (r) { return r.json(); })
  ]).then(function (results) {
    var usdPerOz = Number(results[0].price);
    var usdPerOzSilver = Number(results[1].price);
    var usdToInr = Number(results[2].rates && results[2].rates.INR);
    if (!usdPerOz || !usdToInr) throw new Error('Invalid data');

    var inrPerGram24k = (usdPerOz * usdToInr) / 31.1034768;
    var inrPerGram22k = inrPerGram24k * (22 / 24);
    var inrPerGram18k = inrPerGram24k * (18 / 24);
    var inrPerGramSilver = (usdPerOzSilver * usdToInr) / 31.1034768;
    var now = new Date();
    var timeStr = now.toLocaleTimeString('en-IN');

    // Update dashboard rate cards
    var d = document.getElementById('dash-rate-24k');
    if (d) d.textContent = '₹' + Math.round(inrPerGram24k).toLocaleString('en-IN');
    d = document.getElementById('dash-rate-22k');
    if (d) d.textContent = '₹' + Math.round(inrPerGram22k).toLocaleString('en-IN');
    d = document.getElementById('dash-rate-18k');
    if (d) d.textContent = '₹' + Math.round(inrPerGram18k).toLocaleString('en-IN');
    d = document.getElementById('dash-rate-silver');
    if (d) d.textContent = '₹' + Math.round(inrPerGramSilver).toLocaleString('en-IN');
    d = document.getElementById('dash-rate-time');
    if (d) d.textContent = 'Updated: ' + timeStr;
    setDashRateStatus('✅ Live rate fetched at ' + timeStr + ' &nbsp;|&nbsp; <a href="https://www.goodreturns.in/gold-rates/pune.html" target="_blank" style="color:var(--maroon);">📍 Check Pune local rate</a>');

    // Update new loan form rate display boxes
    var boxes = {
      'nl-market-rates-box': true, 'rate-24k': '₹' + Math.round(inrPerGram24k).toLocaleString('en-IN'),
      'rate-22k': '₹' + Math.round(inrPerGram22k).toLocaleString('en-IN'),
      'rate-18k': '₹' + Math.round(inrPerGram18k).toLocaleString('en-IN'),
      'rate-14k': '₹' + Math.round(inrPerGram24k * 14 / 24).toLocaleString('en-IN'),
      'rate-silver': '₹' + Math.round(inrPerGramSilver).toLocaleString('en-IN'),
      'rate-usd-inr': '₹' + Number(usdToInr).toFixed(2),
      'rate-usd-oz': '$' + Math.round(usdPerOz).toLocaleString(),
      'rate-time': timeStr
    };
    var box = document.getElementById('nl-market-rates-box');
    if (box) box.style.display = 'block';
    ['rate-24k','rate-22k','rate-18k','rate-14k','rate-silver','rate-usd-inr','rate-usd-oz','rate-time'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.textContent = boxes[id];
    });

    document.getElementById('nl-gold-rate').value = Math.round(inrPerGram22k);
    document.querySelectorAll('#nl-items-body tr').forEach(function (tr) { autoFillItemValue(tr); });
    recalcValuation();
    setRateStatus('✅ Updated at ' + timeStr + ' &nbsp;|&nbsp; <a href="https://www.goodreturns.in/gold-rates/pune.html" target="_blank" style="color:var(--maroon);">📍 Pune Local Rate</a>');
  }).catch(function (err) {
    setDashRateStatus('Could not fetch rate. Check internet. (' + err.message + ')', true);
    setRateStatus('Could not fetch live rate. Please enter manually.', true);
  }).finally(function () {
    if (btn) { btn.disabled = false; btn.textContent = isNewLoan ? '🔄 भाव आणा / Fetch Live Rate' : '🔄 भाव आणा / Fetch Rate'; }
  });
}

document.getElementById('nl-fetch-rate').addEventListener('click', function () { fetchLiveGoldRate('newloan'); });
document.getElementById('dash-fetch-rate').addEventListener('click', function () { fetchLiveGoldRate('dashboard'); });

/* defaults */
function nlResetForm() {
  document.getElementById('nl-name').value = '';
  document.getElementById('nl-mobile').value = '';
  document.getElementById('nl-address').value = '';
  document.getElementById('nl-idtype').value = 'Aadhaar';
  document.getElementById('nl-idnumber').value = '';
  document.getElementById('nl-amount').value = '';
  document.getElementById('nl-date').value = todayStr();
  document.getElementById('nl-duration').value = (APP_SETTINGS && APP_SETTINGS.duration) || 11;
  document.getElementById('nl-rate').value = (APP_SETTINGS && APP_SETTINGS.interest) || 1.5;
  document.getElementById('nl-duedate').value = addMonths(todayStr(), (APP_SETTINGS && APP_SETTINGS.duration) || 11);
  document.getElementById('nl-ltv').value = (APP_SETTINGS && APP_SETTINGS.ltv) || 65;
  document.getElementById('nl-items-body').innerHTML = '';
  nlItemCount = 0;
  nlAddItemRow(); nlAddItemRow(); nlAddItemRow();
  document.getElementById('nl-gold-rate').value = '';
  document.getElementById('nl-ltv').value = 65;
  document.getElementById('nl-rate-status').textContent = '';
  recalcValuation();
  editingLoanId = null;
  document.getElementById('nl-edit-banner').style.display = 'none';
  document.getElementById('nl-save').textContent = '💾 Save & Generate Receipt';
  document.getElementById('nl-existing-customer-box').style.display = 'none';
}

function loadLoanIntoForm(loan) {
  editingLoanId = loan.id;
  document.getElementById('nl-edit-banner').style.display = 'flex';
  document.getElementById('nl-edit-receipt-no').textContent = loan.receiptNo;
  document.getElementById('nl-save').textContent = '💾 Update Loan';

  document.getElementById('nl-name').value = loan.customerName || '';
  document.getElementById('nl-mobile').value = loan.mobile || '';
  document.getElementById('nl-address').value = loan.address || '';
  document.getElementById('nl-idtype').value = loan.idType || 'Aadhaar';
  document.getElementById('nl-idnumber').value = loan.idNumber || '';
  document.getElementById('nl-amount').value = loan.loanAmount || '';
  document.getElementById('nl-date').value = loan.loanDate || todayStr();
  document.getElementById('nl-duration').value = loan.durationMonths || 11;
  document.getElementById('nl-rate').value = loan.interestRate || 1.5;
  document.getElementById('nl-duedate').value = loan.dueDate || '';

  document.getElementById('nl-items-body').innerHTML = '';
  nlItemCount = 0;
  var items = loan.items && loan.items.length ? loan.items : [{}, {}, {}];
  items.forEach(function (it) {
    nlAddItemRow();
    var tr = document.querySelectorAll('#nl-items-body tr');
    tr = tr[tr.length - 1];
    tr.querySelector('.it-desc').value = it.desc || '';
    tr.querySelector('.it-pcs').value = it.pcs || '';
    tr.querySelector('.it-gross').value = it.gross || '';
    tr.querySelector('.it-net').value = it.net || '';
    tr.querySelector('.it-purity').value = it.purity || '22K';
    tr.querySelector('.it-value').value = it.value || '';
  });
  recalcValuation();

  document.querySelectorAll('.nav-item').forEach(function (n) { n.classList.remove('active'); });
  document.querySelectorAll('.page').forEach(function (p) { p.classList.remove('active'); });
  document.querySelector('.nav-item[data-page="newloan"]').classList.add('active');
  document.getElementById('page-newloan').classList.add('active');
  window.scrollTo(0, 0);
}

document.getElementById('nl-cancel-edit').addEventListener('click', function () {
  nlResetForm();
  toast('Edit cancelled — form cleared for new loan');
});
document.getElementById('nl-reset').addEventListener('click', nlResetForm);

document.getElementById('nl-date').addEventListener('change', function () {
  var months = Number(document.getElementById('nl-duration').value) || 11;
  document.getElementById('nl-duedate').value = addMonths(this.value, months);
});
document.getElementById('nl-duration').addEventListener('change', function () {
  var dt = document.getElementById('nl-date').value || todayStr();
  document.getElementById('nl-duedate').value = addMonths(dt, Number(this.value) || 11);
});

/* ============================================================
   Receipt number generation (sequential counters in Firebase)
   ============================================================ */
function getNextReceiptNo(counterKey, prefix, callback) {
  var ref = db.ref('counters/' + counterKey);
  ref.transaction(function (current) {
    return (current || 0) + 1;
  }, function (error, committed, snapshot) {
    if (error) { toast('Counter error: ' + error.message); return; }
    var n = snapshot.val();
    var year = new Date().getFullYear();
    var receiptNo = prefix + '-' + year + '-' + String(n).padStart(4, '0');
    callback(receiptNo);
  });
}

/* ============================================================
   SAVE NEW LOAN
   ============================================================ */
document.getElementById('nl-save').addEventListener('click', function () {
  var name = document.getElementById('nl-name').value.trim();
  var mobile = document.getElementById('nl-mobile').value.trim();
  var amount = Number(document.getElementById('nl-amount').value);

  if (!name) { toast('कृपया ग्राहकाचे नाव टाका / Enter customer name'); return; }
  if (!mobile || mobile.length !== 10) { toast('कृपया वैध मोबाईल नंबर टाका / Enter valid 10-digit mobile'); return; }
  if (!amount || amount <= 0) { toast('कृपया कर्ज रक्कम टाका / Enter loan amount'); return; }

  var items = collectItems();
  if (items.length === 0) { toast('किमान एक दागिना नोंदवा / Add at least one jewellery item'); return; }

  var commonData = {
    customerName: name,
    mobile: mobile,
    address: document.getElementById('nl-address').value.trim(),
    idType: document.getElementById('nl-idtype').value,
    idNumber: document.getElementById('nl-idnumber').value.trim(),
    items: items,
    loanAmount: amount,
    loanDate: document.getElementById('nl-date').value || todayStr(),
    dueDate: document.getElementById('nl-duedate').value,
    durationMonths: Number(document.getElementById('nl-duration').value) || 11,
    interestRate: Number(document.getElementById('nl-rate').value) || 1.5
  };

  if (editingLoanId) {
    // UPDATE existing loan
    db.ref('loans/' + editingLoanId).update(commonData).then(function () {
      var loan = allLoans[editingLoanId] || {};
      for (var k in commonData) { loan[k] = commonData[k]; }
      loan.id = editingLoanId;
      allLoans[editingLoanId] = loan;
      toast('कर्ज अपडेट झाले / Loan updated: ' + loan.receiptNo);
      nlResetForm();
      loadDashboardStats();
      renderRecordsTable();
    }).catch(function (err) { toast('Error updating loan: ' + err.message); });
    return;
  }

  getNextReceiptNo('gold_loan_receipt', (APP_SETTINGS.prefixGL || 'GL'), function (receiptNo) {
    var loanData = { receiptNo: receiptNo, status: 'active', createdAt: Date.now() };
    for (var k2 in commonData) { loanData[k2] = commonData[k2]; }

    var newRef = db.ref('loans').push();
    newRef.set(loanData).then(function () {
      toast('कर्ज पावती सेव्ह झाली / Loan saved: ' + receiptNo);
      loanData.id = newRef.key;
      allLoans[newRef.key] = loanData;
      showPrintModal('Loan Saved — ' + receiptNo,
        'Receipt ' + receiptNo + ' has been created for ' + name + '.',
        function () { printGoldLoanReceipt(loanData); });
      nlResetForm();
      loadDashboardStats();
    }).catch(function (err) {
      toast('Error saving loan: ' + err.message);
    });
  });
});

nlResetForm();

/* ============================================================
   CLOSE LOAN / VASULI
   ============================================================ */
function renderCloseSearchTable(query) {
  query = (query || '').toLowerCase();
  var tbody = document.getElementById('cl-search-tbody');
  tbody.innerHTML = '';
  db.ref('loans').orderByChild('status').equalTo('active').once('value').then(function (snap) {
    var rows = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      allLoans[child.key] = d;
      var hay = (d.receiptNo + ' ' + d.customerName + ' ' + d.mobile).toLowerCase();
      if (!query || hay.indexOf(query) !== -1) rows.push(d);
    });
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No active loans found</td></tr>';
      return;
    }
    rows.forEach(function (d) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + d.receiptNo + '</td>' +
        '<td>' + d.customerName + '</td>' +
        '<td>' + d.mobile + '</td>' +
        '<td>' + fmtMoney(d.loanAmount) + '</td>' +
        '<td>' + fmtDateDMY(d.loanDate) + '</td>' +
        '<td><button class="btn btn-sm btn-outline" data-id="' + d.id + '">Select</button></td>';
      tr.querySelector('button').addEventListener('click', function () {
        selectLoanForClosing(d.id);
      });
      tbody.appendChild(tr);
    });
  });
}

document.getElementById('cl-search').addEventListener('input', function () {
  renderCloseSearchTable(this.value);
});

function selectLoanForClosing(id) {
  var d = allLoans[id];
  if (!d) return;
  selectedCloseLoanId = id;
  document.getElementById('cl-detail-panel').style.display = 'block';
  document.getElementById('cl-selected-receipt').textContent = d.receiptNo + ' — ' + d.customerName;
  document.getElementById('cl-orig-amount').value = fmtMoney(d.loanAmount);
  document.getElementById('cl-orig-date').value = fmtDateDMY(d.loanDate);
  var today = todayStr();
  document.getElementById('cl-days').value = daysBetween(d.loanDate, today) + ' days';
  document.getElementById('cl-closedate').value = today;

  var alreadyPaid = totalPaid(d);
  document.getElementById('cl-already-paid').value = fmtMoney(alreadyPaid);

  var days = daysBetween(d.loanDate, today);
  var months = Math.max(1, Math.ceil(days / 30));
  var interest = Math.round(d.loanAmount * (d.interestRate / 100) * months);
  var totalDue = Number(d.loanAmount) + interest - alreadyPaid;
  if (totalDue < 0) totalDue = 0;

  document.getElementById('cl-principal').value = d.loanAmount;
  document.getElementById('cl-interest').value = interest;
  document.getElementById('cl-penalty').value = 0;
  if (alreadyPaid > 0) {
    toast('टीप: या कर्जावर आधीच ' + fmtMoney(alreadyPaid) + ' भरणा झाला आहे — रक्कम समायोजित करा / Already paid ' + fmtMoney(alreadyPaid) + ' — please adjust amounts accordingly');
  }
  updateCloseTotal();
  document.getElementById('cl-detail-panel').scrollIntoView({ behavior: 'smooth' });
}

['cl-principal', 'cl-interest', 'cl-penalty'].forEach(function (id) {
  document.getElementById(id).addEventListener('input', updateCloseTotal);
});

function updateCloseTotal() {
  var p = Number(document.getElementById('cl-principal').value) || 0;
  var i = Number(document.getElementById('cl-interest').value) || 0;
  var pen = Number(document.getElementById('cl-penalty').value) || 0;
  document.getElementById('cl-total').value = fmtMoney(p + i + pen);
}

document.getElementById('cl-cancel').addEventListener('click', function () {
  selectedCloseLoanId = null;
  document.getElementById('cl-detail-panel').style.display = 'none';
});

document.getElementById('cl-save').addEventListener('click', function () {
  if (!selectedCloseLoanId) { toast('कृपया कर्ज निवडा / Select a loan first'); return; }
  var loan = allLoans[selectedCloseLoanId];
  var principal = Number(document.getElementById('cl-principal').value) || 0;
  var interest = Number(document.getElementById('cl-interest').value) || 0;
  var penalty = Number(document.getElementById('cl-penalty').value) || 0;

  getNextReceiptNo('gold_loan_closing', (APP_SETTINGS.prefixGLC || 'GLC'), function (closingReceiptNo) {
    var closing = {
      closingReceiptNo: closingReceiptNo,
      closingDate: document.getElementById('cl-closedate').value || todayStr(),
      principalPaid: principal,
      interestPaid: interest,
      penalty: penalty,
      totalReceived: principal + interest + penalty,
      witnessName: document.getElementById('cl-witness').value.trim()
    };
    db.ref('loans/' + selectedCloseLoanId).update({
      status: 'closed',
      closing: closing
    }).then(function () {
      loan.status = 'closed';
      loan.closing = closing;
      toast('कर्ज खाते बंद झाले / Loan closed: ' + closingReceiptNo);
      showPrintModal('Loan Closed — ' + closingReceiptNo,
        'Closing receipt ' + closingReceiptNo + ' generated for ' + loan.customerName + '.',
        function () { printClosingReceipt(loan); });
      document.getElementById('cl-detail-panel').style.display = 'none';
      selectedCloseLoanId = null;
      renderCloseSearchTable(document.getElementById('cl-search').value);
      loadDashboardStats();
    }).catch(function (err) {
      toast('Error closing loan: ' + err.message);
    });
  });
});

/* ============================================================
   ALL RECORDS
   ============================================================ */
function renderRecordsTable() {
  var query = (document.getElementById('rec-search').value || '').toLowerCase();
  var filter = document.getElementById('rec-filter').value;
  var tbody = document.getElementById('rec-tbody');
  tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Loading...</td></tr>';

  db.ref('loans').once('value').then(function (snap) {
    var rows = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      allLoans[child.key] = d;
      rows.push(d);
    });
    rows.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });

    rows = rows.filter(function (d) {
      if (filter !== 'all' && d.status !== filter) return false;
      var hay = (d.receiptNo + ' ' + d.customerName + ' ' + d.mobile).toLowerCase();
      return !query || hay.indexOf(query) !== -1;
    });

    tbody.innerHTML = '';
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No records found</td></tr>';
      return;
    }
    rows.forEach(function (d) {
      var tr = document.createElement('tr');
      var badge = d.status === 'active'
        ? '<span class="badge active">Active</span>'
        : '<span class="badge closed">Closed</span>';
      tr.innerHTML =
        '<td>' + d.receiptNo + '</td>' +
        '<td>' + d.customerName + '</td>' +
        '<td>' + d.mobile + '</td>' +
        '<td>' + fmtMoney(d.loanAmount) + '</td>' +
        '<td>' + fmtDateDMY(d.loanDate) + '</td>' +
        '<td>' + badge + '</td>' +
        '<td></td>';
      var actionsTd = tr.querySelector('td:last-child');
      actionsTd.style.whiteSpace = 'nowrap';

      var printBtn = document.createElement('button');
      printBtn.className = 'btn btn-sm btn-outline';
      printBtn.textContent = 'Print';
      printBtn.style.marginRight = '4px';
      printBtn.addEventListener('click', function () { printGoldLoanReceipt(d); });
      actionsTd.appendChild(printBtn);

      if (d.status === 'closed') {
        var printClose = document.createElement('button');
        printClose.className = 'btn btn-sm btn-outline';
        printClose.style.marginRight = '4px';
        printClose.textContent = 'Print Closing';
        printClose.addEventListener('click', function () { printClosingReceipt(d); });
        actionsTd.appendChild(printClose);
      }

      var editBtn = document.createElement('button');
      editBtn.className = 'btn btn-sm btn-outline';
      editBtn.textContent = 'Edit';
      editBtn.style.marginRight = '4px';
      editBtn.addEventListener('click', function () { loadLoanIntoForm(d); });
      actionsTd.appendChild(editBtn);

      if (d.status === 'closed') {
        var reopenBtn = document.createElement('button');
        reopenBtn.className = 'btn btn-sm btn-outline';
        reopenBtn.style.marginRight = '4px';
        reopenBtn.textContent = 'Reopen';
        reopenBtn.addEventListener('click', function () {
          showConfirm('Reopen Loan?',
            'This will cancel the closing/vasuli of ' + d.receiptNo + ' and mark it Active again. The closing receipt details will be removed.',
            function () {
              db.ref('loans/' + d.id).update({ status: 'active', closing: null }).then(function () {
                toast('कर्ज पुन्हा सक्रिय झाले / Loan reopened: ' + d.receiptNo);
                renderRecordsTable();
                loadDashboardStats();
              }).catch(function (err) { toast('Error: ' + err.message); });
            });
        });
        actionsTd.appendChild(reopenBtn);
      }

      var delBtn = document.createElement('button');
      delBtn.className = 'btn btn-sm btn-outline';
      delBtn.style.color = 'var(--danger)';
      delBtn.style.borderColor = 'var(--danger)';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', function () {
        showConfirm('Delete Loan Record?',
          'This will permanently delete ' + d.receiptNo + ' (' + d.customerName + ') from records. This cannot be undone.',
          function () {
            db.ref('loans/' + d.id).remove().then(function () {
              delete allLoans[d.id];
              toast('कर्ज नोंद हटवली / Loan record deleted: ' + d.receiptNo);
              renderRecordsTable();
              loadDashboardStats();
            }).catch(function (err) { toast('Error deleting: ' + err.message); });
          });
      });
      actionsTd.appendChild(delBtn);

      tbody.appendChild(tr);
    });
  });
}
document.getElementById('rec-search').addEventListener('input', renderRecordsTable);
document.getElementById('rec-filter').addEventListener('change', renderRecordsTable);

/* ============================================================
   CUSTOMER SEARCH
   ============================================================ */
document.getElementById('cust-search').addEventListener('input', function () {
  var query = this.value.trim().toLowerCase();
  var resultsDiv = document.getElementById('cust-results');
  if (!query) { resultsDiv.innerHTML = ''; return; }
  db.ref('loans').once('value').then(function (snap) {
    var rows = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      var hay = (d.customerName + ' ' + d.mobile).toLowerCase();
      if (hay.indexOf(query) !== -1) rows.push(d);
    });
    if (rows.length === 0) {
      resultsDiv.innerHTML = '<div class="empty-state">No customer found</div>';
      return;
    }
    rows.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var cust = rows[0].customerName + ' (' + rows[0].mobile + ')';
    var html = '<div class="panel"><h3>' + cust + ' — Loan History (' + rows.length + ')</h3>';
    html += '<table class="records"><thead><tr><th>Receipt No.</th><th>Date</th><th>Amount</th><th>Status</th></tr></thead><tbody>';
    rows.forEach(function (d) {
      var badge = d.status === 'active' ? '<span class="badge active">Active</span>' : '<span class="badge closed">Closed</span>';
      html += '<tr><td>' + d.receiptNo + '</td><td>' + fmtDateDMY(d.loanDate) + '</td><td>' + fmtMoney(d.loanAmount) + '</td><td>' + badge + '</td></tr>';
    });
    html += '</tbody></table></div>';
    resultsDiv.innerHTML = html;
  });
});

/* ============================================================
   DASHBOARD STATS
   ============================================================ */
function loadDashboardStats() {
  db.ref('loans').once('value').then(function (snap) {
    var active = 0, closed = 0, outstanding = 0, today = 0;
    var todayStrV = todayStr();
    var recent = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      recent.push(d);
      if (d.status === 'active') { active++; outstanding += (Number(d.loanAmount) || 0) - totalPaid(d); }
      else { closed++; }
      if (d.loanDate === todayStrV) today++;
    });
    document.getElementById('stat-active').textContent = active;
    document.getElementById('stat-outstanding').textContent = fmtMoney(outstanding);
    document.getElementById('stat-closed').textContent = closed;
    document.getElementById('stat-today').textContent = today;

    recent.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    recent = recent.slice(0, 8);
    var tbody = document.getElementById('recent-tbody');
    tbody.innerHTML = '';
    if (recent.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No loans yet. Create your first loan!</td></tr>';
      return;
    }
    recent.forEach(function (d) {
      var badge = d.status === 'active' ? '<span class="badge active">Active</span>' : '<span class="badge closed">Closed</span>';
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + d.receiptNo + '</td><td>' + d.customerName + '</td><td>' +
        fmtDateDMY(d.loanDate) + '</td><td>' + fmtMoney(d.loanAmount) + '</td><td>' + badge + '</td>';
      tbody.appendChild(tr);
    });
  });
}
loadDashboardStats();
setTimeout(function () { if (document.getElementById('dash-fetch-rate')) fetchLiveGoldRate('dashboard'); }, 1200);

/* ============================================================
   PRINT MODAL
   ============================================================ */
var pendingPrintFn = null;
function showPrintModal(title, text, printFn) {
  document.getElementById('print-modal-title').textContent = title;
  document.getElementById('print-modal-text').textContent = text;
  pendingPrintFn = printFn;
  document.getElementById('print-modal').classList.add('show');
}
document.getElementById('print-modal-close').addEventListener('click', function () {
  document.getElementById('print-modal').classList.remove('show');
});
document.getElementById('print-modal-print').addEventListener('click', function () {
  if (pendingPrintFn) pendingPrintFn();
});


/* ============================================================
   PRINT TEMPLATES - Reuses JKG receipt design
   ============================================================ */
var RECEIPT_BADGE_B64 = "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";
var RECEIPT_CSS = `

  @font-face {
    font-family: 'NotoDevanagari';
    font-weight: 400;
    font-style: normal;
    font-display: block;
    src: url(data:font/woff2;base64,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) format('woff2');
  }
  @font-face {
    font-family: 'NotoDevanagari';
    font-weight: 700;
    font-style: normal;
    font-display: block;
    src: url(data:font/woff2;base64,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) format('woff2');
  }
  * { margin: 0; padding: 0; box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }

  body {
    font-family: 'NotoDevanagari', Arial, sans-serif;
    background: #fff;
    color: #000;
  }

  .page {
    width: 200mm;
    margin: 0 auto;
    min-height: 285mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    page-break-after: always;
  }
  .page:last-child { page-break-after: auto; }

  .receipt {
    border: 1.2px solid #000;
    padding: 1.8mm 3.5mm;
  }

  .copy-label {
    text-align: center;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
    background: #000;
    color: #fff;
    padding: 1.5px 0;
    margin-bottom: 2px;
  }

  /* HEADER */
  .header { text-align: center; padding-bottom: 1px; margin-bottom: 1px; border-bottom: 1.2px solid #000; }

  .top-brand-bar { display:flex; align-items:center; justify-content:center; gap:5px; margin-bottom:1px; }
  .top-brand-bar img { width: 18px; height: 18px; border-radius: 50%; border: 1px solid #000; }
  .top-brand-name { font-size: 9px; font-weight: 700; }
  .top-brand-sub { font-size: 6.5px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }

  .shop-name { font-size: 15px; font-weight: 700; letter-spacing: 0.3px; }
  .est-line { font-size: 6.5px; font-weight: 600; letter-spacing: 0.6px; text-transform: uppercase; }
  .tagline { font-size: 7.5px; font-weight: 600; margin: 1px 0; }
  .address { font-size: 7px; font-weight: 500; margin: 0.5px 0; }
  .license-line { font-size: 6.5px; font-weight: 600; }

  /* TITLE */
  .receipt-title-bar { text-align: center; margin: 2px 0; }
  .receipt-title-bar .mr { font-size: 11px; font-weight: 700; }
  .receipt-title-bar .en { font-size: 7px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; }

  /* META ROW */
  .meta-row {
    display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px;
    font-size: 7px; font-weight: 600; margin: 1.5px 0; padding: 1.5px 5px;
    border: 1px solid #000;
  }

  /* SECTION TITLE */
  .section-title {
    font-size: 7.5px; font-weight: 700; margin: 2px 0 1px 0;
    text-transform: uppercase; letter-spacing: 0.3px;
    border-bottom: 1px solid #000; padding-bottom: 0.5px;
    display: flex; justify-content: space-between;
  }
  .section-title .en { font-size: 6.5px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }

  /* INFO GRID */
  .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5px 10px; margin-bottom: 1px; }
  .info-field { font-size: 7.5px; border-bottom: 1px solid #000; padding: 1px 1px; }
  .info-field label { font-size: 6.3px; font-weight: 700; letter-spacing: 0.3px; text-transform: uppercase; display: inline-block; margin-right: 4px; }
  .info-field.full { grid-column: 1 / -1; }
  .field-value { font-weight: 600; }

  /* ITEMS TABLE */
  .items-table { width: 100%; border-collapse: collapse; font-size: 7px; margin: 2px 0 1px 0; }
  .items-table th {
    background: #000; color: #fff; padding: 1.8px 2px; text-align: center;
    border: 1px solid #000; font-size: 6px; font-weight: 700; letter-spacing: 0.2px; text-transform: uppercase;
  }
  .items-table td { padding: 1.8px 2px; border: 1px solid #000; text-align: center; font-weight: 500; }
  .items-table .total-row td { background: #E5E5E5; font-weight: 700; border-top: 1.4px solid #000; }

  /* LOAN BOX */
  .loan-box { display: grid; grid-template-columns: 1fr 1fr; gap: 0; margin: 2px 0; border: 1.2px solid #000; }
  .loan-field { padding: 1.5px 5px; font-size: 7px; border-right: 1px solid #000; border-bottom: 1px solid #000; }
  .loan-field:nth-child(2n) { border-right: none; }
  .loan-field label { font-size: 6.3px; font-weight: 700; letter-spacing: 0.3px; text-transform: uppercase; margin-right: 4px; }
  .loan-field .value-line { font-weight: 700; }

  /* AMOUNT BOX */
  .amount-box { background: #000; color: #fff; text-align: center; padding: 1.8px 5px; margin: 1.5px 0; }
  .amount-box .label { font-size: 6.3px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }
  .amount-box .amount { font-size: 12px; font-weight: 800; letter-spacing: 0.5px; }
  .amount-box .words { font-size: 6.3px; font-weight: 500; }

  /* SIGNATURE */
  .sig-section { display: grid; grid-template-columns: 1fr 1fr; gap: 0; margin: 2px 0 1px 0; border-top: 1px solid #000; }
  .sig-section.cols3 { grid-template-columns: 1fr 1fr 1fr; }
  .sig-box { text-align: center; font-size: 6.5px; font-weight: 600; padding: 5px 6px 1.5px 6px; border-right: 1px solid #000; }
  .sig-box:last-child { border-right: none; }
  .sig-box .mr { font-size: 7px; font-weight: 700; }
  .sig-box strong { font-weight: 700; }

  /* TERMS */
  .terms-section { border: 1px solid #000; padding: 1.5px 4px; margin-top: 1px; }
  .terms-title { font-size: 6.3px; font-weight: 700; text-align: center; border-bottom: 1px solid #000; padding-bottom: 0.5px; margin-bottom: 1px; letter-spacing: 0.3px; }
  .terms-title .en { display:block; font-size: 5.8px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }
  .terms-text { font-size: 5px; font-weight: 500; line-height: 1.12; }
  .terms-text p { margin-bottom: 0.4px; }
  .terms-text strong { font-weight: 700; }
  .declaration { margin-top: 1px; padding-top: 1px; border-top: 1px dashed #000; font-size: 5.3px; font-weight: 600; text-align: center; }

  /* FOOTER */
  .footer { text-align: center; margin-top: 1px; font-size: 5.5px; font-weight: 600; border-top: 1px solid #000; padding-top: 1px; }
  .footer strong { font-weight: 700; }

  @media print {
    @page { size: A4; margin: 4mm; }
    body { margin: 0; }
  }
`;

function escapeHtml(s) {
  return (s || '').toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildItemsRows(items, maxRows) {
  var rows = '';
  var n = Math.max(items.length, 1);
  var totalGross = 0, totalNet = 0, totalValue = 0;
  for (var i = 0; i < n; i++) {
    var it = items[i] || {};
    totalGross += Number(it.gross) || 0;
    totalNet += Number(it.net) || 0;
    totalValue += Number(it.value) || 0;
    rows += '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(it.desc) + '</td><td>' +
      escapeHtml(it.pcs) + '</td><td>' + escapeHtml(it.gross) + '</td><td>' +
      escapeHtml(it.net) + '</td><td>' + escapeHtml(it.purity) + '</td><td>' +
      (it.value ? Number(it.value).toLocaleString('en-IN') : '') + '</td></tr>';
  }
  rows += '<tr class="total-row"><td colspan="2"><strong>एकूण / Total</strong></td><td>&nbsp;</td><td>' +
    (totalGross || '&nbsp;') + '</td><td>' + (totalNet || '&nbsp;') + '</td><td>—</td><td><strong>' +
    (totalValue ? totalValue.toLocaleString('en-IN') : '&nbsp;') + '</strong></td></tr>';
  return rows;
}

function headerHtml() {
  var s = APP_SETTINGS && APP_SETTINGS.shopName ? APP_SETTINGS : DEFAULT_SETTINGS;
  var licenseStr = s.license.indexOf('वैध') > -1 ? s.license :
    s.license + ' (वैध: ' + fmtDateDMY(s.licenseFrom) + ' ते ' + fmtDateDMY(s.licenseTill) + ')';
  return `
  <div class="top-brand-bar">
    <img src="data:image/png;base64,${RECEIPT_BADGE_B64}" alt="Radhe Krishna"/>
    <div class="top-brand-text">
      <div class="top-brand-name">${escapeHtml(s.financeName)}</div>
      <div class="top-brand-sub">${escapeHtml(s.financeName)}</div>
    </div>
  </div>
  <div class="header">
    <div class="shop-name">${escapeHtml(s.shopName)}</div>
    <div class="est-line">Established 1996 &nbsp;&middot;&nbsp; Gold &amp; Silver Jewellery</div>
    <div class="tagline">सोने-चांदी दागिने | सराफा | सोने तारण कर्ज सेवा</div>
    <div class="address">${escapeHtml(s.address)} &nbsp;|&nbsp; दूरध्वनी: ${escapeHtml(s.phone)}</div>
    <div class="license-line">परवाना क्र. / Licence No.: ${escapeHtml(licenseStr)}</div>
  </div>`;
}

function footerHtml() {
  return `
  <div class="footer">
    <strong>New Rajlaxmi Jewelers</strong> &nbsp;|&nbsp; JKG Finance and Services &nbsp;|&nbsp; मुख्य बाजारपेठ, लोहगाव, पुणे - 411047
  </div>`;
}


function printGoldLoanReceipt(loan) {
  var items = loan.items || [];
  var itemsRows = buildItemsRows(items, 5);
  var amountWords = numberToWordsIN(loan.loanAmount);

  var bodyHtml = headerHtml() + `
  <div class="receipt-title-bar">
    <div class="mr">सोने तारण कर्ज पावती</div>
    <div class="en">Gold Loan Receipt</div>
    <div class="rule"></div>
  </div>
  <div class="meta-row">
    <div><b>पावती क्र. / Receipt No.:</b> ` + loan.receiptNo + `</div>
    <div><b>दिनांक / Date:</b> ` + fmtDateDMY(loan.loanDate) + `</div>
    <div><b>देय तारीख / Due Date:</b> ` + fmtDateDMY(loan.dueDate) + `</div>
  </div>
  <div class="section-title">ग्राहक माहिती<span class="en">Customer Details</span></div>
  <div class="info-grid">
    <div class="info-field"><label>ग्राहकाचे नाव / Customer Name</label><span class="field-value">` + escapeHtml(loan.customerName) + `</span></div>
    <div class="info-field"><label>मोबाईल नंबर / Mobile No.</label><span class="field-value">` + escapeHtml(loan.mobile) + `</span></div>
    <div class="info-field full"><label>पत्ता / Address</label><span class="field-value">` + escapeHtml(loan.address) + `</span></div>
    <div class="info-field"><label>ओळखपत्र प्रकार / ID Type</label><span class="field-value">` + escapeHtml(loan.idType) + `</span></div>
    <div class="info-field"><label>ओळखपत्र क्र. / ID Number</label><span class="field-value">` + escapeHtml(loan.idNumber) + `</span></div>
  </div>
  <div class="section-title">दागिन्यांचा तपशील<span class="en">Jewellery Item Details</span></div>
  <table class="items-table">
    <thead><tr>
      <th>अ.क्र.<br>Sr.</th><th>वस्तूचे वर्णन<br>Description</th><th>नग/पिसेस<br>Pcs</th>
      <th>एकूण वजन<br>Gross Wt (gm)</th><th>निव्वळ वजन<br>Net Wt (gm)</th>
      <th>कॅरेट<br>Ct/Purity</th><th>मूल्य<br>Value (₹)</th>
    </tr></thead>
    <tbody>` + itemsRows + `</tbody>
  </table>
  <div class="section-title">कर्ज तपशील<span class="en">Loan Details</span></div>
  <div class="loan-box">
    <div class="loan-field"><label>कर्ज रक्कम / Loan Amount</label><span class="value-line">₹ ` + Number(loan.loanAmount).toLocaleString('en-IN') + `</span></div>
    <div class="loan-field"><label>कर्ज तारीख / Loan Date</label><span class="value-line">` + fmtDateDMY(loan.loanDate) + `</span></div>
    <div class="loan-field"><label>परतफेड तारीख / Repayment Due Date</label><span class="value-line">` + fmtDateDMY(loan.dueDate) + `</span></div>
    <div class="loan-field"><label>कर्ज कालावधी / Loan Duration</label><span class="value-line">` + loan.durationMonths + ` महिने / Months</span></div>
  </div>
  <div class="amount-box">
    <div class="label">एकूण दिलेली कर्ज रक्कम &nbsp;&middot;&nbsp; Total Loan Amount Disbursed</div>
    <div class="amount">₹ ` + Number(loan.loanAmount).toLocaleString('en-IN') + `</div>
    <div class="words">अक्षरी / In Words: ` + amountWords + `</div>
  </div>
  <div class="sig-section">
    <div class="sig-box"><div class="mr">ग्राहकाची सही</div>Customer Signature</div>
    <div class="sig-box"><div class="mr">अधिकृत सही व शिक्का</div>Authorized Sign &amp; Stamp<br><strong>JKG Finance and Services</strong></div>
  </div>
  <div class="terms-section">
    <div class="terms-title">नियम व अटी (कृपया काळजीपूर्वक वाचा)<span class="en">Terms &amp; Conditions</span></div>
    <div class="terms-text">
      <p><strong>१. व्याज दर:</strong> सोने तारण कर्जावर दर महिना ` + loan.interestRate + `% दराने व्याज आकारले जाईल. व्याजाची आकारणी मासिक आधारावर होईल; महिना पूर्ण झाला नसला तरी पूर्ण महिन्याचे व्याज देय राहील. विलंब झाल्यास अतिरिक्त दंड व्याज आकारण्यात येईल.</p>
      <p><strong>२. कर्ज कालावधी:</strong> कर्जाचा कमाल कालावधी ` + loan.durationMonths + ` महिने असेल. मुदतीच्या आत संपूर्ण परतफेड न केल्यास दागिने विक्री करण्याचा अधिकार संस्थेस राहील.</p>
      <p><strong>३. दागिन्यांची सुरक्षा:</strong> तारण ठेवलेले दागिने संस्थेच्या सुरक्षित तिजोरीत ठेवण्यात येतील. संस्था दागिन्यांच्या सुरक्षिततेसाठी सामान्य परिस्थितीत जबाबदार राहील.</p>
      <p><strong>४. चोरी / दरोडा / नैसर्गिक आपत्ती जबाबदारी:</strong> तारण ठेवलेले दागिने चोरी, दरोडा, आग, पूर, भूकंप किंवा इतर कोणत्याही नैसर्गिक आपत्तीमुळे नुकसान झाल्यास अथवा हरवल्यास त्याची संपूर्ण जबाबदारी ग्राहकाची स्वतःची राहील. अशा प्रसंगी कोणत्याही सरकारी, पोलीस किंवा न्यायालयीन चौकशीस ग्राहकाने स्वतः सामोरे जावे लागेल. संस्था (New Rajlaxmi Jewelers / JKG Finance and Services) अशा कोणत्याही चौकशीस जबाबदार नसेल.</p>
      <p><strong>५. कौटुंबिक वाद / न्यायालयीन आदेश:</strong> तारण ठेवलेल्या दागिन्यांबाबत कौटुंबिक वाद, घटस्फोट प्रकरण, वारसा हक्क, न्यायालयीन स्थगिती किंवा इतर कोणताही कायदेशीर वाद उद्भवल्यास त्याची संपूर्ण जबाबदारी ग्राहकाची असेल. अशा प्रकरणात संबंधित सर्व चौकशी, नोटीस, न्यायालयीन कारवाई यांना ग्राहकाने स्वतः उत्तर द्यावे लागेल. संस्था या वादात कोणत्याही प्रकारे जबाबदार राहणार नाही.</p>
      <p><strong>६. परतफेड:</strong> कर्जाची परतफेड मुद्दल + व्याज एकत्रित करावी लागेल. आंशिक परतफेड स्वीकारली जाणार नाही. परतफेडीनंतरच दागिने परत केले जातील.</p>
      <p><strong>७. लिलाव / विक्री:</strong> मुदत संपल्यानंतर ७ दिवसांचे नोटीस दिल्यानंतर दागिने बाजारभावाने विक्री करण्याचा अधिकार संस्थेस आहे. विक्रीतून आलेल्या रकमेतून कर्ज व व्याज वजा करून उर्वरित रक्कम ग्राहकास परत केली जाईल.</p>
      <p><strong>८. शुद्धता तपासणी:</strong> दागिन्यांची कॅरेट तपासणी संस्थेच्या प्रमाणित यंत्राद्वारे केली जाते. या तपासणीचा निर्णय अंतिम असेल.</p>
      <p><strong>९. ओळखपत्र:</strong> कर्ज घेण्यासाठी वैध ओळखपत्र (आधार, पॅन, मतदार ओळखपत्र) सादर करणे बंधनकारक आहे. खोटी माहिती दिल्यास कायदेशीर कारवाई होऊ शकते.</p>
      <p><strong>१०. वाद निवारण:</strong> कोणताही वाद उत्पन्न झाल्यास पुणे न्यायालयाचे अधिकारक्षेत्र लागू राहील.</p>
      <p><strong>११. दागिने परत:</strong> दागिने परत घेण्यासाठी ही पावती सादर करणे अनिवार्य आहे. पावती हरवल्यास लेखी अर्ज व ओळखपत्र सादर करावे लागेल.</p>
      <p><strong>१२. तारणाचे स्वरूप:</strong> वरील नमूद जंगम माल कर्जदाराने आपल्या मालकीचा म्हणून कर्जास तारण ठेवलेला आहे.</p>
      <p><strong>१३. मुदतीत परतफेड न झाल्यास:</strong> या कर्जाची मुदतीत परतफेड कर्जदाराने केली नाही, तर आवश्यकता वाटल्यास सदर तारण जंगम माल नोटीस देऊन विक्री करण्यात येईल. त्याबद्दलची सर्व जबाबदारी व नुकसान कर्जदारास राहील.</p>
      <p><strong>१४. पूर्व सूचना:</strong> तारण माल सोडवण्यापूर्वी पूर्व सूचना द्यावी.</p>
      <p><strong>१५. तारण रक्कम मिळण्याची पद्धत:</strong> ठरलेल्या रकमेवरील तारणाचे रुपये आदल्या दिवशी भरल्यास दुसऱ्या दिवशी तारण माल मिळेल. एका तारणावर एकदाच रक्कम मिळेल.</p>
      <p><strong>१६. तीन महिन्यांवरील बाकी:</strong> तीन महिन्यांपेक्षा अधिक दिवसांची बाकी राहिल्यास तारण माल विक्रीस पात्र राहील.</p>
      <p><strong>१७. तारण सोडवण्याची मुदत:</strong> कर्जदारांनी तारण वस्तू एक वर्षाच्या आत सोडवणे आवश्यक आहे. त्यापुढील कालावधीकरिता आम्ही जबाबदार राहणार नाही.</p>
    </div>
    <div class="declaration"><strong>ग्राहकाची कबुली:</strong> वरील सर्व नियम मी वाचले आहेत. तसेच सर्व नियम मला मान्य असून पूर्णपणे माझ्यावर बंधनकारक राहतील. मला कोणतीही तक्रार नाही.</div>
  </div>` + footerHtml();

  openPrintWindow('Gold Loan Receipt - ' + loan.receiptNo, bodyHtml);
}

function printClosingReceipt(loan) {
  var c = loan.closing || {};
  var items = loan.items || [];
  var itemsRows = buildItemsRows(items, 5);
  var totalWords = numberToWordsIN(c.totalReceived);

  var bodyHtml = headerHtml() + `
  <div class="receipt-title-bar">
    <div class="mr">वसुली / कर्ज खाते बंद पावती</div>
    <div class="en">Gold Loan Closing &amp; Recovery Receipt</div>
    <div class="rule"></div>
  </div>
  <div class="meta-row">
    <div><b>मूळ पावती क्र. / Original Receipt No.:</b> ` + loan.receiptNo + `</div>
    <div><b>क्लोजिंग दिनांक / Closing Date:</b> ` + fmtDateDMY(c.closingDate) + `</div>
    <div><b>कर्ज खाते क्र. / Loan A/C No.:</b> ` + c.closingReceiptNo + `</div>
  </div>
  <div class="section-title">ग्राहक माहिती<span class="en">Customer Details</span></div>
  <div class="info-grid">
    <div class="info-field"><label>ग्राहकाचे नाव / Customer Name</label><span class="field-value">` + escapeHtml(loan.customerName) + `</span></div>
    <div class="info-field"><label>मोबाईल नंबर / Mobile No.</label><span class="field-value">` + escapeHtml(loan.mobile) + `</span></div>
    <div class="info-field full"><label>पत्ता / Address</label><span class="field-value">` + escapeHtml(loan.address) + `</span></div>
  </div>
  <div class="section-title">परत केलेल्या दागिन्यांचा तपशील<span class="en">Jewellery Items Returned</span></div>
  <table class="items-table">
    <thead><tr>
      <th>अ.क्र.<br>Sr.</th><th>वस्तूचे वर्णन<br>Description</th><th>नग/पिसेस<br>Pcs</th>
      <th>एकूण वजन<br>Gross Wt (gm)</th><th>निव्वळ वजन<br>Net Wt (gm)</th>
      <th>कॅरेट<br>Ct/Purity</th><th>मूल्य<br>Value (₹)</th>
    </tr></thead>
    <tbody>` + itemsRows + `</tbody>
  </table>
  <div class="section-title">मूळ कर्ज संदर्भ<span class="en">Original Loan Reference</span></div>
  <div class="loan-box">
    <div class="loan-field"><label>मूळ कर्ज रक्कम / Original Loan Amount</label><span class="value-line">₹ ` + Number(loan.loanAmount).toLocaleString('en-IN') + `</span></div>
    <div class="loan-field"><label>कर्ज तारीख / Loan Date</label><span class="value-line">` + fmtDateDMY(loan.loanDate) + `</span></div>
    <div class="loan-field"><label>कर्ज कालावधी / Loan Period</label><span class="value-line">` + loan.durationMonths + ` महिने</span></div>
    <div class="loan-field"><label>व्याज दर / Interest Rate</label><span class="value-line">` + loan.interestRate + `% प्रति माह / per month</span></div>
  </div>
  <div class="section-title">परतफेड तपशील<span class="en">Repayment Breakup</span></div>
  <div class="loan-box">
    <div class="loan-field"><label>मुद्दल रक्कम / Principal Paid</label><span class="value-line">₹ ` + Number(c.principalPaid).toLocaleString('en-IN') + `</span></div>
    <div class="loan-field"><label>व्याज रक्कम / Interest Paid</label><span class="value-line">₹ ` + Number(c.interestPaid).toLocaleString('en-IN') + `</span></div>
    <div class="loan-field"><label>दंड व्याज (असल्यास) / Penalty (if any)</label><span class="value-line">₹ ` + Number(c.penalty).toLocaleString('en-IN') + `</span></div>
    <div class="loan-field"><label>एकूण भरलेली रक्कम / Total Amount Received</label><span class="value-line">₹ ` + Number(c.totalReceived).toLocaleString('en-IN') + `</span></div>
  </div>
  <div class="amount-box">
    <div class="label">एकूण वसूल रक्कम &nbsp;&middot;&nbsp; Total Amount Recovered &amp; Loan Closed</div>
    <div class="amount">₹ ` + Number(c.totalReceived).toLocaleString('en-IN') + `</div>
    <div class="words">अक्षरी / In Words: ` + totalWords + `</div>
  </div>
  <div class="declaration" style="margin-top:0; padding-top:0; border-top:none;">
    ग्राहकाने तारण ठेवलेले वरील सर्व दागिने पूर्ण व सुस्थितीत परत घेतले आहेत व कर्ज खाते पूर्णपणे <strong>बंद (CLOSED)</strong> करण्यात आले आहे.
  </div>
  <div class="sig-section cols3">
    <div class="sig-box"><div class="mr">ग्राहकाची सही</div>दागिने ताब्यात मिळाले<br>Customer Signature</div>
    <div class="sig-box"><div class="mr">साक्षीदार</div>` + escapeHtml(c.witnessName || '') + `<br>Witness</div>
    <div class="sig-box"><div class="mr">अधिकृत सही व शिक्का</div>Authorized Sign &amp; Stamp<br><strong>JKG Finance and Services</strong></div>
  </div>
  <div class="terms-section">
    <div class="terms-title">पूर्ण व अंतिम समझोता घोषणापत्र<span class="en">Full &amp; Final Settlement Declaration</span></div>
    <div class="terms-text">
      <p><strong>१. पूर्ण व अंतिम समझोता:</strong> या पावतीद्वारे नमूद कर्ज खाते मुद्दल, व्याज, दंड व्याज व इतर सर्व देय रकमेसह पूर्णपणे फेडले गेले असून हा व्यवहार "पूर्ण व अंतिम समझोता" (Full &amp; Final Settlement) म्हणून गणला जाईल. या व्यवहारानंतर कोणतीही रक्कम कोणत्याही बाजूने देय राहणार नाही.</p>
      <p><strong>२. दाव्यांचा त्याग:</strong> ग्राहक याद्वारे स्वेच्छेने व पूर्ण जाणीवपूर्वक जाहीर करतो की या कर्जाबाबत यापुढे संस्थेकडे (New Rajlaxmi Jewelers / JKG Finance and Services), तिच्या मालक, भागीदार, कर्मचारी अथवा प्रतिनिधींकडे कोणताही दावा, मागणी, नुकसानभरपाई अथवा तक्रार राहणार नाही.</p>
      <p><strong>३. तारण हक्क मुक्ती (Release of Lien):</strong> वरील नमूद दागिन्यांवरील संस्थेचा तारण हक्क (Lien/Pledge) या पावतीच्या तारखेपासून व सहीपासून पूर्णपणे व कायमस्वरूपी संपुष्टात येतो. संस्थेचा त्या दागिन्यांवर यापुढे कोणताही हक्क अथवा दावा राहणार नाही.</p>
      <p><strong>४. दागिने पडताळणी:</strong> ग्राहकाने दागिने ताब्यात घेण्यापूर्वी वजन, नग, कॅरेट व सुस्थिती स्वतः समक्ष पडताळून पाहिली आहे. ताब्यात घेतल्यानंतर वजन/शुद्धता/नग याबाबत कोणतीही तक्रार स्वीकारली जाणार नाही.</p>
      <p><strong>५. दस्तऐवजाची सुसंगतता:</strong> ही पावती वर नमूद मूळ "सोने तारण कर्ज पावती" क्रमांकाशी संलग्न दस्तऐवज आहे व दोन्ही एकत्रितपणे वाचावयाच्या आहेत. कोणतीही विसंगती आढळल्यास संस्थेच्या मूळ कर्ज नोंदवहीतील (Register) नोंद अंतिम व बंधनकारक राहील.</p>
      <p><strong>६. वारसांवर बंधनकारक:</strong> ही कबुली व त्यातील सर्व अटी ग्राहक तसेच त्याचे कायदेशीर वारस, उत्तराधिकारी व प्रतिनिधी यांच्यावरही समानरीत्या बंधनकारक राहतील.</p>
      <p><strong>७. स्वेच्छेने व समजुतीने सही:</strong> ही पावती ग्राहकाने कोणत्याही दबाव, बळजबरी अथवा गैरसमजाशिवाय, संपूर्ण मजकूर स्वतः वाचून व समजून घेऊन स्वेच्छेने सही केली आहे.</p>
      <p><strong>८. अधिकारक्षेत्र व लागू कायदा:</strong> या व्यवहाराशी अथवा या पावतीशी संबंधित कोणताही वाद, मतभेद अथवा कायदेशीर कार्यवाही उद्भवल्यास त्यासाठी पुणे, महाराष्ट्र येथील सक्षम न्यायालयांचे अधिकारक्षेत्र लागू राहील.</p>
      <p><strong>९. दस्तऐवज जपणूक:</strong> ही पावती व मूळ कर्ज पावती हे महत्त्वाचे आर्थिक दस्तऐवज असून भविष्यातील संदर्भासाठी ग्राहकाने व संस्थेने ते जपून ठेवावेत.</p>
    </div>
    <div class="declaration"><strong>ग्राहकाची कबुली:</strong> मी वरील सर्व मजकूर, दागिन्यांचा तपशील व रकमेचा हिशेब वाचला व समजून घेतला आहे. मला मिळालेली रक्कम/दागिने अचूक व पूर्ण आहेत. वरील सर्व अटी मला मान्य असून त्या माझ्यावर बंधनकारक राहतील. यापुढे या कर्जाबाबत मला कोणतीही तक्रार अथवा दावा नाही.</div>
  </div>` + footerHtml();

  openPrintWindow('Closing Receipt - ' + c.closingReceiptNo, bodyHtml);
}

function openPrintWindow(title, bodyHtml) {
  var w = window.open('', '_blank');
  var doc = '<!DOCTYPE html><html lang="mr"><head><meta charset="UTF-8">' +
    '<title>' + title + '</title><style>' + RECEIPT_CSS + '</style></head><body>' +
    '<div class="page">' +
    '<div class="receipt"><div class="copy-label">ग्राहक प्रत &nbsp;&middot;&nbsp; CUSTOMER COPY</div>' + bodyHtml + '</div>' +
    '<div class="receipt"><div class="copy-label">दुकान प्रत &nbsp;&middot;&nbsp; SHOP COPY (OFFICE)</div>' + bodyHtml + '</div>' +
    '</div>' +
    '<script>window.onload=function(){ setTimeout(function(){ window.print(); }, 400); };<\/script>' +
    '</body></html>';
  w.document.open();
  w.document.write(doc);
  w.document.close();
}

/* ============================================================
   RECEIVE PAYMENT MODULE
   ============================================================ */
var selectedPayLoanId = null;

function renderPaySearchTable(query) {
  query = (query || '').toLowerCase();
  var tbody = document.getElementById('pay-search-tbody');
  tbody.innerHTML = '';
  db.ref('loans').orderByChild('status').equalTo('active').once('value').then(function (snap) {
    var rows = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      allLoans[child.key] = d;
      var hay = (d.receiptNo + ' ' + d.customerName + ' ' + d.mobile).toLowerCase();
      if (!query || hay.indexOf(query) !== -1) rows.push(d);
    });
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No active loans found</td></tr>';
      return;
    }
    rows.forEach(function (d) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + d.receiptNo + '</td>' +
        '<td>' + d.customerName + '</td>' +
        '<td>' + d.mobile + '</td>' +
        '<td>' + fmtMoney(d.loanAmount) + '</td>' +
        '<td>' + fmtDateDMY(d.loanDate) + '</td>' +
        '<td><button class="btn btn-sm btn-outline" data-id="' + d.id + '">Select</button></td>';
      tr.querySelector('button').addEventListener('click', function () { selectLoanForPayment(d.id); });
      tbody.appendChild(tr);
    });
  });
}
document.getElementById('pay-search').addEventListener('input', function () { renderPaySearchTable(this.value); });

function paymentsArray(loan) {
  if (!loan.payments) return [];
  if (Array.isArray(loan.payments)) return loan.payments.filter(Boolean);
  var arr = [];
  for (var k in loan.payments) { arr.push(loan.payments[k]); }
  return arr;
}

function totalPaid(loan) {
  return paymentsArray(loan).reduce(function (sum, p) { return sum + (Number(p.amount) || 0); }, 0);
}

function selectLoanForPayment(id) {
  var d = allLoans[id];
  if (!d) return;
  selectedPayLoanId = id;
  document.getElementById('pay-detail-panel').style.display = 'block';
  document.getElementById('pay-selected-receipt').textContent = d.receiptNo + ' — ' + d.customerName;
  document.getElementById('pay-orig-amount').value = fmtMoney(d.loanAmount);
  document.getElementById('pay-orig-date').value = fmtDateDMY(d.loanDate);
  document.getElementById('pay-total-paid').value = fmtMoney(totalPaid(d));
  document.getElementById('pay-date').value = todayStr();
  document.getElementById('pay-amount').value = '';
  document.getElementById('pay-note').value = '';

  var pays = paymentsArray(d);
  var box = document.getElementById('pay-history-box');
  if (pays.length === 0) {
    box.innerHTML = '<div style="font-size:12px; color:var(--ink-soft);">No payments recorded yet for this loan.</div>';
  } else {
    pays.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var html = '<div style="font-size:12px; font-weight:600; color:var(--maroon); margin-bottom:6px;">Payment History (' + pays.length + ')</div>';
    html += '<table class="records"><thead><tr><th>Receipt</th><th>Date</th><th>Type</th><th>Mode</th><th>Amount</th></tr></thead><tbody>';
    pays.forEach(function (p) {
      html += '<tr><td>' + p.receiptNo + '</td><td>' + fmtDateDMY(p.date) + '</td><td>' + p.type + '</td><td>' + p.mode + '</td><td>' + fmtMoney(p.amount) + '</td></tr>';
    });
    html += '</tbody></table>';
    box.innerHTML = html;
  }
  document.getElementById('pay-detail-panel').scrollIntoView({ behavior: 'smooth' });
}

document.getElementById('pay-cancel').addEventListener('click', function () {
  selectedPayLoanId = null;
  document.getElementById('pay-detail-panel').style.display = 'none';
});

document.getElementById('pay-save').addEventListener('click', function () {
  if (!selectedPayLoanId) { toast('कृपया कर्ज निवडा / Select a loan first'); return; }
  var loan = allLoans[selectedPayLoanId];
  var amount = Number(document.getElementById('pay-amount').value);
  if (!amount || amount <= 0) { toast('कृपया रक्कम टाका / Enter a valid amount'); return; }

  getNextReceiptNo('payment_receipt', (APP_SETTINGS.prefixPR || 'PR'), function (receiptNo) {
    var payment = {
      receiptNo: receiptNo,
      date: document.getElementById('pay-date').value || todayStr(),
      amount: amount,
      type: document.getElementById('pay-type').value,
      mode: document.getElementById('pay-mode').value,
      note: document.getElementById('pay-note').value.trim(),
      createdAt: Date.now()
    };
    var payRef = db.ref('loans/' + selectedPayLoanId + '/payments').push();
    payRef.set(payment).then(function () {
      if (!loan.payments) loan.payments = {};
      loan.payments[payRef.key] = payment;
      toast('पेमेंट सेव्ह झाले / Payment saved: ' + receiptNo);
      showPrintModal('Payment Recorded — ' + receiptNo,
        '₹' + amount.toLocaleString('en-IN') + ' received from ' + loan.customerName + '.',
        function () { printPaymentReceipt(loan, payment); });
      selectLoanForPayment(selectedPayLoanId); // refresh history
      loadDashboardStats();
    }).catch(function (err) { toast('Error saving payment: ' + err.message); });
  });
});

/* ============================================================
   PAYMENT RECEIPT PRINT TEMPLATE
   ============================================================ */
function printPaymentReceipt(loan, payment) {
  var totalPaidSoFar = totalPaid(loan);
  var bodyHtml = headerHtml() + `
  <div class="receipt-title-bar">
    <div class="mr">पेमेंट पावती</div>
    <div class="en">Payment Receipt</div>
    <div class="rule"></div>
  </div>
  <div class="meta-row">
    <div><b>पावती क्र. / Receipt No.:</b> ` + payment.receiptNo + `</div>
    <div><b>दिनांक / Date:</b> ` + fmtDateDMY(payment.date) + `</div>
    <div><b>संदर्भ कर्ज / Against Loan:</b> ` + loan.receiptNo + `</div>
  </div>
  <div class="section-title">ग्राहक माहिती<span class="en">Customer Details</span></div>
  <div class="info-grid">
    <div class="info-field"><label>ग्राहकाचे नाव / Customer Name</label><span class="field-value">` + escapeHtml(loan.customerName) + `</span></div>
    <div class="info-field"><label>मोबाईल नंबर / Mobile No.</label><span class="field-value">` + escapeHtml(loan.mobile) + `</span></div>
  </div>
  <div class="section-title">पेमेंट तपशील<span class="en">Payment Details</span></div>
  <div class="loan-box">
    <div class="loan-field"><label>पेमेंट प्रकार / Payment Type</label><span class="value-line">` + payment.type + `</span></div>
    <div class="loan-field"><label>पेमेंट पद्धत / Payment Mode</label><span class="value-line">` + payment.mode + `</span></div>
    <div class="loan-field"><label>मूळ कर्ज रक्कम / Original Loan Amount</label><span class="value-line">₹ ` + Number(loan.loanAmount).toLocaleString('en-IN') + `</span></div>
    <div class="loan-field"><label>आजपर्यंत एकूण भरणा / Total Paid Till Date</label><span class="value-line">₹ ` + totalPaidSoFar.toLocaleString('en-IN') + `</span></div>
  </div>
  ` + (payment.note ? '<div class="declaration" style="margin-top:0; padding-top:0; border-top:none; text-align:left;"><strong>टीप / Note:</strong> ' + escapeHtml(payment.note) + '</div>' : '') + `
  <div class="amount-box">
    <div class="label">स्वीकृत रक्कम &nbsp;&middot;&nbsp; Amount Received</div>
    <div class="amount">₹ ` + Number(payment.amount).toLocaleString('en-IN') + `</div>
    <div class="words">अक्षरी / In Words: ` + numberToWordsIN(payment.amount) + `</div>
  </div>
  <div class="sig-section">
    <div class="sig-box"><div class="mr">ग्राहकाची सही</div>Customer Signature</div>
    <div class="sig-box"><div class="mr">अधिकृत सही व शिक्का</div>Authorized Sign &amp; Stamp<br><strong>JKG Finance and Services</strong></div>
  </div>
  <div class="declaration" style="margin-top:14px;">हे पेमेंट कर्ज खाते क्र. ` + loan.receiptNo + ` विरुद्ध जमा करण्यात आले आहे. कर्ज खाते अद्याप सक्रिय आहे (बंद नाही).</div>
  ` + footerHtml();

  openPrintWindow('Payment Receipt - ' + payment.receiptNo, bodyHtml);
}

/* ============================================================
   CUSTOMER LEDGER MODULE
   ============================================================ */
function renderLedgerSearchTable(query) {
  query = (query || '').toLowerCase();
  var tbody = document.getElementById('ledger-search-tbody');
  tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Loading...</td></tr>';
  db.ref('loans').once('value').then(function (snap) {
    var rows = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      allLoans[child.key] = d;
      var hay = (d.receiptNo + ' ' + d.customerName + ' ' + d.mobile).toLowerCase();
      if (!query || hay.indexOf(query) !== -1) rows.push(d);
    });
    rows.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    tbody.innerHTML = '';
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No records found</td></tr>';
      return;
    }
    rows.forEach(function (d) {
      var badge = d.status === 'active' ? '<span class="badge active">Active</span>' : '<span class="badge closed">Closed</span>';
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td>' + d.receiptNo + '</td><td>' + d.customerName + '</td><td>' + d.mobile + '</td>' +
        '<td>' + fmtMoney(d.loanAmount) + '</td><td>' + fmtDateDMY(d.loanDate) + '</td><td>' + badge + '</td>' +
        '<td><button class="btn btn-sm btn-outline" data-id="' + d.id + '">View Ledger</button></td>';
      tr.querySelector('button').addEventListener('click', function () { showLedgerDetail(d.id); });

      var printBtn2 = document.createElement('button');
      printBtn2.className = 'btn btn-sm btn-outline';
      printBtn2.textContent = '🖨️ Print';
      printBtn2.style.marginLeft = '6px';
      printBtn2.addEventListener('click', function () {
        // Build entries on the fly and print directly
        var entries = [];
        entries.push({ date: d.loanDate, particulars: 'कर्ज वितरण / Loan Disbursed (' + d.receiptNo + ')', debit: Number(d.loanAmount), credit: 0 });
        var pays = paymentsArray(d);
        pays.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
        pays.forEach(function (p) {
          var label = p.type + ' Payment (' + p.receiptNo + ', ' + p.mode + ')';
          if (p.type === 'TopUp') {
            entries.push({ date: p.date, particulars: 'टॉप-अप / ' + label, debit: Number(p.amount), credit: 0 });
          } else {
            entries.push({ date: p.date, particulars: label, debit: 0, credit: Number(p.amount) });
          }
        });
        if (d.status === 'closed' && d.closing) {
          var c = d.closing;
          entries.push({ date: c.closingDate, particulars: 'अंतिम समझोता / Full & Final Settlement (' + c.closingReceiptNo + ')', debit: 0, credit: Number(c.totalReceived) });
        }
        entries.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
        var bal = 0, tp = paymentsArray(d).reduce(function (s, p) { return s + Number(p.amount); }, 0);
        entries.forEach(function (e) { bal += e.debit - e.credit; });
        printLedger(d, entries, bal, tp);
      });
      tr.querySelector('td:last-child').appendChild(printBtn2);
      tbody.appendChild(tr);
    });
  });
}
document.getElementById('ledger-search').addEventListener('input', function () { renderLedgerSearchTable(this.value); });

function showLedgerDetail(id) {
  var d = allLoans[id];
  if (!d) return;
  var entries = [];
  entries.push({ date: d.loanDate, particulars: 'कर्ज वितरण / Loan Disbursed (' + d.receiptNo + ')', debit: Number(d.loanAmount), credit: 0 });

  var pays = paymentsArray(d);
  pays.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
  pays.forEach(function (p) {
    var label = p.type + ' Payment (' + p.receiptNo + ', ' + p.mode + ')';
    if (p.type === 'TopUp') {
      entries.push({ date: p.date, particulars: 'टॉप-अप / ' + label, debit: Number(p.amount), credit: 0 });
    } else {
      entries.push({ date: p.date, particulars: label, debit: 0, credit: Number(p.amount) });
    }
  });

  if (d.status === 'closed' && d.closing) {
    var c = d.closing;
    entries.push({
      date: c.closingDate,
      particulars: 'अंतिम समझोता / Full & Final Settlement (' + c.closingReceiptNo + ') — Principal ₹' + Number(c.principalPaid).toLocaleString('en-IN') + ' + Interest ₹' + Number(c.interestPaid).toLocaleString('en-IN') + (c.penalty ? ' + Penalty ₹' + Number(c.penalty).toLocaleString('en-IN') : ''),
      debit: 0,
      credit: Number(c.totalReceived)
    });
  }

  entries.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });

  var balance = 0;
  var rowsHtml = '';
  entries.forEach(function (e) {
    balance += e.debit - e.credit;
    rowsHtml += '<tr><td>' + fmtDateDMY(e.date) + '</td><td>' + e.particulars + '</td>' +
      '<td style="text-align:right;">' + (e.debit ? Number(e.debit).toLocaleString('en-IN') : '—') + '</td>' +
      '<td style="text-align:right;">' + (e.credit ? Number(e.credit).toLocaleString('en-IN') : '—') + '</td>' +
      '<td style="text-align:right; font-weight:600;">' + fmtMoney(balance) + '</td></tr>';
  });

  var totalPaid_ = totalPaid(d);
  var statusBadge = d.status === 'active' ? '<span class="badge active">Active</span>' : '<span class="badge closed">Closed</span>';

  var html = '<div class="panel">' +
    '<h3>' + d.customerName + ' — ' + d.receiptNo + ' ' + statusBadge + '</h3>' +
    '<div class="cards" style="grid-template-columns:repeat(3,1fr); margin-bottom:14px;">' +
    '<div class="card accent"><div class="label">Loan Amount</div><div class="value" style="font-size:18px;">' + fmtMoney(d.loanAmount) + '</div></div>' +
    '<div class="card accent"><div class="label">Total Paid</div><div class="value" style="font-size:18px;">' + fmtMoney(totalPaid_) + '</div></div>' +
    '<div class="card accent"><div class="label">Current Balance</div><div class="value" style="font-size:18px;">' + fmtMoney(balance) + '</div></div>' +
    '</div>' +
    '<table class="records"><thead><tr><th>Date</th><th>Particulars</th><th style="text-align:right;">Debit (₹)</th><th style="text-align:right;">Credit (₹)</th><th style="text-align:right;">Balance (₹)</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody></table>' +
    '<div class="actions-row" style="justify-content:flex-start; margin-top:14px;">' +
    '<button class="btn btn-outline btn-sm" id="ledger-print-btn">🖨️ Print Ledger</button>' +
    '</div>' +
    '</div>';

  document.getElementById('ledger-detail').innerHTML = html;
  document.getElementById('ledger-detail').scrollIntoView({ behavior: 'smooth' });

  document.getElementById('ledger-print-btn').addEventListener('click', function () {
    printLedger(d, entries, balance, totalPaid_);
  });
}

function printLedger(loan, entries, balance, totalPaid_) {
  var rowsHtml = '';
  var running = 0;
  entries.forEach(function (e) {
    running += e.debit - e.credit;
    rowsHtml += '<tr><td>' + fmtDateDMY(e.date) + '</td><td style="text-align:left;">' + e.particulars + '</td>' +
      '<td>' + (e.debit ? Number(e.debit).toLocaleString('en-IN') : '—') + '</td>' +
      '<td>' + (e.credit ? Number(e.credit).toLocaleString('en-IN') : '—') + '</td>' +
      '<td>' + Number(running).toLocaleString('en-IN') + '</td></tr>';
  });

  var bodyHtml = headerHtml() + `
  <div class="receipt-title-bar">
    <div class="mr">ग्राहक खातेवही</div>
    <div class="en">Customer Ledger Statement</div>
    <div class="rule"></div>
  </div>
  <div class="meta-row">
    <div><b>कर्ज क्र. / Loan Receipt:</b> ` + loan.receiptNo + `</div>
    <div><b>ग्राहक / Customer:</b> ` + escapeHtml(loan.customerName) + `</div>
    <div><b>मोबाईल / Mobile:</b> ` + escapeHtml(loan.mobile) + `</div>
  </div>
  <table class="items-table">
    <thead><tr><th>दिनांक<br>Date</th><th style="text-align:left;">तपशील<br>Particulars</th><th>डेबिट (₹)<br>Debit</th><th>क्रेडिट (₹)<br>Credit</th><th>शिल्लक (₹)<br>Balance</th></tr></thead>
    <tbody>` + rowsHtml + `</tbody>
  </table>
  <div class="amount-box">
    <div class="label">सद्य शिल्लक &nbsp;&middot;&nbsp; Current Outstanding Balance</div>
    <div class="amount">₹ ` + Number(balance).toLocaleString('en-IN') + `</div>
  </div>
  ` + footerHtml();

  openPrintWindow('Ledger - ' + loan.receiptNo, bodyHtml);
}

/* ============================================================
   LOAN REGISTER PRINT
   ============================================================ */
document.getElementById('print-register-btn').addEventListener('click', function () {
  db.ref('loans').once('value').then(function (snap) {
    var loans = [];
    snap.forEach(function (child) {
      var d = child.val();
      d.id = child.key;
      loans.push(d);
    });
    loans.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    printLoanRegister(loans);
  });
});

function printLoanRegister(loans) {
  var today = fmtDateDMY(todayStr());
  var activeCount = 0, closedCount = 0, totalAmt = 0;
  loans.forEach(function (l) {
    if (l.status === 'active') { activeCount++; totalAmt += Number(l.loanAmount) || 0; }
    else closedCount++;
  });

  var rows = '';
  var grandNetWt = 0, grandLoanAmt = 0, grandPaid = 0, grandClosing = 0;
  loans.forEach(function (l, idx) {
    var items = (l.items || []).filter(function (i) { return i && i.desc; });
    var itemStr = items.map(function (i) { return i.desc + (i.pcs > 1 ? ' ×' + i.pcs : ''); }).join(', ') || '—';
    var netWt = items.reduce(function (s, i) { return s + (Number(i.net) || 0); }, 0);
    var status = l.status === 'active'
      ? '<span style="color:#1a7a1a; font-weight:700;">Active</span>'
      : '<span style="color:#555;">Closed</span>';
    var closingAmt = (l.status === 'closed' && l.closing)
      ? fmtMoney(l.closing.totalReceived) : '—';
    var totalPaid = paymentsArray(l).reduce(function (s, p) { return s + (Number(p.amount) || 0); }, 0);

    rows += '<tr>' +
      '<td style="text-align:center">' + (idx + 1) + '</td>' +
      '<td>' + (l.receiptNo || '') + '</td>' +
      '<td>' + fmtDateDMY(l.loanDate) + '</td>' +
      '<td><strong>' + escapeHtml(l.customerName || '') + '</strong><br><span style="font-size:8px; color:#555">' + escapeHtml(l.mobile || '') + '</span></td>' +
      '<td style="font-size:8px">' + escapeHtml(itemStr) + '</td>' +
      '<td style="text-align:center">' + (netWt ? netWt.toFixed(2) + 'g' : '—') + '</td>' +
      '<td style="text-align:right; font-weight:700">' + fmtMoney(l.loanAmount) + '</td>' +
      '<td style="text-align:center">' + l.interestRate + '%</td>' +
      '<td>' + fmtDateDMY(l.dueDate) + '</td>' +
      '<td style="text-align:right; color:#1a5f7a">' + (totalPaid ? fmtMoney(totalPaid) : '—') + '</td>' +
      '<td style="text-align:center">' + status + '</td>' +
      '<td style="text-align:right">' + closingAmt + '</td>' +
      '</tr>';

    grandNetWt += netWt;
    grandLoanAmt += Number(l.loanAmount) || 0;
    grandPaid += totalPaid;
    if (l.status === 'closed' && l.closing) grandClosing += Number(l.closing.totalReceived) || 0;
  });

  // Grand total row
  rows += '<tr style="-webkit-print-color-adjust:exact; print-color-adjust:exact; background:#1a1a1a !important; color:#ffffff !important; font-weight:800; page-break-inside:avoid;">' +
    '<td colspan="5" style="text-align:right; padding:6px 4px; background:#1a1a1a; color:#ffffff; font-size:9.5px; border:1.5px solid #000; font-weight:800;">एकूण / GRAND TOTAL &nbsp;(' + loans.length + ' Loans)</td>' +
    '<td style="text-align:center; background:#1a1a1a; color:#ffffff; border:1.5px solid #000; font-weight:800;">' + grandNetWt.toFixed(2) + 'g</td>' +
    '<td style="text-align:right; background:#1a1a1a; color:#ffffff; border:1.5px solid #000; font-weight:800;">' + fmtMoney(grandLoanAmt) + '</td>' +
    '<td style="background:#1a1a1a; color:#ffffff; border:1.5px solid #000;">—</td>' +
    '<td style="background:#1a1a1a; color:#ffffff; border:1.5px solid #000;">—</td>' +
    '<td style="text-align:right; background:#1a1a1a; color:#ffffff; border:1.5px solid #000; font-weight:800;">' + (grandPaid ? fmtMoney(grandPaid) : '—') + '</td>' +
    '<td style="text-align:center; background:#1a1a1a; color:#ffffff; border:1.5px solid #000; font-size:8px;">Active: ' + activeCount + '<br>Closed: ' + closedCount + '</td>' +
    '<td style="text-align:right; background:#1a1a1a; color:#ffffff; border:1.5px solid #000; font-weight:800;">' + (grandClosing ? fmtMoney(grandClosing) : '—') + '</td>' +
    '</tr>';

  var html = '<!DOCTYPE html><html lang="mr"><head><meta charset="UTF-8">' +
    '<title>Loan Register - ' + today + '</title><style>' +
    '* { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }' +
    'body { font-family: Arial, sans-serif; font-size: 9px; color: #000; padding: 8mm; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }' +
    '@page { size: A4 landscape; margin: 8mm; }' +
    '@media print { @page { size: A4 landscape; margin: 8mm; } body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } }' +
    '.header { text-align:center; border-bottom: 2px solid #000; padding-bottom: 5px; margin-bottom: 8px; }' +
    '.header h1 { font-size: 18px; font-weight: 800; }' +
    '.header h2 { font-size: 11px; font-weight: 700; margin-top: 2px; }' +
    '.header p { font-size: 8px; margin-top: 2px; }' +
    '.summary { display:flex; gap:20px; margin-bottom:8px; font-size:9px; font-weight:700; }' +
    '.summary span { border: 1px solid #000; padding: 3px 10px; }' +
    'table { width:100%; border-collapse:collapse; font-size:8.5px; }' +
    'th { background:#000; color:#fff; padding:4px 3px; text-align:center; border:1px solid #000; font-size:7.5px; font-weight:700; text-transform:uppercase; white-space:nowrap; }' +
    'td { padding:3px 3px; border:1px solid #999; vertical-align:middle; }' +
    'tr:nth-child(even) td { background:#f5f5f5; }' +
    '.footer { margin-top:10px; border-top:1px solid #000; padding-top:6px; font-size:8px; display:flex; justify-content:space-between; }' +
    '</style></head><body>' +
    '<div class="header">' +
    '<h1>New Rajlaxmi Jewelers</h1>' +
    '<h2>JKG Finance and Services — सोने तारण कर्ज नोंदवही / Gold Loan Register</h2>' +
    '<p>मुख्य बाजारपेठ, लोहगाव, पुणे - 411047 | दूरध्वनी: 9322889839 | परवाना क्र.: पुणे शहर ५/२०२६/०५६२</p>' +
    '<p>मुद्रण दिनांक / Print Date: ' + today + '</p>' +
    '</div>' +
    '<div class="summary">' +
    '<span>एकूण नोंदी / Total Records: <strong>' + loans.length + '</strong></span>' +
    '<span>सक्रिय कर्ज / Active: <strong>' + activeCount + '</strong></span>' +
    '<span>बंद कर्ज / Closed: <strong>' + closedCount + '</strong></span>' +
    '<span>सक्रिय कर्जाची रक्कम / Active Outstanding: <strong>' + fmtMoney(totalAmt) + '</strong></span>' +
    '</div>' +
    '<table><thead><tr>' +
    '<th>#</th><th>Receipt No.</th><th>Date</th><th>Customer</th><th>Items</th>' +
    '<th>Net Wt</th><th>Loan Amt</th><th>Int%</th><th>Due Date</th>' +
    '<th>Paid</th><th>Status</th><th>Closing Amt</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table>' +
    '<div class="footer">' +
    '<span>New Rajlaxmi Jewelers | JKG Finance and Services</span>' +
    '<span>अधिकृत सही / Authorized Signature: ________________________</span>' +
    '</div>' +
    '<script>window.onload=function(){ setTimeout(function(){ window.print(); }, 400); };<\/script>' +
    '</body></html>';

  var w = window.open('', '_blank');
  w.document.open();
  w.document.write(html);
  w.document.close();
}

/* ============================================================
   SETTINGS MODULE
   ============================================================ */
var DEFAULT_SETTINGS = {
  shopName: 'New Rajlaxmi Jewelers',
  financeName: 'JKG Finance and Services',
  address: 'मुख्य बाजारपेठ, लोहगाव, पुणे - 411047',
  phone: '9322889839',
  email: '',
  gstin: '27AYWPV6144Q1Z1',
  license: 'पुणे शहर ५/२०२६/०५६२',
  licenseFrom: '2026-06-10',
  licenseTill: '2027-03-31',
  interest: 1.5,
  duration: 11,
  ltv: 65,
  minLoan: 1000,
  maxLoan: 500000,
  penaltyRate: 2.0,
  graceDays: 7,
  reminderDays: 15,
  prefixGL: 'GL',
  prefixGLC: 'GLC',
  prefixPR: 'PR',
  printCopies: '2',
  printTerms: 'yes',
  registerOrientation: 'landscape',
  defaultGoldRate: '',
  makingCharges: 12,
  autoFetchRate: 'no'
};

var APP_SETTINGS = {};

function loadSettings() {
  db.ref('settings/app').once('value').then(function (snap) {
    var saved = snap.val() || {};
    APP_SETTINGS = Object.assign({}, DEFAULT_SETTINGS, saved);
    applySettingsToForm();
    applySettingsGlobally();
  });
}

function applySettingsToForm() {
  var s = APP_SETTINGS;
  var fields = [
    ['set-shop-name', 'shopName'], ['set-finance-name', 'financeName'],
    ['set-address', 'address'], ['set-phone', 'phone'], ['set-email', 'email'],
    ['set-gstin', 'gstin'], ['set-license', 'license'],
    ['set-license-from', 'licenseFrom'], ['set-license-till', 'licenseTill'],
    ['set-interest', 'interest'], ['set-duration', 'duration'], ['set-ltv', 'ltv'],
    ['set-min-loan', 'minLoan'], ['set-max-loan', 'maxLoan'],
    ['set-penalty-rate', 'penaltyRate'], ['set-grace-days', 'graceDays'],
    ['set-reminder-days', 'reminderDays'],
    ['set-prefix-gl', 'prefixGL'], ['set-prefix-glc', 'prefixGLC'],
    ['set-prefix-pr', 'prefixPR'],
    ['set-print-copies', 'printCopies'], ['set-print-terms', 'printTerms'],
    ['set-register-orientation', 'registerOrientation'],
    ['set-default-gold-rate', 'defaultGoldRate'],
    ['set-making-charges', 'makingCharges'], ['set-auto-fetch-rate', 'autoFetchRate']
  ];
  fields.forEach(function (pair) {
    var el = document.getElementById(pair[0]);
    if (el && s[pair[1]] !== undefined) el.value = s[pair[1]];
  });
}

function collectSettingsFromForm() {
  return {
    shopName: document.getElementById('set-shop-name').value.trim() || DEFAULT_SETTINGS.shopName,
    financeName: document.getElementById('set-finance-name').value.trim() || DEFAULT_SETTINGS.financeName,
    address: document.getElementById('set-address').value.trim() || DEFAULT_SETTINGS.address,
    phone: document.getElementById('set-phone').value.trim() || DEFAULT_SETTINGS.phone,
    email: document.getElementById('set-email').value.trim(),
    gstin: document.getElementById('set-gstin').value.trim(),
    license: document.getElementById('set-license').value.trim() || DEFAULT_SETTINGS.license,
    licenseFrom: document.getElementById('set-license-from').value || DEFAULT_SETTINGS.licenseFrom,
    licenseTill: document.getElementById('set-license-till').value || DEFAULT_SETTINGS.licenseTill,
    interest: Number(document.getElementById('set-interest').value) || DEFAULT_SETTINGS.interest,
    duration: Number(document.getElementById('set-duration').value) || DEFAULT_SETTINGS.duration,
    ltv: Number(document.getElementById('set-ltv').value) || DEFAULT_SETTINGS.ltv,
    minLoan: Number(document.getElementById('set-min-loan').value) || DEFAULT_SETTINGS.minLoan,
    maxLoan: Number(document.getElementById('set-max-loan').value) || DEFAULT_SETTINGS.maxLoan,
    penaltyRate: Number(document.getElementById('set-penalty-rate').value) || DEFAULT_SETTINGS.penaltyRate,
    graceDays: Number(document.getElementById('set-grace-days').value) || DEFAULT_SETTINGS.graceDays,
    reminderDays: Number(document.getElementById('set-reminder-days').value) || DEFAULT_SETTINGS.reminderDays,
    prefixGL: document.getElementById('set-prefix-gl').value.trim().toUpperCase() || DEFAULT_SETTINGS.prefixGL,
    prefixGLC: document.getElementById('set-prefix-glc').value.trim().toUpperCase() || DEFAULT_SETTINGS.prefixGLC,
    prefixPR: document.getElementById('set-prefix-pr').value.trim().toUpperCase() || DEFAULT_SETTINGS.prefixPR,
    printCopies: document.getElementById('set-print-copies').value,
    printTerms: document.getElementById('set-print-terms').value,
    registerOrientation: document.getElementById('set-register-orientation').value,
    defaultGoldRate: document.getElementById('set-default-gold-rate').value,
    makingCharges: Number(document.getElementById('set-making-charges').value) || DEFAULT_SETTINGS.makingCharges,
    autoFetchRate: document.getElementById('set-auto-fetch-rate').value
  };
}

function applySettingsGlobally() {
  var s = APP_SETTINGS;
  // Update SHOP constant used in receipts
  SHOP.name = s.shopName;
  SHOP.finance = s.financeName;
  SHOP.address = s.address;
  SHOP.phone = s.phone;
  SHOP.license = s.license + ' (वैध: ' + fmtDateDMY(s.licenseFrom) + ' ते ' + fmtDateDMY(s.licenseTill) + ')';

  // Update new loan form defaults
  var intEl = document.getElementById('nl-rate');
  if (intEl && !intEl.value) intEl.value = s.interest;
  var durEl = document.getElementById('nl-duration');
  if (durEl && !durEl.value) durEl.value = s.duration;
  var ltvEl = document.getElementById('nl-ltv');
  if (ltvEl) ltvEl.value = s.ltv;

  // Update dashboard subtitle
  var sub = document.querySelector('#page-dashboard .page-sub');
  if (sub) sub.textContent = s.shopName + ' · ' + s.financeName;

  // Default gold rate
  if (s.defaultGoldRate && !document.getElementById('nl-gold-rate').value) {
    document.getElementById('nl-gold-rate').value = s.defaultGoldRate;
    recalcValuation();
  }

  // Auto fetch rate
  if (s.autoFetchRate === 'yes') {
    var fetchBtn = document.getElementById('nl-fetch-rate');
    if (fetchBtn) setTimeout(function() { fetchBtn.click(); }, 1500);
  }
}

document.getElementById('set-save-btn').addEventListener('click', function () {
  var newSettings = collectSettingsFromForm();
  db.ref('settings/app').set(newSettings).then(function () {
    APP_SETTINGS = newSettings;
    applySettingsGlobally();
    toast('✅ Settings saved successfully!');
  }).catch(function (err) {
    toast('Error saving settings: ' + err.message);
  });
});

document.getElementById('set-reset-btn').addEventListener('click', function () {
  showConfirm('Reset to Defaults?',
    'All settings will reset to factory defaults. Firebase data (loans, payments) will NOT be affected.',
    function () {
      APP_SETTINGS = Object.assign({}, DEFAULT_SETTINGS);
      applySettingsToForm();
      applySettingsGlobally();
      db.ref('settings/app').set(DEFAULT_SETTINGS).then(function () {
        toast('Settings reset to defaults.');
      });
    });
});

// Load settings on startup
loadSettings();
