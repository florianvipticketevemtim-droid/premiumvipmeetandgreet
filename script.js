(function(){
  const $ = (sel, root=document) => root.querySelector(sel);
  const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));

  const API_BASE = 'http://localhost:5000/api';

  const storage = {
    get(key, fallback){
      try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
    },
    set(key, val){ localStorage.setItem(key, JSON.stringify(val)); },
  };

  function toast(msg){
    alert(msg); // minimal UX; can be replaced with nicer toasts
  }

  async function api(path, opts={}){
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers||{}) },
      ...opts,
    });
    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok) {
      const err = (data && (data.error || data.message)) || `HTTP ${res.status}`;
      throw new Error(err);
    }
    return data;
  }

  // Year
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // Populate celebrity select from backend (fallback to static if fails)
  (async () => {
    const celebSel = document.querySelector('select[name="celebrity"]');
    if (!celebSel) return;
    try {
      const celebs = await api('/celebs');
      if (Array.isArray(celebs) && celebs.length) {
        celebSel.innerHTML = '<option value="" disabled selected>Select a celebrity</option>' +
          celebs.map(c => `<option>${c.name}</option>`).join('');
      }
    } catch (e) {
      // keep default options
    }
  })();

  // Manual Payment Modal Flow
  const modal = $('#paymentModal');
  const modalClose = $('#modalClose');
  const manualForm = $('#manualPayForm');
  const instructionsBox = $('#instructions');
  const proofForm = $('#proofForm');

  function openModal(plan, amount) {
    if (!modal) return;
    manualForm.plan.value = plan;
    manualForm.amount.value = amount;
    const last = storage.get('ep_last_email', '');
    manualForm.email.value = last;
    instructionsBox.style.display = 'none';
    instructionsBox.innerHTML = '';
    if (proofForm) {
      proofForm.style.display = 'none';
      proofForm.reset();
      proofForm.plan.value = plan;
      proofForm.amount.value = amount;
      proofForm.method.value = '';
      proofForm.email.value = manualForm.email.value || storage.get('ep_last_email','');
    }
    modal.style.display = 'grid';
  }
  function closeModal(){ if (modal) modal.style.display = 'none'; }

  $('#vip .card .request-pay').forEach(btn => {
    btn.addEventListener('click', () => {
      const plan = btn.dataset.plan;
      const amount = Number(btn.dataset.amount);
      openModal(plan, amount);
    });
  });
  if (modalClose) modalClose.addEventListener('click', closeModal);

  function buildInstructions(method, plan, amount){
    const adminEmail = 'admin@example.com';
    const title = `Instructions for ${method === 'bank' ? 'Bank Transfer' : method === 'paypal' ? 'PayPal' : 'Bitcoin'}`;
    if (method === 'bank') {
      return `${title}\n\nAccount Name: Eventim Premium Ltd\nIBAN/Account No: DE00 5001 0517 5407 3249 31\nBank: Sample Bank\nReference: VIP-${plan.replace(/\s+/g,'')}\nAmount: ${amount}\n\nAfter payment, email your screenshot and reference to ${adminEmail}.`;
    }
    if (method === 'paypal') {
      return `${title}\n\nPayPal Address: pay@example.com\nReference: VIP-${plan.replace(/\s+/g,'')}\nAmount: ${amount}\n\nAfter payment, email your screenshot and reference to ${adminEmail}.`;
    }
    return `${title}\n\nBitcoin Address: bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh\nAmount (USD): ${amount} (send BTC equivalent at time of transfer)\nReference: VIP-${plan.replace(/\s+/g,'')} in the email\n\nAfter payment, email your screenshot and TX hash to ${adminEmail}.`;
  }

  if (proofForm) {
    proofForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(proofForm);
      try {
        const res = await fetch(`${API_BASE}/manual/upload_proof`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error((data && (data.error||data.message)) || `HTTP ${res.status}`);
        toast('Proof submitted. We will review and confirm via email.');
        proofForm.reset();
        closeModal();
      } catch (err) {
        toast('Upload failed: ' + err.message);
      }
    });
  }

  if (manualForm) {
    manualForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(manualForm);
      const plan = fd.get('plan');
      const amount = Number(fd.get('amount'));
      const email = String(fd.get('email')||'').trim();
      const method = fd.get('method');
      if (email) storage.set('ep_last_email', email);
      const orders = storage.get('ep_manual_orders', []);
      const order = {
        id: 'M-' + Date.now(), plan, amount, email, method, status: 'requested', created_at: new Date().toISOString()
      };
      orders.push(order);
      storage.set('ep_manual_orders', orders);
      instructionsBox.innerHTML = `<pre>${buildInstructions(method, plan, amount)}</pre>`;
      instructionsBox.style.display = 'block';
      if (proofForm) {
        proofForm.style.display = 'block';
        proofForm.method.value = method;
      }
    });
  }

  // Booking form -> Backend
  const form = $('#bookingForm');
  const list = $('#bookingList');

  function renderBookings() {
    const bookings = storage.get('ep_bookings', []);
    if (!bookings.length) { list.innerHTML = '<p class="empty">No bookings yet.</p>'; return; }
    list.innerHTML = bookings.map(b => `
      <div class="item">
        <div><strong>${b.name}</strong> → <em>${b.celebrity}</em></div>
        <div>${b.date} at ${b.time}</div>
        <div class="status">Status: <span class="badge ${b.status}">${b.status}</span></div>
        ${b.admin_note ? `<div class="status">Admin note: ${b.admin_note}</div>` : ''}
      </div>
    `).join('');
  }

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        const res = await api('/bookings', {
          method: 'POST',
          body: JSON.stringify({
            name: data.name.trim(),
            email: data.email.trim(),
            celebrity: data.celebrity,
            date: data.date,
            time: data.time,
            message: (data.message||'').trim()
          })
        });
        // Save locally for quick reference (status updates will be emailed)
        const bookings = storage.get('ep_bookings', []);
        bookings.push({
          id: res.booking.id,
          name: res.booking.name,
          email: res.booking.email,
          celebrity: res.booking.celebrity,
          date: res.booking.date,
          time: res.booking.time,
          message: res.booking.message,
          status: res.booking.status,
          admin_note: ''
        });
        storage.set('ep_bookings', bookings);
        form.reset();
        renderBookings();
        toast('Booking request submitted! You will receive email updates when approved/declined.');
      } catch (e) {
        if (String(e.message).includes('slot_taken')) {
          toast('Selected time slot is already booked. Please choose another.');
        } else {
          toast('Booking error: ' + e.message);
        }
      }
    });

    renderBookings();
  }

  // Chatbot (rule-based demo)
  const chatToggle = $('#chatToggle');
  const chatbot = $('#chatbot');
  const chatClose = $('#chatClose');
  const chatForm = $('#chatForm');
  const chatMsg = $('#chatMessage');
  const chatHistory = $('#chatHistory');

  const BOT_INTENTS = [
    { pat: /(price|cost).*vip/i, res: 'VIP pricing: Silver $49, Gold $99, Platinum $199.' },
    { pat: /(book|meet).*greet/i, res: 'Use the booking form: select celebrity, date, and time. You will get email updates when approved.' },
    { pat: /(refund|cancel)/i, res: 'To cancel, reply to your confirmation email or contact support.' },
    { pat: /(gold|silver|platinum)/i, res: 'All VIP tiers include event perks. Gold adds front-row access; Platinum adds backstage lounge and Q&A.' },
    { pat: /(hello|hi|hey)/i, res: 'Hello! Ask me about VIP cards, pricing, or booking a meet & greet.' }
  ];

  function addMsg(text, who='bot'){
    if (!chatHistory) return;
    const div = document.createElement('div');
    div.className = `msg ${who}`;
    div.textContent = text;
    chatHistory.appendChild(div);
    chatHistory.scrollTop = chatHistory.scrollHeight;
  }

  function botReply(text){
    for (const i of BOT_INTENTS) {
      if (i.pat.test(text)) return i.res;
    }
    return 'I can help with VIP pricing and booking steps. Try: "VIP price", "book meet and greet".';
  }

  if (chatToggle && chatbot && chatClose && chatForm && chatMsg) {
    chatToggle.addEventListener('click', () => { chatbot.style.display = 'flex'; });
    chatClose.addEventListener('click', () => { chatbot.style.display = 'none'; });

    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = chatMsg.value.trim();
      if (!text) return;
      addMsg(text, 'user');
      chatMsg.value = '';
      setTimeout(() => addMsg(botReply(text), 'bot'), 300);
    });
  }
})();
