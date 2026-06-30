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
  el.textContent = msg;
  el.style.color = isError ? '#B3261E' : 'var(--ink-soft)';
}

document.getElementById('nl-fetch-rate').addEventListener('click', function () {
  var btn = this;
  btn.disabled = true;
  btn.textContent = '⏳ Fetching...';
  setRateStatus('Fetching live gold rate...');

  Promise.all([
    fetch('https://api.gold-api.com/price/XAU').then(function (r) { return r.json(); }),
    fetch('https://open.er-api.com/v6/latest/USD').then(function (r) { return r.json(); })
  ]).then(function (results) {
    var goldData = results[0];
    var fxData = results[1];
    var usdPerOz = Number(goldData.price);
    var usdToInr = Number(fxData.rates && fxData.rates.INR);
    if (!usdPerOz || !usdToInr) throw new Error('Invalid data received');

    var inrPerOz24k = usdPerOz * usdToInr;
    var inrPerGram24k = inrPerOz24k / 31.1034768;
    var inrPerGram22k = inrPerGram24k * (22 / 24);

    document.getElementById('nl-gold-rate').value = Math.round(inrPerGram22k);
    document.querySelectorAll('#nl-items-body tr').forEach(function (tr) { autoFillItemValue(tr); });
    recalcValuation();

    var now = new Date();
    setRateStatus('Updated ' + now.toLocaleTimeString('en-IN') + ' — 24K: ₹' + Math.round(inrPerGram24k) + '/g, 22K: ₹' + Math.round(inrPerGram22k) + '/g (Source: gold-api.com, exchange rate live)');
  }).catch(function (err) {
    setRateStatus('Could not fetch live rate. Please enter manually. (' + err.message + ')', true);
  }).finally(function () {
    btn.disabled = false;
    btn.textContent = '🔄 Fetch Live Rate';
  });
});

/* defaults */
function nlResetForm() {
  document.getElementById('nl-name').value = '';
  document.getElementById('nl-mobile').value = '';
  document.getElementById('nl-address').value = '';
  document.getElementById('nl-idtype').value = 'Aadhaar';
  document.getElementById('nl-idnumber').value = '';
  document.getElementById('nl-amount').value = '';
  document.getElementById('nl-date').value = todayStr();
  document.getElementById('nl-duration').value = 11;
  document.getElementById('nl-rate').value = 1.5;
  document.getElementById('nl-duedate').value = addMonths(todayStr(), 11);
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

  getNextReceiptNo('gold_loan_receipt', 'GL', function (receiptNo) {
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

  getNextReceiptNo('gold_loan_closing', 'GLC', function (closingReceiptNo) {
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
  @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Cormorant+Garamond:wght@600;700&family=Inter:wght@400;500;600;700&display=swap');

  :root{
    --maroon: #5C1A28;
    --maroon-deep: #3F0F1A;
    --brass: #6B4E1E;
    --brass-light: #8A6A2C;
    --ink: #000000;
    --ink-soft: #2A241E;
    --parchment: #FBF8F2;
    --parchment-deep: #F4EEE1;
    --hairline: #8C7A4A;
    --hairline-soft: #B8A878;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  * {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    color-adjust: exact !important;
  }

  @media print {
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
  }

  body {
    font-family: 'Noto Sans Devanagari', 'Inter', sans-serif;
    background: #E9E4D8;
    padding: 24px;
  }

  .receipt {
    width: 210mm;
    min-height: 297mm;
    background: var(--parchment);
    margin: 0 auto;
    padding: 9mm 11mm;
    border: 1.5px solid var(--maroon);
    outline: 1px solid var(--brass-light);
    outline-offset: -6px;
    position: relative;
    color: var(--ink);
  }

  /* Watermark */
  .receipt::before {
    content: "NEW RAJLAXMI JEWELERS";
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%) rotate(-32deg);
    font-family: 'Cormorant Garamond', serif;
    font-size: 50px;
    color: rgba(92,26,40,0.035);
    font-weight: 700;
    white-space: nowrap;
    pointer-events: none;
    letter-spacing: 3px;
  }

  /* COPY NOTICE */
  .copy-notice {
    position: absolute;
    top: 9mm;
    right: 11mm;
    font-family: 'Inter', sans-serif;
    font-size: 8px;
    color: var(--maroon);
    font-weight: 600;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    border: 1px solid var(--brass);
    padding: 3px 9px;
    background: var(--parchment-deep);
  }

  /* TOP BRAND BAR */
  .top-brand-bar{
    display:flex;
    align-items:center;
    justify-content:center;
    gap: 8px;
    padding-bottom: 6px;
    margin-bottom: 8px;
    border-bottom: 1px solid var(--hairline-soft);
  }

  .top-brand-name{
    font-family: 'Cormorant Garamond', serif;
    font-size: 15px;
    font-weight: 700;
    color: var(--maroon);
    letter-spacing: 0.5px;
    line-height: 1;
  }

  .top-brand-name span{
    color: var(--brass);
  }

  .top-brand-sub{
    font-family: 'Inter', sans-serif;
    font-size: 7.5px;
    color: var(--ink-soft);
    letter-spacing: 1.2px;
    text-transform: uppercase;
    margin-top: 1px;
  }

  .radhe-shyam{
    font-family: 'Cormorant Garamond', serif;
    font-size: 9px;
    font-weight: 700;
    color: var(--maroon);
    text-align: center;
    line-height: 1.15;
    letter-spacing: 0.3px;
  }

  /* HEADER */
  .header {
    text-align: center;
    padding-bottom: 10px;
    margin-bottom: 10px;
    border-bottom: 2px solid var(--maroon);
  }

  .crest-row{
    display:flex;
    align-items:center;
    justify-content:center;
    margin-bottom: 4px;
  }

  .shop-name {
    font-family: 'Cormorant Garamond', serif;
    font-size: 30px;
    font-weight: 700;
    color: var(--maroon);
    letter-spacing: 1.5px;
  }

  .shop-name .sub-word{
    color: var(--brass);
  }

  .est-line{
    font-family:'Inter', sans-serif;
    font-size: 8px;
    color: var(--ink-soft);
    letter-spacing: 2.5px;
    text-transform: uppercase;
    margin-top: 1px;
  }

  .tagline {
    font-size: 10.5px;
    color: var(--ink-soft);
    margin: 5px 0 3px 0;
    letter-spacing: 0.3px;
  }

  .address {
    font-family: 'Inter', sans-serif;
    font-size: 9px;
    color: var(--ink-soft);
    margin: 2px 0;
  }

  .license-line{
    font-family: 'Inter', sans-serif;
    font-size: 8.5px;
    color: var(--maroon);
    font-weight: 600;
    margin-top: 3px;
  }

  .finance-tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 7px;
    padding: 3px 14px;
    border: 1px solid var(--brass);
    background: var(--parchment-deep);
  }

  .finance-tag-text{
    font-family: 'Inter', sans-serif;
    font-size: 9.5px;
    font-weight: 600;
    color: var(--maroon);
    letter-spacing: 1.2px;
    text-transform: uppercase;
  }

  /* RECEIPT TITLE BAR */
  .receipt-title-bar {
    text-align: center;
    margin: 10px 0;
  }

  .receipt-title-bar .mr{
    font-size: 14px;
    font-weight: 700;
    color: var(--maroon);
    letter-spacing: 1px;
  }
  .receipt-title-bar .en{
    font-family: 'Inter', sans-serif;
    font-size: 9px;
    color: var(--brass);
    letter-spacing: 3px;
    text-transform: uppercase;
    margin-top: 1px;
  }
  .receipt-title-bar .rule{
    width: 70px;
    height: 1px;
    background: var(--brass);
    margin: 5px auto 0 auto;
  }

  /* RECEIPT META */
  .meta-row {
    display: flex;
    justify-content: space-between;
    font-family: 'Inter', sans-serif;
    font-size: 9.5px;
    margin: 8px 0;
    padding: 6px 10px;
    background: var(--parchment-deep);
    border-top: 1px solid var(--hairline);
    border-bottom: 1px solid var(--hairline);
    color: var(--ink-soft);
  }

  .meta-row b {
    font-weight: 600;
    color: var(--maroon);
  }

  /* SECTION TITLE */
  .section-title {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--maroon);
    padding: 0 0 3px 0;
    margin: 12px 0 6px 0;
    text-transform: uppercase;
    letter-spacing: 1px;
    border-bottom: 1px solid var(--brass);
    display: flex;
    justify-content: space-between;
  }

  .section-title .en{
    font-family: 'Inter', sans-serif;
    font-size: 8px;
    font-weight: 500;
    color: var(--brass);
    letter-spacing: 1.5px;
    text-transform: uppercase;
    align-self: flex-end;
  }

  .info-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 18px;
    margin-bottom: 4px;
  }

  .info-field {
    font-size: 10px;
    border-bottom: 1px dotted var(--brass-light);
    padding: 3px 1px;
    color: var(--ink);
  }

  .info-field label {
    font-family: 'Inter', sans-serif;
    font-weight: 600;
    color: var(--ink-soft);
    font-size: 8px;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    display: block;
    margin-bottom: 2px;
  }

  .info-field.full {
    grid-column: 1 / -1;
  }

  .field-value {
    min-height: 14px;
    display: inline-block;
    width: 100%;
  }

  /* ITEMS TABLE */
  .items-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 9.5px;
    margin: 6px 0 2px 0;
  }

  .items-table th {
    background: var(--maroon);
    color: var(--parchment);
    padding: 6px 4px;
    text-align: center;
    border: 1px solid var(--maroon-deep);
    font-family: 'Inter', sans-serif;
    font-size: 8px;
    font-weight: 600;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }

  .items-table td {
    padding: 6px 4px;
    border: 1.4px solid var(--hairline);
    text-align: center;
    min-height: 20px;
    font-size: 9.5px;
  }

  .items-table tr:nth-child(even) td {
    background: var(--parchment-deep);
  }

  .items-table .total-row td {
    background: #EFE2C4;
    font-weight: 700;
    color: var(--maroon);
    border-top: 2px solid var(--maroon);
  }

  /* LOAN DETAILS */
  .loan-box {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0;
    margin: 6px 0;
    border: 1px solid var(--hairline);
  }

  .loan-field {
    padding: 6px 10px;
    font-size: 10px;
    border-right: 1px solid var(--hairline);
    border-bottom: 1px solid var(--hairline);
  }

  .loan-field:nth-child(2n){
    border-right: none;
  }

  .loan-field label {
    font-family: 'Inter', sans-serif;
    font-size: 8px;
    font-weight: 600;
    color: var(--brass);
    display: block;
    margin-bottom: 3px;
    letter-spacing: 0.8px;
    text-transform: uppercase;
  }

  .loan-field .value-line {
    min-height: 14px;
    display: block;
    color: var(--ink);
  }

  .amount-box {
    background: var(--maroon);
    color: var(--parchment);
    text-align: center;
    padding: 10px 8px;
    margin: 10px 0;
    border: 1px solid var(--maroon-deep);
  }

  .amount-box .label {
    font-family: 'Inter', sans-serif;
    font-size: 9px;
    letter-spacing: 1px;
    text-transform: uppercase;
    opacity: 0.85;
  }

  .amount-box .amount {
    font-family: 'Cormorant Garamond', serif;
    font-size: 24px;
    font-weight: 700;
    letter-spacing: 1px;
    color: var(--brass-light);
    margin: 3px 0;
  }

  .amount-box .words {
    font-size: 9px;
    opacity: 0.9;
    margin-top: 2px;
  }

  /* SIGNATURE SECTION */
  .sig-section {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0;
    margin: 14px 0 8px 0;
    border-top: 1px solid var(--hairline);
  }

  .sig-box {
    text-align: center;
    font-family: 'Inter', sans-serif;
    font-size: 8.5px;
    color: var(--ink-soft);
    padding: 26px 14px 8px 14px;
    border-right: 1px solid var(--hairline);
  }
  .sig-box:last-child{ border-right: none; }

  .sig-box .mr{
    font-family: 'Noto Sans Devanagari', sans-serif;
    font-size: 9.5px;
    color: var(--ink);
  }

  .sig-box strong{
    color: var(--maroon);
  }

  /* TERMS */
  .terms-section {
    border: 1px solid var(--hairline);
    padding: 7px 10px;
    background: #FEFDFA;
    margin-top: 10px;
  }

  .terms-title {
    font-size: 9px;
    font-weight: 700;
    color: var(--maroon);
    text-align: center;
    border-bottom: 1px solid var(--brass);
    padding-bottom: 4px;
    margin-bottom: 5px;
    letter-spacing: 0.5px;
  }

  .terms-title .en{
    display:block;
    font-family: 'Inter', sans-serif;
    font-size: 7px;
    color: var(--brass);
    letter-spacing: 2px;
    text-transform: uppercase;
    margin-top: 1px;
  }

  .terms-text {
    font-size: 7.2px;
    color: var(--ink);
    font-weight: 500;
    line-height: 1.55;
  }

  .terms-text p {
    margin-bottom: 2.5px;
  }

  .terms-text strong {
    color: var(--maroon);
  }

  .declaration{
    margin-top: 7px;
    padding-top: 6px;
    border-top: 1px dashed var(--brass-light);
    font-size: 7.5px;
    color: var(--ink-soft);
    text-align: center;
  }

  .declaration strong{
    color: var(--maroon);
  }

  /* FOOTER */
  .footer {
    text-align: center;
    margin-top: 9px;
    font-family: 'Inter', sans-serif;
    font-size: 7.5px;
    color: var(--ink-soft);
    border-top: 1px solid var(--hairline);
    padding-top: 6px;
    letter-spacing: 0.2px;
  }

  .footer strong {
    color: var(--maroon);
  }

  @media print {
    body { background: #fff; padding: 0; }
    .receipt { border: 1.5px solid var(--maroon); margin: 0; }
  }

  /* DARK PRINT VISIBILITY OVERRIDES */
  .field-value, .value-line {
    color: var(--ink) !important;
    font-weight: 600 !important;
  }
  .info-field label, .loan-field label {
    color: #2A241E !important;
    font-weight: 700 !important;
  }
  .items-table td {
    color: var(--ink) !important;
    font-weight: 600 !important;
  }
  .meta-row {
    color: var(--ink) !important;
  }
  .meta-row b {
    font-weight: 700 !important;
  }
  .amount-box .words {
    color: #F4EEE1 !important;
    font-weight: 600 !important;
  }
  .declaration {
    color: var(--ink) !important;
    font-weight: 500 !important;
  }
  .sig-box {
    color: var(--ink) !important;
    font-weight: 500 !important;
  }
  .footer {
    color: var(--ink) !important;
    font-weight: 500 !important;
  }
`;

function escapeHtml(s) {
  return (s || '').toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildItemsRows(items, maxRows) {
  var rows = '';
  var n = Math.max(items.length, maxRows || 5);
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
  return `
  <div class="top-brand-bar">
    <img src="data:image/png;base64,${RECEIPT_BADGE_B64}" width="26" height="26" style="border-radius:50%; display:block;" alt="Radhe Krishna"/>
    <svg width="26" height="26" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="47" fill="#5C1A28" stroke="#9C7A3C" stroke-width="2.5"/>
      <circle cx="50" cy="50" r="38" fill="none" stroke="#C7A85E" stroke-width="1"/>
      <text x="50" y="45" text-anchor="middle" font-family="'Cormorant Garamond', serif" font-weight="700" font-size="25" fill="#C7A85E">JKG</text>
      <text x="50" y="65" text-anchor="middle" font-family="Inter, sans-serif" font-weight="600" font-size="7.5" fill="#FBF8F2" letter-spacing="1.5">FINANCE</text>
    </svg>
    <div class="top-brand-text">
      <div class="top-brand-name">JKG <span>Finance</span></div>
      <div class="top-brand-sub">JKG Finance and Services</div>
    </div>
  </div>
  <div class="header">
    <div class="crest-row">
      <div>
        <div class="shop-name"><span class="sub-word">New</span> Rajlaxmi Jewelers</div>
        <div class="est-line">Established 1996 &nbsp;&middot;&nbsp; Gold &amp; Silver Jewellery</div>
      </div>
    </div>
    <div class="tagline">सोने-चांदी दागिने | सराफा | सोने तारण कर्ज सेवा</div>
    <div class="address">मुख्य बाजारपेठ, लोहगाव, पुणे - 411047 &nbsp;|&nbsp; दूरध्वनी: 9322889839</div>
    <div class="license-line">परवाना क्र. / Licence No.: पुणे शहर ५/२०२६/०५६२ &nbsp;(वैध: १०/०६/२०२६ ते ३१/०३/२०२७)</div>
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
      <p><strong>१. व्याज दर:</strong> सोने तारण कर्जावर दर महिना ` + loan.interestRate + `% दराने व्याज आकारले जाईल. विलंब झाल्यास अतिरिक्त दंड व्याज आकारण्यात येईल.</p>
      <p><strong>२. कर्ज कालावधी:</strong> कर्जाचा कमाल कालावधी ११ महिने असेल. मुदतीच्या आत संपूर्ण परतफेड न केल्यास दागिने विक्री करण्याचा अधिकार संस्थेस राहील.</p>
      <p><strong>३. चोरी / नैसर्गिक आपत्ती जबाबदारी:</strong> तारण ठेवलेले दागिने चोरी, आग, पूर किंवा इतर आपत्तीमुळे नुकसान झाल्यास त्याची जबाबदारी ग्राहकाची राहील.</p>
      <p><strong>४. परतफेड:</strong> कर्जाची परतफेड मुद्दल + व्याज एकत्रित करावी लागेल. परतफेडीनंतरच दागिने परत केले जातील.</p>
      <p><strong>५. लिलाव / विक्री:</strong> मुदत संपल्यानंतर नोटीस दिल्यानंतर दागिने बाजारभावाने विक्री करण्याचा अधिकार संस्थेस आहे.</p>
      <p><strong>६. ओळखपत्र:</strong> कर्ज घेण्यासाठी वैध ओळखपत्र सादर करणे बंधनकारक आहे.</p>
      <p><strong>७. वाद निवारण:</strong> कोणताही वाद उत्पन्न झाल्यास पुणे न्यायालयाचे अधिकारक्षेत्र लागू राहील.</p>
      <p><strong>८. तारण सोडवण्याची मुदत:</strong> कर्जदारांनी तारण वस्तू एक वर्षाच्या आत सोडवणे आवश्यक आहे.</p>
    </div>
    <div class="declaration"><strong>ग्राहकाची कबुली:</strong> वरील सर्व नियम मी वाचले आहेत व मला मान्य आहेत.</div>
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
  <div class="sig-section" style="grid-template-columns: 1fr 1fr 1fr;">
    <div class="sig-box"><div class="mr">ग्राहकाची सही</div>दागिने ताब्यात मिळाले<br>Customer Signature</div>
    <div class="sig-box"><div class="mr">साक्षीदार</div>` + escapeHtml(c.witnessName || '') + `<br>Witness</div>
    <div class="sig-box"><div class="mr">अधिकृत सही व शिक्का</div>Authorized Sign &amp; Stamp<br><strong>JKG Finance and Services</strong></div>
  </div>
  <div class="terms-section">
    <div class="terms-title">पूर्ण व अंतिम समझोता घोषणापत्र<span class="en">Full &amp; Final Settlement Declaration</span></div>
    <div class="terms-text">
      <p><strong>१. पूर्ण व अंतिम समझोता:</strong> या पावतीद्वारे नमूद कर्ज खाते मुद्दल, व्याज, दंड व्याज सहित पूर्णपणे फेडले गेले असून हा व्यवहार "पूर्ण व अंतिम समझोता" मानला जाईल.</p>
      <p><strong>२. तारण हक्त मुक्ती:</strong> वरील दागिन्यांवरील संस्थेचा तारण हक्क या तारखेपासून पूर्णपणे संपुष्टात येतो.</p>
      <p><strong>३. दागिने पडताळणी:</strong> ग्राहकाने दागिने ताब्यात घेण्यापूर्वी वजन व सुस्थिती स्वतः पडताळून पाहिली आहे.</p>
      <p><strong>४. अधिकारक्षेत्र:</strong> कोणताही वाद उद्भवल्यास पुणे, महाराष्ट्र येथील सक्षम न्यायालयांचे अधिकारक्षेत्र लागू राहील.</p>
    </div>
    <div class="declaration"><strong>ग्राहकाची कबुली:</strong> मला मिळालेली रक्कम/दागिने अचूक व पूर्ण आहेत. यापुढे या कर्जाबाबत मला कोणतीही तक्रार नाही.</div>
  </div>` + footerHtml();

  openPrintWindow('Closing Receipt - ' + c.closingReceiptNo, bodyHtml);
}

function openPrintWindow(title, bodyHtml) {
  var w = window.open('', '_blank');
  var doc = '<!DOCTYPE html><html lang="mr"><head><meta charset="UTF-8">' +
    '<title>' + title + '</title><style>' + RECEIPT_CSS + `
    @page { size: A4; margin: 0; }
    body { margin: 0; background: #fff; }
    .copy-stage {
      width: 210mm;
      height: 148.5mm;
      overflow: hidden;
      position: relative;
      box-sizing: border-box;
    }
    .copy-stage:first-of-type {
      border-bottom: 2px dashed #888;
    }
    .copy-stage .receipt {
      border: none;
      min-height: 0;
      width: 210mm;
    }
    .copy-badge {
      position: absolute;
      top: 2mm; right: 4mm;
      font-family: 'Inter', sans-serif;
      font-size: 8px;
      font-weight: 700;
      letter-spacing: 1px;
      color: #fff;
      background: var(--maroon);
      padding: 2px 8px;
      border-radius: 3px;
      z-index: 10;
      text-transform: uppercase;
    }
    .cut-marker {
      position: absolute;
      left: 50%; transform: translateX(-50%);
      font-family: 'Inter', sans-serif;
      font-size: 7px;
      color: #888;
    }
    ` + '</style></head><body>' +
    '<div class="copy-stage" id="copyA"><div class="copy-badge">ग्राहक प्रत / Customer Copy</div><div class="receipt">' + bodyHtml + '</div></div>' +
    '<div class="cut-marker" style="top:148mm;">&#9986; - - - - - - - - - - CUT HERE - - - - - - - - - - &#9986;</div>' +
    '<div class="copy-stage" id="copyB"><div class="copy-badge">दुकान प्रत / Shop Copy (Office)</div><div class="receipt">' + bodyHtml + '</div></div>' +
    `<script>
      (function() {
        function pxScale(cssText, factor) {
          return cssText.replace(/(\\d+(?:\\.\\d+)?)px/g, function(m, val) {
            var n = Math.max(parseFloat(val) * factor, 0.75);
            return (Math.round(n * 100) / 100) + 'px';
          });
        }
        function measureNaturalHeight() {
          var r = document.querySelector('#copyA .receipt');
          r.style.minHeight = '0';
          r.style.transform = 'none';
          return r.scrollHeight;
        }
        var alreadyRun = false;
        function doCompactionAndPrint() {
          if (alreadyRun) return;
          alreadyRun = true;
          try {
            var targetStyle = null;
            var styleEls = document.querySelectorAll('style');
            for (var i = 0; i < styleEls.length; i++) {
              if (styleEls[i].textContent.indexOf('--maroon') !== -1) { targetStyle = styleEls[i]; break; }
            }
            if (targetStyle) {
              var originalCss = targetStyle.textContent;
              var targetHeightPx = 148.5 * 3.7795275591 - 18; // mm to px at 96dpi, minus safety margin
              var lo = 0.25, hi = 1.0, bestFactor = 0.45;
              for (var iter = 0; iter < 18; iter++) {
                var mid = (lo + hi) / 2;
                targetStyle.textContent = pxScale(originalCss, mid);
                var h = measureNaturalHeight();
                if (h > targetHeightPx) { hi = mid; } else { lo = mid; bestFactor = mid; }
              }
              targetStyle.textContent = pxScale(originalCss, bestFactor);
              document.querySelectorAll('.receipt').forEach(function(r){ r.style.minHeight = '0'; });
            }
          } catch (e) { /* fallback: print as-is */ }
          setTimeout(function() { window.print(); }, 250);
        }
        window.onload = function() {
          if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(function(){ setTimeout(doCompactionAndPrint, 150); });
            setTimeout(doCompactionAndPrint, 1500); // hard fallback in case fonts.ready never fires
          } else {
            setTimeout(doCompactionAndPrint, 600);
          }
        };
      })();
    <\/script>` +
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

  getNextReceiptNo('payment_receipt', 'PR', function (receiptNo) {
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
