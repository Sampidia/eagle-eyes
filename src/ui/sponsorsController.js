const SLIDE_INTERVAL_MS = 4500;
const POLL_INTERVAL_MS = 3500;
const PENDING_NP_STORAGE_KEY = 'gev.sponsors.pendingNowPayments';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Controls the Nigeria Election Monitoring Sponsors left panel:
 * - Auto-playing brand sponsor image slider backed by D1 (/api/sponsors)
 * - Donate popup modal (Anonymous vs Brand Sponsorship)
 * - ImgBB image upload for Brand Sponsorship (stored in D1 only after payment succeeds)
 * - Paystack (NGN) and NOWPayments (USD crypto) checkout & verification
 */
export class SponsorsController {
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    fetchImpl = (...args) => globalThis.fetch(...args),
  } = {}) {
    this._doc = documentRef;
    this._win = windowRef;
    this._fetch = fetchImpl;
    this._bound = false;
    this._sponsors = [];
    this._slideIndex = 0;
    this._slideTimer = null;
    this._pollTimer = null;
    this._uploadedImageUrl = '';
    this._uploadingImage = false;
    this._pendingPayment = null;
  }

  _el(id) {
    return this._doc?.getElementById?.(id) || null;
  }

  _bindEvents() {
    if (this._bound) return;
    this._bound = true;

    this._el('sponsors-donate-btn')?.addEventListener('click', () => {
      this.openDonateModal();
    });
    this._el('sponsors-donate-close')?.addEventListener('click', () => {
      this.closeDonateModal();
    });
    this._el('sponsors-donate-backdrop')?.addEventListener('click', () => {
      this.closeDonateModal();
    });

    this._doc?.addEventListener?.('keydown', (event) => {
      if (event.key === 'Escape' && !this._el('sponsors-donate-modal')?.hidden) {
        this.closeDonateModal();
      }
    });

    this._el('sponsors-slider-prev')?.addEventListener('click', () => {
      this.goToSlide(this._slideIndex - 1);
    });
    this._el('sponsors-slider-next')?.addEventListener('click', () => {
      this.goToSlide(this._slideIndex + 1);
    });

    const slider = this._el('sponsors-slider');
    slider?.addEventListener('mouseenter', () => this._stopAutoPlay());
    slider?.addEventListener('mouseleave', () => this._startAutoPlay());

    const radios = this._doc?.querySelectorAll?.('input[name="sponsor-type"]') || [];
    radios.forEach((radio) => {
      radio.addEventListener('change', () => this._syncTypeUI());
    });

    const gatewayRadios =
      this._doc?.querySelectorAll?.('input[name="sponsor-gateway"]') || [];
    gatewayRadios.forEach((radio) => {
      radio.addEventListener('change', () => this._syncGatewayUI());
    });

    this._el('sponsors-brand-file')?.addEventListener('change', (event) => {
      const file = event.target?.files?.[0] || null;
      if (file) void this._handleBrandImageSelect(file);
    });

    this._el('sponsors-donate-submit-btn')?.addEventListener('click', () => {
      if (this._selectedGateway() === 'nowpayments') {
        void this._startNowPayments();
      } else {
        void this._startPaystackPayment();
      }
    });
    this._el('sponsors-verify-btn')?.addEventListener('click', () => {
      void this._verifyPendingPayment({ manual: true });
    });
  }

  async activate() {
    this._bindEvents();
    this._syncTypeUI();
    this._syncGatewayUI();
    await this.loadSponsors();
    await this._checkReturnUrlVerification();
  }

  deactivate() {
    this._stopAutoPlay();
    this._stopPolling();
  }

  _selectedType() {
    const checked = this._doc?.querySelector?.('input[name="sponsor-type"]:checked');
    return checked?.value === 'brand' ? 'brand' : 'anonymous';
  }

  _selectedGateway() {
    const checked = this._doc?.querySelector?.('input[name="sponsor-gateway"]:checked');
    return checked?.value === 'nowpayments' ? 'nowpayments' : 'paystack';
  }

  _syncTypeUI() {
    const isBrand = this._selectedType() === 'brand';
    const uploadSection = this._el('sponsors-brand-upload-section');
    if (uploadSection) uploadSection.hidden = !isBrand;
  }

  _syncGatewayUI() {
    const isNowPayments = this._selectedGateway() === 'nowpayments';
    const amountLabel = this._el('sponsors-amount-label');
    const amountInput = this._el('sponsors-amount');
    const submitBtn = this._el('sponsors-donate-submit-btn');

    if (amountLabel) {
      amountLabel.innerHTML = isNowPayments
        ? 'Amount (USD) <small>*</small>'
        : 'Amount (NGN) <small>*</small>';
    }
    if (amountInput) {
      amountInput.placeholder = isNowPayments ? 'e.g. 10' : 'e.g. 5000';
    }
    if (submitBtn) {
      submitBtn.classList.toggle('sponsors-nowpayments-btn', isNowPayments);
      submitBtn.classList.toggle('sponsors-paystack-btn', !isNowPayments);
    }
  }

  openDonateModal() {
    this._bindEvents();
    const modal = this._el('sponsors-donate-modal');
    if (!modal) return;
    modal.hidden = false;
    this._syncTypeUI();
    this._syncGatewayUI();
    this._el('sponsors-email')?.focus?.();
  }

  closeDonateModal() {
    const modal = this._el('sponsors-donate-modal');
    if (modal) modal.hidden = true;
    this._stopPolling();
  }

  _setStatus(message, tone = 'info') {
    const el = this._el('sponsors-donate-status');
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      el.classList.remove('is-error', 'is-success');
      return;
    }
    el.hidden = false;
    el.textContent = message;
    el.classList.toggle('is-error', tone === 'error');
    el.classList.toggle('is-success', tone === 'success');
  }

  _setButtonsBusy(busy) {
    const submitBtn = this._el('sponsors-donate-submit-btn');
    if (submitBtn) submitBtn.disabled = busy;
  }

  async loadSponsors() {
    try {
      const res = await this._fetch('/api/sponsors');
      if (!res.ok) return;
      const data = await res.json();
      this._sponsors = Array.isArray(data?.sponsors) ? data.sponsors : [];
      this._slideIndex = 0;
      this._renderSlider();
    } catch {
      // Keep existing slider state on transient network failure
    }
  }

  _renderSlider() {
    const stage = this._el('sponsors-slider-stage');
    const topBar = this._el('sponsors-slider-top');
    const bottomBar = this._el('sponsors-slider-bottom');
    const counter = this._el('sponsors-slider-counter');
    const caption = this._el('sponsors-slider-caption');
    const controls = this._el('sponsors-slider-controls');
    const dots = this._el('sponsors-slider-dots');
    if (!stage) return;

    stage.textContent = '';
    if (dots) dots.textContent = '';

    if (this._sponsors.length === 0) {
      const empty = this._doc.createElement('div');
      empty.className = 'sponsors-empty';
      empty.textContent = 'No brand sponsors yet. Be the first to support!';
      stage.appendChild(empty);
      if (topBar) topBar.hidden = true;
      if (bottomBar) bottomBar.hidden = true;
      if (controls) controls.hidden = true;
      this._stopAutoPlay();
      return;
    }

    this._sponsors.forEach((sponsor, idx) => {
      const slide = this._doc.createElement('div');
      slide.className = `sponsors-slide${idx === this._slideIndex ? ' is-active' : ''}`;
      const img = this._doc.createElement('img');
      img.src = sponsor.imageUrl;
      img.alt = sponsor.name ? `${sponsor.name} logo` : 'Election monitoring sponsor';
      img.loading = 'lazy';
      slide.appendChild(img);
      stage.appendChild(slide);

      if (dots) {
        const dot = this._doc.createElement('button');
        dot.type = 'button';
        dot.className = `sponsors-slider-dot${idx === this._slideIndex ? ' is-active' : ''}`;
        dot.setAttribute('aria-label', `Slide ${idx + 1}`);
        dot.setAttribute('aria-selected', String(idx === this._slideIndex));
        dot.addEventListener('click', () => this.goToSlide(idx));
        dots.appendChild(dot);
      }
    });

    if (topBar) topBar.hidden = false;
    if (bottomBar) bottomBar.hidden = false;
    if (counter) {
      const num = String(this._slideIndex + 1).padStart(2, '0');
      const total = String(this._sponsors.length).padStart(2, '0');
      counter.textContent = `${num} / ${total}`;
    }
    if (caption) {
      const current = this._sponsors[this._slideIndex];
      caption.textContent = current?.name || 'Verified Sponsor';
    }

    const multiple = this._sponsors.length > 1;
    if (controls) controls.hidden = !multiple;
    if (multiple) {
      this._startAutoPlay();
    } else {
      this._stopAutoPlay();
    }
  }

  goToSlide(index) {
    if (this._sponsors.length === 0) return;
    const total = this._sponsors.length;
    this._slideIndex = ((index % total) + total) % total;
    const slides = this._el('sponsors-slider-stage')?.querySelectorAll?.('.sponsors-slide') || [];
    const dots = this._el('sponsors-slider-dots')?.querySelectorAll?.('.sponsors-slider-dot') || [];
    slides.forEach((s, idx) => s.classList.toggle('is-active', idx === this._slideIndex));
    dots.forEach((d, idx) => {
      const active = idx === this._slideIndex;
      d.classList.toggle('is-active', active);
      d.setAttribute('aria-selected', String(active));
    });
    const counter = this._el('sponsors-slider-counter');
    if (counter) {
      counter.textContent = `${String(this._slideIndex + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
    }
    const caption = this._el('sponsors-slider-caption');
    if (caption) {
      const current = this._sponsors[this._slideIndex];
      caption.textContent = current?.name || 'Verified Sponsor';
    }
  }

  _startAutoPlay() {
    this._stopAutoPlay();
    if (this._sponsors.length <= 1) return;
    this._slideTimer = setInterval(() => {
      this.goToSlide(this._slideIndex + 1);
    }, SLIDE_INTERVAL_MS);
  }

  _stopAutoPlay() {
    if (this._slideTimer) {
      clearInterval(this._slideTimer);
      this._slideTimer = null;
    }
  }

  async _handleBrandImageSelect(file) {
    const previewWrap = this._el('sponsors-brand-preview-wrap');
    const previewImg = this._el('sponsors-brand-preview');
    const uploadStatus = this._el('sponsors-brand-upload-status');

    this._uploadedImageUrl = '';
    this._uploadingImage = true;
    this._setStatus('');

    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (previewWrap) previewWrap.hidden = false;
      if (previewImg) previewImg.src = dataUrl;
      if (uploadStatus) uploadStatus.textContent = 'Uploading image to ImgBB...';

      const res = await this._fetch('/api/sponsors/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          fileName: file.name,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.imageUrl) {
        throw new Error(data?.error || 'Image upload failed.');
      }

      this._uploadedImageUrl = data.imageUrl;
      if (uploadStatus) {
        uploadStatus.textContent = 'Ready (will be saved to sponsors after payment succeeds)';
      }
    } catch (err) {
      this._uploadedImageUrl = '';
      if (uploadStatus) uploadStatus.textContent = err?.message || 'Upload failed';
      this._setStatus(err?.message || 'Could not upload brand image.', 'error');
    } finally {
      this._uploadingImage = false;
    }
  }

  _readValidatedForm(gateway) {
    const email = String(this._el('sponsors-email')?.value || '').trim();
    const name = String(this._el('sponsors-name')?.value || '').trim();
    const type = this._selectedType();
    const amount = Number(this._el('sponsors-amount')?.value);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this._setStatus('Please enter a valid email address.', 'error');
      return null;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      this._setStatus('Please enter a valid donation amount.', 'error');
      return null;
    }
    if (gateway === 'paystack' && amount < 100) {
      this._setStatus('Minimum Paystack donation is 100 NGN.', 'error');
      return null;
    }
    if (gateway === 'nowpayments' && amount < 1) {
      this._setStatus('Minimum NOWPayments donation is $1 USD.', 'error');
      return null;
    }
    if (type === 'brand') {
      if (this._uploadingImage) {
        this._setStatus('Please wait for your brand image upload to finish.', 'error');
        return null;
      }
      if (!this._uploadedImageUrl) {
        this._setStatus('Please upload a brand image for Brand Sponsorship.', 'error');
        return null;
      }
    }

    return {
      email,
      name,
      type,
      amount,
      imageUrl: type === 'brand' ? this._uploadedImageUrl : '',
    };
  }

  _openCheckoutWindow(checkoutUrl) {
    if (this._win?.location) {
      this._win.location.href = checkoutUrl;
    }
  }

  async _startPaystackPayment() {
    const payload = this._readValidatedForm('paystack');
    if (!payload) return;

    this._setButtonsBusy(true);
    this._setStatus('Initializing Paystack checkout...');
    try {
      const origin = this._win?.location?.origin || '';
      const callbackUrl = origin ? `${origin}/?sponsor_gateway=paystack` : '';
      const cancelUrl = origin
        ? `${origin}/?sponsor_gateway=paystack&sponsor_cancelled=1`
        : '';
      const res = await this._fetch('/api/sponsors/paystack/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, callbackUrl, cancelUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.authorizationUrl) {
        throw new Error(data?.error || 'Could not initialize Paystack payment.');
      }

      this._pendingPayment = {
        gateway: 'paystack',
        reference: data.reference,
      };
      const verifyBtn = this._el('sponsors-verify-btn');
      if (verifyBtn) verifyBtn.hidden = false;

      this._setStatus('Paystack checkout opened. Complete payment in the window to confirm.');
      this._openCheckoutWindow(data.authorizationUrl);
      this._startPolling();
    } catch (err) {
      this._setStatus(err?.message || 'Paystack initialization failed.', 'error');
    } finally {
      this._setButtonsBusy(false);
    }
  }

  async _startNowPayments() {
    const payload = this._readValidatedForm('nowpayments');
    if (!payload) return;

    this._setButtonsBusy(true);
    this._setStatus('Creating NOWPayments crypto invoice...');
    try {
      const origin = this._win?.location?.origin || '';
      const successUrl = origin ? `${origin}/?sponsor_gateway=nowpayments` : '';
      const cancelUrl = origin
        ? `${origin}/?sponsor_gateway=nowpayments&sponsor_cancelled=1`
        : '';
      const res = await this._fetch('/api/sponsors/nowpayments/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, successUrl, cancelUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.invoiceUrl) {
        throw new Error(data?.error || 'Could not create NOWPayments invoice.');
      }

      this._pendingPayment = {
        gateway: 'nowpayments',
        reference: data.reference,
        invoiceId: data.invoiceId,
        claimToken: data.claimToken,
      };
      try {
        this._win?.sessionStorage?.setItem(
          PENDING_NP_STORAGE_KEY,
          JSON.stringify(this._pendingPayment),
        );
      } catch {
        // Ignore storage errors
      }

      const verifyBtn = this._el('sponsors-verify-btn');
      if (verifyBtn) verifyBtn.hidden = false;

      this._setStatus('NOWPayments invoice opened. Complete crypto payment to confirm.');
      this._openCheckoutWindow(data.invoiceUrl);
      this._startPolling();
    } catch (err) {
      this._setStatus(err?.message || 'NOWPayments initialization failed.', 'error');
    } finally {
      this._setButtonsBusy(false);
    }
  }

  _startPolling() {
    this._stopPolling();
    this._pollTimer = setInterval(() => {
      void this._verifyPendingPayment({ manual: false });
    }, POLL_INTERVAL_MS);
  }

  _stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  async _verifyPendingPayment({ manual = false } = {}) {
    const pending = this._pendingPayment;
    if (!pending) return;

    try {
      let data;
      if (pending.gateway === 'paystack') {
        const res = await this._fetch(
          `/api/sponsors/paystack/verify?reference=${encodeURIComponent(pending.reference)}`,
        );
        data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          if (manual) this._setStatus(data?.error || 'Verification failed.', 'error');
          return;
        }
      } else {
        const res = await this._fetch('/api/sponsors/nowpayments/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: pending.reference,
            invoiceId: pending.invoiceId,
            paymentId: pending.paymentId || '',
            claimToken: pending.claimToken,
          }),
        });
        data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          if (manual) this._setStatus(data?.error || 'Verification failed.', 'error');
          return;
        }
      }

      if (!data.paid) {
        if (manual) {
          this._setStatus(`Payment status: ${data.status || 'pending'}. Please complete payment and try again.`);
        }
        return;
      }

      this._stopPolling();
      this._pendingPayment = null;
      try {
        this._win?.sessionStorage?.removeItem(PENDING_NP_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      const verifyBtn = this._el('sponsors-verify-btn');
      if (verifyBtn) verifyBtn.hidden = true;

      this._setStatus(
        data.sponsorRecorded
          ? 'Payment verified! Your brand logo is now live in the Sponsors slider.'
          : 'Thank you! Your donation has been verified.',
        'success',
      );
      await this.loadSponsors();
    } catch {
      if (manual) {
        this._setStatus('Network error while checking payment status.', 'error');
      }
    }
  }

  async _checkReturnUrlVerification() {
    const search = this._win?.location?.search;
    if (!search) return;
    const params = new URLSearchParams(search);
    const gateway = params.get('sponsor_gateway');
    const cancelled = params.get('sponsor_cancelled') === '1';
    const ref = params.get('sponsor_ref') || params.get('reference') || params.get('trxref');
    const npId = params.get('NP_id') || '';

    if (cancelled) {
      if (gateway === 'nowpayments') {
        try {
          this._win?.sessionStorage?.removeItem(PENDING_NP_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }

    if (gateway === 'paystack' && ref) {
      this._pendingPayment = { gateway: 'paystack', reference: ref };
      this.openDonateModal();
      this._setStatus('Verifying your Paystack payment...');
      await this._verifyPendingPayment({ manual: true });
    } else if (gateway === 'nowpayments') {
      let saved = null;
      try {
        saved = JSON.parse(this._win?.sessionStorage?.getItem(PENDING_NP_STORAGE_KEY) || 'null');
      } catch {
        saved = null;
      }
      if (saved?.claimToken) {
        this._pendingPayment = { ...saved, paymentId: npId };
        this.openDonateModal();
        this._setStatus('Verifying your NOWPayments transaction...');
        await this._verifyPendingPayment({ manual: true });
      }
    }
  }
}

